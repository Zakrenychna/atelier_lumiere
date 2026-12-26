import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import cors from "cors";
import { rateLimit } from "express-rate-limit";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import Stripe from "stripe";
import multer from "multer";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { z } from "zod";
import { pool, transaction } from "./db.js";
import {
  attachUser,
  digest,
  issueCsrf,
  requireAdmin,
  requireCsrf,
  requireUser,
  startSession,
  endSession,
} from "./security.js";
import { sendMail } from "./mailer.js";

const app = express(),
  origin = process.env.PUBLIC_ORIGIN;
const stripe = () => {
  if (!process.env.STRIPE_SECRET_KEY)
    throw new Error("Stripe is not configured");
  return new Stripe(process.env.STRIPE_SECRET_KEY);
};
const locale = z.enum(["en", "fr", "ua"]);
const registerSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(80),
  locale: locale.default("en"),
});
const tr = (value, locale = "en") =>
  typeof value === "string" ? value : value?.[locale] || value?.en || "";
const apiError = (res, status, error) => res.status(status).json({ error });
const limiter = (max, windowMs = 15 * 60 * 1000) =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "rate_limit_exceeded" },
  });
app.disable("x-powered-by");
app.set("trust proxy", process.env.TRUST_PROXY === "true" ? 1 : false);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(
  cors({
    origin: origin || false,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "X-CSRF-Token"],
  }),
);
app.use(cookieParser());
app.use("/api", attachUser);
app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});
app.get("/api/security/csrf", (_req, res) => res.json({ token: issueCsrf() }));
app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  async (req, res) => {
    try {
      const event = stripe().webhooks.constructEvent(
        req.body,
        req.get("stripe-signature"),
        process.env.STRIPE_WEBHOOK_SECRET,
      );
      if (
        event.type === "checkout.session.completed" ||
        event.type === "checkout.session.async_payment_succeeded"
      ) {
        const session = event.data.object;
        if (session.payment_status === "paid") {
          await transaction(async (db) => {
            const { rows } = await db.query(
              "UPDATE orders SET status='paid',paid_at=COALESCE(paid_at,now()),stripe_payment_intent=$2,tax_cents=$3,total_cents=$4,shipping_address=$5,updated_at=now() WHERE stripe_session_id=$1 AND status='pending_payment' RETURNING id,user_id,email",
              [
                session.id,
                typeof session.payment_intent === "string"
                  ? session.payment_intent
                  : null,
                session.total_details?.amount_tax || 0,
                session.amount_total || 0,
                {
                  name: session.shipping_details?.name || "",
                  address: session.shipping_details?.address || null,
                },
              ],
            );
            if (rows[0])
              await db.query(
                "UPDATE artworks SET status='sold',updated_at=now() WHERE id IN (SELECT artwork_id FROM order_items WHERE order_id=$1 AND artwork_id IS NOT NULL) AND inventory_count=0 AND status='reserved'",
                [rows[0].id],
              );
            if (rows[0])
              await sendMail({
                to: rows[0].email,
                subject: "Atelier Lumière order confirmation",
                text: `Your payment is confirmed. Order ${rows[0].id}. The Atelier Lumière team will prepare your artwork.`,
              }).catch((error) =>
                console.error(
                  "Order confirmation email failed:",
                  error.message,
                ),
              );
            if (rows[0]?.user_id)
              await db.query(
                "INSERT INTO notifications(user_id,kind,title,body) VALUES($1,'order',$2,$3)",
                [
                  rows[0].user_id,
                  {
                    en: "Payment received",
                    fr: "Paiement reçu",
                    ua: "Оплату отримано",
                  },
                  {
                    en: "Your artwork order is confirmed.",
                    fr: "Votre commande est confirmée.",
                    ua: "Ваше замовлення підтверджено.",
                  },
                ],
              );
          });
        }
      } else if (
        event.type === "checkout.session.expired" ||
        event.type === "checkout.session.async_payment_failed"
      ) {
        await cancelPendingOrder(event.data.object.id);
      } else if (event.type === "charge.refunded") {
        const charge = event.data.object;
        await pool.query(
          "UPDATE orders SET status='refunded',updated_at=now() WHERE stripe_payment_intent=$1 AND status<>'refunded'",
          [charge.payment_intent],
        );
      }
      res.json({ received: true });
    } catch (error) {
      console.error("Stripe webhook verification failed:", error.message);
      res.status(400).send("Invalid webhook");
    }
  },
);
app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  if (origin && req.get("origin") && req.get("origin") !== origin)
    return apiError(res, 403, "origin_invalid");
  next();
});
app.use("/api", (req, res, next) => {
  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
    !req.path.startsWith("/auth/login") &&
    !req.path.startsWith("/auth/register") &&
    !req.path.startsWith("/auth/password/forgot") &&
    !req.path.startsWith("/auth/password/reset")
  )
    return requireCsrf(req, res, next);
  next();
});
app.post("/api/auth/register", limiter(8), async (req, res, next) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return apiError(res, 400, "invalid_registration");
    const data = parsed.data;
    const hash = await bcrypt.hash(data.password, 12);
    const { rows } = await pool.query(
      "INSERT INTO users(email,password_hash,display_name,locale) VALUES($1,$2,$3,$4) ON CONFLICT(email) DO NOTHING RETURNING id,email,display_name,role,locale",
      [data.email.toLowerCase(), hash, data.displayName, data.locale],
    );
    if (!rows[0]) return apiError(res, 409, "email_unavailable");
    await startSession(rows[0].id, res, req.cookies?.atelier_session);
    res.status(201).json({ user: rows[0] });
  } catch (error) {
    next(error);
  }
});
app.post("/api/auth/login", limiter(10), async (req, res, next) => {
  try {
    const input = z
      .object({
        email: z.string().email(),
        password: z.string().min(1).max(128),
      })
      .safeParse(req.body);
    if (!input.success) return apiError(res, 400, "invalid_credentials");
    const { rows } = await pool.query(
      "SELECT id,email,password_hash,display_name,role,locale FROM users WHERE email=$1 AND disabled_at IS NULL",
      [input.data.email.toLowerCase()],
    );
    const user = rows[0];
    if (
      !user ||
      !(await bcrypt.compare(input.data.password, user.password_hash))
    )
      return apiError(res, 401, "invalid_credentials");
    await startSession(user.id, res, req.cookies?.atelier_session);
    delete user.password_hash;
    res.json({ user });
  } catch (error) {
    next(error);
  }
});
app.post("/api/auth/logout", async (req, res, next) => {
  try {
    await endSession(req, res);
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
app.get("/api/me", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT id,email,display_name,role,locale,created_at FROM users WHERE id=$1",
      [req.user.id],
    );
    const orders = await pool.query(
      "SELECT id,status,currency,total_cents,created_at FROM orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50",
      [req.user.id],
    );
    res.json({ user: rows[0], orders: orders.rows });
  } catch (error) {
    next(error);
  }
});
app.patch("/api/me", requireUser, async (req, res, next) => {
  try {
    const p = z
      .object({
        displayName: z.string().trim().min(1).max(80).optional(),
        locale: locale.optional(),
        password: z.string().min(12).max(128).optional(),
        currentPassword: z.string().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_profile");
    if (p.data.password) {
      const r = await pool.query(
        "SELECT password_hash FROM users WHERE id=$1",
        [req.user.id],
      );
      if (
        !p.data.currentPassword ||
        !(await bcrypt.compare(p.data.currentPassword, r.rows[0].password_hash))
      )
        return apiError(res, 403, "current_password_invalid");
      await pool.query(
        "UPDATE users SET password_hash=$2,updated_at=now() WHERE id=$1",
        [req.user.id, await bcrypt.hash(p.data.password, 12)],
      );
    }
    const { rows } = await pool.query(
      "UPDATE users SET display_name=COALESCE($2,display_name),locale=COALESCE($3,locale),updated_at=now() WHERE id=$1 RETURNING id,email,display_name,role,locale",
      [req.user.id, p.data.displayName, p.data.locale],
    );
    res.json({ user: rows[0] });
  } catch (error) {
    next(error);
  }
});
app.post("/api/auth/password/forgot", limiter(5), async (req, res, next) => {
  try {
    const p = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_email");
    const { rows } = await pool.query(
      "SELECT id,email FROM users WHERE email=$1 AND disabled_at IS NULL",
      [p.data.email.toLowerCase()],
    );
    if (rows[0]) {
      const token = crypto.randomBytes(32).toString("base64url"),
        hash = digest(token),
        expiry = new Date(Date.now() + 30 * 60 * 1000);
      await pool.query(
        "INSERT INTO password_reset_tokens(token_hash,user_id,expires_at) VALUES($1,$2,$3)",
        [hash, rows[0].id, expiry],
      );
      await sendMail({
        to: rows[0].email,
        subject: "Reset your Atelier Lumière password",
        text: `Use this link within 30 minutes to reset your password: ${origin}/reset-password.html?token=${encodeURIComponent(token)}`,
      });
    }
    res.json({ message: "If the account exists, a reset link has been sent." });
  } catch (error) {
    next(error);
  }
});
app.post("/api/auth/password/reset", limiter(8), async (req, res, next) => {
  try {
    const p = z
      .object({
        token: z.string().min(30).max(200),
        password: z.string().min(12).max(128),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_reset");
    const hash = digest(p.data.token);
    const result = await transaction(async (db) => {
      const { rows } = await db.query(
        "SELECT user_id FROM password_reset_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE",
        [hash],
      );
      if (!rows[0]) return false;
      await db.query(
        "UPDATE users SET password_hash=$2,updated_at=now() WHERE id=$1",
        [rows[0].user_id, await bcrypt.hash(p.data.password, 12)],
      );
      await db.query(
        "UPDATE password_reset_tokens SET used_at=now() WHERE token_hash=$1",
        [hash],
      );
      await db.query("DELETE FROM sessions WHERE user_id=$1", [
        rows[0].user_id,
      ]);
      return true;
    });
    res
      .status(result ? 200 : 400)
      .json({
        message: result
          ? "Password updated."
          : "Reset link is invalid or expired.",
      });
  } catch (error) {
    next(error);
  }
});
app.get("/api/artworks", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT a.*,COALESCE(json_agg(json_build_object('url',i.url,'alt',i.alt_text,'primary',i.is_primary,'position',i.position) ORDER BY i.position) FILTER(WHERE i.id IS NOT NULL),'[]') images FROM artworks a LEFT JOIN artwork_images i ON i.artwork_id=a.id WHERE a.status='available' AND a.published_at IS NOT NULL GROUP BY a.id ORDER BY a.created_at DESC",
    );
    res.json({ artworks: rows });
  } catch (error) {
    next(error);
  }
});
app.get("/api/artworks/:slug", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT a.*,COALESCE(json_agg(json_build_object('url',i.url,'alt',i.alt_text,'primary',i.is_primary,'position',i.position) ORDER BY i.position) FILTER(WHERE i.id IS NOT NULL),'[]') images FROM artworks a LEFT JOIN artwork_images i ON i.artwork_id=a.id WHERE a.slug=$1 AND a.status IN ('available','sold') AND a.published_at IS NOT NULL GROUP BY a.id",
      [req.params.slug],
    );
    if (!rows[0]) return apiError(res, 404, "artwork_not_found");
    res.json({ artwork: rows[0] });
  } catch (error) {
    next(error);
  }
});
app.get("/api/wishlist", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT a.slug,a.title,a.price_cents,a.currency,a.status,a.width_cm,a.height_cm FROM wishlist_items w JOIN artworks a ON a.id=w.artwork_id WHERE w.user_id=$1 AND a.published_at IS NOT NULL ORDER BY w.created_at DESC",
      [req.user.id],
    );
    res.json({ items: rows });
  } catch (error) {
    next(error);
  }
});
app.put("/api/wishlist/:slug", requireUser, async (req, res, next) => {
  try {
    const art = await pool.query(
      "SELECT id FROM artworks WHERE slug=$1 AND published_at IS NOT NULL AND status IN ('available','sold')",
      [req.params.slug],
    );
    if (!art.rows[0]) return apiError(res, 404, "artwork_not_found");
    if (req.body?.saved === false)
      await pool.query(
        "DELETE FROM wishlist_items WHERE user_id=$1 AND artwork_id=$2",
        [req.user.id, art.rows[0].id],
      );
    else
      await pool.query(
        "INSERT INTO wishlist_items(user_id,artwork_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        [req.user.id, art.rows[0].id],
      );
    res.json({ saved: req.body?.saved !== false });
  } catch (error) {
    next(error);
  }
});
const boardInput = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().max(1000).default(""),
  layout: z
    .enum(["editorial", "minimal", "pinterest", "wall", "freeform"])
    .default("editorial"),
  background: z.enum(["paper", "sand", "sage", "dark"]).default("paper"),
  isPublic: z.boolean().default(false),
});
app.get("/api/moodboards", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT b.*,COALESCE(json_agg(json_build_object('id',i.id,'type',i.item_type,'artworkId',i.artwork_id,'text',i.text_value,'color',i.color_hex,'position',i.position) ORDER BY i.position) FILTER(WHERE i.id IS NOT NULL),'[]') items FROM moodboards b LEFT JOIN moodboard_items i ON i.moodboard_id=b.id WHERE b.user_id=$1 GROUP BY b.id ORDER BY b.updated_at DESC",
      [req.user.id],
    );
    res.json({ boards: rows });
  } catch (error) {
    next(error);
  }
});
app.post("/api/moodboards", requireUser, async (req, res, next) => {
  try {
    const p = boardInput.safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_moodboard");
    const { rows } = await pool.query(
      "INSERT INTO moodboards(user_id,title,description,layout,background,is_public) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
      [
        req.user.id,
        p.data.title,
        p.data.description,
        p.data.layout,
        p.data.background,
        p.data.isPublic,
      ],
    );
    res.status(201).json({ board: rows[0] });
  } catch (error) {
    next(error);
  }
});
app.patch("/api/moodboards/:id", requireUser, async (req, res, next) => {
  try {
    const p = boardInput.partial().safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_moodboard");
    const { rows } = await pool.query(
      "UPDATE moodboards SET title=COALESCE($3,title),description=COALESCE($4,description),layout=COALESCE($5,layout),background=COALESCE($6,background),is_public=COALESCE($7,is_public),updated_at=now() WHERE id=$1 AND user_id=$2 RETURNING *",
      [
        req.params.id,
        req.user.id,
        p.data.title,
        p.data.description,
        p.data.layout,
        p.data.background,
        p.data.isPublic,
      ],
    );
    if (!rows[0]) return apiError(res, 404, "moodboard_not_found");
    res.json({ board: rows[0] });
  } catch (error) {
    next(error);
  }
});
app.post("/api/moodboards/:id/items", requireUser, async (req, res, next) => {
  try {
    const p = z
      .object({
        type: z.enum(["artwork", "note", "heading", "color"]),
        artworkSlug: z.string().optional(),
        text: z.string().max(1000).default(""),
        color: z
          .string()
          .regex(/^#[0-9A-Fa-f]{6}$/)
          .optional(),
        position: z.number().int().min(0).max(99),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_board_item");
    const item = await transaction(async (db) => {
      const board = await db.query(
        "SELECT id FROM moodboards WHERE id=$1 AND user_id=$2 FOR UPDATE",
        [req.params.id, req.user.id],
      );
      if (!board.rows[0]) return null;
      let artworkId = null;
      if (p.data.type === "artwork") {
        if (!p.data.artworkSlug)
          throw Object.assign(new Error("artwork_slug_required"), {
            status: 400,
          });
        const a = await db.query(
          "SELECT id FROM artworks WHERE slug=$1 AND status='available' AND published_at IS NOT NULL",
          [p.data.artworkSlug],
        );
        if (!a.rows[0])
          throw Object.assign(new Error("artwork_not_available"), {
            status: 400,
          });
        artworkId = a.rows[0].id;
      }
      await db.query(
        "UPDATE moodboard_items SET position=position+1000 WHERE moodboard_id=$1 AND position >= $2",
        [req.params.id, p.data.position],
      );
      await db.query(
        "UPDATE moodboard_items SET position=position-999 WHERE moodboard_id=$1 AND position >= $2",
        [req.params.id, p.data.position + 1000],
      );
      const { rows } = await db.query(
        "INSERT INTO moodboard_items(moodboard_id,artwork_id,item_type,text_value,color_hex,position) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
        [
          req.params.id,
          artworkId,
          p.data.type,
          p.data.text,
          p.data.color || null,
          p.data.position,
        ],
      );
      await db.query("UPDATE moodboards SET updated_at=now() WHERE id=$1", [
        req.params.id,
      ]);
      return rows[0];
    });
    if (!item) return apiError(res, 404, "moodboard_not_found");
    res.status(201).json({ item });
  } catch (error) {
    if (error.status) return apiError(res, error.status, error.message);
    next(error);
  }
});
app.delete("/api/moodboards/:id", requireUser, async (req, res, next) => {
  try {
    const r = await pool.query(
      "DELETE FROM moodboards WHERE id=$1 AND user_id=$2",
      [req.params.id, req.user.id],
    );
    if (!r.rowCount) return apiError(res, 404, "moodboard_not_found");
    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
app.get("/api/notifications", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT id,kind,title,body,read_at,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100",
      [req.user.id],
    );
    res.json({ notifications: rows });
  } catch (error) {
    next(error);
  }
});
app.patch(
  "/api/notifications/:id/read",
  requireUser,
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        "UPDATE notifications SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2 RETURNING id,read_at",
        [req.params.id, req.user.id],
      );
      if (!rows[0]) return apiError(res, 404, "notification_not_found");
      res.json(rows[0]);
    } catch (error) {
      next(error);
    }
  },
);
app.get("/api/membership", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT level,status,started_at,ends_at FROM memberships WHERE user_id=$1 AND status='active' AND (ends_at IS NULL OR ends_at>now()) ORDER BY started_at DESC LIMIT 1",
      [req.user.id],
    );
    res.json({ membership: rows[0] || null });
  } catch (error) {
    next(error);
  }
});
app.get("/api/collections", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT slug,status,release_at FROM collections WHERE visibility='public' AND status IN ('coming_soon','preview_available','public_release','archived') ORDER BY release_at NULLS LAST",
    );
    res.json({ collections: rows });
  } catch (error) {
    next(error);
  }
});
app.post(
  "/api/collections/:slug/access",
  requireUser,
  limiter(12),
  async (req, res, next) => {
    try {
      const p = z
        .object({ code: z.string().max(128).optional() })
        .safeParse(req.body);
      if (!p.success) return apiError(res, 400, "invalid_access");
      const { rows } = await pool.query(
        "SELECT id,visibility,status,release_at FROM collections WHERE slug=$1 AND status<>'draft'",
        [req.params.slug],
      );
      const collection = rows[0];
      if (!collection) return apiError(res, 404, "collection_not_found");
      let authorized =
        collection.visibility === "public" &&
        collection.status === "public_release";
      if (collection.visibility === "members") {
        const m = await pool.query(
          "SELECT 1 FROM memberships WHERE user_id=$1 AND status='active' AND (ends_at IS NULL OR ends_at>now())",
          [req.user.id],
        );
        authorized = m.rowCount > 0;
      }
      if (!authorized && p.data.code) {
        authorized = await transaction(async (db) => {
          const { rows } = await db.query(
            "SELECT id FROM collection_access_codes WHERE collection_id=$1 AND code_hash=$2 AND (expires_at IS NULL OR expires_at>now()) AND (max_uses IS NULL OR uses<max_uses) FOR UPDATE",
            [collection.id, digest(p.data.code)],
          );
          if (!rows[0]) return false;
          await db.query(
            "UPDATE collection_access_codes SET uses=uses+1 WHERE id=$1",
            [rows[0].id],
          );
          return true;
        });
      }
      if (!authorized) return apiError(res, 403, "collection_access_denied");
      const data = await pool.query(
        "SELECT a.slug,a.title,a.description,a.price_cents,a.currency,a.width_cm,a.height_cm,a.technique,a.materials,COALESCE(json_agg(json_build_object('url',i.url,'alt',i.alt_text,'primary',i.is_primary) ORDER BY i.position) FILTER(WHERE i.id IS NOT NULL),'[]') images FROM artworks a LEFT JOIN artwork_images i ON i.artwork_id=a.id WHERE a.collection_id=$1 AND a.status='available' GROUP BY a.id",
        [collection.id],
      );
      res.json({
        authorized: true,
        collection: {
          status: collection.status,
          releaseAt: collection.release_at,
        },
        artworks: data.rows,
      });
    } catch (error) {
      next(error);
    }
  },
);
app.get("/api/announcements", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT id,title,body,published_at FROM announcements WHERE published_at IS NOT NULL AND (visibility='public' OR ($1::uuid IS NOT NULL AND EXISTS(SELECT 1 FROM memberships m WHERE m.user_id=$1 AND m.status='active' AND (m.ends_at IS NULL OR m.ends_at>now())))) ORDER BY published_at DESC LIMIT 50",
      [req.user?.id || null],
    );
    res.json({ announcements: rows });
  } catch (error) {
    next(error);
  }
});
app.get("/api/content/:key", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT value FROM content_blocks WHERE key=$1",
      [req.params.key],
    );
    if (!rows[0]) return apiError(res, 404, "content_not_found");
    res.json({ value: rows[0].value });
  } catch (error) {
    next(error);
  }
});
app.post("/api/inquiries", limiter(5), async (req, res, next) => {
  try {
    const p = z
      .object({
        name: z.string().trim().min(1).max(100),
        email: z.string().email().max(254),
        subject: z.string().max(160).default(""),
        message: z.string().trim().min(5).max(5000),
        locale: locale.default("en"),
        website: z.string().max(0).optional(),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_inquiry");
    await pool.query(
      "INSERT INTO contact_inquiries(user_id,name,email,subject,message,locale) VALUES($1,$2,$3,$4,$5,$6)",
      [
        req.user?.id || null,
        p.data.name,
        p.data.email,
        p.data.subject,
        p.data.message,
        p.data.locale,
      ],
    );
    res.status(201).json({ received: true });
  } catch (error) {
    next(error);
  }
});
async function cancelPendingOrder(sessionId) {
  await transaction(async (db) => {
    const { rows } = await db.query(
      "UPDATE orders SET status='cancelled',updated_at=now() WHERE stripe_session_id=$1 AND status='pending_payment' RETURNING id",
      [sessionId],
    );
    if (!rows[0]) return;
    const items = await db.query(
      "SELECT artwork_id,quantity FROM order_items WHERE order_id=$1 AND artwork_id IS NOT NULL",
      [rows[0].id],
    );
    for (const item of items.rows)
      await db.query(
        "UPDATE artworks SET inventory_count=inventory_count+$2,status=CASE WHEN status='reserved' THEN 'available' ELSE status END,updated_at=now() WHERE id=$1",
        [item.artwork_id, item.quantity],
      );
  });
}
async function cancelOrderById(orderId) {
  await transaction(async (db) => {
    const { rows } = await db.query(
      "UPDATE orders SET status='cancelled',updated_at=now() WHERE id=$1 AND status='pending_payment' RETURNING id",
      [orderId],
    );
    if (!rows[0]) return;
    const items = await db.query(
      "SELECT artwork_id,quantity FROM order_items WHERE order_id=$1 AND artwork_id IS NOT NULL",
      [orderId],
    );
    for (const item of items.rows)
      await db.query(
        "UPDATE artworks SET inventory_count=inventory_count+$2,status=CASE WHEN status='reserved' THEN 'available' ELSE status END,updated_at=now() WHERE id=$1",
        [item.artwork_id, item.quantity],
      );
  });
}
app.post("/api/checkout/session", limiter(10), async (req, res, next) => {
  let reservedOrderId = null;
  try {
    const p = z
      .object({
        email: z.string().email().max(254),
        items: z
          .array(
            z.object({
              slug: z.string().min(1).max(120),
              quantity: z.number().int().min(1).max(1),
            }),
          )
          .min(1)
          .max(20)
          .refine(
            (items) => new Set(items.map((x) => x.slug)).size === items.length,
          ),
        locale: locale.default("en"),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_checkout");
    const allowed = (process.env.ALLOWED_SHIPPING_COUNTRIES || "CA")
      .split(",")
      .map((x) => x.trim().toUpperCase());
    const created = await transaction(async (db) => {
      const records = [];
      for (const item of [...p.data.items].sort((a, b) =>
        a.slug.localeCompare(b.slug),
      )) {
        const { rows } = await db.query(
          "SELECT id,slug,title,price_cents,currency,inventory_count,status FROM artworks WHERE slug=$1 AND published_at IS NOT NULL FOR UPDATE",
          [item.slug],
        );
        const art = rows[0];
        if (
          !art ||
          art.status !== "available" ||
          art.inventory_count < item.quantity
        )
          throw Object.assign(new Error("artwork_unavailable"), {
            status: 409,
          });
        records.push({ ...art, quantity: item.quantity });
      }
      const currency = records[0].currency.toLowerCase();
      if (records.some((a) => a.currency.toLowerCase() !== currency))
        throw Object.assign(new Error("currency_mismatch"), { status: 400 });
      const subtotal = records.reduce(
          (sum, a) => sum + a.price_cents * a.quantity,
          0,
        ),
        shipping = Number(process.env.SHIPPING_FLAT_CENTS || 0);
      if (!Number.isSafeInteger(shipping) || shipping < 0)
        throw new Error("Invalid SHIPPING_FLAT_CENTS");
      const userId = req.user?.id || null;
      const { rows } = await db.query(
        "INSERT INTO orders(user_id,email,status,currency,subtotal_cents,shipping_cents,total_cents,shipping_address) VALUES($1,$2,'pending_payment',$3,$4,$5,$6,$7) RETURNING id",
        [
          userId,
          p.data.email.toLowerCase(),
          currency.toUpperCase(),
          subtotal,
          shipping,
          subtotal + shipping,
          {},
        ],
      );
      for (const art of records) {
        await db.query(
          "INSERT INTO order_items(order_id,artwork_id,artwork_title,unit_price_cents,quantity) VALUES($1,$2,$3,$4,$5)",
          [rows[0].id, art.id, art.title, art.price_cents, art.quantity],
        );
        await db.query(
          "UPDATE artworks SET inventory_count=inventory_count-1,status=CASE WHEN inventory_count-1<=0 THEN 'reserved' ELSE status END,updated_at=now() WHERE id=$1",
          [art.id],
        );
      }
      return { id: rows[0].id, records, subtotal, shipping, currency };
    });
    reservedOrderId = created.id;
    const svc = stripe();
    const session = await svc.checkout.sessions.create({
      mode: "payment",
      customer_email: p.data.email.toLowerCase(),
      client_reference_id: created.id,
      metadata: { order_id: created.id },
      line_items: created.records.map((a) => ({
        quantity: a.quantity,
        price_data: {
          currency: created.currency,
          unit_amount: a.price_cents,
          product_data: {
            name: tr(a.title, p.data.locale),
            ...(process.env.STRIPE_TAX_CODE
              ? { tax_code: process.env.STRIPE_TAX_CODE }
              : {}),
          },
        },
      })),
      shipping_address_collection: { allowed_countries: allowed },
      shipping_options:
        created.shipping > 0
          ? [
              {
                shipping_rate_data: {
                  type: "fixed_amount",
                  fixed_amount: {
                    amount: created.shipping,
                    currency: created.currency,
                  },
                  display_name: "Shipping",
                },
              },
            ]
          : undefined,
      automatic_tax: { enabled: process.env.TAX_AUTOMATIC !== "false" },
      success_url: `${origin}/checkout-return.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/checkout-cancelled.html`,
      expires_at: Math.floor(Date.now() / 1000) + 1800,
    });
    await pool.query("UPDATE orders SET stripe_session_id=$2 WHERE id=$1", [
      created.id,
      session.id,
    ]);
    res.status(201).json({ checkoutUrl: session.url, orderId: created.id });
  } catch (error) {
    if (reservedOrderId)
      await cancelOrderById(reservedOrderId).catch((cleanup) =>
        console.error("Order reservation cleanup failed:", cleanup.message),
      );
    if (error.status) return apiError(res, error.status, error.message);
    next(error);
  }
});
app.get("/api/orders", requireUser, async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT o.id,o.status,o.currency,o.subtotal_cents,o.tax_cents,o.shipping_cents,o.total_cents,o.created_at,COALESCE(json_agg(json_build_object('title',i.artwork_title,'unitPriceCents',i.unit_price_cents,'quantity',i.quantity)) FILTER(WHERE i.id IS NOT NULL),'[]') items FROM orders o LEFT JOIN order_items i ON i.order_id=o.id WHERE o.user_id=$1 GROUP BY o.id ORDER BY o.created_at DESC",
      [req.user.id],
    );
    res.json({ orders: rows });
  } catch (error) {
    next(error);
  }
});
app.get(
  "/api/orders/checkout-session/:sessionId",
  requireUser,
  async (req, res, next) => {
    try {
      const { rows } = await pool.query(
        "SELECT o.id,o.status,o.total_cents,o.currency FROM orders o WHERE o.stripe_session_id=$1 AND o.user_id=$2",
        [req.params.sessionId, req.user.id],
      );
      if (!rows[0]) return apiError(res, 404, "order_not_found");
      res.json({ order: rows[0] });
    } catch (error) {
      next(error);
    }
  },
);
app.post(
  "/api/analytics/events",
  limiter(60, 60 * 1000),
  async (req, res, next) => {
    try {
      const p = z
        .object({
          event: z.enum([
            "artwork_view",
            "wishlist_add",
            "moodboard_create",
            "collection_view",
          ]),
          artworkSlug: z.string().optional(),
          collectionSlug: z.string().optional(),
          metadata: z
            .record(
              z.string(),
              z.union([z.string().max(100), z.number(), z.boolean()]),
            )
            .optional(),
        })
        .safeParse(req.body);
      if (!p.success) return apiError(res, 400, "invalid_event");
      let artworkId = null;
      if (p.data.artworkSlug) {
        const a = await pool.query(
          "SELECT id FROM artworks WHERE slug=$1 AND published_at IS NOT NULL AND status IN ('available','sold')",
          [p.data.artworkSlug],
        );
        artworkId = a.rows[0]?.id || null;
      }
      let collectionId = null;
      if (p.data.collectionSlug) {
        const c = await pool.query(
          "SELECT id FROM collections WHERE slug=$1 AND visibility='public'",
          [p.data.collectionSlug],
        );
        collectionId = c.rows[0]?.id || null;
      }
      await pool.query(
        "INSERT INTO analytics_events(user_id,event_name,artwork_id,collection_id,metadata) VALUES($1,$2,$3,$4,$5)",
        [
          req.user?.id || null,
          p.data.event,
          artworkId,
          collectionId,
          p.data.metadata || {},
        ],
      );
      res.status(202).json({ received: true });
    } catch (error) {
      next(error);
    }
  },
);
const admin = express.Router();
admin.use(requireUser, requireAdmin);
admin.get("/artworks", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM artworks ORDER BY updated_at DESC",
    );
    res.json({ artworks: rows });
  } catch (e) {
    next(e);
  }
});
admin.post("/artworks", async (req, res, next) => {
  try {
    const p = artworkSchema.safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_artwork");
    const d = p.data;
    const { rows } = await pool.query(
      "INSERT INTO artworks(slug,title,description,price_cents,currency,width_cm,height_cm,depth_cm,technique,materials,style,colors,status,inventory_count,collection_id,published_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *",
      [
        d.slug,
        d.title,
        d.description,
        d.priceCents,
        d.currency,
        d.widthCm,
        d.heightCm,
        d.depthCm,
        d.technique,
        d.materials,
        d.style,
        d.colors,
        d.status,
        d.inventoryCount,
        d.collectionId || null,
        d.status === "draft" ? null : new Date(),
      ],
    );
    res.status(201).json({ artwork: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.patch("/artworks/:id", async (req, res, next) => {
  try {
    const p = artworkSchema.partial().safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_artwork");
    const d = p.data,
      map = {
        slug: "slug",
        title: "title",
        description: "description",
        priceCents: "price_cents",
        currency: "currency",
        widthCm: "width_cm",
        heightCm: "height_cm",
        depthCm: "depth_cm",
        technique: "technique",
        materials: "materials",
        style: "style",
        colors: "colors",
        status: "status",
        inventoryCount: "inventory_count",
        collectionId: "collection_id",
      };
    const keys = Object.keys(d);
    if (!keys.length) return apiError(res, 400, "empty_update");
    const sets = keys.map((k, i) => `${map[k]}=$${i + 2}`);
    const values = keys.map((k) => d[k]);
    if (d.status && d.status !== "draft")
      sets.push("published_at=COALESCE(published_at,now())");
    const { rows } = await pool.query(
      `UPDATE artworks SET ${sets.join(",")},updated_at=now() WHERE id=$1 RETURNING *`,
      [req.params.id, ...values],
    );
    if (!rows[0]) return apiError(res, 404, "artwork_not_found");
    res.json({ artwork: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.delete("/artworks/:id", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "UPDATE artworks SET status='archived',updated_at=now() WHERE id=$1 RETURNING id",
      [req.params.id],
    );
    if (!rows[0]) return apiError(res, 404, "artwork_not_found");
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});
admin.post(
  "/artworks/:id/images",
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) =>
      cb(
        null,
        ["image/jpeg", "image/png", "image/webp", "image/avif"].includes(
          file.mimetype,
        ),
      ),
  }).single("image"),
  async (req, res, next) => {
    try {
      if (!req.file) return apiError(res, 400, "image_required");
      const signatures = {
        "image/jpeg":
          req.file.buffer[0] === 0xff &&
          req.file.buffer[1] === 0xd8 &&
          req.file.buffer[2] === 0xff,
        "image/png": req.file.buffer
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
        "image/webp":
          req.file.buffer.toString("ascii", 0, 4) === "RIFF" &&
          req.file.buffer.toString("ascii", 8, 12) === "WEBP",
        "image/avif":
          req.file.buffer.toString("ascii", 4, 8) === "ftyp" &&
          ["avif", "avis"].includes(req.file.buffer.toString("ascii", 8, 12)),
      };
      if (!signatures[req.file.mimetype])
        return apiError(res, 400, "image_format_invalid");
      const art = await pool.query("SELECT id FROM artworks WHERE id=$1", [
        req.params.id,
      ]);
      if (!art.rows[0]) return apiError(res, 404, "artwork_not_found");
      const config = [
        "S3_BUCKET",
        "S3_ACCESS_KEY_ID",
        "S3_SECRET_ACCESS_KEY",
        "S3_PUBLIC_BASE_URL",
      ];
      if (config.some((k) => !process.env[k]))
        return apiError(res, 503, "image_storage_not_configured");
      const key = `artworks/${req.params.id}/${crypto.randomUUID()}.${{ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/avif": "avif" }[req.file.mimetype]}`;
      const client = new S3Client({
        endpoint: process.env.S3_ENDPOINT || undefined,
        region: process.env.S3_REGION || "ca-central-1",
        credentials: {
          accessKeyId: process.env.S3_ACCESS_KEY_ID,
          secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
        },
      });
      await client.send(
        new PutObjectCommand({
          Bucket: process.env.S3_BUCKET,
          Key: key,
          Body: req.file.buffer,
          ContentType: req.file.mimetype,
          CacheControl: "public,max-age=31536000,immutable",
        }),
      );
      const url = `${process.env.S3_PUBLIC_BASE_URL.replace(/\/$/, "")}/${key}`;
      const { rows } = await pool.query(
        "INSERT INTO artwork_images(artwork_id,url,alt_text,position,is_primary) VALUES($1,$2,$3,COALESCE((SELECT max(position)+1 FROM artwork_images WHERE artwork_id=$1),0),NOT EXISTS(SELECT 1 FROM artwork_images WHERE artwork_id=$1)) RETURNING *",
        [req.params.id, url, req.body.altText || {}],
      );
      res.status(201).json({ image: rows[0] });
    } catch (e) {
      next(e);
    }
  },
);
admin.get("/collections", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM collections ORDER BY created_at DESC",
    );
    res.json({ collections: rows });
  } catch (e) {
    next(e);
  }
});
admin.patch("/collections/:id", async (req, res, next) => {
  try {
    const p = z
      .object({
        title: z.record(z.string(), z.string()).optional(),
        description: z.record(z.string(), z.string()).optional(),
        visibility: z.enum(["public", "members", "invitation"]).optional(),
        status: z
          .enum([
            "coming_soon",
            "preview_available",
            "early_access",
            "public_release",
            "archived",
            "draft",
          ])
          .optional(),
        releaseAt: z.string().datetime().nullable().optional(),
      })
      .safeParse(req.body);
    if (!p.success || !Object.keys(p.data || {}).length)
      return apiError(res, 400, "invalid_collection");
    const { rows } = await pool.query(
      "UPDATE collections SET title=COALESCE($2,title),description=COALESCE($3,description),visibility=COALESCE($4,visibility),status=COALESCE($5,status),release_at=CASE WHEN $6::boolean THEN $7 ELSE release_at END,updated_at=now() WHERE id=$1 RETURNING *",
      [
        req.params.id,
        p.data.title,
        p.data.description,
        p.data.visibility,
        p.data.status,
        Object.hasOwn(p.data, "releaseAt"),
        p.data.releaseAt || null,
      ],
    );
    if (!rows[0]) return apiError(res, 404, "collection_not_found");
    res.json({ collection: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.get("/orders", async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1),
      { rows } = await pool.query(
        "SELECT o.id,o.user_id,o.email,o.status,o.currency,o.subtotal_cents,o.tax_cents,o.shipping_cents,o.total_cents,o.shipping_address,o.fulfillment_reference,o.created_at,COALESCE(json_agg(json_build_object('title',i.artwork_title,'quantity',i.quantity,'unitPriceCents',i.unit_price_cents)) FILTER(WHERE i.id IS NOT NULL),'[]') items FROM orders o LEFT JOIN order_items i ON i.order_id=o.id GROUP BY o.id ORDER BY created_at DESC LIMIT 50 OFFSET $1",
        [(page - 1) * 50],
      );
    res.json({ orders: rows });
  } catch (e) {
    next(e);
  }
});
admin.patch("/orders/:id", async (req, res, next) => {
  try {
    const p = z
      .object({
        status: z.enum(["processing", "shipped", "completed"]).optional(),
        fulfillmentReference: z.string().max(160).optional(),
      })
      .safeParse(req.body);
    if (!p.success || !Object.keys(p.data || {}).length)
      return apiError(res, 400, "invalid_order_update");
    const { rows } = await pool.query(
      "UPDATE orders SET status=COALESCE($2,status),fulfillment_reference=COALESCE($3,fulfillment_reference),updated_at=now() WHERE id=$1 AND status<>'pending_payment' RETURNING *",
      [req.params.id, p.data.status, p.data.fulfillmentReference],
    );
    if (!rows[0]) return apiError(res, 404, "order_not_found");
    res.json({ order: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.get("/customers", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT u.id,u.email,u.display_name,u.role,u.disabled_at,u.created_at,count(DISTINCT o.id)::int order_count,COALESCE(sum(o.total_cents) FILTER(WHERE o.status IN ('paid','processing','shipped','completed')),0)::int spend_cents FROM users u LEFT JOIN orders o ON o.user_id=u.id WHERE u.role='customer' GROUP BY u.id ORDER BY u.created_at DESC LIMIT 200",
    );
    res.json({ customers: rows });
  } catch (e) {
    next(e);
  }
});
admin.patch("/customers/:id/access", async (req, res, next) => {
  try {
    const p = z.object({ disabled: z.boolean() }).safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_access");
    const { rows } = await pool.query(
      "UPDATE users SET disabled_at=CASE WHEN $2 THEN now() ELSE NULL END,updated_at=now() WHERE id=$1 AND role='customer' RETURNING id,email,disabled_at",
      [req.params.id, p.data.disabled],
    );
    if (!rows[0]) return apiError(res, 404, "customer_not_found");
    if (p.data.disabled)
      await pool.query("DELETE FROM sessions WHERE user_id=$1", [
        req.params.id,
      ]);
    res.json({ customer: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.get("/inquiries", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM contact_inquiries ORDER BY created_at DESC LIMIT 500",
    );
    res.json({ inquiries: rows });
  } catch (e) {
    next(e);
  }
});
admin.patch("/inquiries/:id", async (req, res, next) => {
  try {
    const p = z
      .object({ status: z.enum(["new", "reviewing", "replied", "closed"]) })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_status");
    const { rows } = await pool.query(
      "UPDATE contact_inquiries SET status=$2 WHERE id=$1 RETURNING *",
      [req.params.id, p.data.status],
    );
    if (!rows[0]) return apiError(res, 404, "inquiry_not_found");
    res.json({ inquiry: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.put("/content/:key", async (req, res, next) => {
  try {
    const p = z.record(z.string(), z.unknown()).safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_content");
    const { rows } = await pool.query(
      "INSERT INTO content_blocks(key,value,updated_by) VALUES($1,$2,$3) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=now() RETURNING *",
      [req.params.key, p.data, req.user.id],
    );
    res.json({ content: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.post("/collections", async (req, res, next) => {
  try {
    const p = z
      .object({
        slug: z.string().regex(/^[a-z0-9-]{2,100}$/),
        title: z.record(z.string(), z.string()),
        description: z.record(z.string(), z.string()).default({}),
        visibility: z.enum(["public", "members", "invitation"]),
        status: z.enum([
          "coming_soon",
          "preview_available",
          "early_access",
          "public_release",
          "archived",
          "draft",
        ]),
        releaseAt: z.string().datetime().nullable().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_collection");
    const { rows } = await pool.query(
      "INSERT INTO collections(slug,title,description,visibility,status,release_at) VALUES($1,$2,$3,$4,$5,$6) RETURNING *",
      [
        p.data.slug,
        p.data.title,
        p.data.description,
        p.data.visibility,
        p.data.status,
        p.data.releaseAt || null,
      ],
    );
    res.status(201).json({ collection: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.post("/orders/:id/refund", async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT stripe_payment_intent,status FROM orders WHERE id=$1",
      [req.params.id],
    );
    if (!rows[0] || !rows[0].stripe_payment_intent)
      return apiError(res, 404, "paid_order_not_found");
    if (
      !["paid", "processing", "shipped", "completed"].includes(rows[0].status)
    )
      return apiError(res, 409, "order_not_refundable");
    const refund = await stripe().refunds.create({
      payment_intent: rows[0].stripe_payment_intent,
      reason: "requested_by_customer",
      metadata: { order_id: req.params.id },
    });
    res
      .status(202)
      .json({
        refundId: refund.id,
        status: refund.status,
        message:
          "Refund requested from Stripe; order status updates from the verified webhook.",
      });
  } catch (e) {
    next(e);
  }
});
admin.put("/customers/:id/membership", async (req, res, next) => {
  try {
    const p = z
      .object({
        level: z.enum(["enthusiast", "collector", "vip"]),
        status: z.enum(["pending", "active", "paused", "cancelled", "expired"]),
        endsAt: z.string().datetime().nullable().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_membership");
    const user = await pool.query(
      "SELECT id FROM users WHERE id=$1 AND role='customer' AND disabled_at IS NULL",
      [req.params.id],
    );
    if (!user.rows[0]) return apiError(res, 404, "customer_not_found");
    const membership = await transaction(async (db) => {
      await db.query(
        "UPDATE memberships SET status='cancelled' WHERE user_id=$1 AND status IN ('pending','active','paused')",
        [req.params.id],
      );
      const { rows } = await db.query(
        "INSERT INTO memberships(user_id,level,status,started_at,ends_at) VALUES($1,$2,$3,CASE WHEN $3='active' THEN now() ELSE NULL END,$4) RETURNING *",
        [req.params.id, p.data.level, p.data.status, p.data.endsAt || null],
      );
      return rows[0];
    });
    res.status(201).json({ membership });
  } catch (e) {
    next(e);
  }
});
admin.post("/collections/:id/access-codes", async (req, res, next) => {
  try {
    const p = z
      .object({
        code: z.string().min(16).max(128),
        expiresAt: z.string().datetime().nullable().optional(),
        maxUses: z.number().int().min(1).max(100000).nullable().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_access_code");
    const collection = await pool.query(
      "SELECT id FROM collections WHERE id=$1",
      [req.params.id],
    );
    if (!collection.rows[0]) return apiError(res, 404, "collection_not_found");
    const { rows } = await pool.query(
      "INSERT INTO collection_access_codes(collection_id,code_hash,expires_at,max_uses) VALUES($1,$2,$3,$4) RETURNING id,expires_at,max_uses",
      [
        req.params.id,
        digest(p.data.code),
        p.data.expiresAt || null,
        p.data.maxUses || null,
      ],
    );
    res
      .status(201)
      .json({
        accessCode: rows[0],
        message: "Raw invitation code is not returned or stored.",
      });
  } catch (e) {
    next(e);
  }
});
admin.post("/announcements", async (req, res, next) => {
  try {
    const p = z
      .object({
        title: z.record(z.string(), z.string().min(1)),
        body: z.record(z.string(), z.string()).default({}),
        visibility: z.enum(["public", "members"]).default("public"),
        publish: z.boolean().default(false),
      })
      .safeParse(req.body);
    if (!p.success) return apiError(res, 400, "invalid_announcement");
    const { rows } = await pool.query(
      "INSERT INTO announcements(title,body,visibility,published_at) VALUES($1,$2,$3,CASE WHEN $4 THEN now() ELSE NULL END) RETURNING *",
      [p.data.title, p.data.body, p.data.visibility, p.data.publish],
    );
    res.status(201).json({ announcement: rows[0] });
  } catch (e) {
    next(e);
  }
});
admin.get("/announcements", async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      "SELECT * FROM announcements ORDER BY created_at DESC",
    );
    res.json({ announcements: rows });
  } catch (e) {
    next(e);
  }
});
admin.get("/analytics/overview", async (_req, res, next) => {
  try {
    const [sales, orders, popular, wishlist, collections, activity] =
      await Promise.all([
        pool.query(
          "SELECT COALESCE(sum(total_cents),0)::bigint revenue_cents,count(*)::int paid_orders FROM orders WHERE status IN ('paid','processing','shipped','completed') AND created_at>=date_trunc('month',now())",
        ),
        pool.query(
          "SELECT status,count(*)::int count FROM orders GROUP BY status",
        ),
        pool.query(
          "SELECT a.slug,a.title,count(*)::int units FROM order_items i JOIN artworks a ON a.id=i.artwork_id JOIN orders o ON o.id=i.order_id WHERE o.status IN ('paid','processing','shipped','completed') GROUP BY a.id ORDER BY units DESC LIMIT 10",
        ),
        pool.query(
          "SELECT a.slug,a.title,count(*)::int saves FROM wishlist_items w JOIN artworks a ON a.id=w.artwork_id GROUP BY a.id ORDER BY saves DESC LIMIT 10",
        ),
        pool.query(
          "SELECT c.slug,c.status,count(e.id)::int views FROM collections c LEFT JOIN analytics_events e ON e.collection_id=c.id AND e.event_name='collection_view' AND e.created_at>=date_trunc('month',now()) GROUP BY c.id ORDER BY views DESC LIMIT 10",
        ),
        pool.query(
          "SELECT event_name,count(*)::int count FROM analytics_events WHERE created_at>=date_trunc('month',now()) GROUP BY event_name ORDER BY count DESC",
        ),
      ]);
    res.json({
      sales: sales.rows[0],
      orders: orders.rows,
      popularArtworks: popular.rows,
      wishlist: wishlist.rows,
      collections: collections.rows,
      activity: activity.rows,
    });
  } catch (e) {
    next(e);
  }
});
app.use("/api/admin", admin);
const artworkSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,100}$/),
  title: z.record(z.string(), z.string().min(1)),
  description: z.record(z.string(), z.string()).default({}),
  priceCents: z.number().int().min(0).max(100_000_000),
  currency: z.string().length(3).default("CAD"),
  widthCm: z.number().positive().max(10000).nullable().optional(),
  heightCm: z.number().positive().max(10000).nullable().optional(),
  depthCm: z.number().positive().max(10000).nullable().optional(),
  technique: z.record(z.string(), z.string()).default({}),
  materials: z.record(z.string(), z.string()).default({}),
  style: z.string().max(80).nullable().optional(),
  colors: z.array(z.string().max(40)).max(20).default([]),
  status: z
    .enum(["draft", "available", "reserved", "sold", "archived"])
    .default("draft"),
  inventoryCount: z.number().int().min(0).max(100000).default(1),
  collectionId: z.string().uuid().nullable().optional(),
});
app.use((err, req, res, _next) => {
  if (err instanceof multer.MulterError)
    return apiError(res, 400, "upload_invalid");
  if (err?.status) return apiError(res, err.status, err.message);
  console.error("Unhandled API error:", err.message);
  res.status(500).json({ error: "internal_error" });
});
app.use((req, res) => apiError(res, 404, "route_not_found"));
export { app };
