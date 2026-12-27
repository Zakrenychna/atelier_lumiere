import crypto from "node:crypto";
import { z } from "zod";
import QRCode from "qrcode";
import { pool, transaction } from "./db.js";
import { requireUser, digest } from "./security.js";
import { check, id, cents, slug, day, today } from "./studio.js";
import { sendMail } from "./mailer.js";

const email = z.string().email().max(254);
const code = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{3,80}$/);
const base = { locale: z.enum(["en", "fr", "ua"]).default("en") };
const item = z.object({ slug, quantity: z.number().int().min(1).max(20) });
const sale = z.object({
  ...base,
  kind: z.literal("sale").default("sale"),
  email,
  items: z
    .array(item)
    .min(1)
    .max(20)
    .refine((items) => new Set(items.map((x) => x.slug)).size === items.length),
  country: z.string().length(2).optional(),
  promo: code.optional(),
  gift: code.optional(),
  installments: z.boolean().default(false),
});
const special = z.discriminatedUnion("kind", [
  z.object({
    ...base,
    kind: z.literal("gift"),
    email,
    recipient: email,
    message: z.string().max(800).default(""),
    amount: z.union([z.literal(7500), z.literal(15000), z.literal(30000)]),
  }),
  z.object({
    ...base,
    kind: z.literal("deposit"),
    commission: id,
    gift: code.optional(),
  }),
]);
const localized = (v, l) =>
  v?.[l] || v?.en || v?.fr || v?.ua || "Atelier Lumière";
const link = (path) => `${process.env.PUBLIC_ORIGIN}/index.html?${path}`;
const installments = () => process.env.STRIPE_KLARNA === "true";
const mailEnabled = () => !!(process.env.SMTP_HOST && process.env.MAIL_FROM);
const receiptFields = `o.id,o.status,o.currency,o.subtotal_cents,o.tax_cents,o.shipping_cents,o.total_cents,o.created_at,o.kind,o.discount_cents,o.credit_cents,o.fulfillment_reference,o.tracking_url,o.receipt,
 (SELECT id FROM reviews WHERE order_id=o.id) review,
 COALESCE((SELECT json_agg(json_build_object('title',i.artwork_title,'format',i.format,'unitPriceCents',i.unit_price_cents,'quantity',i.quantity,'certificate',c.token,'number',c.edition_number,'size',c.edition_size))
 FROM order_items i LEFT JOIN certificates c ON c.order_id=i.order_id AND c.artwork_id=i.artwork_id AND c.issued_at IS NOT NULL AND NOT c.revoked WHERE i.order_id=o.id),'[]') items`;
