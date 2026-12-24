// Talks to the Seatdip website's /api/v1. The sign-in token lives in the keychain.
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

export const BASE: string = (Constants.expoConfig?.extra as { apiBase?: string } | undefined)?.apiBase ?? "https://seatdip.com";
const KEY = "seatdip.token";

export type Fare = {
  origin: string; destination: string; city: string; from_city: string; price: number; typical: number | null;
  range: [number, number] | null; pct_off: number | null; sale: boolean; depart: string; return: string;
  airlines: string[]; stops: number | null; region: string; average: number | null; dates_checked: number | null; with_bag: number | null;
  // Signed-in people with airlines picked: "On Delta: $722" when the cheapest flight isn't on them
  note?: string | null;
  // Same people: the best fare on their airlines, null when none of them fly it
  on_your_airlines?: { price: number; depart: string; return: string; airlines: string[]; typical?: number | null;
    pct_off?: number | null; sale?: boolean; stops?: number | null } | null;
};
export type Deals = { checked_at: string; your_airlines?: string[]; fares: Fare[] };
export type RouteDetail = {
  best: Fare; dates: { depart: string; return: string; price: number }[]; history: [string, number][];
  advice: { tone: string; call: string; why: string };
};
export type Me = {
  name: string; email: string; school: string | null; airlines: string | null; alerts_on: boolean;
  routes: { id: number; origin: string; destination: string; nights: [number, number]; active: boolean }[];
  fares: Fare[];
  trips: { id: number; origin: string; destination: string; depart_date: string; return_date: string; price_paid: number; last_price: number | null; airline: string | null }[];
  budgets: { id: number; origin: string; max_price: number; region: string; months_ahead: number }[];
};
export type Home = {
  name: string; alerts_on: boolean; chat_on: boolean; home: string; home_city: string; checkedAt: string | null; routes: number; sales: number; fares: number; top: Fare[];
  weekends: { city: string; destination: string; depart: string; price: number; typical: number | null }[];
  tips: { city: string; price: number; depart: string; instead: string }[];
  coming: { date: string; end?: string; name: string }[];
  cheapDays: { depart: string; city: string; destination: string; price: number }[];
};
export type Settings = {
  name: string; email: string; created_at: string; alerts_on: boolean; digest: boolean; home: string; home_routes: number;
  origins: { code: string; city: string }[]; nearby: string[]; nearby_options: { code: string; city: string; hours: number }[];
  nearby_savings: number; savings_options: number[]; airlines: string[]; airline_mode: "prefer" | "only"; airline_options: { code: string; name: string }[];
  school: string | null; breaks_only: boolean; schools: { key: string; name: string }[]; packs: { key: string; name: string; blurb: string; count: number; dests?: string[] }[];
  // Dec 24, 2026: every airport Seatdip knows, for search and the + list
  airports?: { code: string; city: string; region: string; search: string }[];
  // Dec 12, 2026 (missing from older servers, so optional)
  other_airlines_pct?: number | null; other_pct_options?: number[]; nonstop_only?: boolean;
  windows?: string[]; window_options?: { key: string; name: string; sub: string }[];
  alert_mode?: "all" | "big" | "weekly"; alert_mode_options?: { key: "all" | "big" | "weekly"; name: string; sub: string }[];
};
export type MapData = { home: { code: string; lat: number; lon: number };
  airports: { code: string; city: string; lat: number; lon: number; watch_id: number | null; active: boolean; nights: [number, number] | null; price: number | null; sale: boolean }[] };
export type Weekend = { destination: string; city: string; depart_date: string; return_date: string; price: number; typical: number | null; airline: string | null; stops: number | null };
export type FinderOptions = { vibes: Record<string, string>; lengths: Record<string, string>; months: string[]; origins: { code: string; city: string }[];
  breaks: { value: string; school: string; name: string; start: string; end: string }[] };
export type FinderResult = { code: string; city: string; vibes: string[]; weather: string; status: "real" | "rough" | "none"; price: number | null; depart: string | null; return: string | null; rough: number | null };

export const getToken = () => SecureStore.getItemAsync(KEY);
export const setToken = (t: string) => SecureStore.setItemAsync(KEY, t);
export const clearToken = () => SecureStore.deleteItemAsync(KEY);

