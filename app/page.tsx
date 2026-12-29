"use client";
import { useState, useEffect, useRef, type ReactNode } from "react";
import {
  Heart,
  UserRound,
  ShoppingBag,
  Search,
  Menu,
  X,
  ChevronDown,
  Minus,
  Plus,
  Truck,
  Check,
  Trash2,
  Package,
  SlidersHorizontal,
  Store,
  LockKeyhole,
  Mail,
} from "lucide-react";
import {
  categories,
  preview,
  single,
  shipping,
  money,
  priceCart,
  subtotal,
  type Config,
  type Collection,
  type StorefrontSettings,
  type Product,
  type Order,
  type Item,
  type Address,
} from "./catalog";
import { api, read, write, message } from "./client";
import { Profile, AddressFields } from "./account";
import { discountFor, paidStatus, type Coupon, type Account } from "./catalog";
import { Admin, Orders } from "./management";
import {
  CustomCollections,
  Newsletter,
  Community,
  useEditorialMotion,
} from "./editorial";
const links = ["New In", ...categories];
const policies = [
  "Shipping & delivery",
  "Returns & refunds",
  "Privacy policy",
  "Contact us",
];
const same = (a: Item, b: Item) => a.id === b.id && a.size === b.size;
const icon = { size: 23, strokeWidth: 1.55 };
function Accent() {
  return (
    <svg className="accent" viewBox="0 0 56 14" aria-hidden="true">
      <path d="M0 7h44" stroke="currentColor" strokeWidth=".8" />
      <path
        d="M49 1Q50 6 55 7Q50 8 49 13Q48 8 43 7Q48 6 49 1"
        fill="currentColor"
      />
    </svg>
  );
}
function Title({ children }: { children: ReactNode }) {
  return (
    <h2 className="title">
      <Accent />
      {children}
      <Accent />
    </h2>
  );
}
function Hero({ go }: { go: (s: string) => void }) {
  return (
    <section aria-label="Shop Swathi" className="hero editorial-hero">
      <div className="heroArt">
        <img
          className="heroImage"
          src="/editorial-hero.webp"
          alt="Wine and gold occasionwear"
          fetchPriority="high"
        />
        <img
          className="floating-jewel"
          src="/editorial-jhumka.webp"
          alt=""
          aria-hidden="true"
        />
      </div>
      <div className="heroCopy">
        <div className="eyebrow">Dresses & jewellery</div>
        <h1>
          Find your <em>perfect style.</em>
        </h1>
        <p>Explore dresses, jewellery and accessories for every occasion.</p>
        <div className="hero-ctas">
          <button className="primary" onClick={() => go("Shop All")}>
            Shop now
          </button>
          <button className="hero-secondary" onClick={() => go("New In")}>
            New arrivals
          </button>
        </div>
      </div>
    </section>
  );
}
function Overlay({
  label,
  close,
  children,
  wide = false,
}: {
  label: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      el.close();
      document.body.style.overflow = "";
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      className={wide ? "wide" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialogBody">
        <div className="bar">
          <h2>{label}</h2>
          <button aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function Empty({ children, go }: { children: ReactNode; go: () => void }) {
  return (
    <div className="empty">
      <ShoppingBag size={40} strokeWidth={1} />
      <p>{children}</p>
      <button className="primary" onClick={go}>
        Shop collection
      </button>
    </div>
  );
}
function Totals({ base, discount }: { base: number; discount: number }) {
  return (
    <div className="totals">
      <div>
        Subtotal<span>{money(base)}</span>
      </div>
      <div>
        Shipping<span>{shipping(base) ? money(shipping(base)) : "Free"}</span>
      </div>
      {discount > 0 && (
        <div>
          Discount<span>−{money(discount)}</span>
        </div>
      )}
      <div>
        <strong>Total</strong>
        <strong>{money(base + shipping(base) - discount)}</strong>
      </div>
      <small>Inclusive of applicable taxes</small>
    </div>
  );
}
type PaymentResult = {
  razorpay_payment_id: string;
  razorpay_signature: string;
  razorpay_order_id: string;
};
type Rzp = new (options: Record<string, unknown>) => { open: () => void };
async function loadRzp() {
  const w = window as Window & { Razorpay?: Rzp };
  if (!w.Razorpay)
    await new Promise<void>((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://checkout.razorpay.com/v1/checkout.js";
      s.onload = () => resolve();
      s.onerror = () => reject(Error("Razorpay did not load. Please retry."));
      document.head.appendChild(s);
    });
  return w.Razorpay!;
}
export default function Shop() {
  const [config, setConfig] = useState<Config>({
      ...preview,
      admin: false,
      demo: false,
    }),
    [products, setProducts] = useState<Product[]>([]),
    [collections, setCollections] = useState<Collection[]>([]),
    [navOpen, setNavOpen] = useState(false),
    [loaded, ready] = useState(false),
    [fault, fail] = useState("");
  const [page, setPage] = useState("Home"),
    [panel, show] = useState(""),
    [selected, pick] = useState<Product | null>(null),
    [size, setSize] = useState(""),
    [qty, count] = useState(1);
  const [bag, setBag] = useState<Item[]>([]),
    [saved, setSaved] = useState<string[]>([]),
    [search, query] = useState(""),
    [sort, sortBy] = useState("Featured"),
    [stockOnly, filter] = useState(false),
    [filterSize, choose] = useState(""),
    [filters, toggleFilters] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [confirmation, confirm] = useState(""),
    [notice, notify] = useState("");
  const [zoom, magnify] = useState(false);
  const [profile, setProfile] = useState<Account | null>(null),
    [recent, seen] = useState<string[]>([]),
    [offer, apply] = useState<Coupon>(),
    [picture, selectPhoto] = useState(""),
    [pending, setPending] = useState<string>("");
  useEditorialMotion(page);
  const anchors: Record<string, string> = {
    Categories: "categories",
    Collections: "collection-discovery",
    "Join us": "community",
    Newsletter: "community",
  };
  const scrollDestination = (s: string) => {
    if (anchors[s])
      setTimeout(
        () =>
          (
            document.getElementById(anchors[s]) ||
            document.getElementById("categories")
          )?.scrollIntoView?.({
            behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")
              .matches
              ? "instant"
              : "smooth",
            block: "start",
          }),
        70,
      );
    else window.scrollTo(0, 0);
  };
  const version = useRef(0),
    queue = useRef(Promise.resolve()),
    failed = useRef(false);
  const checkoutRef = useRef("");
  function sync(nextBag: Item[], nextSaved: string[]) {
    if (!version.current) {
      write("bag", nextBag);
      write("saved", nextSaved);
      return;
    }
    queue.current = queue.current
      .then(async () => {
        if (failed.current) return;
        const result = await api("sync", {
          bag: nextBag,
          saved: nextSaved,
          version: version.current,
        });
        version.current = result.version;
      })
      .catch((e) => {
        failed.current = true;
        fail(message(e));
      });
  }
  async function hydrate(p: Account | null) {
    setProfile(p);
    version.current = p?.version || 0;
    const guest = read<Item[]>("bag", []),
      favorites = read<string[]>("saved", []);
    const merged = p
      ? [
          ...p.bag,
          ...guest.filter((i) => !p.bag.some((x) => same(i, x))),
        ].slice(0, 30)
      : guest;
    const wishes = p
      ? [...new Set([...p.saved, ...favorites])].slice(0, 300)
      : favorites;
    setBag(merged);
    setSaved(wishes);
    if (p && (guest.length || favorites.length)) {
      sync(merged, wishes);
      await queue.current;
      if (!failed.current) {
        write("bag", []);
        write("saved", []);
      }
    }
  }
  async function refetch() {
    const result = await api("store");
    setConfig(result.config);
    setProducts(result.products);
    setCollections(result.collections || []);
    await hydrate(result.profile);
  }
  async function requestUpdate(o: Order, request: string) {
    try {
      await api("request", { id: o.id, request });
      await history();
    } catch (e) {
      warn(message(e));
    }
  }
  async function reconcile(records: Order[]) {
    const found = records.find((o) => o.id === checkoutRef.current);
    if (found && found.status !== "Pending") {
      checkoutRef.current = "";
      setPending("");
      apply(undefined);
      await refetch();
    }
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function toast(s: string) {
    notify(s);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => notify(""), 2400);
  }
  function open(s: string) {
    show(s);
    setNavOpen(false);
    warn("");
    query("");
    magnify(false);
  }
  function go(s: string) {
    open("");
    if (location.hash === "#" + encodeURIComponent(s)) {
      scrollDestination(s);
      return;
    }
    location.assign("#" + encodeURIComponent(s));
  }
  function detail(p: Product) {
    pick(p);
    selectPhoto(p.image);
    const ids = [p.id, ...recent.filter((id) => id !== p.id)].slice(0, 4);
    seen(ids);
    open("Product details");
    count(1);
    setSize(Object.keys(p.stock).length === 1 ? Object.keys(p.stock)[0] : "");
  }
  function changeBag(items: Item[]) {
    if (checkoutRef.current) {
      warn("Your bag is reserved. Check My orders to resume payment.");
      return;
    }
    sync(items, saved);
    setBag(items);
  }
  function favorite(p: Product) {
    const found = saved.includes(p.id);
    const next = found ? saved.filter((id) => id !== p.id) : [...saved, p.id];
    sync(bag, next);
    setSaved(next);
    toast(found ? "Removed from wishlist" : "Saved to wishlist");
  }
  function storeCatalog(next: Product[]) {
    setProducts(next);
  }
  async function history() {
    if (!profile) {
      open("My account");
      return;
    }
    open("My orders");
    wait(true);
    try {
      const list: Order[] = await api("orders", {});
      setOrders(list);
      const hold = list.find((o) => o.status === "Pending");
      if (hold) {
        checkoutRef.current = hold.id;
        setPending(hold.id);
      }
      await reconcile(list);
    } catch (e) {
      warn(message(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    function route() {
      let hash = "";
      try {
        hash = decodeURIComponent(location.hash.slice(1));
      } catch {}
      setPage(
        [...links, "Shop All", "Admin"].includes(hash) ||
          /^Collection:[a-zA-Z0-9-]{1,80}$/.test(hash)
          ? hash
          : "Home",
      );
      setNavOpen(false);
      show("");
      filter(false);
      choose("");
      sortBy("Featured");
      toggleFilters(false);
      scrollDestination(hash);
    }
    route();
    window.addEventListener("hashchange", route);
    let mounted = true;
    api("store")
      .then(async ({ config, products, profile, collections }) => {
        if (!mounted) return;
        setConfig(config);
        setProducts(products);
        setCollections(collections || []);
        await hydrate(profile);
        if (profile && !config.demo) {
          const records: Order[] = await api("orders", {});
          setOrders(records);
          const hold = records.find((o) => o.status === "Pending");
          if (hold) {
            checkoutRef.current = hold.id;
            setPending(hold.id);
          }
        }
        if (new URLSearchParams(location.search).has("account")) {
          window.history.replaceState(
            null,
            "",
            location.pathname + location.hash,
          );
          open("My account");
        }
        ready(true);
      })
      .catch((e) => fail(message(e)));
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      mounted = false;
      window.removeEventListener("hashchange", route);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);
  useEffect(() => {
    if (!pending) return;
    const check = async () => {
      try {
        const list: Order[] = await api("orders", {});
        const order = list.find((o) => o.id === pending);
        if (
          !order ||
          order.status === "Pending" ||
          checkoutRef.current !== pending
        )
          return;
        setOrders(list);
        await reconcile(list);
        confirm(
          paidStatus(order.status)
            ? "Payment received. Check My orders for details."
            : "Stock reservation expired. Check your payment before trying again.",
        );
        open("Order confirmation");
      } catch {}
    };
    const timer = setInterval(check, 10000);
    return () => clearInterval(timer);
  }, [pending]);
  const active = products.filter((p) => p.active);
  const activeCollections = collections.filter(
    (c) =>
      c.active && c.productIds.some((id) => active.some((p) => p.id === id)),
  );
  const currentCollection = activeCollections.find(
    (c) => page === "Collection:" + c.id,
  );
  const lines = bag.map((i) => ({
    ...i,
    product: active.find((p) => p.id === i.id),
  }));
  const base = lines.reduce((a, l) => a + l.qty * (l.product?.price || 0), 0),
    discount = discountFor(base, offer),
    total = base + shipping(base) - discount;
  const invalid = lines.some(
    (l) => !l.product || !(l.product.stock[l.size] >= l.qty),
  );
  const inBag = bag.reduce((a, i) => a + i.qty, 0);
  function change(i: Item, n: number) {
    changeBag(
      n
        ? bag.map((x) => (same(i, x) ? { ...x, qty: n } : x))
        : bag.filter((x) => !same(x, i)),
    );
  }
  function add(p: Product, chosenSize = size, chosenQty = qty) {
    if (checkoutRef.current)
      return warn(
        "You have a pending order. Check My orders before changing your bag.",
      );
    if (!chosenSize) return warn("Select a size first.");
    if (
      !Number.isInteger(chosenQty) ||
      chosenQty < 1 ||
      !Number.isFinite(p.stock[chosenSize])
    )
      return warn("Choose a valid size and quantity.");
    const line = { id: p.id, size: chosenSize, qty: chosenQty },
      match = bag.find((i) => same(i, line));
    if (chosenQty + (match?.qty || 0) > Math.min(10, p.stock[chosenSize]))
      return warn(
        "This quantity exceeds the stock or bag limit for this size.",
      );
    if (match) change(match, match.qty + chosenQty);
    else if (bag.length >= 30)
      return warn(
        "Your bag already contains the maximum of 30 different items.",
      );
    else changeBag([...bag, line]);
    open("Shopping bag");
  }
  const startShopping = () => go("Shop All");
  const heart = (p: Product) => (
    <button
      className="heart"
      aria-label={
        saved.includes(p.id) ? "Remove from wishlist" : "Add to wishlist"
      }
      aria-pressed={saved.includes(p.id)}
      onClick={() => favorite(p)}
    >
      <Heart
        size={20}
        strokeWidth={1.5}
        fill={saved.includes(p.id) ? "currentColor" : "none"}
      />
    </button>
  );
  function grid(list: Product[]) {
    return (
      <div className="grid">
        {list.map((p) => (
          <article key={p.id}>
            <button className="product" onClick={() => detail(p)}>
              <div className="photo">
                <img loading="lazy" src={p.image} alt={p.name} />
                {!Object.values(p.stock).some(Boolean) && (
                  <small>Sold out</small>
                )}
              </div>
              <div className="product-category">{p.category}</div>
              <div className="pname">{p.name}</div>
              <span>{money(p.price)}</span>
            </button>
            {heart(p)}
            <div className="card-actions">
              <span>
                {Object.keys(p.stock)
                  .filter((k) => p.stock[k] > 0)
                  .join(" · ") || "Unavailable"}
              </span>
              <button
                className="quick-view"
                onClick={() => detail(p)}
                aria-label={"Quick view " + p.name}
              >
                Quick view <span aria-hidden="true">↗</span>
              </button>
            </div>
            <button
              className="quick-add"
              disabled={!Object.values(p.stock).some(Boolean)}
              aria-label={"Shop " + p.name}
              onClick={() => {
                const sizes = Object.keys(p.stock);
                if (
                  sizes.length === 1 &&
                  !pending &&
                  bag.length < 30 &&
                  (bag.find((i) => i.id === p.id && i.size === sizes[0])?.qty ||
                    0) < Math.min(10, p.stock[sizes[0]])
                )
                  // The checkout and sync refs are read by this click handler, never during render.
                  // eslint-disable-next-line react-hooks/refs
                  add(p, sizes[0], 1);
                else detail(p);
              }}
            >
              {!Object.values(p.stock).some(Boolean)
                ? "Sold out"
                : Object.keys(p.stock).length === 1
                  ? "Quick add"
                  : "Choose size"}{" "}
              <Plus size={14} />
            </button>
          </article>
        ))}
      </div>
    );
  }
  const categoryList = active.filter(
    (p) =>
      currentCollection?.productIds.includes(p.id) ||
      p.category === page ||
      page === "Shop All" ||
      (page === "New In" && active.indexOf(p) < 8),
  );
  const filtered = categoryList
    .filter(
      (p) =>
        (!stockOnly || Object.values(p.stock).some(Boolean)) &&
        (!filterSize || p.stock[filterSize] > 0),
    )
    .sort((a, b) =>
      sort === "Price low to high"
        ? a.price - b.price
        : sort === "Price high to low"
          ? b.price - a.price
          : sort === "New arrivals"
            ? active.indexOf(a) - active.indexOf(b)
            : sort === "Name"
              ? a.name.localeCompare(b.name)
              : 0,
    );
  const results =
    panel === "Wishlist"
      ? active.filter((p) => saved.includes(p.id))
      : active.filter((p) =>
          (p.name + " " + p.category + " " + p.description)
            .toLowerCase()
            .includes(search.trim().toLowerCase()),
        );
  async function checkout(form?: HTMLFormElement) {
    if (busy || !loaded) return;
    wait(true);
    warn("");
    const id = checkoutRef.current || crypto.randomUUID();
    try {
      if (!profile) throw Error("Sign in first.");
      if (!config.demo && !config.emailVerified)
        throw Error("Verify your email in My account before paying.");
      await queue.current;
      if (failed.current) throw Error("Reload to sync your shopping bag.");
      if (!form && checkoutRef.current) {
        const { customer, ...info } = await api("resume", { id });
        await pay(id, customer, info);
        return;
      }
      if (!form) throw Error("Please open checkout again.");
      const customer = Object.fromEntries(new FormData(form)) as Address;
      const items = priceCart(bag, products);
      if (total !== subtotal(items) + shipping(subtotal(items)) - discount)
        throw Error("Check the shopping bag total.");
      const payload = { id, customer, items: bag, total, code: offer?.code };
      if (config.demo) {
        await api("demo", payload);
        apply(undefined);
        await refetch();
        confirm("Demo order placed. No money was charged.");
        open("Order confirmation");
        wait(false);
        return;
      }
      await loadRzp();
      const info = await api("checkout", payload);
      checkoutRef.current = id;
      await pay(id, customer, info);
    } catch (e) {
      wait(false);
      show(form ? "Checkout" : "My orders");
      warn(message(e));
    }
  }
  async function pay(
    id: string,
    customer: Address,
    info: Record<string, unknown>,
  ) {
    const Razorpay = await loadRzp();
    let processing = false;
    const instance = new Razorpay({
      ...info,
      currency: "INR",
      name: "Swathi",
      prefill: {
        name: customer.name,
        email: customer.email,
        contact: "+91" + customer.phone,
      },
      theme: { color: "#661b2c" },
      timeout: 900,
      modal: {
        ondismiss: () => {
          if (processing) return;
          wait(false);
          open("Shopping bag");
          setPending(id);
          warn(
            "Checkout closed. Resume the same order within 30 minutes or wait for your reservation to expire.",
          );
        },
      },
      handler: async (data: PaymentResult) => {
        processing = true;
        let status = "";
        try {
          status = (await api("verify", { id, ...data })).status;
        } catch {}
        if (paidStatus(status)) {
          checkoutRef.current = "";
          setPending("");
          setBag([]);
          apply(undefined);
          await refetch().catch(() =>
            fail("Your payment was received. Refresh for updated inventory."),
          );
        } else setPending(id);
        confirm(
          ["Paid", "Packed", "Shipped", "Delivered"].includes(status)
            ? "Payment received. Your order is confirmed."
            : status === "Review"
              ? "Payment received after your stock hold expired. Contact support before reordering."
              : "Payment verification pending. Check My orders before paying again.",
        );
        wait(false);
        open("Order confirmation");
      },
    });
    show("");
    instance.open();
  }
  const c = config,
    policy = [
      c.shipping,
      c.returns,
      c.privacy,
      [c.seller, c.contact].filter(Boolean).join("\n"),
    ][policies.indexOf(panel)];
  const productAvailable =
    selected && Object.values(selected.stock).some(Boolean);
  const qtyBox = (n: number, max: number, fn: (n: number) => void) => (
    <div className="qty">
      <button
        aria-label="Decrease quantity"
        disabled={n <= 1}
        onClick={() => fn(n - 1)}
      >
        <Minus size={15} />
      </button>
      {n}
      <button
        aria-label="Increase quantity"
        disabled={n >= Math.min(max, 10)}
        onClick={() => fn(n + 1)}
      >
        <Plus size={15} />
      </button>
    </div>
  );
  return (
    <>
      <div className="announcement">
        <span>✦</span>Free shipping on orders ₹1,999 and above<span>✦</span>
      </div>
      <header>
        <button
          className="mobile"
          aria-label="Menu"
          onClick={() => open("Menu")}
        >
          <Menu {...icon} />
        </button>
        <button className="brand" onClick={() => go("Home")}>
          SWATHI<span>JEWELLERY & OCCASIONWEAR</span>
        </button>
        <nav aria-label="Main navigation">
          <button
            className={page === "Home" ? "current" : ""}
            onClick={() => go("Home")}
          >
            Home
          </button>
          <button
            className={page === "Shop All" ? "current" : ""}
            onClick={() => go("Shop All")}
          >
            Shop all
          </button>
          <div className="nav-collection">
            <button
              aria-expanded={navOpen}
              onClick={() => setNavOpen(!navOpen)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setNavOpen(false);
              }}
            >
              Categories <ChevronDown size={14} />
            </button>
            {navOpen && (
              <div
                className="nav-dropdown"
                onKeyDown={(e) => {
                  if (e.key === "Escape") setNavOpen(false);
                }}
              >
                {[...links].map((s) => (
                  <button key={s} onClick={() => go(s)}>
                    {s}
                  </button>
                ))}
                {activeCollections.map((c) => (
                  <button key={c.id} onClick={() => go("Collection:" + c.id)}>
                    {c.title}
                  </button>
                ))}
                {activeCollections.length > 0 && (
                  <button onClick={() => go("Collections")}>
                    View collections
                  </button>
                )}
              </div>
            )}
          </div>
          <button onClick={() => go("Join us")}>Join us</button>
          <button onClick={() => open("Contact us")}>Contact</button>
        </nav>
        <div className="actions">
          <button aria-label="Search" onClick={() => open("Search")}>
            <Search {...icon} />
          </button>
          <button
            className="user"
            aria-label="My account"
            onClick={() => open("My account")}
          >
            <UserRound {...icon} />
            <span className="loginLabel">
              {profile ? "Account" : "Sign in"}
            </span>
          </button>
          <button
            className="wishlist-action"
            aria-label="Wishlist"
            onClick={() => open("Wishlist")}
          >
            <Heart {...icon} />
            {saved.length > 0 && <b>{saved.length}</b>}
          </button>
          <button
            aria-label={"Shopping bag, " + inBag + " items"}
            onClick={() => open("Shopping bag")}
          >
            <ShoppingBag {...icon} />
            {inBag > 0 && <b>{inBag}</b>}
          </button>
        </div>
      </header>
      {fault && (
        <p className="alert">
          {fault} <button onClick={() => location.reload()}>Retry</button>
        </p>
      )}
      <main>
        {page === "Home" ? (
          <>
            <Hero go={go} />
            <section
              id="categories"
              className="section categories-edit"
              data-reveal
            >
              <div className="editorial-heading">
                <div>
                  <p className="kicker">Discover your style</p>
                  <h2>
                    Shop by <em>category.</em>
                  </h2>
                </div>
                <button className="text-link" onClick={startShopping}>
                  Shop all pieces ↗
                </button>
              </div>
              <div className="cats">
                {categories.map((name, i) => (
                  <button onClick={() => go(name)} key={name}>
                    <img src={"/category-" + i + ".webp"} alt={name} />
                    <span>{name}</span>
                  </button>
                ))}
              </div>
            </section>
            <section className="section new" data-reveal>
              <div className="editorial-heading">
                <div>
                  <p className="kicker">Just in</p>
                  <h2>
                    New <em>arrivals.</em>
                  </h2>
                </div>
                <button className="text-link" onClick={() => go("New In")}>
                  View new arrivals ↗
                </button>
              </div>
              {grid(active.slice(0, 6))}
              <button className="secondary" onClick={startShopping}>
                View all pieces
              </button>
            </section>
            <CustomCollections collections={activeCollections} go={go} />
            <Community config={c} />
            {c.storefront?.newsletterEnabled && (
              <Newsletter config={c} open={open} />
            )}
            {recent.length > 0 && (
              <section className="section">
                <Title>Recently viewed</Title>
                {grid(
                  recent
                    .map((id) => active.find((p) => p.id === id))
                    .filter((p): p is Product => !!p),
                )}
              </section>
            )}
          </>
        ) : page === "Admin" ? (
          <div className="section">
            {loaded &&
              (config.admin ? (
                <Admin
                  {...{
                    config,
                    products,
                    storeCatalog,
                    go,
                    collections,
                    storeCollections: setCollections,
                    storeSettings: (settings: StorefrontSettings) =>
                      setConfig((current) => ({
                        ...current,
                        storefront: settings,
                      })),
                  }}
                />
              ) : (
                <div className="empty">
                  <h2>Page unavailable</h2>
                  <button className="primary" onClick={() => go("Home")}>
                    Back to store
                  </button>
                </div>
              ))}
          </div>
        ) : (
          <section className="section listing">
            <Title>
              {currentCollection?.title ||
                (page.startsWith("Collection:")
                  ? "Collection unavailable"
                  : page)}
            </Title>
            {currentCollection && (
              <p className="collection-description">
                {currentCollection.description}
              </p>
            )}
            <div className="category-tabs">
              {["Shop All", ...categories, "New In"].map((name) => (
                <button
                  key={name}
                  aria-pressed={page === name}
                  onClick={() => go(name)}
                >
                  {name}
                </button>
              ))}
            </div>
            <div className="tools">
              <button onClick={() => toggleFilters(!filters)}>
                <SlidersHorizontal size={17} /> Filters
                {stockOnly || filterSize ? " •" : ""}
              </button>
              <span>{filtered.length} pieces</span>
              <label className="select">
                <select
                  aria-label="Sort by"
                  value={sort}
                  onChange={(e) => sortBy(e.target.value)}
                >
                  {[
                    "Featured",
                    "New arrivals",
                    "Price low to high",
                    "Price high to low",
                    "Name",
                  ].map((o) => (
                    <option key={o}>{o}</option>
                  ))}
                </select>
                <ChevronDown size={16} />
              </label>
            </div>
            {filters && (
              <div className="filter">
                <label>
                  <input
                    type="checkbox"
                    checked={stockOnly}
                    onChange={(e) => filter(e.target.checked)}
                  />{" "}
                  In stock
                </label>
                <label className="select">
                  <select
                    aria-label="Size"
                    value={filterSize}
                    onChange={(e) => choose(e.target.value)}
                  >
                    <option value="">All sizes</option>
                    {[
                      ...new Set(
                        categoryList.flatMap((p) => Object.keys(p.stock)),
                      ),
                    ].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                  <ChevronDown size={16} />
                </label>
                <button
                  className="under"
                  onClick={() => {
                    choose("");
                    filter(false);
                  }}
                >
                  Reset
                </button>
              </div>
            )}
            {filtered.length ? (
              grid(filtered)
            ) : (
              <Empty go={startShopping}>No matching pieces.</Empty>
            )}
          </section>
        )}
      </main>
      <footer>
        <div>
          <button className="brand" onClick={() => go("Home")}>
            SWATHI
          </button>
          <p>For the moments worth dressing up for.</p>
          <button onClick={() => go("Join us")}>Join us</button>
          {c.storefront?.whatsappUrl && (
            <a
              className="footer-social"
              href={c.storefront.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp
            </a>
          )}
          {c.storefront?.instagramUrl && (
            <a
              className="footer-social"
              href={c.storefront.instagramUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Instagram
            </a>
          )}
          <p>India · INR ₹</p>
        </div>
        <div>
          <strong>Shop</strong>
          {links.map((s) => (
            <button key={s} onClick={() => go(s)}>
              {s}
            </button>
          ))}
        </div>
        <div>
          <strong>Customer care</strong>
          {policies.map((s) => (
            <button key={s} onClick={() => open(s)}>
              {s}
            </button>
          ))}
        </div>
        <div>
          <strong>My account</strong>
          <button onClick={() => open("My account")}>
            {profile
              ? "Profile & address"
              : c.email
                ? "Create account"
                : "Sign in / Create account"}
          </button>
          <button onClick={history}>My orders</button>
          <button onClick={() => open("Wishlist")}>Wishlist</button>
          {c.admin && (
            <button onClick={() => go("Admin")}>Admin dashboard</button>
          )}
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} Swathi</span>
          <span>
            {c.demo
              ? "Demo storefront · No real payments"
              : c.ready
                ? "Secure checkout via Razorpay"
                : "Payments not yet enabled"}
          </span>
        </div>
      </footer>
      {panel && (
        <Overlay
          key={panel}
          label={panel === "Shopping bag" ? panel + " (" + inBag + ")" : panel}
          close={() => {
            if (!busy) open("");
          }}
          wide={panel === "Product details"}
        >
          {panel === "Menu" && (
            <div className="menu">
              {["Home", ...links, "Shop All", "Join us"].map((s) => (
                <button onClick={() => go(s)} key={s}>
                  {s}
                </button>
              ))}
              {activeCollections.map((c) => (
                <button key={c.id} onClick={() => go("Collection:" + c.id)}>
                  {c.title}
                </button>
              ))}
              <button onClick={() => open("Contact us")}>Contact us</button>
              <button onClick={() => open("My account")}>My account</button>
              <button onClick={() => open("Wishlist")}>
                Wishlist{saved.length ? " (" + saved.length + ")" : ""}
              </button>
              <button onClick={() => open("Shopping bag")}>
                Shopping bag{inBag ? " (" + inBag + ")" : ""}
              </button>
            </div>
          )}
          {panel === "My account" && (
            <>
              <Profile
                config={c}
                profile={profile}
                onRefresh={async () => {
                  await queue.current;
                  failed.current = false;
                  await refetch();
                  const records: Order[] = await api("orders", {});
                  setOrders(records);
                  const hold = records.find((o) => o.status === "Pending");
                  checkoutRef.current = hold?.id || "";
                  setPending(hold?.id || "");
                  toast(profile ? "Account updated" : "Welcome to Swathi");
                }}
                onLogout={async () => {
                  await queue.current;
                  await api("auth/logout", {});
                  failed.current = false;
                  version.current = 0;
                  checkoutRef.current = "";
                  setPending("");
                  setOrders([]);
                  apply(undefined);
                  setProfile(null);
                  setConfig((p) => ({
                    ...p,
                    admin: false,
                    email: "",
                    phone: "",
                    emailVerified: false,
                    phoneVerified: false,
                  }));
                  setBag([]);
                  setSaved([]);
                  setPage("Home");
                  if (location.hash === "#Admin") location.assign("#Home");
                  await refetch();
                  toast("Signed out");
                }}
              />
              <div className="menu">
                {profile && (
                  <button onClick={history}>
                    <Package /> My orders
                  </button>
                )}
                <button onClick={() => open("Wishlist")}>
                  <Heart />
                  Wishlist
                </button>
                <button onClick={() => open("Shopping bag")}>
                  <ShoppingBag />
                  Shopping bag
                </button>
                {c.admin && (
                  <button onClick={() => go("Admin")}>
                    <Store />
                    Admin dashboard
                  </button>
                )}
                <button onClick={() => open("Contact us")}>
                  <Mail />
                  Contact us
                </button>
              </div>
            </>
          )}
          {panel === "My orders" && (
            <>
              <p className="hint">
                {c.demo
                  ? "Demo orders for your account. No payments collected."
                  : "Orders linked to your Swathi account."}
              </p>
              <button className="under" onClick={history}>
                Refresh orders
              </button>
              {busy ? (
                <p>Loading…</p>
              ) : orders.length ? (
                <Orders
                  resume={(o) => {
                    checkoutRef.current = o.id;
                    setPending(o.id);
                    checkout();
                  }}
                  orders={orders}
                  requestUpdate={requestUpdate}
                  demo={c.demo}
                />
              ) : (
                <Empty go={startShopping}>No orders yet.</Empty>
              )}
            </>
          )}
          {policies.includes(panel) && (
            <div className="policy">
              <p>
                {" "}
                {policy ||
                  (c.demo
                    ? "This is a demonstration store. No orders are shipped or billed. Demo delivery details are discarded. A Swathi account stores your name, email, bag, wishlist, optional address and order history."
                    : "Online sales are closed until store information is published.")}
              </p>
              {c.contact && (
                <a href={"mailto:" + c.contact}>Email customer care</a>
              )}
            </div>
          )}
          {["Search", "Wishlist"].includes(panel) && (
            <>
              {panel === "Search" && (
                <input
                  autoFocus
                  className="search"
                  type="search"
                  placeholder="Search dresses, earrings, bags…"
                  value={search}
                  onChange={(e) => query(e.target.value)}
                />
              )}
              {results.length ? (
                grid(results)
              ) : (
                <Empty go={startShopping}>
                  {panel === "Wishlist"
                    ? "Save your favourites with the heart icon."
                    : "No matches. Try another search."}
                </Empty>
              )}
            </>
          )}
          {selected && panel === "Product details" && (
            <div className="detail">
              <div>
                <button
                  aria-label="Toggle image zoom"
                  className={"detailPic " + (zoom ? "zoom" : "")}
                  onClick={() => magnify(!zoom)}
                >
                  <img src={picture} alt={selected.name} />
                </button>
                {!!selected.gallery?.length && (
                  <div className="thumbs">
                    {[selected.image, ...selected.gallery].map((pic) => (
                      <button
                        key={pic}
                        onClick={() => {
                          magnify(false);
                          selectPhoto(pic);
                        }}
                      >
                        <img src={pic} alt="View alternate photo" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div>
                <small>{selected.category}</small>
                <h2>{selected.name}</h2>
                <strong>{money(selected.price)}</strong>
                <p>{selected.description}</p>
                {selected.color && <p>Colour · {selected.color}</p>}
                {selected.collection && (
                  <div className="sizes">
                    {active
                      .filter((p) => p.collection === selected.collection)
                      .map((p) => (
                        <button
                          key={p.id}
                          className={p.id === selected.id ? "chosen" : ""}
                          onClick={() => detail(p)}
                        >
                          {p.color || p.name}
                        </button>
                      ))}
                  </div>
                )}
                <div className="spread">
                  <strong>
                    {size === single ? "One size" : "Select size"}
                  </strong>
                  {selected.category === "Dresses" && (
                    <details>
                      <summary>Size guide</summary>
                      <p>
                        Bust in inches
                        <br />
                        XS 32 · S 34 · M 36
                        <br />L 38 · XL 40 · XXL 42
                      </p>
                    </details>
                  )}
                </div>
                {(size !== single ||
                  Object.keys(selected.stock).length > 1) && (
                  <div className="sizes">
                    {Object.keys(selected.stock).map((s) => (
                      <button
                        className={size === s ? "chosen" : ""}
                        key={s}
                        disabled={!selected.stock[s]}
                        onClick={() => {
                          setSize(s);
                          count(1);
                          warn("");
                        }}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                <div className="spread">
                  <span>Quantity</span>
                  {qtyBox(qty, size ? selected.stock[size] : 1, count)}
                </div>
                <div className="buy">
                  <button
                    className="primary"
                    disabled={!loaded || !productAvailable}
                    onClick={() => add(selected)}
                  >
                    {!productAvailable ? "Sold out" : "Add to bag"}
                  </button>
                  {heart(selected)}
                </div>
                <small>
                  <Truck size={17} /> Free shipping from ₹1,999
                </small>
              </div>
              <div className="related">
                <h3>You may also like</h3>
                {grid(
                  active
                    .filter(
                      (p) =>
                        p.id !== selected.id &&
                        p.category === selected.category,
                    )
                    .slice(0, 2),
                )}
              </div>
            </div>
          )}
          {panel === "Shopping bag" &&
            (lines.length ? (
              <>
                {/* Cart quantity callbacks access the reservation ref only on user interaction. */}
                {/* eslint-disable-next-line react-hooks/refs */}
                {lines.map((l) => (
                  <div className="bagline" key={l.id + l.size}>
                    {l.product && <img src={l.product.image} alt="" />}
                    <div>
                      <strong>{l.product?.name || "Unavailable item"}</strong>
                      <p>
                        {l.size} · {money(l.product?.price || 0)}
                      </p>
                      {!((l.product?.stock[l.size] ?? 0) >= l.qty) && (
                        <p className="alert">Insufficient stock</p>
                      )}
                      {qtyBox(l.qty, l.product?.stock[l.size] || 0, (n) =>
                        change(l, n),
                      )}
                    </div>
                    <div>
                      <button
                        aria-label="Remove item"
                        onClick={() => change(l, 0)}
                      >
                        <Trash2 size={18} />
                      </button>
                      <p>{money(l.qty * (l.product?.price || 0))}</p>
                    </div>
                  </div>
                ))}
                <div className="ship">
                  <Truck size={18} />{" "}
                  {shipping(base)
                    ? "Add " + money(1999 - base) + " for free shipping"
                    : "You qualify for free shipping"}
                </div>
                <progress
                  className="shipping-progress"
                  aria-label="Free shipping progress"
                  max={1999}
                  value={Math.min(base, 1999)}
                />
                {!pending &&
                  (offer ? (
                    <button className="under" onClick={() => apply(undefined)}>
                      Remove {offer.code}
                    </button>
                  ) : (
                    <form
                      className="spread coupon"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        try {
                          const code = new FormData(e.currentTarget).get(
                            "code",
                          );
                          apply(await api("coupon", { code }));
                          warn("");
                        } catch (err) {
                          warn(message(err));
                        }
                      }}
                    >
                      <input
                        aria-label="Coupon code"
                        name="code"
                        maxLength={24}
                        placeholder="Coupon code"
                        required
                      />
                      <button className="under">Apply</button>
                    </form>
                  ))}
                {pending && (
                  <p className="hint">
                    Payment pending.{" "}
                    <button className="under" onClick={history}>
                      Check order status
                    </button>{" "}
                    before trying again.
                  </p>
                )}
                <Totals base={base} discount={discount} />
                <button
                  className="primary full"
                  disabled={(!pending && invalid) || busy || !loaded}
                  onClick={() =>
                    pending
                      ? checkout()
                      : open(profile ? "Checkout" : "My account")
                  }
                >
                  {profile
                    ? pending
                      ? "Resume payment"
                      : "Checkout"
                    : "Sign in to checkout"}
                </button>
                <button className="under center" onClick={() => open("")}>
                  Continue shopping
                </button>
              </>
            ) : (
              <Empty go={startShopping}>Your bag is empty.</Empty>
            ))}
          {panel === "Checkout" && (
            <form
              className="checkout"
              onSubmit={(e) => {
                e.preventDefault();
                checkout(e.currentTarget);
              }}
            >
              <button
                type="button"
                className="under"
                onClick={() => open("Shopping bag")}
              >
                Edit shopping bag
              </button>
              {(c.demo || c.test || !c.ready) && (
                <p className="hint">
                  {c.demo
                    ? "Demo checkout · Use sample details. No charge or delivery."
                    : !c.ready
                      ? "Payments are currently closed."
                      : "Razorpay test mode · No real payments."}
                </p>
              )}
              <h3>Delivery in India</h3>
              <AddressFields
                email={c.email || ""}
                defaults={profile?.address}
                demo={c.demo}
              />
              <h3>Order summary</h3>
              {lines.map((l) => (
                <div className="spread" key={l.id + l.size}>
                  {l.product?.name} · {l.size} × {l.qty}
                  <span>{money((l.product?.price || 0) * l.qty)}</span>
                </div>
              ))}
              <Totals base={base} discount={discount} />
              {!c.demo && (
                <details>
                  <summary>Shipping, returns and privacy</summary>
                  <p className="policy">
                    {[
                      c.shipping,
                      c.returns,
                      c.privacy,
                      c.seller,
                      c.contact,
                    ].join("\n\n")}
                  </p>
                </details>
              )}
              <button
                disabled={
                  busy || invalid || !lines.length || (!c.demo && !c.ready)
                }
                className="primary full"
              >
                <LockKeyhole size={16} />
                {busy
                  ? "Please wait…"
                  : c.demo
                    ? "Place demo order"
                    : "Pay " + money(total) + " with Razorpay"}
              </button>
            </form>
          )}
          {panel === "Order confirmation" && (
            <div className="empty">
              <Check size={40} />
              <p>{confirmation}</p>
              <button className="primary" onClick={history}>
                My orders
              </button>
              <button className="under center" onClick={startShopping}>
                Continue shopping
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="alert">
              {error}
            </p>
          )}
          {notice && (
            <div className="toast" role="status">
              {notice}
            </div>
          )}
        </Overlay>
      )}
      {!panel && notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
}
