import { z } from "zod";
import multer from "multer";
import sharp from "sharp";
import { pool, transaction } from "./db.js";
import { requireUser } from "./security.js";

export function check(condition, error = "invalid_data", status = 400) {
  if (!condition) throw Object.assign(new Error(error), { status });
}
export const id = z.string().uuid();
export const slug = z.string().regex(/^[a-zA-Z0-9-]{1,100}$/);
export const https = z.string().url().max(1500).startsWith("https://");
export const day = z.iso.date();
export const cents = z.number().int().min(50).max(100000000);
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Toronto" }).format(
    new Date(),
  );
const line = z.string().trim().min(1).max(180);
const description = z.string().trim().min(3).max(4000);
const localized = z.object({
  en: z.string().max(8000),
  fr: z.string().max(8000).optional(),
  ua: z.string().max(8000).optional(),
});
const entry = z.object({
  kind: z.enum(["journal", "event", "year", "film", "audio"]),
  day,
  title: localized,
  body: localized,
  media: https.optional(),
  slug: slug.optional(),
});
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5, fields: 12, fieldSize: 16000 },
}).array("photos", 5);
async function savePhotos(
  db,
  files,
  commission,
  review = null,
  sketch = false,
) {
  let photoId = null;
  for (const f of files) {
    let data;
    try {
      const image = sharp(f.buffer, {
        limitInputPixels: 30000000,
        failOn: "error",
      });
      const { format } = await image.metadata();
      if (!["jpeg", "png", "webp"].includes(format)) throw new Error();
      data = await image
        .rotate()
        .resize({
          width: 1800,
          height: 1800,
          fit: "inside",
          withoutEnlargement: true,
        })
        .webp({ quality: 85 })
        .toBuffer();
    } catch {
      check(false, "invalid_photo");
    }
    photoId = (
      await db.query(
        "INSERT INTO studio_photos(commission_id,review_id,sketch,photo) VALUES($1,$2,$3,$4) RETURNING id",
        [commission, review, sketch, data],
      )
    ).rows[0].id;
  }
  return photoId;
}
const project = z.object({
  kind: z.enum(["painting", "portrait"]),
  width: z.coerce.number().int().min(10).max(200),
  height: z.coerce.number().int().min(10).max(200),
  palette: z.string().max(250).default(""),
  brief: description,
  day,
});
export function pricing() {
  const v = {
    base: Number(process.env.COMMISSION_BASE_CENTS || 5000),
    area: Number(process.env.COMMISSION_AREA_CENTS || 8),
    pet: Number(process.env.COMMISSION_PET_CENTS || 3500),
    deposit: Number(process.env.COMMISSION_DEPOSIT_PERCENT || 30),
  };
  check(
    [v.base, v.area, v.pet, v.deposit].every(
      (x) => Number.isSafeInteger(x) && x >= 0,
    ) &&
      v.deposit > 0 &&
      v.deposit <= 100,
    "invalid_rates",
    503,
  );
  return v;
}
export function estimate({ width, height, kind }, rates = pricing()) {
  return cents.parse(
    rates.base +
      width * height * rates.area +
      (kind === "portrait" ? rates.pet : 0),
  );
}
const reviewList = `SELECT r.id,r.author,r.body,r.rating,r.approved,r.consent_at,
  ARRAY(SELECT id FROM studio_photos WHERE review_id=r.id) photos FROM reviews r JOIN orders o ON o.id=r.order_id
  WHERE o.status IN ('paid','processing','shipped','completed')`;
