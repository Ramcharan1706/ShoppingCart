import {
  auth,
  authBackendReference,
  identity,
  adminConfigured,
  authMode,
  throttle,
  managedConfigured,
  mailConfigured,
  skipSignupVerification,
  type AuthSettings,
} from "./auth";
import {
  getState,
  putState,
  coupons,
  account,
  clearCart,
  demoDefault,
  upload,
} from "./storage";
import {
  discountFor,
  paidStatus,
  type Collection,
  retiredDemoCollectionIds,
  type StorefrontSettings,
} from "../app/catalog";
import { neon } from "@neondatabase/serverless";
import { z } from "zod";
import {
  categories,
  priceCart,
  subtotal,
  shipping,
  nextStage,
  type Product,
} from "../app/catalog";
import { neonDatabase } from "./db";
import { imageStorage, type ImageStorage, type StorageSettings } from "./neon-storage";
type Settings = Partial<
  Record<
    | "DATABASE_URL"
    | "RAZORPAY_KEY_ID"
    | "RAZORPAY_KEY_SECRET"
    | "RAZORPAY_WEBHOOK_SECRET"
    | "ADMIN_EMAIL"
    | "SUPPORT_EMAIL"
    | "SELLER_DETAILS"
    | "SHIPPING_POLICY"
    | "RETURN_POLICY"
    | "PRIVACY_POLICY"
    | "OPEN_CHECKOUT"
    | "RESEND_API_KEY"
    | "MAIL_FROM"
    | "WHATSAPP_URL"
    | "INSTAGRAM_URL"
    | "NEWSLETTER_ENABLED",
    string
  >
> &
  AuthSettings & StorageSettings & { IMAGES?: ImageStorage };
type SQL = ReturnType<typeof neon<false, false>>;
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const error = (message: string, status = 400) =>
  json({ error: message }, status);
const str = (max = 120) => z.string().trim().min(1).max(max);
const sku = str(50).regex(/^[a-zA-Z0-9-]+$/);
const ref = z.string().uuid();
const size = str(20)
  .regex(/^[A-Za-z0-9 .-]+$/)
  .refine((x) => !(x in Object.prototype));
const address = z.object({
  name: str(),
  phone: z.string().regex(/^[6-9]\d{9}$/),
  street: str(350),
  city: str(),
  pin: z.string().regex(/^[1-9]\d{5}$/),
  state: str(),
  email: str(254).email(),
});
const picture = str(1024).refine(
  (x) =>
    /^\/[\w-]+\.webp$/.test(x) ||
    /^\/api\/images\/[a-f0-9-]{36}\.(?:jpeg|png|webp)$/.test(x) ||
    (/^https:\/\//.test(x) && z.string().url().safeParse(x).success),
);
const collectionFields = z.object({
  id: sku,
  title: str(80),
  description: str(400),
  image: picture,
  productIds: z
    .array(sku)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length),
  active: z.boolean(),
  revision: z.number().int().nonnegative(),
});
const allowedSocial = {
  whatsapp: new Set([
    "wa.me",
    "api.whatsapp.com",
    "chat.whatsapp.com",
    "whatsapp.com",
    "www.whatsapp.com",
  ]),
  instagram: new Set(["instagram.com", "www.instagram.com"]),
};
function socialUrl(
  value: string | undefined,
  platform: keyof typeof allowedSocial,
) {
  if (!value?.trim() || value.length > 1024) return "";
  try {
    const u = new URL(value.trim());
    if (
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.port ||
      !allowedSocial[platform].has(u.hostname) ||
      u.pathname === "/"
    )
      return "";
    return u.href;
  } catch {
    return "";
  }
}
const socialFields = z.object({
  whatsappUrl: z
    .string()
    .trim()
    .max(1024)
    .refine(
      (x) => !x || !!socialUrl(x, "whatsapp"),
      "Enter a valid HTTPS WhatsApp link (wa.me, chat.whatsapp.com or whatsapp.com).",
    ),
  instagramUrl: z
    .string()
    .trim()
    .max(1024)
    .refine(
      (x) => !x || !!socialUrl(x, "instagram"),
      "Enter a valid HTTPS Instagram profile link.",
    ),
  newsletterEnabled: z.boolean(),
  revision: z.number().int().nonnegative(),
});
function storefrontSettings(e: Settings) {
  return getState<StorefrontSettings>(e.DB, "storefront-settings", {
    whatsappUrl: socialUrl(e.WHATSAPP_URL, "whatsapp"),
    instagramUrl: socialUrl(e.INSTAGRAM_URL, "instagram"),
    newsletterEnabled: e.NEWSLETTER_ENABLED === "true",
  });
}
const itemList = z
  .array(z.object({ id: sku, size, qty: z.number().int().min(1).max(10) }))
  .max(30);
