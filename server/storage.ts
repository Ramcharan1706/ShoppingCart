import type { ImageStorage } from "./neon-storage";
import type { ShopDatabase } from "./db";
import {
  sample,
  type Account,
  type Product,
  type Order,
  type Coupon,
} from "../app/catalog";
type State<T> = { value: T; revision: number };
export type Demo = {
  products: Product[];
  orders: (Order & { owner: string })[];
};
export const demoDefault: Demo = { products: sample, orders: [] };
export async function getState<T>(
  db: ShopDatabase | undefined,
  id: string,
  initial: T,
): Promise<State<T>> {
  const row = await db
    ?.prepare("SELECT value,revision FROM shop_state WHERE id=$1")
    .bind(id)
    .first<{ value: string; revision: number }>();
  return row
    ? { value: JSON.parse(row.value), revision: row.revision }
    : { value: structuredClone(initial), revision: 0 };
}
export async function putState<T>(db: ShopDatabase, id: string, state: State<T>) {
  const q =
    state.revision === 0
      ? db
          .prepare("INSERT INTO shop_state (id,value) VALUES ($1,$2) ON CONFLICT DO NOTHING")
          .bind(id, JSON.stringify(state.value))
      : db
          .prepare(
            "UPDATE shop_state SET value=$1,revision=revision+1 WHERE id=$2 AND revision=$3",
          )
          .bind(JSON.stringify(state.value), id, state.revision);
  return (await q.run()).meta.changes === 1;
}
export const coupons = (db?: ShopDatabase) =>
  getState<Coupon[]>(db, "coupons", []);
export async function account(
  db: ShopDatabase | undefined,
  uid: string,
): Promise<Account | null> {
  if (!uid || !db) return null;
  const a = await db
    .prepare(
      "SELECT name,email,bag,saved,address,version FROM accounts WHERE uid=$1",
    )
    .bind(uid)
    .first<{
      name: string;
      email: string;
      bag: string;
      saved: string;
      address: string | null;
      version: number;
    }>();
  return a
    ? {
        ...a,
        bag: JSON.parse(a.bag),
        saved: JSON.parse(a.saved),
        address: a.address ? JSON.parse(a.address) : null,
      }
    : null;
}
export async function clearCart(
  db: ShopDatabase | undefined,
  uid: string,
  items: Order["items"],
) {
  if (!db || !uid) return;
  const a = await account(db, uid);
  if (!a) return;
  const bag = a.bag.filter(
    (x) =>
      !items.some(
        (item) =>
          item.id === x.id && item.size === x.size && item.qty === x.qty,
      ),
  );
  if (bag.length !== a.bag.length)
    await db
      .prepare(
        "UPDATE accounts SET bag=$1,version=version+1 WHERE uid=$2 AND version=$3",
      )
      .bind(JSON.stringify(bag), uid, a.version)
      .run();
}
export async function upload(request: Request, bucket: ImageStorage) {
  if (Number(request.headers.get("content-length") || 0) > 4 * 1024 * 1024)
    return null;
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length < 16 || bytes.length > 4 * 1024 * 1024) return null;
  const type =
    bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      ? "jpeg"
      : bytes[0] === 137 &&
          bytes[1] === 80 &&
          bytes[2] === 78 &&
          bytes[3] === 71
        ? "png"
        : String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
            String.fromCharCode(...bytes.slice(8, 12)) === "WEBP"
          ? "webp"
          : "";
  if (!type) return null;
  const key = crypto.randomUUID() + "." + type;
  await bucket.put(key, bytes, "image/" + type);
  return "/api/images/" + key;
}
