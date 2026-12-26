import "dotenv/config";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../src/db.js";
const input = z
  .object({
    email: z
      .string()
      .email()
      .transform((x) => x.toLowerCase()),
    password: z.string().min(12).max(128),
    name: z.string().min(1).max(80),
  })
  .safeParse({
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
    name: process.env.ADMIN_NAME || "Atelier administrator",
  });
try {
  if (!input.success)
    throw new Error(
      "Set ADMIN_EMAIL, ADMIN_PASSWORD (12+ chars) and optionally ADMIN_NAME in the environment.",
    );
  const passwordHash = await bcrypt.hash(input.data.password, 12);
  await pool.query(
    "INSERT INTO users(email,password_hash,display_name,role,email_verified_at) VALUES($1,$2,$3,'admin',now()) ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash,display_name=excluded.display_name,role='admin',disabled_at=NULL",
    [input.data.email, passwordHash, input.data.name],
  );
  console.log(
    "Administrator created or updated. Remove ADMIN_PASSWORD from the environment now.",
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
