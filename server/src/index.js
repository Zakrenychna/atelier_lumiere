import "dotenv/config";
import { releaseAlerts, deliverMail } from "./store.js";
import { site } from "./site.js";
const port = Number(process.env.PORT || 8787);
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}
try {
  const { pool } = await import("./db.js");
  await pool.query("SELECT 1");
  async function dispatch() {
    try {
      await releaseAlerts();
      await deliverMail();
    } catch (e) {
      console.error("Studio worker:", e.message);
    }
    setTimeout(dispatch, 15000).unref();
  }
  dispatch();
  site.listen(port, () => console.log(`Atelier API listening on ${port}`));
} catch (error) {
  console.error("Could not start API:", error.message);
  process.exit(1);
}
