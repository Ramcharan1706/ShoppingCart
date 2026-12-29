import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import React, { act } from "react";
import {
  database,
  session,
  call,
  configureAdmin,
  administrator,
  password,
} from "./harness.mjs";
import Store from "../app/page.tsx";
test("customer registration, wishlist, checkout, admin fulfilment and guest restriction", async () => {
  const { window } = new JSDOM('<main id="app"></main>', {
    url: "https://example.test/",
  });
  const { document } = window;
  const env = { DB: database() },
    buyer = session(env);
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    window,
    document,
    location: window.location,
    localStorage: window.localStorage,
    FormData: window.FormData,
    HTMLElement: window.HTMLElement,
    fetch: buyer,
  });
  window.scrollTo = () => {};
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(document.querySelector("#app"));
  const button = (text) =>
    [...document.querySelectorAll("button")].find(
      (b) =>
        b.getAttribute("aria-label") === text || b.textContent.trim() === text,
    );
  const click = async (b) => {
    const el = typeof b === "string" ? button(b) : b;
    assert.ok(el, "missing button " + b);
    await act(async () => {
      el.click();
      await new Promise((r) => setTimeout(r, 160));
    });
  };
  const find = (s) => document.querySelector(s);
  await call(buyer,"store"); // await embedded Postgres schema before React hydration
  await act(async () => {root.render(React.createElement(Store));await new Promise(r=>setTimeout(r,100));});
  assert.ok(find(".hero"));
  assert.equal(button("Admin dashboard"), undefined);
  assert.ok(find("#community"));
  assert.equal(find("#community a"), null);
  assert.equal(find("#newsletter"), null);
  assert.equal(find(".review-edit"), null);
  assert.equal(find(".style-banner"), null);
  assert.equal(find("#story"), null);
  assert.equal(find("#faq"), null);
  assert.equal(find("#collection-discovery"), null);
  assert.equal(button("Our story"), undefined);
  assert.equal(button("Next collection"), undefined);
  await click("Menu");
  assert.match(find("dialog").textContent, /Dresses/);
  assert.match(find("dialog").textContent, /Wishlist/);
  assert.doesNotMatch(
    find("dialog").textContent,
    /Our Story|FAQ|Festive Edit|Golden Hour|Finishing Touches/,
  );
  await click("Close");
  await click("My account");
  await click("Create account");
  for (const [name, value] of Object.entries({
    name: "Customer",
    email: "test@example.com",
    phone: "9876543210",
    password,
    confirm: password,
  }))
    find("form.profile").elements.namedItem(name).value = value;
  await act(async () => {
    find("form.profile button.primary").click();
    await new Promise((r) => setTimeout(r, 1500));
  });
  assert.match(find("dialog").textContent, /Hello, Customer/);
  await click("Close");
  assert.match(find("h1").textContent, /perfect style/i);
  await click("Dresses");
  assert.equal(document.querySelectorAll(".product").length, 4);
  await click("Add to wishlist");
  assert.ok(
    (await (await call(buyer, "store")).json()).profile.saved.includes(
      "swathi-1",
    ),
  );
  await click(find(".product"));
  await click("Add to bag");
  assert.match(find("[role=alert]").textContent, /size/);
  await click("M");
  await click("Increase quantity");
  await click("Add to bag");
  assert.match(find("dialog").textContent, /10,998/);
  await click("Decrease quantity");
  assert.match(find("dialog").textContent, /5,499/);
  await click("Checkout");
  const form = find("form");
  assert.equal(form.checkValidity(), false);
  for (const [name, value] of Object.entries({
    name: "Demo",
    email: "test@example.com",
    street: "Test street",
    state: "Kerala",
    phone: "9000000000",
    city: "Kochi",
    pin: "682001",
  }))
    form.elements.namedItem(name).value = value;
  assert.ok(form.checkValidity());
  await click("Place demo order");
  assert.match(find("dialog").textContent, /No money/);
  const state = async () => await (await call(buyer, "store")).json();
  assert.deepEqual((await state()).profile.bag, []);
  assert.equal((await state()).products[0].stock.M, 5);
  await click("Close");
  await act(async () => root.unmount());
  await configureAdmin(env, "admin@example.com");
  globalThis.fetch = await administrator(env);
  const staff = createRoot(document.querySelector("#app"));
  await act(async () => staff.render(React.createElement(Store)));
  await click("Admin dashboard");
  assert.equal(button("Newsletter"), undefined);
  await click("Store settings");
  assert.ok(find("#whatsapp-url"));
  assert.ok(find("#instagram-url"));
  assert.equal(find(".settings-checkbox input").checked, false);
  await click(find(".settings-checkbox input"));
  await click("Save storefront settings");
  assert.equal((await state()).config.storefront.newsletterEnabled, true);
  assert.ok(button("Newsletter"));
  await click(find(".settings-checkbox input"));
  await click("Save storefront settings");
  assert.equal((await state()).config.storefront.newsletterEnabled, false);
  assert.equal(button("Newsletter"), undefined);
  await click("Orders");
  await click("Mark as packed");
  assert.equal(
    (await (await call(buyer, "orders", {})).json())[0].status,
    "Packed",
  );
  await click("Products");
  await click("Hide");
  assert.equal((await state()).products.length, 11);
  await act(async () => staff.unmount());
  globalThis.fetch = session(env);
  const guest = createRoot(document.querySelector("#app"));
  await act(async () => guest.render(React.createElement(Store)));
  assert.ok(!document.querySelector(".admin"));
  assert.ok(!button("Admin dashboard"));
  assert.match(document.body.textContent, /Page unavailable/);
  await click("My account");
  assert.ok(find("input[name=identifier]"));
  assert.ok(find("input[name=password]"));
  assert.ok(button("Create account"));
  assert.ok(button("Forgot password?"));
  await act(async () => guest.unmount());
  window.close();
});
test("Managed storefront registration confirms email before account access and signs out", async (t) => {
  const { mockNeonAuth, otp, recoveryOtp } =
    await import("./mock-neon-auth.mjs");
  const { window } = new JSDOM('<main id="app"></main>', {
    url: "https://example.test/",
  });
  const { document } = window;
  const env = { DB: database() },
    mock = mockNeonAuth(env),
    buyer = session(env);
  const previous = globalThis.fetch;
  t.after(() => (globalThis.fetch = previous));
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    window,
    document,
    location: window.location,
    localStorage: window.localStorage,
    FormData: window.FormData,
    HTMLElement: window.HTMLElement,
    fetch: (url, opts) =>
      String(url).startsWith("/api/")
        ? buyer(url, opts)
        : mock.fetch(url, opts),
  });
  window.scrollTo = () => {};
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const { createRoot } = await import("react-dom/client"),
    root = createRoot(document.querySelector("#app"));
  const find = (s) => document.querySelector(s);
  const button = (text) =>
    [...document.querySelectorAll("button")].find(
      (b) =>
        b.getAttribute("aria-label") === text || b.textContent.trim() === text,
    );
  const click = async (b) => {
    const el = typeof b === "string" ? button(b) : b;
    assert.ok(el, "missing button " + b);
    await act(async () => {
      el.click();
      await new Promise((r) => setTimeout(r, 160));
    });
  };
  const fill = (values) => {
    for (const [name, value] of Object.entries(values))
      find("form.profile").elements.namedItem(name).value = value;
  };
  await call(buyer,"store"); // await embedded Postgres schema before React hydration
  await act(async () => {root.render(React.createElement(Store));await new Promise(r=>setTimeout(r,100));});
  assert.ok(!button("Admin dashboard"));
  await click("My account");
  assert.match(find("input[name=identifier]").placeholder, /you@example.com/);
  assert.ok(!find("input[name=identifier]").placeholder.includes("9876543210"));
  await click("Create account");
  fill({
    name: "Managed Shopper",
    email: "managed@example.com",
    phone: "9887654321",
    password,
    confirm: password,
  });
  await click(find("form.profile button.primary"));
  assert.match(find("dialog").textContent, /Verify your email/);
  assert.ok(find("input[name=code]"));
  assert.equal((await call(buyer, "orders", {})).status, 401);
  fill({ code: otp });
  await click(find("form.profile button.primary"));
  assert.match(find("dialog").textContent, /Email verified/);
  fill({identifier:"managed@example.com",password});
  await click(find("form.profile button.primary"));
  assert.match(find("dialog").textContent, /Hello, Managed Shopper/);
  assert.ok(!button("Verify mobile"));
  await click("Sign out");
  assert.ok(find("input[name=identifier]"));
  await click("Forgot password?");
  fill({ email: "managed@example.com" });
  await click(find("form.profile button.primary"));
  const newPassword = "A new test password 2026!";
  fill({ code: recoveryOtp, password: newPassword, confirm: newPassword });
  await click(find("form.profile button.primary"));
  assert.match(find("dialog").textContent, /Password updated/);
  fill({ identifier: "managed@example.com", password: newPassword });
  await click(find("form.profile button.primary"));
  assert.match(find("dialog").textContent, /Hello, Managed Shopper/);
  await act(async () => root.unmount());
  window.close();
});