async function access(db, req, lock = false) {
  const c = (
    await db.query(
      `SELECT * FROM commissions WHERE id=$1 AND (user_id=$2 OR $3) ${lock ? "FOR UPDATE" : ""}`,
      [id.parse(req.params.id), req.user.id, req.user.role === "admin"],
    )
  ).rows[0];
  check(c, "not_found", 404);
  return c;
}
export function studioRoutes(app, admin, limit) {
  app.get("/api/studio", async (req, res) => {
    const [slots, entries, reviews] = await Promise.all([
      pool.query(
        "SELECT day::text FROM studio_slots s WHERE is_open AND day>=$1 AND NOT EXISTS (SELECT FROM commissions c WHERE c.day=s.day AND stage<>'cancelled') ORDER BY day",
        [today()],
      ),
      pool.query(
        "SELECT id,kind,title,body,day::text,media,slug FROM studio_entries ORDER BY day DESC, created_at DESC",
      ),
      pool.query(
        reviewList + " AND r.approved ORDER BY r.consent_at DESC LIMIT 100",
      ),
    ]);
    res
      .set("Cache-Control", "private, no-store")
      .json({
        authenticated: !!req.user,
        slots: slots.rows.map((x) => x.day),
        entries: entries.rows,
        reviews: reviews.rows,
        rates: pricing(),
      });
  });
  admin.post("/entries", async (req, res) => {
    const v = entry.parse(req.body);
    check(
      v.title.en.trim() &&
        (!["audio", "film"].includes(v.kind) || v.media) &&
        (v.kind !== "audio" || v.slug),
    );
    await pool.query(
      "INSERT INTO studio_entries(kind,day,title,body,media,slug) VALUES($1,$2,$3,$4,$5,$6)",
      [v.kind, v.day, v.title, v.body, v.media, v.slug],
    );
    res.sendStatus(201);
  });
  admin.delete("/entries/:id", async (req, res) => {
    await pool.query("DELETE FROM studio_entries WHERE id=$1", [
      id.parse(req.params.id),
    ]);
    res.sendStatus(204);
  });
  admin.put("/slots/:day", async (req, res) => {
    const d = day.parse(req.params.day);
    check(d >= today(), "date_unavailable", 409);
    if (z.boolean().parse(req.body.open))
      await pool.query(
        "INSERT INTO studio_slots(day) VALUES($1) ON CONFLICT(day) DO UPDATE SET is_open=true",
        [d],
      );
    else {
      const result = await pool.query(
        "UPDATE studio_slots SET is_open=false WHERE day=$1 AND NOT EXISTS (SELECT FROM commissions WHERE day=$1 AND stage<>'cancelled')",
        [d],
      );
      check(result.rowCount, "date_unavailable", 409);
    }
    res.sendStatus(204);
  });
  app.post(
    "/api/commissions",
    requireUser,
    limit(10),
    upload,
    async (req, res) => {
      const v = project.parse(req.body);
      check(v.kind !== "portrait" || req.files?.length, "photo_required");
      const result = await transaction(async (db) => {
        const slot = await db.query(
          "SELECT FROM studio_slots WHERE is_open AND day=$1 FOR UPDATE",
          [v.day],
        );
        check(slot.rowCount && v.day >= today(), "date_unavailable", 409);
        const c = await db.query(
          `INSERT INTO commissions(user_id,kind,day,width_cm,height_cm,palette,brief,estimate) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING id,estimate`,
          [
            req.user.id,
            v.kind,
            v.day,
            v.width,
            v.height,
            v.palette,
            v.brief,
            estimate(v),
          ],
        );
        check(c.rowCount, "date_unavailable", 409);
        await savePhotos(db, req.files || [], c.rows[0].id);
        return c.rows[0];
      });
      res.status(201).json(result);
    },
  );
  app.get("/api/commissions", requireUser, async (req, res) => {
    const rows = await pool.query(
      `SELECT c.*,c.day::text AS day,u.display_name,
   ARRAY(SELECT id FROM studio_photos WHERE commission_id=c.id AND NOT sketch) photos,
   EXISTS(SELECT FROM orders WHERE commission_id=c.id AND status='pending_payment') pending
   FROM commissions c JOIN users u ON u.id=c.user_id WHERE c.user_id=$1 OR $2 ORDER BY created_at DESC`,
      [req.user.id, req.user.role === "admin" && req.query.all === "1"],
    );
    res.json(rows.rows);
  });
  app.get("/api/photos/:id", async (req, res) => {
    const file = await pool.query(
      `SELECT p.photo FROM studio_photos p
    LEFT JOIN reviews r ON r.id=p.review_id LEFT JOIN orders o ON r.order_id=o.id
    LEFT JOIN commissions c ON p.commission_id=c.id
    WHERE p.id=$1 AND ($2 OR c.user_id=$3 OR r.user_id=$3 OR (r.approved AND o.status IN ('paid','processing','shipped','completed')))`,
      [
        id.parse(req.params.id),
        req.user?.role === "admin",
        req.user?.id || null,
      ],
    );
    check(file.rowCount, "not_found", 404);
    res
      .set("Cache-Control", "private, no-store")
      .type("image/webp")
      .send(file.rows[0].photo);
  });
  app.get("/api/commissions/:id/messages", requireUser, async (req, res) => {
    const c = await access(pool, req);
    res.json(
      (
        await pool.query(
          "SELECT id,artist,message,created_at FROM commission_messages WHERE commission_id=$1 ORDER BY id",
          [c.id],
        )
      ).rows,
    );
  });
  app.post(
    "/api/commissions/:id/messages",
    requireUser,
    limit(120),
    async (req, res) => {
      const c = await access(pool, req);
      await pool.query(
        "INSERT INTO commission_messages(commission_id,artist,message) VALUES($1,$2,$3)",
        [
          c.id,
          req.user.role === "admin",
          z.string().trim().min(1).max(2500).parse(req.body.message),
        ],
      );
      res.sendStatus(201);
    },
  );
  admin.post("/commissions/:id/stage", upload, async (req, res) => {
    await transaction(async (db) => {
      const c = await access(db, req, true);
      const stage = req.body.stage;
      const allowed = {
        requested: ["quoted", "cancelled"],
        quoted: ["cancelled"],
        funded: ["sketch"],
        revision: ["sketch"],
        approved: ["painting"],
        painting: ["ready"],
        ready: ["completed"],
      };
      check(allowed[c.stage]?.includes(stage), "stage_changed", 409);
      if (stage === "cancelled")
        check(
          !(
            await db.query(
              "SELECT FROM orders WHERE commission_id=$1 AND status='pending_payment'",
              [c.id],
            )
          ).rowCount,
          "payment_pending",
          409,
        );
      let sketch = null,
        quote = null,
        deposit = null;
      if (stage === "sketch") {
        check(req.files?.length === 1, "photo_required");
        sketch = await savePhotos(db, req.files, c.id, null, true);
      }
      if (stage === "quoted") {
        quote = cents.parse(Number(req.body.quote));
        deposit = cents.parse(
          Math.max(50, Math.round((quote * pricing().deposit) / 100)),
        );
      }
      await db.query(
        "UPDATE commissions SET stage=$2,quote=COALESCE($3,quote),deposit=COALESCE($4,deposit),sketch_id=COALESCE($5,sketch_id) WHERE id=$1",
        [c.id, stage, quote, deposit, sketch],
      );
    });
    res.sendStatus(204);
  });
  app.post("/api/commissions/:id/decision", requireUser, async (req, res) => {
    const next = z.enum(["approved", "revision"]).parse(req.body.stage);
    const updated = await pool.query(
      "UPDATE commissions SET stage=$4,approved_at=CASE WHEN $4='approved' THEN now() END WHERE id=$1 AND user_id=$2 AND sketch_id=$3 AND stage='sketch'",
      [id.parse(req.params.id), req.user.id, id.parse(req.body.sketch), next],
    );
    check(updated.rowCount, "stage_changed", 409);
    res.sendStatus(204);
  });
  app.post("/api/reviews", requireUser, limit(10), upload, async (req, res) => {
    const v = z
      .object({
        order: id,
        author: line,
        body: description,
        rating: z.coerce.number().int().min(1).max(5),
        consent: z.literal("on"),
      })
      .parse(req.body);
    check(req.files?.length > 0, "photo_required");
    await transaction(async (db) => {
      const r = await db.query(
        `INSERT INTO reviews(order_id,user_id,author,rating,body)
      SELECT id,user_id,$3,$4,$5 FROM orders WHERE id=$1 AND user_id=$2 AND kind='sale' AND status IN ('paid','processing','shipped','completed') ON CONFLICT DO NOTHING RETURNING id`,
        [v.order, req.user.id, v.author, v.rating, v.body],
      );
      check(r.rowCount, "invalid_review", 409);
      await savePhotos(db, req.files, null, r.rows[0].id);
    });
    res.sendStatus(201);
  });
  admin.get("/reviews", async (_req, res) =>
    res.json((await pool.query(reviewList + " ORDER BY consent_at DESC")).rows),
  );
  admin.patch("/reviews/:id", async (req, res) => {
    await pool.query("UPDATE reviews SET approved=$2 WHERE id=$1", [
      id.parse(req.params.id),
      z.boolean().parse(req.body.approved),
    ]);
    res.sendStatus(204);
  });
  app.delete("/api/reviews/:id", requireUser, async (req, res) => {
    await pool.query("DELETE FROM reviews WHERE id=$1 AND (user_id=$2 OR $3)", [
      id.parse(req.params.id),
      req.user.id,
      req.user.role === "admin",
    ]);
    res.sendStatus(204);
  });
}
