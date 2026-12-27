import "dotenv/config";
import { readFile, readdir } from "node:fs/promises";
import { pool, transaction } from "../src/db.js";
const dir = new URL("../migrations/", import.meta.url);
try {
  for (const name of (await readdir(dir))
    .filter((n) => /^\d+_.+\.sql$/.test(n))
    .sort()) {
    const version = name.slice(0, -4);
    await transaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(74562213)");
      await db.query(
        "CREATE TABLE IF NOT EXISTS schema_migrations(version text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())",
      );
      if (
        (
          await db.query("SELECT 1 FROM schema_migrations WHERE version=$1", [
            version,
          ])
        ).rowCount
      )
        return;
      await db.query(await readFile(new URL(name, dir), "utf8"));
      await db.query("INSERT INTO schema_migrations(version) VALUES($1)", [
        version,
      ]);
      console.log("Applied", version);
    });
  }
} catch (e) {
  console.error("Migration failed:", e.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
