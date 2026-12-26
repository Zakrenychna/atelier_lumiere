import "dotenv/config";
import { app } from "./app.js";
const port = Number(process.env.PORT || 8787);
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
try {
  const { pool } = await import("./db.js");
  await pool.query("SELECT 1");
  app.listen(port, () => console.log(`Atelier API listening on ${port}`));
} catch (error) {
  console.error("Could not start API:", error.message);
  process.exit(1);
}
