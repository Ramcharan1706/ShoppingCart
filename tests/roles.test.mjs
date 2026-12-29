import test from "node:test";
import assert from "node:assert/strict";
import {
  database,
  session,
  call,
  customer,
  administrator,
  configureAdmin,
  password,
} from "./harness.mjs";
import { sample } from "../app/catalog.ts";
test("Admin routes fail closed, including demo, missing identity and unset ADMIN_EMAIL", async () => {
  const env = { DB: database() },
    owner = session(env, "1", "owner@example.com");
  const routes = [
    "product",
    "orders",
    "advance",
    "customers",
    "coupons",
    "resolve",
    "upload",
  ];
  const locked = async (actor) => {
    assert.equal(
      (await (await call(actor, "store")).json()).config.admin,
      false,
    );
    for (const p of routes)
      assert.equal((await call(actor, "admin/" + p, {})).status, 403);
  };
  await locked(owner);
  await configureAdmin(env, "owner@example.com");
  for (const actor of [
    session(env),
    session(env, "1"),
    session(env, null, "owner@example.com"),
    session(env, "2", "customer@example.com"),
  ])
    await locked(actor);
  await locked(owner);
  const admin = await administrator(env);
  assert.equal((await (await call(admin, "store")).json()).config.admin, true);
  assert.equal((await call(admin, "admin/orders", {})).status, 200);
  delete env.ADMIN_EMAIL;
  await locked(admin);
});
test("Customer data is bound to the password session, with cross-device sync, order privacy, coupons and returns", async () => {
  const env = { DB: database() };
  await configureAdmin(env);
  const A = await customer(env, "a@example.com"),
    B = await customer(env, "b@example.com"),
    owner = await administrator(env);
  const use = async (actor, path, data, status = 200) => {
    const result = await call(actor, path, data);
    const out = await result.json();
    assert.equal(result.status, status, JSON.stringify(out).slice(0, 120));
    return out;
  };
  await use(
    session(env),
    "auth/register",
    {
      name: "Anonymous",
      email: env.ADMIN_EMAIL,
      phone: "9123456789",
      password,
    },
    409,
  );
  await use(A, "admin/orders", {}, 403);
  const address = {
    name: "Buyer",
    email: "a@example.com",
    phone: "9999999999",
    street: "Road",
    state: "Kerala",
    city: "Kochi",
    pin: "682001",
  };
  await use(A, "profile", { name: "Test user", address });
  const bag = [{ id: sample[1].id, size: "One size", qty: 1 }];
  await use(A, "sync", { version: 1, bag, saved: [sample[0].id] });
  await use(A, "sync", { version: 1, bag: [], saved: [] }, 409);
  const otherDevice = session(env);
  await use(otherDevice, "auth/login", {
    identifier: "a@example.com",
    password,
  });
  const second = (await use(otherDevice, "store")).profile;
  assert.deepEqual(second.bag, bag);
  assert.deepEqual(second.address, address);
  assert.equal((await use(B, "store")).profile.address, null);
  await use(owner, "admin/coupons", { code: "VIP", active: true, percent: 10 });
  const id = crypto.randomUUID(),
    order = { id, customer: address, items: bag, total: 1449, code: "VIP" };
  await use(A, "demo", { ...order, total: 1 }, 400);
  await use(A, "demo", order);
  await use(A, "demo", order, 409);
  const customerOrders = await use(A, "orders", {});
  assert.equal(customerOrders.length, 1);
  assert.equal(customerOrders[0].customer, undefined);
  assert.equal((await use(A, "store")).profile.bag.length, 0);
  assert.equal((await use(B, "orders", { id })).length, 0);
  await use(B, "request", { id, request: "Cancel" }, 400);
  await use(A, "request", { id, request: "Cancel" });
  await use(owner, "admin/advance", { id, status: "Paid" }, 400);
  await use(owner, "admin/resolve", { id, approve: true });
  assert.equal((await use(A, "orders", {}))[0].status, "Refunded");
  assert.equal((await use(A, "store")).products[1].stock["One size"], 6);
  assert.equal((await use(owner, "admin/customers", {})).length, 2);
});
test("Admin stock, disabled coupon, image upload and customer visibility", async () => {
  const data = new Map();
  const env = {
    DB: database(),
    ADMIN_EMAIL: "staff@example.com",
    IMAGES: {
      async put(k, b, contentType) {
        data.set(k, { contentType, body: b });
      },
      async get(k) {
        return data.get(k);
      },
    },
  };
  await configureAdmin(env, env.ADMIN_EMAIL);
  const staff = await administrator(env),
    buyer = await customer(env, "customer@example.com");
  const image = await (
    await import("node:fs/promises")
  ).readFile(new URL("../public/item-0.webp", import.meta.url));
  const upload = {
    body: image,
    headers: { "content-type": "image/webp" },
    method: "POST",
  };
  assert.equal((await buyer("/api/admin/upload", upload)).status, 403);
  const { path } = await (await staff("/api/admin/upload", upload)).json();
  assert.ok(path.startsWith("/api/images/"));
  const loaded = await buyer(path);
  assert.equal(loaded.headers.get("content-type"), "image/webp");
  const p = {
    ...sample[0],
    id: "fresh",
    revision: 0,
    image: path,
    active: false,
  };
  assert.equal((await call(staff, "admin/product", p)).status, 200);
  assert.equal((await (await call(buyer, "store")).json()).products.length, 12);
  assert.equal(
    (await call(staff, "admin/product", { ...p, active: true, revision: 1 }))
      .status,
    200,
  );
  assert.equal((await (await call(buyer, "store")).json()).products.length, 13);
  assert.equal(
    (await call(staff, "admin/product", { ...p, revision: 1 })).status,
    409,
  );
  await call(staff, "admin/coupons", {
    code: "VIP",
    percent: 10,
    active: false,
  });
  assert.equal((await call(buyer, "coupon", { code: "vip" })).status, 400);
});
