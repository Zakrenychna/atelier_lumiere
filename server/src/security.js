import crypto from "node:crypto";
import { pool } from "./db.js";
const secret = () => {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32)
    throw new Error("SESSION_SECRET must contain at least 32 characters");
  return value;
};
export const digest = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");
export function issueCsrf() {
  const time = Date.now().toString(36),
    nonce = crypto.randomBytes(18).toString("base64url"),
    raw = `${time}.${nonce}`;
  return `${raw}.${crypto.createHmac("sha256", secret()).update(raw).digest("base64url")}`;
}
export function requireCsrf(req, res, next) {
  const token = req.get("x-csrf-token") || "";
  const parts = token.split(".");
  if (parts.length !== 3)
    return res.status(403).json({ error: "csrf_invalid" });
  const [time, nonce, signature] = parts,
    raw = `${time}.${nonce}`,
    expected = crypto.createHmac("sha256", secret()).update(raw).digest();
  let actual;
  try {
    actual = Buffer.from(signature, "base64url");
  } catch {
    return res.status(403).json({ error: "csrf_invalid" });
  }
  if (
    Date.now() - parseInt(time, 36) > 2 * 60 * 60 * 1000 ||
    parseInt(time, 36) > Date.now() ||
    actual.length !== expected.length ||
    !crypto.timingSafeEqual(actual, expected)
  )
    return res.status(403).json({ error: "csrf_invalid" });
  next();
}
export async function attachUser(req, res, next) {
  try {
    const token = req.cookies?.atelier_session;
    if (!token) return next();
    const { rows } = await pool.query(
      "SELECT u.id,u.email,u.display_name,u.role,u.locale FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.sid=$1 AND s.expires_at>now() AND u.disabled_at IS NULL",
      [digest(token)],
    );
    req.user = rows[0] || null;
    next();
  } catch (error) {
    next(error);
  }
}
export async function requireUser(req, res, next) {
  try {
    const token = req.cookies?.atelier_session;
    if (!token)
      return res.status(401).json({ error: "authentication_required" });
    const { rows } = await pool.query(
      "SELECT u.id,u.email,u.display_name,u.role,u.locale FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.sid=$1 AND s.expires_at>now() AND u.disabled_at IS NULL",
      [digest(token)],
    );
    if (!rows[0])
      return res.status(401).json({ error: "authentication_required" });
    req.user = rows[0];
    next();
  } catch (error) {
    next(error);
  }
}
export const requireAdmin = (req, res, next) =>
  req.user?.role === "admin"
    ? next()
    : res.status(403).json({ error: "administrator_required" });
export async function startSession(userId, res, previousToken) {
  if (previousToken)
    await pool.query("DELETE FROM sessions WHERE sid=$1", [
      digest(previousToken),
    ]);
  const token = crypto.randomBytes(32).toString("base64url");
  await pool.query(
    "INSERT INTO sessions(sid,user_id,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '14 days')",
    [digest(token), userId, "managed-by-stateless-csrf"],
  );
  res.cookie("atelier_session", token, {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    path: "/",
    maxAge: 14 * 86400000,
  });
}
export async function endSession(req, res) {
  const token = req.cookies?.atelier_session;
  if (token)
    await pool.query("DELETE FROM sessions WHERE sid=$1", [digest(token)]);
  res.clearCookie("atelier_session", {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === "true",
    sameSite: "lax",
    path: "/",
  });
}