export function shippingRates() {
  const custom = JSON.parse(process.env.SHIPPING_RATES || "{}");
  const rates = {};
  for (const raw of (process.env.ALLOWED_SHIPPING_COUNTRIES || "CA").split(
    ",",
  )) {
    const country = raw.trim().toUpperCase();
    check(/^[A-Z]{2}$/.test(country), "invalid_rates", 503);
    rates[country] = z
      .object({
        base: z.number().int().min(0).max(1000000),
        extra: z.number().int().min(0).max(1000000).default(0),
      })
      .parse(
        custom[country] || {
          base: Number(process.env.SHIPPING_FLAT_CENTS || 0),
        },
      );
  }
  return rates;
}
export function calculate(subtotal, count, rate, percent, balance) {
  const shipping = rate.base + rate.extra * Math.max(count - 1, 0);
  const discount = Math.round((subtotal * percent) / 100);
  let credit = Math.min(subtotal - discount, balance);
  // Avoid stranding a sub-minimum card charge. Keep spare cents on the voucher.
  const remainder = subtotal + shipping - discount - credit;
  if (remainder > 0 && remainder < 50 && credit >= 50 - remainder)
    credit -= 50 - remainder;
  const total = subtotal + shipping - discount - credit;
  check(total <= 99999999, "invalid_amount");
  return { subtotal, shipping, discount, credit, total };
}
async function prepare(db, p, user, lock) {
  const rows = [];
  let country = null,
    rate = { base: 0, extra: 0 },
    percent = 0,
    recipient = user?.email,
    auction = false;
  if (p.kind === "sale") {
    const rates = shippingRates();
    country = p.country || Object.keys(rates)[0];
    check(Object.hasOwn(rates, country), "shipping_unavailable");
    rate = rates[country];
    recipient = p.email;
    for (const x of [...p.items].sort((a, b) => a.slug.localeCompare(b.slug))) {
      const a = (
        await db.query(
          `SELECT * FROM artworks WHERE slug=$1 AND published_at<=now()
   AND (collection_id IS NULL OR EXISTS(SELECT 1 FROM collections WHERE id=artworks.collection_id AND visibility='public')) AND status='available' AND inventory_count>0 ${lock ? "FOR UPDATE" : ""}`,
          [x.slug],
        )
      ).rows[0];
      check(a && a.inventory_count >= x.quantity, "artwork_unavailable", 409);
      check(
        x.quantity === 1 || ["print", "poster", "postcard"].includes(a.format),
        "invalid_quantity",
      );
      a.quantity = x.quantity;
      check(a.currency.toUpperCase() === "CAD", "currency_mismatch");
      const bid = (
        await db.query(
          "SELECT *,ends_at<=now() AS ended FROM auctions WHERE artwork_id=$1 AND NOT settled",
          [a.id],
        )
      ).rows[0];
      if (bid && (!bid.ended || bid.leader)) {
        check(bid.ended && bid.leader === user?.id, "auction_locked", 409);
        a.price_cents = bid.highest;
        auction = true;
      }
      rows.push(a);
    }
    if (user && !auction)
      percent = (
        await db.query("SELECT discount_percent FROM users WHERE id=$1", [
          user.id,
        ])
      ).rows[0].discount_percent;
    if (p.promo) {
      const promo = await db.query(
        "SELECT percent FROM promotions WHERE code=$1 AND active AND expires>=$2",
        [p.promo, today()],
      );
      check(!auction && promo.rowCount, "invalid_promo");
      percent = Math.max(percent, promo.rows[0].percent);
    }
  } else if (p.kind === "deposit") {
    check(user, "authentication_required", 401);
    const c = (
      await db.query(
        `SELECT * FROM commissions WHERE user_id=$1 AND id=$2 AND stage='quoted' ${lock ? "FOR UPDATE" : ""}`,
        [user.id, p.commission],
      )
    ).rows[0];
    check(c, "stage_changed", 409);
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
    rows.push({
      title: {
        en: "Commission deposit",
        fr: "Acompte",
        ua: "Передоплата за картину",
      },
      price_cents: c.deposit,
    });
  } else {
    check(mailEnabled(), "mail_unavailable", 503);
    recipient = p.email;
    rows.push({
      title: {
        en: "Gift card",
        fr: "Carte cadeau",
        ua: "Подарунковий сертифікат",
      },
      price_cents: p.amount,
    });
  }
  let card;
  if (p.gift) {
    card = (
      await db.query(
        `SELECT id,balance FROM gift_cards WHERE code_hash=$1 AND NOT revoked AND balance>0 ${lock ? "FOR UPDATE" : ""}`,
        [digest(p.gift)],
      )
    ).rows[0];
    check(card, "invalid_gift");
  }
  const count = rows.reduce((n, a) => n + (a.quantity || 1), 0);
  const costs = calculate(
    rows.reduce((n, r) => n + r.price_cents * (r.quantity || 1), 0),
    count,
    rate,
    percent,
    card?.balance || 0,
  );
  check(
    !p.installments || (installments() && costs.total > 0),
    "installments_unavailable",
  );
  check(costs.total === 0 || costs.total >= 50, "invalid_amount");
  return { rows, costs, card, recipient, country };
}
async function reserve(db, p, user) {
  const { rows, costs, card, recipient, country } = await prepare(
    db,
    p,
    user,
    true,
  );
  const { subtotal, shipping, discount, credit, total } = costs;
  let giftId = null;
  if (p.kind === "gift") {
    giftId = (
      await db.query(
        "INSERT INTO gift_cards(recipient,message,amount) VALUES($1,$2,$3) RETURNING id",
        [p.recipient, p.message, p.amount],
      )
    ).rows[0].id;
  }
  if (card)
    await db.query("UPDATE gift_cards SET balance=balance-$2 WHERE id=$1", [
      card.id,
      credit,
    ]);
  const order = (
    await db.query(
      `INSERT INTO orders(user_id,email,currency,subtotal_cents,shipping_cents,total_cents,shipping_address,kind,commission_id,gift_id,redeemed_id,credit_cents,discount_cents,promo,country,locale)
 VALUES($1,$2,'CAD',$3,$4,$5,'{}',$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id,receipt`,
      [
        user?.id,
        recipient,
        subtotal,
        shipping,
        total,
        p.kind,
        p.commission,
        giftId,
        card?.id,
        credit,
        discount,
        p.promo,
        country,
        p.locale,
      ],
    )
  ).rows[0];
  for (const a of rows) {
    await db.query(
      "INSERT INTO order_items(order_id,artwork_id,artwork_title,unit_price_cents,quantity,format) VALUES($1,$2,$3,$4,$5,$6)",
      [
        order.id,
        a.id,
        a.title,
        a.price_cents,
        a.quantity || 1,
        a.format || p.kind,
      ],
    );
    if (!a.id) continue;
    if (a.format === "limited" || a.format === "original") {
      let number = null;
      if (a.format === "limited") {
        number = (
          await db.query(
            `SELECT n FROM generate_series(1,$2::integer) n WHERE NOT EXISTS
       (SELECT FROM certificates WHERE artwork_id=$1 AND edition_number=n AND NOT revoked) ORDER BY n LIMIT 1`,
            [a.id, a.edition_size],
          )
        ).rows[0]?.n;
        check(number, "sold_out", 409);
      }
      await db.query(
        "INSERT INTO certificates(order_id,artwork_id,edition_number,edition_size) VALUES($1,$2,$3,$4)",
        [order.id, a.id, number, a.edition_size],
      );
    }
    await db.query(
      "UPDATE artworks SET inventory_count=inventory_count-$2,status=CASE WHEN inventory_count=$2 THEN 'reserved'::artwork_status ELSE status END,updated_at=now() WHERE id=$1",
      [a.id, a.quantity],
    );
  }
  return { order, rows, costs, recipient, country };
}
export function sessionOptions(p, { order, rows, costs, recipient, country }) {
  const { discount, credit, shipping } = costs;
  let reduction = discount + credit;
  // Keep each product visible on the hosted payment page. Totals are always integer cents.
  const lines = rows.map((a) => {
    const gross = a.price_cents * (a.quantity || 1);
    const applied = Math.min(gross, reduction);
    reduction -= applied;
    return {
      quantity: 1,
      price_data: {
        currency: "cad",
        unit_amount: gross - applied,
        product_data: {
          name:
            localized(a.title, p.locale).slice(0, 230) +
            (a.quantity > 1 ? " × " + a.quantity : ""),
          ...(process.env.STRIPE_TAX_CODE && p.kind === "sale"
            ? { tax_code: process.env.STRIPE_TAX_CODE }
            : {}),
        },
      },
    };
  });
  return {
    mode: "payment",
    customer_email: recipient,
    metadata: { order_id: order.id },
    client_reference_id: order.id,
    ...(p.installments
      ? { payment_method_types: ["klarna"] }
      : p.kind === "gift"
        ? { payment_method_types: ["card"] }
        : {}),
    line_items: lines,
    ...(country
      ? {
          shipping_address_collection: { allowed_countries: [country] },
          shipping_options: [
            {
              shipping_rate_data: {
                type: "fixed_amount",
                fixed_amount: { amount: shipping, currency: "cad" },
                display_name: "Shipping",
              },
            },
          ],
        }
      : {}),
    automatic_tax: {
      enabled: p.kind !== "gift" && process.env.TAX_AUTOMATIC !== "false",
    },
    success_url: link(`receipt=${order.receipt}`),
    cancel_url: link(`cancel=${order.receipt}`),
    expires_at: Math.floor(Date.now() / 1000) + 1860,
  };
}
export async function beginCheckout(p, user, provider) {
  check(
    process.env.PUBLIC_ORIGIN && process.env.STRIPE_WEBHOOK_SECRET,
    "payment_unavailable",
    503,
  );
  let remote;
  try {
    return await transaction(async (db) => {
      const info = await reserve(db, p, user);
      remote = await provider.checkout.sessions.create(
        sessionOptions(p, info),
        { idempotencyKey: info.order.id },
      );
      await db.query("UPDATE orders SET stripe_session_id=$2 WHERE id=$1", [
        info.order.id,
        remote.id,
      ]);
      return { checkoutUrl: remote.url, orderId: info.order.id };
    });
  } catch (e) {
    if (remote)
      await provider.checkout.sessions.expire(remote.id).catch(() => {});
    throw e;
  }
}