// Shown instead of a raw "JSON Parse error" when Seatdip answers with something that isn't JSON
// (an outage page, a gateway error) or can't be reached at all.
const TROUBLE = "Seatdip is having trouble right now. Try again in a few minutes.";
const OFFLINE = "Can't reach Seatdip. Check your connection and try again.";

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getToken();
  let r: Response;
  try {
    r = await fetch(`${BASE}/api/v1/${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) },
    });
  } catch {
    throw new Error(OFFLINE);
  }
  let j: unknown = null;
  try {
    j = await r.json();
  } catch {
    // Not JSON: an error page from the server or something in between
  }
  const said = j !== null && typeof j === "object" && typeof (j as { error?: unknown }).error === "string" ? (j as { error: string }).error : "";
  if (!r.ok) throw new Error(said || (r.status >= 500 || j === null ? TROUBLE : `Something went wrong (error ${r.status}).`));
  if (j === null) throw new Error(TROUBLE);
  return j as T;
}
const post = <T,>(path: string, body: object) => call<T>(path, { method: "POST", body: JSON.stringify(body) });

export const api = {
  // airline: a code like DL to put that airline first, "any" for none, empty for the signed-in person's own
  deals: (from?: string, airline?: string, nonstop?: boolean) => {
    const q = [from ? `from=${from}` : "", airline ? `airline=${airline}` : "", nonstop ? "nonstop=1" : ""].filter(Boolean).join("&");
    return call<Deals>(`deals${q ? `?${q}` : ""}`);
  },
  route: (pair: string) => call<RouteDetail>(`route/${pair}`),
  calendar: (from: string, m: string) => call<{ days: { depart_date: string; price: number }[] }>(`calendar?from=${from}&m=${m}`),
  day: (from: string, day: string) => call<{ places: { destination: string; city: string; return_date: string; price: number; typical: number | null; airline: string | null }[] }>(`calendar/day?from=${from}&day=${day}`),
  weekends: (from: string) => call<{ trips: Weekend[] }>(`weekends?from=${from}`),
  finderOptions: () => call<FinderOptions>("finder/options"),
  finder: (q: string) => call<{ label: string; results: FinderResult[] }>(`finder?${q}`),
  me: () => call<Me>("me"),
  home: () => call<Home>("home"),
  settings: () => call<Settings>("settings"),
  map: () => call<MapData>("map"),
  chat: (messages: { role: "user" | "assistant"; content: string }[]) => post<{ reply?: string; error?: string }>("chat", { messages }),
  act: (action: string, body: object = {}) => post<{ ok: boolean; message: string }>(`action/${action}`, body),
  sendCode: (email: string) => post<{ ok: boolean }>("auth/code", { email }),
  deleteAccount: () => post<{ ok: boolean; message: string }>("account/delete", { confirm: "yes" }),
  verify: (email: string, code: string) => post<{ token: string; name: string }>("auth/verify", { email, code }),
  addDevice: (token: string, platform: string) => post("devices", { token, platform }),
  removeDevice: (token: string) => post("devices/remove", { token }),
};

// Sign up uses the website's form, then the person signs in with an email code
export async function signUp(fields: Record<string, string | string[]>) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const x of Array.isArray(v) ? v : [v]) body.append(k, x);
  const r = await fetch(`${BASE}/signup`, { method: "POST", body: body.toString(), headers: { "content-type": "application/x-www-form-urlencoded" } });
  const m = new URL(r.url).searchParams.get("m");
  return { ok: r.url.includes("/welcome"), message: m || "Done" };
}

export const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const d = (iso: string) => new Date(iso + "T12:00:00Z");
export const niceDate = (iso: string) => d(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
export const shortDate = (iso: string) => d(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
export const weekday = (iso: string) => d(iso).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
export const daysUntil = (iso: string) => Math.round((d(iso).getTime() - d(new Date().toISOString().slice(0, 10)).getTime()) / 86400000);
export const nights = (a: string, b: string) => Math.round((d(b).getTime() - d(a).getTime()) / 86400000);
export function ago(utc: string | null) {
  if (!utc) return "not yet";
  const mins = Math.round((Date.now() - new Date(utc.replace(" ", "T") + "Z").getTime()) / 60000);
  if (mins < 60) return `${Math.max(1, mins)} min ago`;
  const h = Math.round(mins / 60);
  return h < 36 ? `${h} hour${h === 1 ? "" : "s"} ago` : `${Math.round(h / 24)} days ago`;
}
