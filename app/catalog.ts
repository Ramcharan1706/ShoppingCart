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
  admin: boolean;
  role: "guest" | "customer" | "admin" | "owner";
  connected: boolean;
  ready: boolean;
  livePayments: boolean;
  storageConfigured: boolean;
  contact: string;
  seller: string;
  shipping: string;
  returns: string;
  privacy: string;
  email?: string;
  mail?: boolean;
  phone?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  authMode?: "managed" | "disabled";
};
export const initialConfig: Config = {
  storefront: defaultStorefront,
  admin: false,
  role: "guest",
  connected: false,
  ready: false,
  livePayments: false,
  storageConfigured: false,
  authMode: "disabled",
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
