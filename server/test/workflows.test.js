import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import crypto from "node:crypto";
import Stripe from "stripe";
import sharp from "sharp";

// An isolated schema is created in the explicitly selected test database only.
test(
  "orders, commissions, media and auctions against PostgreSQL",
  { skip: !process.env.ATELIER_TEST_DATABASE_URL },
  async (t) => {
    const schema = "qa_" + crypto.randomBytes(8).toString("hex");
    const url = new URL(process.env.ATELIER_TEST_DATABASE_URL);
    url.searchParams.set("options", `-csearch_path=${schema},public`);
    Object.assign(process.env, {
      DATABASE_URL: url.href,
      NODE_ENV: "test",
      SESSION_SECRET: "test_session_secret_for_atelier_local_workflows",
      STRIPE_SECRET_KEY: "sk_test_mock",
      STRIPE_WEBHOOK_SECRET: "whsec_mock",
      PUBLIC_ORIGIN: "http://localhost:8000",
      SMTP_HOST: "mail.invalid",
      MAIL_FROM: "test@example.test",
      ALLOWED_SHIPPING_COUNTRIES: "CA,US",
      SHIPPING_RATES: '{"CA":{"base":0},"US":{"base":1800,"extra":400}}',
    });
    const { pool } = await import("../src/db.js");
    const { app } = await import("../src/app.js");
    const shop = await import("../src/store.js");
    const db = (q, args) => pool.query(q, args);
    await db("CREATE SCHEMA " + schema);
    const server = app.listen(0, "127.0.0.1");
    t.after(async () => {
      await new Promise((resolve) => server.close(resolve));
      await db("DROP SCHEMA " + schema + " CASCADE");
      await pool.end();
    });
    const root = new URL("../migrations/", import.meta.url);
    for (const f of (await readdir(root))
      .filter((x) => x.endsWith(".sql"))
      .sort())
      await db(await readFile(new URL(f, root), "utf8"));
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const token = (await (await fetch(base + "/security/csrf")).json()).token;
    const client = () => {
      let cookie = "";
      return async (
        path,
        body,
        method = body ? "POST" : "GET",
        expected = 0,
      ) => {
        const files = body instanceof FormData;
        const r = await fetch(base + path, {
          method,
          headers: {
            cookie,
            "x-csrf-token": token,
            ...(body && !files ? { "Content-Type": "application/json" } : {}),
          },
          body: files ? body : JSON.stringify(body),
        });
        if (r.headers.get("set-cookie"))
          cookie = r.headers.get("set-cookie").split(";")[0];
        const data = await r.text();
        assert.ok(
          expected ? r.status === expected : r.ok,
          `${method} ${path}: ${r.status} ${data.slice(0, 160)}`,
        );
        return data &&
          r.headers.get("content-type").includes("application/json")
          ? JSON.parse(data)
          : null;
      };
    };
    const a = client(),
      u = client(),
      v = client(),
      guest = client();
    const register = async (f, n) =>
      (
        await f("/auth/register", {
          email: n + "@example.test",
          displayName: n,
          password: "A testing password",
          locale: "ua",
        })
      ).user;
    const artist = await register(a, "art"),
      buyer = await register(u, "buyer"),
      other = await register(v, "other");
    await db("UPDATE users SET role='admin' WHERE id=$1", [artist.id]);
    const date = "2099-12-31";
    await u("/admin/slots/" + date, { open: true }, "PUT", 403);
    await a("/admin/slots/" + date, { open: true }, "PUT");
    await a("/admin/entries", {
      kind: "event",
      title: { en: "Open studio" },
      body: { en: "Event" },
      day: date,
    });
    const studio = await guest("/studio");
    assert.deepEqual(studio.slots, [date]);
    assert.equal(studio.entries.length, 1);
    const file = new Blob(
      [
        await sharp({
          create: { width: 15, height: 15, channels: 3, background: "pink" },
        })
          .png()
          .toBuffer(),
      ],
      { type: "image/png" },
    );
    const form = (fields) => {
      const data = new FormData();
      for (const [k, val] of Object.entries(fields)) data.append(k, val);
      data.append("photos", file, "photo.png");
      return data;
    };
    const brief = form({
      kind: "portrait",
      day: date,
      width: "40",
      height: "50",
      brief: "A portrait of two dogs",
    });
    brief.append("photos", file, "second.png");
    const c = await u("/commissions", brief);
    await v("/commissions", brief, "POST", 409);
    assert.equal((await v("/studio")).slots.length, 0);
    const work = async () => (await u("/commissions"))[0];
    assert.equal((await work()).photos.length, 2);
    const privatePhoto = base + "/photos/" + (await work()).photos[0];
    assert.equal((await fetch(privatePhoto)).status, 404);
    const path = "/commissions/" + c.id;
    await v(path + "/messages", { message: "test" }, "POST", 404);
    await u(path + "/messages", { message: "Hello!" });
    await a(path + "/messages", { message: "Welcome!" });
    assert.deepEqual(
      (await u(path + "/messages")).map((x) => x.artist),
      [false, true],
    );
    const stage = async (stage, expected) =>
      a(
        "/admin" + path + "/stage",
        stage === "sketch" ? form({ stage }) : { stage, quote: 20000 },
        "POST",
        expected,
      );
    await stage("quoted");
    await stage("sketch", 409);
    const sessions = [];
    const mock = {
      checkout: {
        sessions: {
          create: async (options) => {
            const amount_total =
              options.line_items.reduce(
                (n, i) => n + i.price_data.unit_amount,
                0,
              ) +
              (options.shipping_options?.[0].shipping_rate_data.fixed_amount
                .amount || 0);
            const s = {
              id: "cs_" + sessions.length,
              url: "https://payment.invalid/",
              amount_total,
              currency: "cad",
              payment_intent: "pi_" + sessions.length,
              payment_status: amount_total ? "paid" : "no_payment_required",
            };
            sessions.push(s);
            return s;
          },
        },
      },
    };
    const checkout = async (p, user = buyer) => {
      const r = await shop.beginCheckout(
        { locale: "ua", email: buyer.email, ...p },
        user,
        mock,
      );
      return { ...r, session: sessions.at(-1) };
    };
    const webhook = async (type, object) => {
      const body = JSON.stringify({ type, data: { object } });
      const signature = Stripe.webhooks.generateTestHeaderString({
        payload: body,
        secret: process.env.STRIPE_WEBHOOK_SECRET,
      });
      const response = await fetch(base + "/stripe/webhook", {
        method: "POST",
        body,
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": signature,
        },
      });
      assert.equal(response.status, 200);
    };
    const paid = (s) => webhook("checkout.session.completed", s);
    await assert.rejects(
      checkout({ kind: "deposit", commission: c.id }, other),
    );
    const deposit = await checkout({ kind: "deposit", commission: c.id });
    assert.equal(deposit.session.amount_total, 6000);
    await assert.rejects(checkout({ kind: "deposit", commission: c.id }));
    await paid(deposit.session);
    await stage("sketch");
    const decision = { sketch: (await work()).sketch_id, stage: "revision" };
    await v(path + "/decision", decision, "POST", 409);
    await u(path + "/decision", decision);
    await stage("sketch");
    await u(path + "/decision", decision, "POST", 409);
    await u(path + "/decision", {
      stage: "approved",
      sketch: (await work()).sketch_id,
    });
    await stage("painting");
    await stage("ready");
    await stage("completed");
    assert.equal((await work()).stage, "completed");
    const create = async (slug, format = "original", inventoryCount = 1) =>
      (
        await a("/admin/artworks", {
          slug,
          title: { en: slug },
          status: "available",
          format,
          inventoryCount,
          priceCents: 5000,
          editionSize: inventoryCount,
        })
      ).artwork;
    await u("/alerts/series", { active: true }, "PUT");
    const edition = await create("series", "limited", 2);
    await shop.releaseAlerts();
    assert.equal(
      (await u("/notifications")).notifications.filter(
        (n) => n.kind === "collection",
      ).length,
      1,
    );
    await a(
      "/admin/promotions",
      { code: "STUDIO", percent: 10, expires: date, active: true },
      "PUT",
    );
    await a(
      "/admin/customers/" + buyer.id + "/discount",
      { percent: 20 },
      "PUT",
    );
    const basket = {
      kind: "sale",
      country: "US",
      items: [{ slug: "series", quantity: 1 }],
      promo: "STUDIO",
    };
    const quote = await u("/checkout/quote", basket);
    assert.equal(quote.total, 5800);
    assert.equal(quote.discount, 1000);
    await v("/checkout/quote", { ...basket, promo: "BAD" }, "POST", 400);
    const gift = await checkout({
      kind: "gift",
      amount: 7500,
      recipient: other.email,
      message: "For you",
    });
    await paid(gift.session);
    await paid(gift.session);
    const mail = [];
    await shop.deliverMail(async (m) => mail.push(m));
    const codes = mail
      .map((m) => m.text.match(/AL-[A-F0-9]{32}/)?.[0])
      .filter(Boolean);
    assert.equal(codes.length, 1);
    const code = codes[0];
    const balance = async () => (await u("/gifts/balance", { code })).balance;
    assert.equal(await balance(), 7500);
    const order = await checkout({ ...basket, gift: code });
    assert.equal(order.session.amount_total, 1800);
    assert.equal(await balance(), 3500);
    await webhook("checkout.session.expired", order.session);
    await webhook("checkout.session.expired", order.session);
    assert.equal(await balance(), 7500);
    const free = await checkout({ ...basket, country: "CA", gift: code });
    assert.equal(free.session.amount_total, 0);
    await paid(free.session);
    const second = await checkout(basket);
    await paid(second.session);
    await paid(second.session);
    await assert.rejects(checkout(basket));
    const rows = (await u("/orders")).orders;
    const numbered = rows.filter((o) => o.items[0].certificate);
    assert.deepEqual(numbered.map((o) => o.items[0].number).sort(), [1, 2]);
    const certificate =
      "/certificates/" +
      numbered.find((o) => o.id === second.orderId).items[0].certificate;
    assert.match((await guest(certificate)).qr, /^data:image\/png;base64,/);
    const tracking = {
      status: "shipped",
      fulfillmentReference: "TEST-1",
      trackingUrl: "https://example.test/track",
    };
    await a("/admin/orders/" + second.orderId, tracking, "PATCH");
    assert.equal(
      (await a("/admin/orders")).orders.find((o) => o.id === second.orderId)
        .tracking_url,
      tracking.trackingUrl,
    );
    const review = form({
      order: free.orderId,
      author: "Alex",
      rating: 5,
      body: "I love it.",
      consent: "on",
    });
    await v("/reviews", review, "POST", 409);
    await u("/reviews", review);
    const r = (await a("/admin/reviews"))[0];
    assert.equal((await guest("/studio")).reviews.length, 0);
    const photo = base + "/photos/" + r.photos[0];
    assert.equal((await fetch(photo)).status, 404);
    await a("/admin/reviews/" + r.id, { approved: true }, "PATCH");
    assert.equal(
      (await fetch(photo)).headers.get("content-type"),
      "image/webp",
    );
    assert.equal((await guest("/studio")).reviews.length, 1);
    await webhook("charge.refunded", {
      payment_intent: second.session.payment_intent,
      refunded: true,
    });
    await guest(certificate, undefined, "GET", 404);
    const print = await create("print", "print", 4);
    const pack = {
      kind: "sale",
      country: "US",
      items: [{ slug: print.slug, quantity: 3 }],
    };
    const q = await u("/checkout/quote", pack);
    assert.equal(q.subtotal, 15000);
    assert.equal(q.shipping, 2600);
    const batch = await checkout(pack);
    assert.equal(batch.session.amount_total, q.total);
    await assert.rejects(checkout(pack));
    await shop.expireOrder(batch.session.id);
    assert.equal(
      (await db("SELECT inventory_count FROM artworks WHERE id=$1", [print.id]))
        .rows[0].inventory_count,
      4,
    );
    const original = await create("unique");
    await a("/admin/auctions", {
      artwork: original.id,
      opening: 1000,
      increment: 200,
      ends: new Date(Date.now() + 60000).toISOString(),
    });
    const lot = (await u("/shop")).auctions[0];
    await u("/auctions/" + lot.id + "/bids", { amount: 1000 });
    await v("/auctions/" + lot.id + "/bids", { amount: 1050 }, "POST", 409);
    const buy = { kind: "sale", items: [{ slug: original.slug, quantity: 1 }] };
    await assert.rejects(checkout(buy));
    await db("UPDATE auctions SET ends_at=now()-interval '1 minute'");
    await shop.releaseAlerts();
    await shop.releaseAlerts();
    assert.equal(
      (await u("/notifications")).notifications.filter(
        (n) => n.title.en === "You won the auction",
      ).length,
      1,
    );
    await assert.rejects(checkout(buy, other));
    assert.equal((await checkout(buy)).session.amount_total, 1000);
    assert.ok(edition.id);
  },
);
