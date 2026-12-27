import test from "node:test";
import assert from "node:assert/strict";
import { calculate, sessionOptions } from "../src/store.js";
import { estimate } from "../src/studio.js";

test("studio estimates use area plus one portrait supplement", () => {
  const rates = { base: 5000, area: 8, pet: 3500 };
  const painting = { kind: "painting", width: 40, height: 50 };
  assert.equal(estimate(painting, rates), 21000);
  assert.equal(estimate({ ...painting, kind: "portrait" }, rates), 24500);
});
test("discount first, credit limited to products and shipping charged once", () => {
  assert.deepEqual(calculate(10001, 3, { base: 1400, extra: 300 }, 15, 30000), {
    subtotal: 10001,
    shipping: 2000,
    credit: 8501,
    discount: 1500,
    total: 2000,
  });
});
test("Klarna sessions restrict delivery to the quoted destination and preserve cents", () => {
  const options = sessionOptions(
    { kind: "sale", locale: "ua", installments: true },
    {
      order: { id: "order", receipt: "token" },
      recipient: "a@example.test",
      country: "CA",
      rows: [
        { title: { ua: "Друк" }, price_cents: 300 },
        { title: { en: "Art" }, price_cents: 3300 },
      ],
      costs: { shipping: 200, discount: 100, credit: 700 },
    },
  );
  assert.deepEqual(options.payment_method_types, ["klarna"]);
  assert.deepEqual(options.shipping_address_collection.allowed_countries, [
    "CA",
  ]);
  assert.equal(
    options.line_items.reduce((sum, x) => sum + x.price_data.unit_amount, 0),
    2800,
  );
  assert.equal(options.line_items[0].price_data.product_data.name, "Друк");
  assert.equal(
    options.shipping_options[0].shipping_rate_data.fixed_amount.amount,
    200,
  );
});
