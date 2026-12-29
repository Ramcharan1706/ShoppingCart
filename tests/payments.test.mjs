import { localDatabase } from "../server/local-db.ts";
import { shop } from "../server/shop.ts";
import { sample } from "../app/catalog.ts";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  session,
  call as act,
  customer,
  administrator,
} from "./harness.mjs";
import test from "node:test";
import { mockNeonAuth } from "./mock-neon-auth.mjs";
test("Neon SQL and Razorpay integration with mocked network, scoped orders and idempotent refunds", async (t) => {
  const local=localDatabase();
  await local.ready;
  t.after(()=>local.pg.close());
  const db=local.pg;
  const sign = (x, k) => createHmac("sha256", k).update(x).digest("hex");
  const e = {
    DATABASE_URL: "postgresql://test:test@db.neon.tech/test",
    RAZORPAY_KEY_ID: "rzp_test_check",
    RAZORPAY_KEY_SECRET: crypto.randomUUID(),
    RAZORPAY_WEBHOOK_SECRET: crypto.randomUUID(),
    SUPPORT_EMAIL: "support@example.com",
    SELLER_DETAILS: "test",
    SHIPPING_POLICY: "test",
    RETURN_POLICY: "test",
    PRIVACY_POLICY: "test",
    ADMIN_EMAIL: "admin@example.com",
    OPEN_CHECKOUT: "true",
    RESEND_API_KEY: "mock",
    MAIL_FROM: "shop@example.com",
  };
  const managed = mockNeonAuth(e);
  const pay = {
    id: "pay_test001",
    order_id: "order_TEST",
    amount: 159800,
    currency: "INR",
    status: "captured",
  };
  const q = async ({ query, params },executor=db) => {
    try {
      const { rows, fields, affectedRows } = await executor.query(query, params, {
        rowMode: "array",
      });
      const output = rows.map((a) =>
        a.map((item) =>
          item == null
            ? null
            : item instanceof Date
              ? item.toISOString()
              : typeof item === "object"
                ? JSON.stringify(item)
                : String(item),
        ),
      );
      return { fields, rows: output, rowCount: affectedRows ?? rows.length };
    } catch (err) {
      console.log("Postgres returned", err.message);
      throw err;
    }
  };
  let emailCalls=0;
  globalThis.fetch = async (url, opts) => {
    const u = new URL(url);
    if (u.href.startsWith(e.NEON_AUTH_BASE_URL+"/")) return managed.fetch(url, opts);
    if (u.hostname === "api.resend.com") {
      emailCalls++;
      return Response.json({ id: "mail_test" });
    }
    if (u.hostname === "api.razorpay.com") {
      if (u.pathname === "/v1/orders") {
        const body = JSON.parse(opts.body);
        assert.equal(body.amount, pay.amount);
        assert.equal(body.currency, pay.currency);
        return Response.json({ ...body, id: pay.order_id });
      }
      if (u.pathname === "/v1/payments/" + pay.id) return Response.json(pay);
      throw Error("Unexpected payment call");
    }
    if (u.hostname !== "api.neon.tech" && !u.hostname.endsWith(".neon.tech"))
      throw Error("Unexpected fetch");
    const data = JSON.parse(opts.body);
    if (data.queries) {
      const results=await db.transaction(async tx=>{const out=[];for(const query of data.queries)out.push(await q(query,tx));return out;});
      return Response.json({ results });
    }
    return Response.json(await q(data));
  };
  const buyer=await customer(e,"customer@example.com");
  const staff=await administrator(e);
  async function call(path, data, expected = 200, admin = false) {
    const body = data && JSON.stringify(data);
    const r = await (admin ? staff : buyer)("/api/" + path, {
      method: body ? "POST" : "GET",
      body,
      headers:
        path === "webhook"
          ? { "x-razorpay-signature": sign(body, e.RAZORPAY_WEBHOOK_SECRET) }
          : {},
    });
    const res = await r.json();
    assert.equal(r.status, expected, path + " " + res.error);
    return res;
  }
  assert.equal((await call("store")).config.ready, true);
  const p = { ...sample[1], revision: 0 };
  await call("admin/product", p, 200, true);
  assert.equal((await call("store")).products.length, 1);
  const req = {
    id: crypto.randomUUID(),
    items: [{ id: p.id, qty: 1, size: "One size" }],
    total: 1598,
    customer: {
      name: "Sample",
      email: "customer@example.com",
      phone: "9000000000",
      street: "Example",
      city: "Example",
      state: "Example",
      pin: "682001",
    },
  };
  await call("sync", { version: 1, bag: req.items, saved: [] });
  await call("checkout", { ...req, total: 1 }, 409);
  const receipt = await call("checkout", req);
  assert.equal(receipt.order_id, pay.order_id);
  await call("checkout", { ...req, id: crypto.randomUUID() }, 409);
  assert.equal(
    (await call("resume", { id: req.id })).order_id,
    receipt.order_id,
  );
  const stranger = await customer(e, "other@example.com");
  assert.equal((await act(stranger, "resume", { id: req.id })).status, 409);
  assert.deepEqual(
    await (await act(stranger, "orders", { id: req.id })).json(),
    [],
  );
  await call(
    "verify",
    { id: req.id, razorpay_payment_id: pay.id, razorpay_signature: "fake" },
    401,
  );
  const paid = await call("verify", {
    id: req.id,
    razorpay_payment_id: pay.id,
    razorpay_signature: sign(
      pay.order_id + "|" + pay.id,
      e.RAZORPAY_KEY_SECRET,
    ),
  });
  assert.equal(paid.status, "Paid");
  for (let i = 0; i < 2; i++)
    await call("webhook", {
      event: "payment.captured",
      payload: { payment: { entity: pay } },
    });
  assert.deepEqual((await call("store")).profile.bag, []);
  await call("resume", { id: req.id }, 409);
  const orders = await call("admin/orders", {}, 200, true);
  assert.equal(orders.length, 1);
  assert.equal(orders[0].customer.email, req.customer.email);
  for (const status of ["Paid", "Packed", "Shipped"])
    await call(
      "admin/advance",
      {
        id: req.id,
        status,
        ...(status === "Packed" ? { tracking: "TEST-123" } : {}),
      },
      200,
      true,
    );
  const [visible] = await call("orders", [req.id]);
  assert.equal(visible.customer, undefined);
  assert.equal(visible.status, "Delivered");
  assert.equal(visible.tracking, "TEST-123");
  assert.equal((await call("store")).products[0].stock["One size"], 5);
  console.log(
    "Full API mock passed: inventory, amount tampering, signatures, replay, tracking, privacy",
  );
  const event = {
    event: "refund.processed",
    payload: {
      refund: {
        entity: {
          id: "rfnd_1",
          status: "processed",
          payment_id: pay.id,
          currency: "INR",
          amount: pay.amount,
        },
      },
    },
  };
  await call("webhook", event);
  await call("webhook", event);
  const [refunded] = await call("orders", {});
  assert.equal(refunded.status, "Refunded");
  assert.equal(refunded.refunded, pay.amount);
  assert.equal(emailCalls,1);
  assert.equal((await db.query("SELECT status FROM mail_log")).rows[0].status,"sent");
});