async function enqueue(db, to, subject, body) {
  await db.query(
    "INSERT INTO mail_queue(recipient,subject,body) VALUES($1,$2,$3)",
    [to, "Atelier Lumière · " + subject, body],
  );
}
const labels = {
  en: [
    "Payment confirmed",
    "Gift card",
    "Available now",
    "Track shipment",
    "Your order",
  ],
  fr: [
    "Paiement confirmé",
    "Carte cadeau",
    "Disponible maintenant",
    "Suivre l’envoi",
    "Votre commande",
  ],
  ua: [
    "Оплату підтверджено",
    "Подарунковий сертифікат",
    "Уже в продажу",
    "Відстежити посилку",
    "Ваше замовлення",
  ],
};
async function restoreCredit(db, order) {
  if (order.redeemed_id)
    await db.query(
      "UPDATE gift_cards SET balance=balance+$2 WHERE id=$1 AND NOT revoked",
      [order.redeemed_id, order.credit_cents],
    );
}
export async function expireOrder(sessionId) {
  await transaction(async (db) => {
    const o = (
      await db.query(
        "UPDATE orders SET status='cancelled',updated_at=now() WHERE stripe_session_id=$1 AND status='pending_payment' RETURNING *",
        [sessionId],
      )
    ).rows[0];
    if (!o) return;
    await restoreCredit(db, o);
    await db.query(
      "DELETE FROM certificates WHERE order_id=$1 AND issued_at IS NULL",
      [o.id],
    );
    await db.query(
      `UPDATE artworks a SET inventory_count=inventory_count+i.quantity,status=CASE WHEN status='reserved' THEN 'available' ELSE status END,updated_at=now()
   FROM order_items i WHERE i.order_id=$1 AND i.artwork_id=a.id`,
      [o.id],
    );
  });
}
export async function settleSession(s) {
  if (
    s.payment_status !== "paid" &&
    !(s.payment_status === "no_payment_required" && s.amount_total === 0)
  )
    return;
  await transaction(async (db) => {
    const o = (
      await db.query(
        "SELECT * FROM orders WHERE stripe_session_id=$1 AND status='pending_payment' FOR UPDATE",
        [s.id],
      )
    ).rows[0];
    if (!o) return;
    check(
      s.currency?.toLowerCase() === o.currency.toLowerCase() &&
        s.amount_total >= o.total_cents,
      "amount_mismatch",
      409,
    );
    const shipping =
      s.collected_information?.shipping_details || s.shipping_details || {};
    await db.query(
      `UPDATE orders SET status='paid',paid_at=now(),updated_at=now(),stripe_payment_intent=$2,tax_cents=$3,total_cents=$4,shipping_address=$5 WHERE id=$1`,
      [
        o.id,
        s.payment_intent || null,
        s.total_details?.amount_tax || 0,
        s.amount_total,
        shipping,
      ],
    );
    const l = labels[o.locale] || labels.en;
    if (o.kind === "gift") {
      const token =
        "AL-" + crypto.randomBytes(16).toString("hex").toUpperCase();
      const card = (
        await db.query(
          "UPDATE gift_cards SET code_hash=$2,balance=amount,issued_at=now() WHERE id=$1 RETURNING *",
          [o.gift_id, digest(token)],
        )
      ).rows[0];
      await enqueue(
        db,
        card.recipient,
        l[1],
        `${l[1]} · ${(card.amount / 100).toFixed(2)} CAD\n${token}\n\n${card.message}\n\n${process.env.PUBLIC_ORIGIN}/index.html#catalog`,
      );
    } else if (o.kind === "deposit") {
      await db.query(
        "UPDATE commissions SET stage='funded' WHERE id=$1 AND stage='quoted'",
        [o.commission_id],
      );
    } else {
      await db.query(
        "UPDATE artworks SET status='sold',updated_at=now() WHERE id IN (SELECT artwork_id FROM order_items WHERE order_id=$1) AND inventory_count=0 AND status='reserved'",
        [o.id],
      );
      await db.query(
        "UPDATE certificates SET issued_at=now() WHERE order_id=$1",
        [o.id],
      );
      await db.query(
        "UPDATE auctions SET settled=true WHERE artwork_id IN (SELECT artwork_id FROM order_items WHERE order_id=$1) AND NOT settled",
        [o.id],
      );
    }
    if (o.user_id)
      await db.query(
        "INSERT INTO notifications(user_id,kind,title,body) VALUES($1,'order',$2,$3)",
        [
          o.user_id,
          { en: labels.en[0], fr: labels.fr[0], ua: labels.ua[0] },
          { en: o.id },
        ],
      );
    await enqueue(
      db,
      o.email,
      l[0],
      `${l[4]} · ${o.id}\n${link(`receipt=${o.receipt}`)}`,
    );
  });
}
export async function refundOrder(intent) {
  if (!intent) return;
  await transaction(async (db) => {
    const o = (
      await db.query(
        "UPDATE orders SET status='refunded',updated_at=now() WHERE stripe_payment_intent=$1 AND status<>'refunded' RETURNING *",
        [intent],
      )
    ).rows[0];
    if (!o) return;
    await restoreCredit(db, o);
    await db.query("UPDATE certificates SET revoked=true WHERE order_id=$1", [
      o.id,
    ]);
    if (o.gift_id)
      await db.query(
        "UPDATE gift_cards SET revoked=true,balance=0 WHERE id=$1",
        [o.gift_id],
      );
    if (o.commission_id)
      await db.query("UPDATE commissions SET stage='cancelled' WHERE id=$1", [
        o.commission_id,
      ]);
  });
}
export async function releaseAlerts() {
  await transaction(async (db) => {
    const wins =
      await db.query(`UPDATE auctions b SET winner_notified=true FROM artworks a,users u
    WHERE b.artwork_id=a.id AND b.leader=u.id AND b.ends_at<=now() AND NOT b.winner_notified AND NOT b.settled
    RETURNING u.id,u.email,u.locale,a.slug,a.title`);
    const won = {
      en: "You won the auction",
      fr: "Vous avez remporté l’enchère",
      ua: "Ви перемогли на аукціоні",
    };
    for (const w of wins.rows) {
      await db.query(
        "INSERT INTO notifications(user_id,kind,title,body) VALUES($1,'order',$2,$3)",
        [w.id, won, w.title],
      );
      await enqueue(
        db,
        w.email,
        won[w.locale],
        `${localized(w.title, w.locale)}\n${process.env.PUBLIC_ORIGIN}/index.html#auctions`,
      );
    }
    const alerts =
      await db.query(`DELETE FROM release_alerts r USING artworks a,users u
   WHERE a.slug=r.slug AND u.id=r.user_id AND a.status='available' AND a.inventory_count>0 AND a.published_at<=now()
    AND (a.collection_id IS NULL OR EXISTS (SELECT 1 FROM collections c WHERE c.id=a.collection_id AND c.visibility='public'))
   RETURNING u.id,u.email,u.locale,a.slug,a.title`);
    for (const a of alerts.rows) {
      await db.query(
        "INSERT INTO notifications(user_id,kind,title,body) VALUES($1,'collection',$2,$3)",
        [
          a.id,
          { en: labels.en[2], fr: labels.fr[2], ua: labels.ua[2] },
          a.title,
        ],
      );
      await enqueue(
        db,
        a.email,
        labels[a.locale][2],
        `${localized(a.title, a.locale)}\n${link(`work=${a.slug}`)}`,
      );
    }
  });
}
export async function deliverMail(send = sendMail) {
  if (!mailEnabled() && send === sendMail) return;
  // Lease one row at a time. A failed SMTP delivery stays queued, including the original gift code.
  for (let i = 0; i < 20; i++) {
    const m = (
      await pool.query(`UPDATE mail_queue SET attempts=attempts+1,retry_at=now()+interval '10 minutes'
    WHERE id=(SELECT id FROM mail_queue WHERE retry_at<=now() ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`)
    ).rows[0];
    if (!m) return;
    try {
      await send({ to: m.recipient, subject: m.subject, text: m.body });
      await pool.query("DELETE FROM mail_queue WHERE id=$1", [m.id]);
    } catch {
      console.error("Email delivery deferred", m.id);
    }
  }
}
export async function saveTracking(db, order) {
  const l = labels[order.locale] || labels.en;
  if (order.fulfillment_reference)
    await enqueue(
      db,
      order.email,
      l[3],
      `${order.fulfillment_reference}\n${link(`receipt=${order.receipt}`)}`,
    );
}
export function shopRoutes(app, admin, limit, stripe) {
  app.get("/api/shop", async (req, res) => {
    const auctions = await pool.query(
      `SELECT b.id,b.opening,b.increment,b.highest,b.ends_at,b.ends_at<=now() AS ended,COALESCE(b.leader=$1,false) AS leading,
    a.slug,a.title,(SELECT url FROM artwork_images WHERE artwork_id=a.id ORDER BY is_primary DESC,position LIMIT 1) image
    FROM auctions b JOIN artworks a ON b.artwork_id=a.id WHERE NOT b.settled AND (b.ends_at>now() OR b.leader IS NOT NULL) AND a.status='available' AND a.published_at<=now() AND (a.collection_id IS NULL OR EXISTS(SELECT FROM collections WHERE id=a.collection_id AND visibility='public')) ORDER BY b.ends_at`,
      [req.user?.id],
    );
    const alerts = req.user
      ? (
          await pool.query("SELECT slug FROM release_alerts WHERE user_id=$1", [
            req.user.id,
          ])
        ).rows.map((x) => x.slug)
      : [];
    const waiting = await pool.query(
      "SELECT slug,title FROM artworks WHERE published_at<=now() AND (collection_id IS NULL OR EXISTS(SELECT FROM collections WHERE id=artworks.collection_id AND visibility='public')) AND status IN ('sold','reserved') ORDER BY updated_at DESC",
    );
    res
      .set("Cache-Control", "private, no-store")
      .json({
        rates: shippingRates(),
        installments: installments(),
        gift:
          mailEnabled() &&
          !!(
            process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET
          ),
        auctions: auctions.rows,
        waiting: waiting.rows,
        alerts,
        account: req.user?.email,
      });
  });
  app.post("/api/checkout/quote", limit(90), async (req, res) => {
    const p = sale.omit({ email: true }).parse(req.body);
    const { costs, card } = await prepare(pool, p, req.user, false);
    res.json({
      ...costs,
      remaining: card ? card.balance - costs.credit : null,
    });
  });
  app.post("/api/checkout/session", limit(15), async (req, res) => {
    const p =
      req.body.kind && req.body.kind !== "sale"
        ? special.parse(req.body)
        : sale.parse(req.body);
    check(process.env.STRIPE_SECRET_KEY, "payment_unavailable", 503);
    res.status(201).json(await beginCheckout(p, req.user, stripe()));
  });
  app.post("/api/checkout/:token/cancel", limit(15), async (req, res) => {
    const o = (
      await pool.query(
        "SELECT stripe_session_id FROM orders WHERE receipt=$1 AND status='pending_payment'",
        [id.parse(req.params.token)],
      )
    ).rows[0];
    if (o) {
      const s = await stripe().checkout.sessions.expire(o.stripe_session_id);
      if (s.status === "expired") await expireOrder(s.id);
    }
    res.sendStatus(204);
  });
  app.post("/api/gifts/balance", limit(12), async (req, res) => {
    const v = (
      await pool.query(
        "SELECT balance FROM gift_cards WHERE code_hash=$1 AND NOT revoked",
        [digest(code.parse(req.body.code))],
      )
    ).rows[0];
    check(v, "invalid_gift");
    res.json(v);
  });
  app.get("/api/orders", requireUser, async (req, res) => {
    res.json({
      orders: (
        await pool.query(
          `SELECT ${receiptFields} FROM orders o WHERE o.user_id=$1 ORDER BY o.created_at DESC`,
          [req.user.id],
        )
      ).rows,
    });
  });
  app.get("/api/receipts/:token", async (req, res) => {
    const o = (
      await pool.query(
        `SELECT ${receiptFields} FROM orders o WHERE o.receipt=$1`,
        [id.parse(req.params.token)],
      )
    ).rows[0];
    check(o, "not_found", 404);
    res.set("Cache-Control", "private, no-store").json(o);
  });
  app.get("/api/certificates/:token", async (req, res) => {
    const cert = (
      await pool.query(
        `SELECT c.token,c.edition_number,c.edition_size,c.issued_at,i.artwork_title AS title,i.format
    FROM certificates c JOIN order_items i ON c.order_id=i.order_id AND c.artwork_id=i.artwork_id
    WHERE c.token=$1 AND c.issued_at IS NOT NULL AND NOT c.revoked`,
        [id.parse(req.params.token)],
      )
    ).rows[0];
    check(cert, "not_found", 404);
    res.json({
      ...cert,
      qr: await QRCode.toDataURL(link(`certificate=${cert.token}`), {
        width: 240,
      }),
    });
  });
  app.put("/api/alerts/:slug", requireUser, limit(40), async (req, res) => {
    const on = z.boolean().parse(req.body.active);
    await pool.query(
      on
        ? "INSERT INTO release_alerts(slug,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING"
        : "DELETE FROM release_alerts WHERE slug=$1 AND user_id=$2",
      [slug.parse(req.params.slug), req.user.id],
    );
    res.sendStatus(204);
  });
  admin.get("/promotions", async (_req, res) =>
    res.json(
      (
        await pool.query(
          "SELECT code,percent,expires::text,active FROM promotions ORDER BY expires DESC",
        )
      ).rows,
    ),
  );
  admin.put("/promotions", async (req, res) => {
    const v = z
      .object({
        code,
        percent: z.number().int().min(1).max(95),
        expires: day,
        active: z.boolean(),
      })
      .parse(req.body);
    await pool.query(
      "INSERT INTO promotions(code,percent,expires,active) VALUES($1,$2,$3,$4) ON CONFLICT(code) DO UPDATE SET percent=$2,expires=$3,active=$4",
      [v.code, v.percent, v.expires, v.active],
    );
    res.sendStatus(204);
  });
  admin.put("/customers/:id/discount", async (req, res) => {
    await pool.query("UPDATE users SET discount_percent=$2 WHERE id=$1", [
      id.parse(req.params.id),
      z.number().int().min(0).max(95).parse(req.body.percent),
    ]);
    res.sendStatus(204);
  });
  admin.post("/auctions", async (req, res) => {
    const v = z
      .object({
        artwork: id,
        opening: cents,
        increment: cents,
        ends: z.iso.datetime(),
      })
      .parse(req.body);
    await transaction(async (db) => {
      const a = await db.query(
        "SELECT FROM artworks WHERE id=$1 AND format='original' AND currency='CAD' AND status='available' AND inventory_count=1 AND published_at<=now() FOR UPDATE",
        [v.artwork],
      );
      check(a.rowCount && new Date(v.ends) > new Date(), "invalid_auction");
      await db.query(
        "UPDATE auctions SET settled=true WHERE artwork_id=$1 AND leader IS NULL AND ends_at<=now()",
        [v.artwork],
      );
      const r = await db.query(
        "INSERT INTO auctions(artwork_id,opening,increment,ends_at) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
        [v.artwork, v.opening, v.increment, v.ends],
      );
      check(r.rowCount, "auction_locked", 409);
    });
    res.sendStatus(201);
  });
  app.post(
    "/api/auctions/:id/bids",
    requireUser,
    limit(40),
    async (req, res) => {
      const amount = cents.parse(req.body.amount);
      await transaction(async (db) => {
        const r = await db.query(
          `UPDATE auctions SET highest=$2,leader=$3 WHERE id=$1 AND NOT settled AND ends_at>clock_timestamp()
      AND $2>=COALESCE(highest+increment,opening) RETURNING id`,
          [id.parse(req.params.id), amount, req.user.id],
        );
        check(r.rowCount, "bid_too_low", 409);
        await db.query(
          "INSERT INTO bids(auction_id,user_id,amount) VALUES($1,$2,$3)",
          [r.rows[0].id, req.user.id, amount],
        );
      });
      res.sendStatus(201);
    },
  );
}
