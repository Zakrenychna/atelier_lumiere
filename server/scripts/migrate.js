import "dotenv/config";
import { readFile } from "node:fs/promises";
import { pool } from "../src/db.js";
try {
  const client = await pool.connect();
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const check = await client.query(
      "SELECT 1 FROM schema_migrations WHERE version=$1",
      ["001_initial"],
    );
    if (!check.rowCount) {
      const sql = await readFile(
        new URL("../migrations/001_initial.sql", import.meta.url),
        "utf8",
      );
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations(version) VALUES($1)",
          ["001_initial"],
        );
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
    console.log("Database schema migration checked.");
  } finally {
    client.release();
  }
} catch (error) {
  console.error("Migration failed:", error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
