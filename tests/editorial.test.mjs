import { test } from "node:test";
import assert from "node:assert/strict";
import {
  database,
  session,
  call,
  configureAdmin,
  administrator,
  customer,
} from "./harness.mjs";
test("collections are curated by administrators, checked against products, and hidden from shoppers", async () => {
  const env = { DB: database() },
    guest = session(env);
  await configureAdmin(env);
  const admin = await administrator(env),
    buyer = await customer(env, "shopper@example.test");
  const store = async (client) => await (await call(client, "store")).json();
  assert.deepEqual((await store(guest)).collections, []);
  // Older previews may already have saved the three retired demo edits. Keep backing data, hide them for everybody.
  const retired = {
    id: "festive-edit",
    title: "The Festive Edit",
    description: "Starter",
    image: "/category-0.webp",
    productIds: ["swathi-1"],
    active: true,
    revision: 1,
  };
  await env.DB.prepare(
    "INSERT INTO shop_state(id,value,revision) VALUES($1,$2,$3)",
  )
    .bind("demo-collections", JSON.stringify([retired]), 1)
    .run();
  assert.deepEqual((await store(guest)).collections, []);
  assert.deepEqual(
    await (await call(admin, "admin/collections", {})).json(),
    [],
  );
  assert.equal((await call(admin, "admin/collections", retired)).status, 410);
  for (const client of [guest, buyer]) {
    assert.equal((await call(client, "admin/collections", {})).status, 403);
    assert.equal((await call(client, "admin/newsletter", {})).status, 403);
  }
  const create = {
    id: "occasion-collection",
    title: "Occasion Collection",
    description: "Festive styles",
    image: "/category-0.webp",
    productIds: ["swathi-1"],
    active: true,
    revision: 0,
  };
  const created = await call(admin, "admin/collections", create);
  assert.equal(created.status, 200, await created.clone().text());
  assert.equal(
    (await store(guest)).collections.find((c) => c.id === create.id).title,
    create.title,
  );
  assert.equal((await call(admin, "admin/collections", create)).status, 409);
  assert.equal(
    (
      await call(admin, "admin/collections", {
        ...create,
        id: "invalid-collection",
        productIds: ["missing"],
      })
    ).status,
    409,
  );
  const hide = await call(admin, "admin/collections", {
    ...create,
    revision: 1,
    active: false,
  });
  assert.equal(hide.status, 200, await hide.clone().text());
  assert.ok(!(await store(buyer)).collections.some((c) => c.id === create.id));
  assert.equal(
    (await store(admin)).collections.find((c) => c.id === create.id).active,
    false,
  );
});
test("newsletter validates consent, deduplicates, and restricts subscriber listing", async () => {
  const env = { DB: database(), NEWSLETTER_ENABLED: "true" },
    guest = session(env);
  await configureAdmin(env);
  const admin = await administrator(env);
  assert.equal(
    (
      await call(guest, "newsletter", {
        email: "mail@example.com",
        consent: false,
      })
    ).status,
    400,
  );
  assert.equal(
    (await call(guest, "newsletter", { email: "not an email", consent: true }))
      .status,
    400,
  );
  assert.equal(
    (
      await call(guest, "newsletter", {
        email: "mail@example.com",
        consent: true,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(guest, "newsletter", {
        email: "MAIL@example.com",
        consent: true,
      })
    ).status,
    200,
  );
  const response = await call(admin, "admin/newsletter", {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).length, 1);
});

test("social links are optional, verified server-side, and configurable only by an administrator", async () => {
  const env = { DB: database() },
    guest = session(env);
  await configureAdmin(env);
  const admin = await administrator(env),
    buyer = await customer(env, "social-shopper@example.test");
  const config = async (client) =>
    (await (await call(client, "store")).json()).config.storefront;
  assert.deepEqual(await config(guest), {
    whatsappUrl: "",
    instagramUrl: "",
    newsletterEnabled: false,
  });
  assert.equal(
    (
      await call(guest, "newsletter", {
        email: "sample@example.com",
        consent: true,
      })
    ).status,
    410,
  );
  for (const client of [guest, buyer])
    assert.equal((await call(client, "admin/storefront", {})).status, 403);
  const valid = {
    whatsappUrl: "https://chat.whatsapp.com/example-link",
    instagramUrl: "https://www.instagram.com/swathi.example/",
    newsletterEnabled: false,
    revision: 0,
  };
  assert.equal(
    (
      await call(admin, "admin/storefront", {
        ...valid,
        whatsappUrl: "javascript:alert(1)",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(admin, "admin/storefront", {
        ...valid,
        instagramUrl: "https://instagram.com.attacker.example/swathi",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(admin, "admin/storefront", {
        ...valid,
        whatsappUrl: "https://chat.whatsapp.com@attacker.example/a",
      })
    ).status,
    400,
  );
  const saved = await call(admin, "admin/storefront", valid);
  assert.equal(saved.status, 200, await saved.clone().text());
  const result = await saved.json();
  assert.equal(result.revision, 1);
  assert.equal((await config(buyer)).instagramUrl, valid.instagramUrl);
  assert.equal((await config(guest)).whatsappUrl, valid.whatsappUrl);
  assert.equal((await call(admin, "admin/storefront", valid)).status, 409);
  const enabled = await call(admin, "admin/storefront", {
    ...valid,
    revision: 1,
    newsletterEnabled: true,
    whatsappUrl: "",
    instagramUrl: "",
  });
  assert.equal(enabled.status, 200);
  assert.equal((await config(guest)).whatsappUrl, "");
  assert.equal(
    (
      await call(guest, "newsletter", {
        email: "sample@example.com",
        consent: true,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(admin, "admin/storefront", {
        ...valid,
        revision: 2,
        newsletterEnabled: false,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call(guest, "newsletter", {
        email: "example2@example.com",
        consent: true,
      })
    ).status,
    410,
  );
  assert.equal(
    (await (await call(admin, "admin/newsletter", {})).json()).length,
    1,
  );
});
