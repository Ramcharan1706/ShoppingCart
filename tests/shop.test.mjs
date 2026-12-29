import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { sample, priceCart, shipping, subtotal } from "../app/catalog.ts";
import { valid, shop } from "../server/shop.ts";
import { migration } from "../server/schema.mjs";
const line = { id: sample[0].id, qty: 2, size: "M" };
test("totals ignore client prices, thresholds include 1999", () => {
  assert.equal(subtotal(priceCart([{ ...line, price: 1 }], sample)), 10998);
  assert.equal(shipping(1999), 0);
  assert.equal(shipping(1998), 99);
  assert.equal(shipping(0), 0);
});
test("cart rejects invalid, duplicate, hidden, unknown and unavailable items", () => {
  for (const row of [
    { qty: -1 },
    { qty: 0 },
    { qty: 1.5 },
    { qty: 7 },
    { size: "Not-a-size" },
    { size: "toString" },
    { id: "abc" },
  ])
    assert.throws(() => priceCart([{ ...line, ...row }], sample));
  assert.throws(() => priceCart([line, line], sample));
  assert.throws(() => priceCart([line], [{ ...sample[0], active: false }]));
  assert.throws(() => priceCart([], sample));
});
test("HMAC verification binds exact order and payment or raw body", async () => {
  for (const body of ["order_123|pay_123", '{"test": true}']) {
    const testKey = crypto.randomUUID(),
      sig = createHmac("sha256", testKey).update(body).digest("hex");
    assert.ok(await valid(testKey, body, sig));
    assert.ok(!(await valid(testKey, body + " ", sig)));
    assert.ok(!(await valid(testKey, body, "bad")));
    assert.ok(!(await valid("other", body, sig)));
  }
});
const request = (path, origin = "https://shop.local") =>
  new Request("https://shop.local/api/" + path, {
    method: "POST",
    body: "{}",
    headers: { origin, "content-type": "application/json" },
  });
test("no credentials means private local demo with no live mutations", async () => {
  const s = await (
    await shop(new Request("https://shop.local/api/store"), {})
  ).json();
  assert.equal(s.config.ready, false);
  assert.equal(s.config.demo, true);
  assert.equal((await shop(request("checkout"), {})).status, 403);
});
test("admin and webhook fail closed, cross-origin checkout rejected", async () => {
  const config = {
    DATABASE_URL: "postgresql://test:test@db.neon.tech/test",
    ADMIN_EMAIL: "test@example.com",
    RAZORPAY_WEBHOOK_SECRET: "unused",
  };
  assert.equal((await shop(request("admin/orders"), config)).status, 403);
  assert.equal((await shop(request("admin/product"), config)).status, 403);
  assert.equal(
    (await shop(request("checkout", "https://elsewhere.local"), config)).status,
    403,
  );
  assert.equal((await shop(request("webhook"), config)).status, 401);
});
test("PostgreSQL inventory reservations, rollback, expiry, late capture, settlement replay and limits", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  for (let run = 0; run < 2; run++)
    for (const sql of migration) await db.exec(sql);
  const q = async (sql, ...params) => (await db.query(sql, params)).rows[0];
  await q(
    "INSERT INTO amara_products (id,data) VALUES ($1,$2)",
    line.id,
    JSON.stringify(sample[0]),
  );
  const getStock = async () =>
    Number((await q("SELECT data->'stock'->>'M' AS n FROM amara_products")).n);
  const reserve = (id, lines = priceCart([line], sample)) =>
    q(
      "SELECT amara_reserve($1,$2,'{}',10998,'client')",
      id,
      JSON.stringify(lines),
    );
  const id = crypto.randomUUID(),
    id2 = crypto.randomUUID();
  await reserve(id);
  assert.equal(await getStock(), 4);
  await assert.rejects(
    reserve(crypto.randomUUID(), [
      ...priceCart([line], sample),
      { ...line, id: "zzz" },
    ]),
    /stock changed/,
  );
  assert.equal(await getStock(), 4);
  await assert.rejects(
    reserve(crypto.randomUUID(), [{ ...line, price: 3 }]),
    /stock changed/,
  );
  await assert.rejects(
    reserve(crypto.randomUUID(), [{ ...line, price: 5499, qty: 6 }]),
    /stock changed/,
  );
  await q("UPDATE amara_orders SET gateway='order_1' WHERE id=$1", id);
  const pay = (n) =>
    q("SELECT amara_capture('order_1','pay_1',$1) AS status", n);
  await assert.rejects(pay(100), /payment mismatch/);
  assert.equal((await pay(1099800)).status, "Paid");
  assert.equal((await pay(1099800)).status, "Paid");
  await q("SELECT amara_release($1)", id);
  assert.equal(await getStock(), 4);
  await reserve(id2);
  assert.equal(await getStock(), 2);
  await q(
    "UPDATE amara_orders SET gateway='order_2',created=now()-interval '31 minutes' WHERE id=$1",
    id2,
  );
  await db.exec("SELECT amara_release();SELECT amara_release()");
  assert.equal(await getStock(), 4);
  assert.equal(
    (await q("SELECT amara_capture('order_2','pay_2',1099800) AS status"))
      .status,
    "Review",
  );
  for (let i = 0; i < 5; i++) {
    const id = crypto.randomUUID();
    await reserve(id);
    await q("SELECT amara_release($1)", id);
  }
  await assert.rejects(reserve(crypto.randomUUID()), /checkout limit/);
  assert.equal(await getStock(), 4);
});