const profileFields = z.object({ name: str(80), address: address.nullable() });
const product = z.object({
  id: sku,
  category: z.enum(categories),
  name: str(),
  description: str(1200),
  price: z.number().int().min(1).max(500000),
  active: z.boolean(),
  revision: z.number().int().nonnegative(),
  image: picture,
  gallery: z.array(picture).max(6).optional(),
  color: str(40).optional(),
  collection: str(80).optional(),
  stock: z
    .record(size, z.number().int().min(0).max(100000))
    .refine(
      (obj) => Object.keys(obj).length > 0 && Object.keys(obj).length <= 30,
    ),
});
const checkout = z.object({
  code: z.string().max(24).optional(),
  id: ref,
  items: z
    .array(z.object({ id: sku, size, qty: z.number().int().min(1).max(10) }))
    .min(1)
    .max(30),
  customer: address,
  total: z.number().int().positive().max(500000),
});
const encoder = new TextEncoder();
async function hmacKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
export async function valid(secret: string, raw: string, signature: string) {
  if (!secret || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const bytes = Uint8Array.from(signature.match(/../g)!, (pair) =>
    parseInt(pair, 16),
  );
  return crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret),
    bytes,
    encoder.encode(raw),
  );
}
async function connect(url: string) { return neon(url); }
async function catalog(sql: SQL, all = false) {
  const rows =
    await sql`SELECT id,data,revision FROM amara_products WHERE ${all} OR (data->>'active')::boolean ORDER BY created DESC,id`;
  return rows.map((r) => ({
    ...r.data,
    id: r.id,
    revision: r.revision,
  })) as Product[];
}
async function gateway(e: Settings, path: string, body?: object) {
  const response = await fetch("https://api.razorpay.com/v1/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization:
        "Basic " + btoa(e.RAZORPAY_KEY_ID + ":" + e.RAZORPAY_KEY_SECRET),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error("gateway");
  return (await response.json()) as {
    id: string;
    amount: number;
    currency: string;
    order_id: string;
    status: string;
  };
}
async function capture(
  sql: SQL,
  p: {
    id: string;
    amount: number;
    order_id: string;
    currency: string;
    status: string;
  },
) {
  if (
    p.currency !== "INR" ||
    p.status !== "captured" ||
    !p.order_id ||
    !p.id ||
    !Number.isSafeInteger(p.amount)
  )
    throw Error("capture");
  const [row] =
    await sql`SELECT amara_capture(${p.order_id},${p.id},${p.amount}) AS status`;
  return row.status;
}
async function settle(sql: SQL, e: Settings, gid: string) {
  const [row] =
    await sql`SELECT id,items,owner_id,total,customer,status,reconciled FROM amara_orders WHERE gateway=${gid}`;
  if (!row || !paidStatus(row.status)) return;
  if (!row.reconciled) {
    await clearCart(e.DB, row.owner_id, row.items);
    await sql`UPDATE amara_orders SET reconciled=true WHERE gateway=${gid}`;
  }
  if (!e.RESEND_API_KEY || !e.MAIL_FROM || !e.DB || row.status !== "Paid")
    return;
  const db = e.DB;
  const sent = await db
    .prepare("SELECT status FROM mail_log WHERE id=$1")
    .bind(row.id)
    .first();
  if (sent?.status === "sent") return;
  try {
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + e.RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": "swathi-" + row.id,
      },
      body: JSON.stringify({
        from: e.MAIL_FROM,
        to: [row.customer.email],
        subject: "Swathi order " + row.id.slice(0, 8) + " confirmed",
        text:
          "Thank you for shopping with Swathi. We received ₹" +
          row.total +
          ". Your order reference is " +
          row.id +
          ". Sign in to view My orders. Contact " +
          e.SUPPORT_EMAIL +
          " for help.",
      }),
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
    });
    await db
      .prepare(
        "INSERT INTO mail_log (id,status) VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET status=excluded.status WHERE mail_log.status!='sent'",
      )
      .bind(row.id, result.ok ? "sent" : "failed")
      .run();
  } catch {
    console.warn("Order email delivery failed");
  }
}
export async function shop(request: Request, e: Settings) {
  try {
    const url = new URL(request.url),
      action = url.pathname.slice(5);
    const {
      DATABASE_URL: db,
      RAZORPAY_KEY_ID: key,
      RAZORPAY_KEY_SECRET: secret,
      RAZORPAY_WEBHOOK_SECRET: hook,
    } = e;
    if (request.method === "GET" && action.startsWith("images/")) {
      const images = e.IMAGES || imageStorage(e);
      if (!images) return error("Image unavailable.",404);
      const name = action.slice(7);
      const file =
        /^[a-f0-9-]{36}\.(jpeg|png|webp)$/.test(name) &&
        (await images.get(name));
      if (!file) return error("Image unavailable.", 404);
      return new Response(file.body, {
        headers: {
          "Content-Type":
            file.contentType || "application/octet-stream",
          "Cache-Control": "public,max-age=31536000,immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    // Production has one database and one image store; tests/local demo inject adapters.
    if (!e.DB && db) e = { ...e, DB: neonDatabase(db) };
    const who = await identity(request, e);
    const { email, uid, admin } = who;
    const demo = !db && !key && !secret && (authMode(e) === "demo" || !!e.DB);
    const store = e.DB;
    if (action.startsWith("admin/") && !admin)
      return error("Access denied.", 403);
    const config = {
      demo,
      admin,
      authMode: authMode(e),
      mobileLogin: authMode(e) === "demo",
      phone: who.phone,
      emailVerified: who.emailVerified,
      signupVerificationRequired: !skipSignupVerification(e),
      phoneVerified: who.phoneVerified,
      sms: false,
      email: uid ? email : "",
      mail: !!(e.RESEND_API_KEY && e.MAIL_FROM),
      connected: !!db,
      test: !key?.startsWith("rzp_live_"),
      contact: e.SUPPORT_EMAIL || "",
      seller: e.SELLER_DETAILS || "",
      returns: e.RETURN_POLICY || "",
      shipping: e.SHIPPING_POLICY || "",
      privacy: e.PRIVACY_POLICY || "",
      ready: !!(
        store &&
        db &&
        key &&
        secret &&
        hook &&
        managedConfigured(e) &&
        !skipSignupVerification(e) &&
        adminConfigured(e) &&
        mailConfigured(e) &&
        e.SUPPORT_EMAIL &&
        e.SELLER_DETAILS &&
        e.SHIPPING_POLICY &&
        e.RETURN_POLICY &&
        e.PRIVACY_POLICY &&
        e.OPEN_CHECKOUT === "true"
      ),
    };
    if (action === "store" && request.method === "GET") {
      const storeConfig = {
        ...config,
        storefront: (await storefrontSettings(e)).value,
      };
      const profile = await account(store, uid);
      const curated = (
        await getState<Collection[]>(
          store,
          demo ? "demo-collections" : "collections",
          [],
        )
      ).value;
      const collections = curated.filter(
        (x) =>
          (!demo || !retiredDemoCollectionIds.has(x.id)) && (admin || x.active),
      );
      if (profile) profile.email = email;
      if (!db) {
        const demoData = await getState(store, "demo", demoDefault);
        return json({
          config: storeConfig,
          profile,
          collections,
          products: demo
            ? demoData.value.products.filter((p) => admin || p.active)
            : [],
        });
      }
      const sql = await connect(db);
      await sql`SELECT amara_release()`;
      return json({
        config: storeConfig,
        profile,
        collections,
        products: await catalog(sql, admin),
      });
    }
    if (request.method !== "POST") return error("Unsupported method.", 405);
    if (action !== "webhook" && request.headers.get("origin") !== url.origin)
      return error("Request denied.", 403);
    if (action === "admin/upload") {
      const images = e.IMAGES || imageStorage(e);
      if (!images) return error("Image storage is not configured.",503);
      const path = await upload(request, images);
      return path
        ? json({ path })
        : error("Choose a JPG, WebP or PNG up to 4 MB.");
    }
    if (!request.headers.get("content-type")?.startsWith("application/json"))
      return error("Request denied.", 403);
    if (Number(request.headers.get("content-length")) > 65536)
      return error("Request too large.", 413);
    const raw = await request.text();
    if (raw.length > 65536) return error("Request too large.", 413);
    if (action === "webhook") {
      if (
        !hook ||
        !(await valid(
          hook,
          raw,
          request.headers.get("x-razorpay-signature") || "",
        ))
      )
        return error("Invalid signature.", 401);
      if (!db) return error("Payments unavailable.", 503);
      const event = JSON.parse(raw);
      if (event.event === "refund.processed") {
        const refund = event.payload.refund.entity;
        if (
          refund.status !== "processed" ||
          refund.currency !== "INR" ||
          !Number.isSafeInteger(refund.amount)
        )
          return error("Invalid refund.");
        const sql = await connect(db);
        await sql`SELECT swathi_refund(${refund.id},${refund.payment_id},${refund.amount})`;
      }
      if (["payment.captured", "order.paid"].includes(event.event)) {
        const p = event.payload.payment.entity;
        const sql = await connect(db);
        await capture(sql, p);
        await settle(sql, e, p.order_id);
      }
      return json({ ok: true });
    }
    const body = JSON.parse(raw);
    if (!store) return error("Storage is unavailable.", 403);
    if (action.startsWith("auth/"))
      return await auth(action.slice(5), body, request, e, who);
    if (action === "newsletter") {
      if (!(await storefrontSettings(e)).value.newsletterEnabled)
        return error("Email newsletter is currently disabled.", 410);
      const email = z
        .string()
        .trim()
        .max(254)
        .email()
        .transform((s) => s.toLowerCase())
        .parse(body.email);
      if (body.consent !== true)
        return error("Please confirm that you consent to receiving updates.");
      if (!demo && (!e.PRIVACY_POLICY || !e.SUPPORT_EMAIL))
        return error("Newsletter sign-up is not open yet.", 503);
      // Use durable rate limits for this public write endpoint.
      if (!(await throttle(store, request, "newsletter", email, 5)))
        return error("Too many requests. Try again in 15 minutes.", 429);
      await store
        .prepare(
          "INSERT INTO newsletter_subscribers(id,scope,email,created) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",
        )
        .bind(
          (demo ? "demo:" : "live:") + email,
          demo ? "demo" : "live",
          email,
          new Date().toISOString(),
        )
        .run();
      return json({ ok: true, demo });
    }
    if (action === "coupon") {
      const code = str(24).parse(body.code).toUpperCase();
      const offer = (await coupons(store)).value.find(
        (c) => c.active && c.code === code,
      );
      return offer ? json(offer) : error("This code is not valid.");
    }
    if (!uid) return error("Please sign in to continue.", 401);
    if (action === "admin/storefront") {
      const state = await storefrontSettings(e);
      if (
        body &&
        typeof body === "object" &&
        !Array.isArray(body) &&
        Object.keys(body).length === 0
      )
        return json({ ...state.value, revision: state.revision });
      const data = socialFields.parse(body);
      if (data.revision !== state.revision)
        return error("Settings changed. Reload this tab before editing.", 409);
      state.value = {
        whatsappUrl: socialUrl(data.whatsappUrl, "whatsapp"),
        instagramUrl: socialUrl(data.instagramUrl, "instagram"),
        newsletterEnabled: data.newsletterEnabled,
      };
      if (!(await putState(store, "storefront-settings", state)))
        return error("Settings changed. Reload this tab before editing.", 409);
      return json({ ...state.value, revision: state.revision + 1 });
    }
    if (action === "admin/newsletter") {
      return json(
        (
          await store
            .prepare(
              "SELECT email,created FROM newsletter_subscribers WHERE scope=$1 ORDER BY created DESC LIMIT 1000",
            )
            .bind(demo ? "demo" : "live")
            .all()
        ).results,
      );
    }
    if (action === "admin/collections") {
      const state = await getState<Collection[]>(
        store,
        demo ? "demo-collections" : "collections",
        [],
      );
      if (body.id) {
        if (!demo && !db)
          return error(
            "Configure inventory storage before publishing collections.",
            503,
          );
        const data = collectionFields.parse(body);
        if (demo && retiredDemoCollectionIds.has(data.id))
          return error(
            "This starter collection is retired. Create a new collection instead.",
            410,
          );
        const current = state.value.find((x) => x.id === data.id);
        if ((current?.revision || 0) !== data.revision)
          return error("Collection changed. Refresh and try again.", 409);
        if (!current && state.value.length >= 100)
          return error("Collection limit reached.");
        // Only assign valid product IDs. Hidden products can be curated but never become visible through a collection.
        const available = demo
          ? (await getState(store, "demo", demoDefault)).value.products
          : await catalog(await connect(db!), true);
        const ids = new Set(available.map((x) => x.id));
        if (data.productIds.some((id) => !ids.has(id)))
          return error("One or more products no longer exist.", 409);
        const next = { ...data, revision: data.revision + 1 };
        state.value = current
          ? state.value.map((x) => (x.id === data.id ? next : x))
          : [next, ...state.value];
        if (
          !(await putState(
            store,
            demo ? "demo-collections" : "collections",
            state,
          ))
        )
          return error("Collection changed. Refresh and try again.", 409);
      }
      return json(
        state.value.filter((c) => !demo || !retiredDemoCollectionIds.has(c.id)),
      );
    }
    if (action === "admin/customers")
      return json(
        (
          await store
            .prepare(
              authMode(e) === "managed"
                ? "SELECT a.name,a.email,a.created FROM accounts a JOIN managed_users c ON c.uid=a.uid WHERE a.uid<>$1 ORDER BY a.created DESC LIMIT 500"
                : "SELECT a.name,a.email,a.created FROM accounts a JOIN credentials c ON c.uid=a.uid WHERE a.uid<>$1 ORDER BY a.created DESC LIMIT 500",
            )
            .bind(uid)
            .all()
        ).results,
      );
    if (action === "admin/coupons") {
      const offers = await coupons(store);
      if (body.code) {
        const value = z
          .object({
            code: str(24).regex(/^[A-Z0-9-]{3,24}$/),
            percent: z.number().int().min(1).max(90),
            active: z.boolean(),
          })
          .parse(body);
        offers.value = [
          value,
          ...offers.value.filter((x) => x.code !== value.code),
        ];
        if (!(await putState(store, "coupons", offers)))
          return error("Reload offers and try again.", 409);
      }
      return json(offers.value);
    }
    const member = await account(store, uid);
    if (!action.startsWith("admin/") && !member)
      return error("Create your Swathi account first.", 403);
    if (action === "profile") {
      const data = profileFields.parse(body);
      await store
        .prepare("UPDATE accounts SET name=$1,email=$2,address=$3 WHERE uid=$4")
        .bind(
          data.name,
          email,
          data.address ? JSON.stringify(data.address) : null,
          uid,
        )
        .run();
      return json(await account(store, uid));
    }
    if (action === "sync") {
      const data = z
        .object({
          bag: itemList,
          saved: z.array(sku).max(300),
          version: z.number().int().positive(),
        })
        .parse(body);
      if (db && JSON.stringify(member!.bag) !== JSON.stringify(data.bag)) {
        const sql = await connect(db);
        await sql`SELECT amara_release()`;
        const [hold] =
          await sql`SELECT id FROM amara_orders WHERE owner_id=${uid} AND status='Pending' LIMIT 1`;
        if (hold)
          return error(
            "An order is in progress. Check My orders to resume payment.",
            409,
          );
      }
      const result = await store
        .prepare(
          "UPDATE accounts SET bag=$1,saved=$2,version=version+1 WHERE uid=$3 AND version=$4",
        )
        .bind(
          JSON.stringify(data.bag),
          JSON.stringify(data.saved),
          uid,
          data.version,
        )
        .run();
      if (!result.meta.changes)
        return error(
          "Your account changed on another device. Reload before continuing.",
          409,
        );
      return json({ version: data.version + 1 });
    }
    const conflict = () =>
      error("Inventory changed. Refresh before editing again.", 409);
    const orderChange = () =>
      z
        .object({
          id: ref,
          status: z.enum(["Paid", "Packed", "Shipped"]),
          tracking: str(150).optional(),
        })
        .parse(body);
    const requestChange = () =>
      z.object({ id: ref, request: z.enum(["Cancel", "Return"]) }).parse(body);
    const calc = async (base: number, code?: string) => {
      if (!code) return 0;
      const offer = (await coupons(store)).value.find(
        (x) => x.active && x.code === code,
      );
      return offer ? discountFor(base, offer) : -1;
    };
    if (demo) {
      const state = await getState(store, "demo", demoDefault);
      const { products, orders } = state.value;
      if (action === "admin/orders")
        return json(orders.map(({ owner, ...order }) => order));
      if (action === "orders")
        return json(
          orders.filter((o) => o.owner === uid).map(({ owner, ...o }) => o),
        );
      if (action === "admin/product") {
        const input = product.parse(body),
          index = products.findIndex((p) => p.id === input.id);
        if (input.revision !== (products[index]?.revision || 0))
          return conflict();
        input.revision++;
        if (index === -1) products.unshift(input);
        else products[index] = input;
        return (await putState(store, "demo", state))
          ? json(products)
          : conflict();
      }
      if (action === "admin/advance") {
        const { id, status, tracking } = orderChange();
        const order = orders.find(
          (o) => o.id === id && o.status === status && !o.request,
        );
        if (!order || (status === "Packed" && !tracking))
          return error("Check the order and tracking number.");
        order.status = nextStage[status];
        if (tracking) order.tracking = tracking;
      } else if (action === "request") {
        const data = requestChange();
        const order = orders.find(
          (o) => o.owner === uid && o.id === data.id && !o.request,
        );
        if (
          !order ||
          !(data.request === "Cancel"
            ? ["Paid", "Packed"].includes(order.status)
            : order.status === "Delivered")
        )
          return error("Order cannot be changed.");
        order.request = data.request;
      } else if (action === "admin/resolve") {
        const order = orders.find(
          (o) => o.id === ref.parse(body.id) && o.request,
        );
        if (!order) return conflict();
        if (body.approve === true) {
          order.status = "Refunded";
          order.refunded = order.total * 100;
          for (const l of order.items) {
            const p = products.find((x) => x.id === l.id);
            if (p) {
              p.stock[l.size] = (p.stock[l.size] || 0) + l.qty;
              p.revision++;
            }
          }
        }
        delete order.request;
      } else if (action === "demo") {
        const { id, items, total, code } = checkout.parse(body);
        if (orders.some((o) => o.id === id))
          return error("Order already submitted.", 409);
        let lines;
        try {
          lines = priceCart(items, products);
        } catch {
          return conflict();
        }
        const base = subtotal(lines),
          discount = await calc(base, code);
        if (discount < 0 || base + shipping(base) - discount !== total)
          return error("Review your order total.");
        for (const l of lines) {
          const p = products.find((p) => p.id === l.id)!;
          p.stock[l.size] -= l.qty;
          p.revision++;
        }
        orders.unshift({
          owner: uid,
          id,
          items: lines,
          total,
          discount,
          code,
          status: "Paid",
          created: new Date().toISOString(),
        });
        if (!(await putState(store, "demo", state))) return conflict();
        await clearCart(store, uid, lines);
        return json({ products: products.filter((p) => admin || p.active) });
      } else return error("Live checkout is disabled.", 403);
      return (await putState(store, "demo", state))
        ? json({ ok: true })
        : conflict();
    }
    if (!db) return error("Store not configured.", 503);
    const sql = await connect(db);
    if (action === "request") {
      const data = requestChange();
      const allowed =
        data.request === "Cancel" ? ["Paid", "Packed"] : ["Delivered"];
      const result =
        await sql`UPDATE amara_orders SET request=${data.request} WHERE id=${data.id} AND owner_id=${uid} AND request IS NULL AND status=ANY(${allowed}::text[]) RETURNING id`;
      return result.length
        ? json({ ok: true })
        : error("Order cannot be changed.");
    }
    if (action === "admin/resolve") {
      const id = ref.parse(body.id);
      if (body.approve)
        return error(
          "Process the refund in Razorpay. The signed webhook confirms completion.",
        );
      await sql`UPDATE amara_orders SET request=NULL WHERE id=${id}`;
      return json({ ok: true });
    }
    if (action === "admin/orders") {
      return json(
        await sql`SELECT id,created,status,items,total,customer,tracking,payment,discount,code,request,refunded FROM amara_orders WHERE status!='Expired' ORDER BY created DESC`,
      );
    }
    if (action === "admin/product") {
      const { id, revision, ...fields } = product.parse(body);
      const result = revision
        ? await sql`UPDATE amara_products SET data=${JSON.stringify(fields)}::jsonb,revision=revision+1 WHERE id=${id} AND revision=${revision} RETURNING id`
        : await sql`INSERT INTO amara_products(id,data) VALUES(${id},${JSON.stringify(fields)}::jsonb) ON CONFLICT DO NOTHING RETURNING id`;
      if (!result.length)
        return error("Inventory changed. Refresh before editing again.", 409);
      return json(await catalog(sql, true));
    }
    if (action === "admin/advance") {
      const { id, status, tracking } = z
        .object({
          id: ref,
          status: z.enum(["Paid", "Packed", "Shipped"]),
          tracking: str(150).optional(),
        })
        .parse(body);
      if (status === "Packed" && !tracking)
        return error("Add the carrier and tracking number.");
      const result =
        await sql`UPDATE amara_orders SET status=${nextStage[status]},tracking=coalesce(${tracking || null},tracking) WHERE id=${id} AND status=${status} AND request IS NULL RETURNING id`;
      return result.length
        ? json({ ok: true })
        : error("Order status changed. Refresh to continue.", 409);
    }
    if (action === "orders") {
      await sql`SELECT amara_release()`;
      return json(
        await sql`SELECT id,created,status,items,total,tracking,discount,code,request,refunded FROM amara_orders WHERE owner_id=${uid} ORDER BY created DESC LIMIT 200`,
      );
    }
    if (action === "resume") {
      if (!config.ready) return error("Payments are currently closed.", 503);
      const id = ref.parse(body.id);
      await sql`SELECT amara_release()`;
      const [order] =
        await sql`SELECT id,total,customer,gateway FROM amara_orders WHERE id=${id} AND owner_id=${uid} AND status='Pending'`;
      if (!order?.gateway)
        return error("Check My orders for the latest status.", 409);
      return json({
        key,
        customer: order.customer,
        order_id: order.gateway,
        amount: order.total * 100,
      });
    }
    if (action === "checkout") {
      if (!who.emailVerified)
        return error("Verify your email in My account before paying.", 403);
      if (!config.ready) return error("Checkout is currently closed.", 503);
      const { id, items, customer, total, code } = checkout.parse(body);
      if (customer.email.trim().toLowerCase() !== email)
        return error("Use your signed-in email at checkout.");
      if (JSON.stringify(member!.bag) !== JSON.stringify(items))
        return error("Refresh your bag before paying.", 409);
      await sql`SELECT amara_release()`;
      const [prior] =
        await sql`SELECT id,status,gateway,total FROM amara_orders WHERE owner_id=${uid} AND (id=${id} OR status='Pending') ORDER BY created DESC LIMIT 1`;
      if (prior)
        return error(
          "An order already exists. Check My orders to resume payment.",
          409,
        );
      let lines;
      try {
        lines = priceCart(items, await catalog(sql));
      } catch {
        return error("Stock changed. Refresh your bag.", 409);
      }
      const base = subtotal(lines);
      const discount = await calc(base, code);
      if (discount < 0 || total !== base + shipping(base) - discount)
        return error("Prices changed. Refresh your bag.", 409);
      const client = await crypto.subtle.sign(
        "HMAC",
        await hmacKey(secret!),
        encoder.encode(
          request.headers.get("cf-connecting-ip") || customer.phone,
        ),
      );
      const visitor = btoa(String.fromCharCode(...new Uint8Array(client)));
      await sql.transaction([
        sql`SELECT amara_reserve(${id},${JSON.stringify(lines)}::jsonb,${JSON.stringify(customer)}::jsonb,${total},${visitor})`,
        sql`UPDATE amara_orders SET owner_id=${uid},code=${code || null},discount=${discount} WHERE id=${id}`,
      ]);
      try {
        const order = await gateway(e, "orders", {
          amount: total * 100,
          currency: "INR",
          receipt: id,
        });
        if (
          !order.id ||
          order.amount !== total * 100 ||
          order.currency !== "INR"
        )
          throw Error("invalid");
        await sql`UPDATE amara_orders SET gateway=${order.id} WHERE id=${id}`;
        return json({ key, order_id: order.id, amount: order.amount });
      } catch {
        await sql`SELECT amara_release(${id})`;
        return error("Could not start Razorpay. No charge was made.", 502);
      }
    }
    if (action === "verify" && secret) {
      const {
        id,
        razorpay_payment_id: pid,
        razorpay_signature: sig,
      } = z
        .object({
          id: ref,
          razorpay_payment_id: str().regex(/^pay_[a-zA-Z0-9]+$/),
          razorpay_signature: str(),
        })
        .parse(body);
      const [order] =
        await sql`SELECT gateway FROM amara_orders WHERE id=${id} AND owner_id=${uid}`;
      if (
        !order?.gateway ||
        !(await valid(secret, order.gateway + "|" + pid, sig))
      )
        return error("Invalid payment signature.", 401);
      const p = await gateway(e, "payments/" + pid);
      if (p.id !== pid || p.order_id !== order.gateway)
        return error("Payment mismatch.", 409);
      if (p.status !== "captured") return json({ status: "Pending" });
      const status = await capture(sql, p);
      await settle(sql, e, p.order_id);
      return json({ status });
    }
    return error("Unknown action.", 404);
  } catch (err) {
    if (err instanceof z.ZodError || err instanceof SyntaxError)
      return error("Please check all submitted fields.");
    if (new URL(request.url).pathname.startsWith("/api/auth/"))
      return error("Account service temporarily unavailable (" + authBackendReference(err) + ").", 503);
    if (err instanceof Error && err.message.includes("checkout limit"))
      return error("Too many attempts. Try again in 10 minutes.", 429);
    if (err instanceof Error && err.message.includes("stock changed"))
      return error("Stock changed. Refresh your bag.", 409);
    return error(
      "Unable to complete the request. Check your orders before trying again.",
      503,
    );
  }
}
