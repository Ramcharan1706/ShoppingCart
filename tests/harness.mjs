import { after } from "node:test";
import { localDatabase } from "../server/local-db.ts";
import { shop } from "../server/shop.ts";
import { passwordHash } from "../server/auth.ts";
export const password = "Test-only password 2026!";
export async function configureAdmin(env, email = "owner@example.com") {
  env.ADMIN_EMAIL = email;
  env.ADMIN_PASSWORD_HASH = await passwordHash(password);
}
const instances=[];
after(async()=>{for(const instance of instances){await instance.ready; await instance.pg.close();}});
export function database() { const instance=localDatabase();instances.push(instance);return instance.db; }
export function session(env, id, email) {
  let cookie = "";
  return async (path, { body, method = "GET", headers = {} } = {}) => {
    const response = await shop(
      new Request(new URL(path, "https://swathi.test"), {
        method,
        body,
        headers: {
          origin: "https://swathi.test",
          "content-type": "application/json",
          ...(cookie ? { cookie } : {}),
          ...(id ? { "oai-authenticated-user-id": id } : {}),
          ...(email ? { "oai-authenticated-user-email": email } : {}),
          ...headers,
        },
      }),
      env,
    );
    const c = response.headers.get("set-cookie");
    if (c) cookie = c.split(";")[0];
    return response;
  };
}
export const call = (client, path, data) =>
  client(
    "/api/" + path,
    data === undefined ? {} : { method: "POST", body: JSON.stringify(data) },
  );
let phone = 9000000000;
export async function customer(env, email, name = "Test") {
  const c = session(env);
  const result = await call(c, "auth/register", {
    email,
    phone: String(phone++),
    password,
    name,
  });
  if (!result.ok) throw Error(await result.text());
  const info = await result.json();
  if (info.verificationRequired) {
    const confirmation = await call(c, "auth/confirm", {
      email,
      code: "123456",
    });
    if (!confirmation.ok) throw Error(await confirmation.text());
    if ((await confirmation.json()).signInRequired) { const login=await call(c,"auth/login",{identifier:email,password}); if(!login.ok)throw Error(await login.text()); }
  }
  return c;
}
export async function administrator(env) {
  const c = session(env);
  const result = await call(c, "auth/login", {
    identifier: env.ADMIN_EMAIL,
    password,
  });
  if (!result.ok) throw Error(await result.text());
  return c;
}
