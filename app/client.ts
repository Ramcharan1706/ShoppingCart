export function read<T>(name: string, initial: T): T {
  try {
    return (
      JSON.parse(localStorage.getItem("swathi." + name) ?? "null") ?? initial
    );
  } catch {
    return initial;
  }
}
export function write(name: string, value: unknown) {
  try {
    localStorage.setItem("swathi." + name, JSON.stringify(value));
  } catch {
    throw Error("Browser storage unavailable. Please enable site storage.");
  }
}
export async function api(path: string, data?: unknown) {
  const response = await fetch(
    "/api/" + path,
    data === undefined
      ? { cache: "no-store" }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        },
  );
  if (!response.headers.get("content-type")?.includes("json"))
    throw Error("Store unavailable. Please refresh.");
  // API response shapes are validated by the individual server routes.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const result = (await response.json()) as any;
  if (!response.ok) throw Error(result.error || "Please try again.");
  return result;
}
export function message(e: unknown) {
  return e instanceof Error ? e.message : "Please try again.";
}
