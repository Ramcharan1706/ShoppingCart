export const categories = ["Dresses", "Jewellery", "Accessories"] as const;
export type Category = (typeof categories)[number];
export type Product = {
  id: string;
  name: string;
  category: Category;
  image: string;
  gallery?: string[];
  color?: string;
  collection?: string;
  price: number;
  description: string;
  stock: Record<string, number>;
  active: boolean;
  revision: number;
};
export type Item = { id: string; size: string; qty: number };
export type Line = Item & Pick<Product, "name" | "image" | "price">;
export type Address = {
  name: string;
  email: string;
  phone: string;
  street: string;
  city: string;
  state: string;
  pin: string;
};
export type Order = {
  id: string;
  created: string;
  status: string;
  items: Line[];
  total: number;
  customer?: Address;
  tracking?: string;
  payment?: string;
  discount?: number;
  code?: string;
  request?: string;
  refunded?: number;
};
export type StorefrontSettings = {
  whatsappUrl: string;
  instagramUrl: string;
  newsletterEnabled: boolean;
};
export const defaultStorefront: StorefrontSettings = {
  whatsappUrl: "",
  instagramUrl: "",
  newsletterEnabled: false,
};
export type Config = {
  storefront?: StorefrontSettings;
  demo: boolean;
  admin: boolean;
  connected: boolean;
  ready: boolean;
  test: boolean;
  contact: string;
  seller: string;
  shipping: string;
  returns: string;
  privacy: string;
  email?: string;
  mail?: boolean;
  phone?: string;
  emailVerified?: boolean;
  signupVerificationRequired?: boolean;
  phoneVerified?: boolean;
  sms?: boolean;
  authMode?: "managed" | "demo" | "disabled";
  mobileLogin?: boolean;
};
export const preview: Config = {
  storefront: defaultStorefront,
  demo: true,
  admin: false,
  connected: false,
  ready: false,
  test: true,
  contact: "",
  seller: "",
  shipping: "",
  returns: "",
  privacy: "",
};
export const sizes = ["XS", "S", "M", "L", "XL", "XXL"];
export const single = "One size";
export const money = (n: number) => "₹" + n.toLocaleString("en-IN");
export const shipping = (subtotal: number) =>
  subtotal >= 1999 || !subtotal ? 0 : 99;
export const subtotal = (lines: Line[]) =>
  lines.reduce((sum, l) => sum + l.price * l.qty, 0);
export const nextStage: Record<string, string> = {
  Paid: "Packed",
  Packed: "Shipped",
  Shipped: "Delivered",
};
const rows: [string, number, number, string, string][] = [
  [
    "Meher Wine Anarkali",
    0,
    5499,
    "item-0",
    "A sweeping wine silhouette with a gold floral bodice, embroidered hem and matching dupatta.",
  ],
  [
    "Noor Pearl Jhumkas",
    1,
    1499,
    "category-1",
    "Floral studs and gold-tone domes edged with a fringe of tiny pearl drops. Sold as a pair.",
  ],
  [
    "Zoya Emerald Potli",
    2,
    1899,
    "category-2",
    "A deep green drawstring bag with gold floral embroidery, a beaded handle and long tassels.",
  ],
  [
    "Aaira Sage Dress",
    0,
    4799,
    "item-1",
    "A soft sage dress with delicate botanical embroidery and a matching sheer dupatta.",
  ],
  [
    "Gul Blush Anarkali",
    0,
    3999,
    "category-0",
    "A gathered blush skirt and sheer drape with delicate floral threadwork.",
  ],
  [
    "Inaya Kundan Necklace",
    1,
    2899,
    "item-3",
    "Statement floral kundan-style choker with a row of emerald-green drops.",
  ],
  [
    "Moti Pearl Clutch",
    2,
    2299,
    "item-6",
    "Ivory pearl detailing and a delicate gold-tone clasp on a structured evening clutch.",
  ],
  [
    "Sitara Ivory Dress",
    0,
    5999,
    "item-2",
    "A full-length ivory dress finished with gold vines and a sheer embroidered dupatta.",
  ],
  [
    "Tara Pearl Bangles",
    1,
    1699,
    "item-4",
    "Two gold-tone bangles set with alternating pearl and floral details. Inner diameter 6 cm.",
  ],
  [
    "Rooh Chandbalis",
    1,
    1299,
    "item-5",
    "Crescent-shaped earrings with ruby-red accents, floral tops and dangling beads.",
  ],
  [
    "Gulabi Juttis",
    2,
    1799,
    "item-7",
    "Soft pink slip-ons with raised floral embroidery and a rounded toe. Sizes in EU.",
  ],
  [
    "Rani Dupatta",
    2,
    1199,
    "item-8",
    "A sheer burgundy drape with a gold embroidered border and scattered flowers.",
  ],
];
export const sample: Product[] = rows.map(
  ([name, c, price, pic, description], i) => ({
    id: "swathi-" + (i + 1),
    category: categories[c],
    price,
    image: "/" + pic + ".webp",
    name,
    description,
    active: true,
    revision: 1,
    stock: Object.fromEntries(
      (!c
        ? sizes
        : i === 10
          ? ["36", "37", "38", "39", "40", "41"]
          : [single]
      ).map((s) => [s, 6]),
    ),
  }),
);
export function priceCart(items: Item[], catalog: Product[]): Line[] {
  if (!items.length) throw Error("Your bag is empty.");
  const seen = new Set<string>();
  return items.map(({ id, size, qty }) => {
    const p = catalog.find((p) => p.active && p.id === id),
      key = id + ":" + size;
    if (
      !p ||
      !Number.isInteger(qty) ||
      qty < 1 ||
      qty > 10 ||
      !Object.hasOwn(p.stock, size) ||
      p.stock[size] < qty ||
      seen.has(key)
    )
      throw Error(
        "Availability changed. Review the sizes and quantities in your bag.",
      );
    seen.add(key);
    return { id, size, qty, name: p.name, image: p.image, price: p.price };
  });
}

export type Account = {
  name: string;
  email: string;
  address?: Address | null;
  version: number;
  bag: Item[];
  saved: string[];
};
export type Coupon = { code: string; percent: number; active: boolean };
export const discountFor = (base: number, offer?: Coupon) =>
  offer?.active ? Math.floor((base * offer.percent) / 100) : 0;
export const paidStatus = (status: string) =>
  [
    "Paid",
    "Packed",
    "Shipped",
    "Delivered",
    "Review",
    "Refunded",
    "Partially refunded",
  ].includes(status);

// Curated shopping collections are independent of product categories and colour variants.
export type Collection = {
  id: string;
  title: string;
  description: string;
  image: string;
  productIds: string[];
  active: boolean;
  revision: number;
};
// Reserve the retired sample IDs so older preview databases cannot restore them.
export const retiredDemoCollectionIds = new Set([
  "festive-edit",
  "golden-hour",
  "finishing-touches",
]);
