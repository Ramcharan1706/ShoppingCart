"use client";
import { useState, useEffect } from "react";
import { ChevronDown, Plus, Check, Minus } from "lucide-react";
import {
  categories,
  money,
  nextStage,
  type Order,
  type Config,
  type Coupon,
  type Product,
  type Collection,
  type StorefrontSettings,
} from "./catalog";
import { api, message } from "./client";
import { CollectionManager } from "./collections-admin";
import { StorefrontManager } from "./storefront-settings";
export function Orders({
  orders,
  advance,
  requestUpdate,
  resolve,
  resume,
}: {
  resume?: (o: Order) => void;
  requestUpdate?: (o: Order, request: string) => Promise<void>;
  resolve?: (o: Order, approve: boolean) => Promise<void>;
  orders: Order[];
  advance?: (o: Order, t?: string) => Promise<void>;
}) {
  return (
    <div className="orders">
      {orders.map((o) => (
        <details key={o.id}>
          <summary>
            <div>
              <strong>#{o.id.slice(0, 8).toUpperCase()}</strong> ·{" "}
              {new Date(o.created).toLocaleDateString("en-IN")}
              <br />
              {money(o.total)} ·{" "}
              {o.status === "Review" ? "Needs review" : o.status}
            </div>
            <ChevronDown size={18} />
          </summary>
          {o.items.map((l) => (
            <div className="spread" key={l.id + l.size}>
              {l.name} · {l.size} × {l.qty}
              <span>{money(l.qty * l.price)}</span>
            </div>
          ))}
          {o.customer && (
            <p>
              {o.customer.name} · {o.customer.phone}
              <br />
              {o.customer.email}
              <br />
              {o.customer.street}, {o.customer.city}, {o.customer.state}{" "}
              {o.customer.pin}
            </p>
          )}
          {resume && o.status === "Pending" && (
            <button className="secondary" onClick={() => resume(o)}>
              Resume payment
            </button>
          )}
          {o.tracking && <p>Tracking · {o.tracking}</p>}
          <small>Reference · {o.id}</small>
          {o.payment && <small>Razorpay · {o.payment}</small>}
          {o.status === "Review" && (
            <p>
              Late payment received. Check stock and contact support before
              proceeding.
            </p>
          )}
          {!!o.discount && (
            <p>
              {o.code} · Saved {money(o.discount)}
            </p>
          )}
          {!!o.refunded && <p>Refunded {money(o.refunded / 100)}</p>}
          {o.request ? (
            <div className="hint">
              {o.request} requested
              {resolve && (
                <div className="spread">
                  <a href="https://dashboard.razorpay.com/" target="_blank" rel="noreferrer">Process in Razorpay</a>
                  <button className="under" onClick={() => resolve(o, false)}>
                    Decline request
                  </button>
                </div>
              )}
            </div>
          ) : (
            requestUpdate &&
            ["Paid", "Packed", "Delivered"].includes(o.status) && (
              <button
                className="under"
                onClick={() =>
                  requestUpdate(
                    o,
                    o.status === "Delivered" ? "Return" : "Cancel",
                  )
                }
              >
                {o.status === "Delivered"
                  ? "Request return"
                  : "Request cancellation"}
              </button>
            )
          )}
          {!advance && !["Expired", "Pending"].includes(o.status) && (
            <button
              className="under receipt"
              onClick={() => receipt(o)}
            >
              Download receipt
            </button>
          )}
          {advance && !o.request && nextStage[o.status] && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                advance(
                  o,
                  new FormData(e.currentTarget).get("tracking")?.toString(),
                );
              }}
            >
              {o.status === "Packed" && (
                <label>
                  Courier and tracking number
                  <input name="tracking" required maxLength={150} />
                </label>
              )}
              <button className="secondary">
                Mark as {nextStage[o.status].toLowerCase()}
              </button>
            </form>
          )}
        </details>
      ))}
    </div>
  );
}
type Props = {
  config: Config;
  products: Product[];
  storeCatalog: (p: Product[]) => void;
  collections: Collection[];
  storeCollections: (c: Collection[]) => void;
  storeSettings: (s: StorefrontSettings) => void;
  go: (s: string) => void;
};
export function Admin({
  config: c,
  products,
  storeCatalog,
  collections,
  storeCollections,
  storeSettings,
  go,
}: Props) {
  const [selectedTab, set] = useState("Products"),
    [list, update] = useState<Order[]>([]),
    [customers, people] = useState<
      { name: string; email: string; created: string }[]
    >([]),
    [offers, changeOffers] = useState<Coupon[]>([]),
    [subscribers, setSubscribers] = useState<
      { email: string; created: string }[]
    >([]),
    [edit, pick] = useState<Product | null>(null),
    [status, say] = useState(""),
    [busy, wait] = useState(false),
    [q, query] = useState(""),
    [connections, setConnections] = useState<Record<string,string>>({}),
    [checking, setChecking] = useState(false);
  const owner = c.role === "owner";
  const ownerTabs = ["Admin access", "Store settings", "Launch checks"];
  const tab = !owner && ownerTabs.includes(selectedTab) ? "Products" : selectedTab;
  async function refresh() {
    try {
      if (c.admin) update(await api("admin/orders", {}));
    } catch (e) {
      say(message(e));
    }
  }
  useEffect(() => {
    let current = true;
    if (c.admin)
      api("admin/orders", {})
        .then((data) => {
          if (current) update(data);
        })
        .catch((e) => {
          if (current) say(message(e));
        });
    return () => {
      current = false;
    };
  }, [c.admin]);
  if (!c.admin) return null;
  const paid = list.filter((o) =>
    [
      "Paid",
      "Packed",
      "Shipped",
      "Delivered",
      "Review",
      "Partially refunded",
    ].includes(o.status),
  );
  const units = (p: Product) =>
    Object.values(p.stock).reduce((a, b) => a + b, 0);
  function switchTab(t: string) {
    say("");
    pick(null);
    set(t);
    query("");
    if (t === "Orders") refresh();
    if (t === "Customers")
      api("admin/customers", {})
        .then(people)
        .catch((e) => say(message(e)));
    if (t === "Coupons") coupon();
    if (t === "Collections")
      api("admin/collections", {})
        .then(storeCollections)
        .catch((e) => say(message(e)));
    if (t === "Newsletter")
      api("admin/newsletter", {})
        .then(setSubscribers)
        .catch((e) => say(message(e)));
  }
  async function checkConnections() {
    setChecking(true);
    say("");
    try { setConnections(await api("admin/connections", {})); }
    catch(e) { say(message(e)); }
    finally { setChecking(false); }
  }
  async function coupon(data?: Coupon) {
    try {
      changeOffers(await api("admin/coupons", data || {}));
      if (data) say("Coupon saved.");
    } catch (e) {
      say(message(e));
    }
  }
  async function resolve(o: Order, approve: boolean) {
    try {
      await api("admin/resolve", { id: o.id, approve });
      await refresh();
      if (approve) storeCatalog((await api("store")).products);
      say("Request updated.");
    } catch (e) {
      say(message(e));
    }
  }
  async function save(p: Product) {
    if (busy) return;
    wait(true);
    say("");
    try {
      const next = await api("admin/product", p);
      storeCatalog(next);
      pick(null);
      say("Product saved.");
    } catch (e) {
      say(message(e));
    } finally {
      wait(false);
    }
  }
  async function advance(o: Order, tracking?: string) {
    if (busy) return;
    wait(true);
    try {
      await api("admin/advance", { id: o.id, status: o.status, tracking });
      await refresh();
      say("Order updated.");
    } catch (e) {
      say(message(e));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="admin">
      <div className="spread">
        <h2>{owner ? "Owner dashboard" : "Admin dashboard"}</h2>
        <button className="under" onClick={() => go("Home")}>
          View shop
        </button>
      </div>
      <div className="metrics">
        {[
          [
            "Sales",
            money(
              paid.reduce((a, b) => a + b.total - (b.refunded || 0) / 100, 0),
            ),
          ],
          ["Paid orders", paid.length],
          [
            "To fulfil",
            paid.filter((o) => ["Paid", "Packed"].includes(o.status)).length,
          ],
          ["Active pieces", products.filter((p) => p.active).length],
        ].map(([k, v]) => (
          <div key={k}>
            {k}
            <h2>{v}</h2>
          </div>
        ))}
      </div>
      <div className="tabs">
        {[
          "Products",
          "Collections",
          "Orders", "Customers",
          "Coupons",
          ...(c.storefront?.newsletterEnabled ? ["Newsletter"] : []),
          "Insights",
          ...(owner ? ownerTabs : []),
        ].map((t) => (
          <button
            key={t}
            className={tab === t ? "chosen" : ""}
            onClick={() => switchTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {status && (
        <p className="hint" role="status">
          {status}
        </p>
      )}
      {tab === "Collections" && (
        <CollectionManager
          collections={collections}
          products={products}
          onChange={storeCollections}
        />
      )}
      {owner && tab === "Admin access" && <AdminAccess />}
      {owner && tab === "Store settings" && (
        <StorefrontManager onChange={storeSettings} />
      )}
      {tab === "Newsletter" && c.storefront?.newsletterEnabled && (
        <div>
          <div className="spread">
            <h3>{subscribers.length} newsletter subscribers</h3>
            <button
              className="secondary"
              disabled={!subscribers.length}
              onClick={() =>
                download(
                  "swathi-newsletter.csv",
                  "Email,Subscribed\n" +
                    subscribers
                      .map((x) =>
                        [x.email, x.created]
                          .map(
                            (v) =>
                              '"' +
                              (/^[=+@-]/.test(v) ? "'" + v : v).replaceAll(
                                '"',
                                '""',
                              ) +
                              '"',
                          )
                          .join(","),
                      )
                      .join("\n"),
                  "text/csv",
                )
              }
            >
              Export subscribers
            </button>
          </div>
          <p className="hint">
            Use only for consented Swathi updates. Honour unsubscribe and privacy requests.{" "}
            No automated campaigns are sent.
          </p>
          {subscribers.map((x) => (
            <div className="customer" key={x.email}>
              <strong>{x.email}</strong>
              <small>{new Date(x.created).toLocaleDateString("en-IN")}</small>
            </div>
          ))}
        </div>
      )}
      {tab === "Customers" && (
        <>
          <input
            type="search"
            aria-label="Find customer"
            placeholder="Find a customer"
            onChange={(e) => query(e.target.value)}
          />
          {customers
            .filter((p) =>
              (p.name + " " + p.email).toLowerCase().includes(q.toLowerCase()),
            )
            .map((customer, i) => (
              <div key={i} className="customer">
                <strong>{customer.name}</strong>
                <span>{customer.email}</span>
                <small>
                  Joined{" "}
                  {new Date(customer.created).toLocaleDateString("en-IN")}
                </small>
              </div>
            ))}
          {!customers.length && <p>No accounts yet.</p>}
        </>
      )}
      {tab === "Coupons" && (
        <>
          <form
            className="editor"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              coupon({
                code: String(f.get("code")).toUpperCase(),
                percent: Number(f.get("percent")),
                active: true,
              });
              e.currentTarget.reset();
            }}
          >
            <h3>Create or update a coupon</h3>
            <label>
              Code
              <input name="code" required pattern="[A-Za-z0-9\-]{3,24}" />
            </label>
            <label>
              Discount (%)
              <input required name="percent" type="number" min="1" max="90" />
            </label>
            <button className="primary">Save coupon</button>
          </form>
          {offers.map((v) => (
            <div className="customer" key={v.code}>
              {v.code} · {v.percent}% off
              <button
                className="under"
                onClick={() => coupon({ ...v, active: !v.active })}
              >
                {v.active ? "Disable" : "Enable"}
              </button>
            </div>
          ))}
        </>
      )}
      {tab === "Insights" && (
        <>
          <h3>Sales by month</h3>
          {paid.length === 0 && <p>No paid orders yet.</p>}
          {[...new Set(paid.map((o) => String(o.created).slice(0, 7)))].map(
            (month) => (
              <p className="customer" key={month}>
                {month}{" "}
                <strong>
                  {money(
                    paid
                      .filter((o) => String(o.created).startsWith(month))
                      .reduce(
                        (n, o) => n + o.total - (o.refunded || 0) / 100,
                        0,
                      ),
                  )}
                </strong>
              </p>
            ),
          )}
          <h3>Low stock · 2 or fewer</h3>
          {products.flatMap((p) =>
            Object.entries(p.stock)
              .filter(([, n]) => n <= 2)
              .map(([size, n]) => (
                <p className="customer" key={p.id + size}>
                  {p.name} · {size}
                  <strong>{n} left</strong>
                </p>
              )),
          )}
        </>
      )}
      {tab === "Products" &&
        (edit ? (
          <Editor p={edit} save={save} cancel={() => pick(null)} busy={busy} />
        ) : (
          <>
            <div className="spread">
              <input
                aria-label="Find product"
                placeholder="Find a product"
                value={q}
                onChange={(e) => query(e.target.value)}
              />
              <button
                className="primary"
                onClick={() => {
                  say("");
                  pick({
                    category: categories[0],
                    active: false,
                    image: "",
                    id: crypto.randomUUID(),
                    name: "",
                    description: "",
                    price: 0,
                    stock: { "One size": 0 },
                    revision: 0,
                  });
                }}
              >
                <Plus size={17} />
                Add product
              </button>
            </div>
            {products
              .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
              .map((p) => (
                <div className="adminRow" key={p.id}>
                  <img src={p.image} alt="" />
                  <div>
                    <strong>{p.name}</strong>
                    <small>
                      {money(p.price)} · {units(p)} in stock ·{" "}
                      {p.active ? "Visible" : "Hidden"}
                    </small>
                  </div>
                  <button
                    className="under"
                    onClick={() => {
                      say("");
                      pick(p);
                      window.scrollTo(0, 200);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    disabled={busy}
                    onClick={() => save({ ...p, active: !p.active })}
                  >
                    {p.active ? "Hide" : "Show"}
                  </button>
                </div>
              ))}
            {!products.length && <p>Start by adding your first product.</p>}
          </>
        ))}
      {tab === "Orders" && (
        <>
          <input
            aria-label="Find order"
            placeholder="Find by reference, status, name or phone"
            onChange={(e) => query(e.target.value)}
          />
          <button
            className="under receipt"
            onClick={() =>
              download(
                "swathi-orders.csv",
                [
                  "Reference,Date,Status,Total INR,Refund INR,Discount INR",
                  ...list.map((o) =>
                    [
                      o.id,
                      o.created,
                      o.status,
                      o.total,
                      (o.refunded || 0) / 100,
                      o.discount || 0,
                    ].join(","),
                  ),
                ].join("\r\n"),
                "text/csv",
              )
            }
          >
            Export orders & sales
          </button>
          <Orders
            resolve={resolve}
            orders={list.filter((o) =>
              [o.id, o.status, o.customer?.name, o.customer?.phone]
                .join(" ")
                .toLowerCase()
                .includes(q.toLowerCase()),
            )}
            advance={advance}
          />
          {!list.length && <p>No orders yet.</p>}
        </>
      )}
      {owner && tab === "Launch checks" && (
        <div className="checks">
          <p>
            Review production settings and check the real provider connections without creating orders or sending email.
          </p>
          {[
            [c.connected, "Neon database connected"],
            [owner && c.emailVerified, "Owner identity verified"],
            [c.mail, "Order confirmation email settings"],
            [c.authMode === "managed", "Managed authentication configured"],
            [c.storageConfigured, "Neon object storage configured"],
            [
              products.some((p) => p.active && units(p) > 0),
              "Inventory available in Neon",
            ],
            [c.seller && c.contact, "Seller and support information"],
            [
              c.returns && c.privacy && c.shipping,
              "Shipping, return and privacy policies",
            ],
            [c.ready, "Payment credentials supplied and checkout enabled"],
            [c.livePayments, "Live Razorpay key selected"],
          ].map(([ok, k]) => (
            <p key={String(k)}>
              {ok ? <Check /> : <Minus />}
              {k} · {ok ? "Ready" : "Pending"}
            </p>
          ))}
          <button className="secondary" disabled={checking} onClick={checkConnections}>
            {checking ? "Checking connections…" : "Check live connections"}
          </button>
          {Object.entries(connections).map(([key,value]) => (
            <p key={key}><strong>{({database:"Neon database",auth:"Neon Auth",storage:"Neon Storage",razorpay:"Razorpay live API",email:"Resend email",webhook:"Razorpay webhook"} as Record<string,string>)[key]}</strong> · {value}</p>
          ))}
          <small>Read-only checks do not establish successful payment capture, webhook delivery or email delivery.</small>
        </div>
      )}
    </div>
  );
}
type AccessData = {
  owner: { email:string };
  admins: {uid:string; email:string; grantId:string; grantedAt:string}[];
};
function AdminAccess() {
  const [data,setData] = useState<AccessData|null>(null);
  const [email,setEmail] = useState("");
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  useEffect(() => {
    let mounted=true;
    api("admin/access",{action:"list"}).then((result:AccessData) => {
      if(mounted) setData(result);
    }).catch(e => { if(mounted) setError(message(e)); })
      .finally(() => { if(mounted) setBusy(false); });
    return () => { mounted=false; };
  },[]);
  async function updateAccess(input:Record<string,string>, success="") {
    if(busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setData(await api("admin/access",input));
      setNotice(success);
      if(input.action==="grant") setEmail("");
    } catch(e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="checks">
      <h3>Manage administrators</h3>
      <p>Only the owner can grant or remove access. Ask the person to create an account, verify their email and sign in once before adding them.</p>
      {data && <div className="customer"><strong>{data.owner.email}</strong><small>Owner · Full access</small></div>}
      <form className="editor" onSubmit={e=>{
        e.preventDefault();
        void updateAccess({action:"grant",email:email.trim()},"Admin access granted. Ask them to sign out and sign in again.");
      }}>
        <label>Administrator email
          <input type="email" autoComplete="off" value={email} onChange={e=>setEmail(e.target.value)} required maxLength={254} placeholder="name@example.com"/>
        </label>
        <button className="primary" disabled={busy || !data || !email.trim()}>Grant admin access</button>
      </form>
      <div className="spread">
        <h3>Administrators{data ? " (" + data.admins.length + ")" : ""}</h3>
        <button type="button" className="under" disabled={busy} onClick={()=>void updateAccess({action:"list"})}>Refresh</button>
      </div>
      {busy && !data && <p>Loading access…</p>}
      {error && <p className="alert" role="alert">{error}</p>}
      {notice && <p className="hint" role="status">{notice}</p>}
      {data && !data.admins.length && <p>No additional administrators yet.</p>}
      {data?.admins.map(admin=>(
        <div className="customer" key={admin.uid}>
          <div><strong>{admin.email}</strong><small>Admin · Added {new Date(admin.grantedAt).toLocaleDateString("en-IN")}</small></div>
          <button type="button" className="under" disabled={busy} onClick={()=>{
            if(window.confirm("Remove admin access for " + admin.email + "? Their customer account and orders will remain." ))
              void updateAccess({action:"revoke",uid:admin.uid,grantId:admin.grantId},"Administrator access revoked.");
          }}>Remove access</button>
        </div>
      ))}
      <small>Admins can manage products, stock, collections, coupons, orders, customers, subscriptions and sales. They cannot manage access, storefront settings or provider connections.</small>
    </div>
  );
}
function Editor({
  p,
  save,
  cancel,
  busy,
}: {
  p: Product;
  save: (p: Product) => void;
  cancel: () => void;
  busy: boolean;
}) {
  const [image, setImage] = useState(p.image),
    [gallery, setGallery] = useState((p.gallery || []).join("\n")),
    [uploading, upload] = useState(false);
  async function addImage(file: File) {
    upload(true);
    try {
      if (file.size > 4194304) throw Error("Image must be under 4 MB.");
      const res = await fetch("/api/admin/upload", {
        method: "POST",
        body: file,
      });
      const data = (await res.json()) as { path: string; error?: string };
      if (!res.ok || !data.path)
        throw Error(data.error || "Image upload failed.");
      if (!image) setImage(data.path);
      else setGallery((g) => [g, data.path].filter(Boolean).join("\n"));
      warn("");
    } catch (e) {
      warn(message(e));
    } finally {
      upload(false);
    }
  }
  const [rows, change] = useState(Object.entries(p.stock)),
    [error, warn] = useState("");
  return (
    <form
      className="editor"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget),
          get = (k: string) => String(data.get(k)).trim();
        const stock = Object.fromEntries(rows.map(([s, n]) => [s.trim(), n]));
        if (
          Object.keys(stock).length !== rows.length ||
          Object.keys(stock).some((k) => !k || k in Object.prototype)
        )
          return warn("Enter a unique name for every size.");
        if (
          !get("image").startsWith("/api/images/") &&
          !/^\/[\w-]+\.webp$/.test(get("image")) &&
          !/^https:\/\/\S+/.test(get("image"))
        )
          return warn("Use an HTTPS image URL or a bundled image.");
        if (!get("name") || !get("description"))
          return warn("Enter a product name and description.");
        save({
          ...p,
          name: get("name"),
          category: get("category") as Product["category"],
          image: get("image"),
          gallery: gallery
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
          color: get("color") || undefined,
          collection: get("collection") || undefined,
          price: Number(get("price")),
          description: get("description"),
          stock,
          active: data.has("active"),
        });
      }}
    >
      <h3>{p.revision ? "Edit product" : "New product"}</h3>
      <label>
        Product name
        <input name="name" defaultValue={p.name} maxLength={120} required />
      </label>
      <label>
        Collection
        <div className="select">
          <select name="category" defaultValue={p.category}>
            {categories.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <ChevronDown />
        </div>
      </label>
      <label>
        Price in ₹
        <input
          name="price"
          type="number"
          min="1"
          max="500000"
          defaultValue={p.price || ""}
          required
        />
      </label>
      <label>
        Upload a photo · JPG, PNG or WebP, max 4 MB
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          disabled={uploading}
          onChange={(e) => {
            if (e.target.files?.[0]) addImage(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </label>
      <label>
        Colour
        <input name="color" defaultValue={p.color} maxLength={40} />
      </label>
      <label>
        Style group · same name links colour variants
        <input name="collection" defaultValue={p.collection} maxLength={80} />
      </label>
      <label>
        Additional photos · up to 6 URLs, one per line
        <textarea
          value={gallery}
          onChange={(e) => setGallery(e.target.value)}
        />
      </label>
      <label>
        Image URL
        <input
          name="image"
          value={image}
          onChange={(e) => setImage(e.target.value)}
          maxLength={1024}
          required
          placeholder="https://…"
        />
      </label>
      <label>
        Description
        <textarea
          name="description"
          defaultValue={p.description}
          maxLength={1200}
          required
        />
      </label>
      <h3>Size and available units</h3>
      {rows.map(([s, n], i) => (
        <div key={i} className="spread">
          <input
            required
            aria-label="Size"
            maxLength={20}
            pattern="[A-Za-z0-9 .\-]+"
            value={s}
            onChange={(e) =>
              change(rows.map((r, j) => (j === i ? [e.target.value, n] : r)))
            }
          />
          <input
            aria-label="Units"
            required
            type="number"
            min="0"
            max="100000"
            value={n}
            onChange={(e) =>
              change(
                rows.map((r, j) => (j === i ? [s, Number(e.target.value)] : r)),
              )
            }
          />
          <button
            type="button"
            disabled={rows.length < 2}
            onClick={() => change(rows.filter((_, j) => i !== j))}
          >
            Remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="under"
        disabled={rows.length >= 30}
        onClick={() => change([...rows, ["", 0]])}
      >
        Add size
      </button>
      <label>
        <input type="checkbox" name="active" defaultChecked={p.active} />{" "}
        Visible in store
      </label>
      {error && <p className="alert">{error}</p>}
      <div className="spread">
        <button className="primary" disabled={busy || uploading}>
          Save product
        </button>
        <button type="button" onClick={cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
function download(name: string, body: string, type: string) {
  const a = document.createElement("a");
  const url = URL.createObjectURL(
    new Blob([body], { type: type + ";charset=utf-8" }),
  );
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function receipt(o: Order) {
  const base = o.items.reduce((n, l) => n + l.price * l.qty, 0);
  const body = [
    "SWATHI",
    "ORDER RECEIPT",
    o.id,
    new Date(o.created).toLocaleDateString("en-IN"),
    o.status,
    "",
    ...o.items.map(
      (i) =>
        i.name +
        " / " +
        i.size +
        " × " +
        i.qty +
        "   " +
        money(i.price * i.qty),
    ),
    "",
    "Subtotal " + money(base),
    "Discount " + money(o.discount || 0),
    "Shipping " + money(o.total + (o.discount || 0) - base),
    "Total " + money(o.total),
    "Refunded " + money((o.refunded || 0) / 100),
  ].join("\n");
  download("Swathi-" + o.id.slice(0, 8) + ".txt", body, "text/plain");
}
