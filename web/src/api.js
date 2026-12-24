// JSON API for the Seatdip phone app (and anyone who wants the data).
//   GET  /api/v1/deals?from=ATL&region=europe   best current fare per route (&airline=DL|any; signed in: your airlines)
//   GET  /api/v1/route/ATL-LIS                   every date checked, trend, book-or-wait
//   GET  /api/v1/calendar?from=ATL&m=2027-03     cheapest fare leaving each day
//   POST /api/v1/auth/code    {email}            emails a 6-digit code
//   POST /api/v1/auth/verify  {email, code}      -> {token, name}; send it as "Authorization: Bearer <token>"
//   GET  /api/v1/me                              your routes, fares, trips and settings
//   POST /api/v1/devices      {token, platform}  register an Expo push token for alerts
//   POST /api/v1/devices/remove {token}
//   GET  /api/v1/home | settings | map         (signed in) home screen, settings and route map data
//   GET  /api/v1/weekends?from=ATL  /calendar/day?from=ATL&day=2027-03-04  /finder?vibe=beach&when=m:2027-03
//   POST /api/v1/chat {messages}              (signed in) Ask Seatdip, once ANTHROPIC_API_KEY is set
//   POST /api/v1/action/<name>  {...}           (signed in) the website's form actions, as JSON
import { bestPerRoute, latestRows, sortFares, mineNote } from "./board.js";
import { CITY, airlineName } from "./data.js";
import { bookOrWait, trueCost } from "./cost.js";
import { savedAll } from "./cache.js";
import { checkCode, sendCode } from "./auth.js";
import { chatApi, chatEnabled } from "./chat.js";
import { nonstopRows } from "./checks.js";
import { EXTRA_NAMES, MAP_EXTRA, deleteAccount, homeData, loadUser, userAction } from "./account.js";
import { AIRLINES, AIRLINE_CODES, AIRPORTS, ALERT_MODES, NEARBY, NEARBY_SAVINGS, OTHER_PCTS, PACKS, SIGNUP_ORIGINS, WINDOWS, regionOf, searchText } from "./data.js";
import { FINDER_LENGTHS, VIBES, findTrips, readQuery } from "./finder.js";
import { COORDS } from "./places.js";
import { SCHOOLS, SCHOOL_KEYS, addDays, breaksFor, isoToday } from "./schools.js";

const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" } });

function fareOut(f) {
  return { origin: f.origin, destination: f.destination, city: CITY[f.destination] || f.destination, from_city: CITY[f.origin] || f.origin,
    price: f.price, typical: f.typical, range: f.rangeLow ? [f.rangeLow, f.rangeHigh] : null, pct_off: f.pct, sale: f.sale,
    depart: f.depart, return: f.ret, airlines: f.carrier.map(airlineName), stops: f.stops, region: f.region,
    average: f.avg ?? null, dates_checked: f.checked ?? null, with_bag: trueCost(f).total,
    // Only for a signed-in person with airlines picked: their best fare on those airlines
    ...(f.mineAirlines ? { on_your_airlines: f.mine ? { price: f.mine.price, depart: f.mine.depart, return: f.mine.ret,
      airlines: f.mine.carrier.map(airlineName), typical: f.mine.typical, pct_off: f.mine.pct, sale: f.mine.sale, stops: f.mine.stops } : null,
      note: mineNote(f) || null } : {}) };
}

async function bearer(request, env) {
  const m = (request.headers.get("authorization") || "").match(/^Bearer ([A-Za-z0-9_-]{10,})$/);
  if (!m) return null;
  return await env.DB.prepare("SELECT * FROM users WHERE token = ?").bind(m[1]).first();
}

// Every /api/v1 answer is JSON, even when something breaks, so the app can show a real message
// instead of failing to read an HTML error page ("JSON Parse error: Unexpected character: <").
export async function api(request, env, ctx, parts) {
  try {
    return await handle(request, env, ctx, parts);
  } catch (e) {
    console.error(e);
    // D1 errors include the daily read limit (Dec 1, 2026) and the database being unreachable
    const db = /D1_|SQLITE|row read limit|exceeded/i.test(String(e?.message || e));
    return json({
      error: db ? "Seatdip can't reach its database right now. Try again in a few minutes."
        : "Something went wrong on Seatdip's side. Try again in a minute.",
      code: db ? "unavailable" : "server_error",
    }, db ? 503 : 500);
  }
}

async function handle(request, env, ctx, parts) {
  const method = request.method;
  if (method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST" } });
  const url = new URL(request.url);
  const p = parts.slice(2).join("/");
  // Chat reads its own body, so it goes before the body is parsed below
  if (p === "chat" && method === "POST") return chatApi(request, env, await bearer(request, env));
  const body = method === "POST" ? await request.json().catch(() => ({})) : {};

  if (p === "deals" && method === "GET") {
    const { rows, checkedAt } = await latestRows(env);
    const from = (url.searchParams.get("from") || "").toUpperCase();
    const region = url.searchParams.get("region");
    // Airlines the app puts first: ?airline=DL, ?airline=any for none, else the signed-in person's own.
    // Each fare then carries on_your_airlines (that airline's best fare, with its own pct_off and sale).
    const airlineQ = (url.searchParams.get("airline") || "").toUpperCase();
    const user = airlineQ ? null : await bearer(request, env);
    const airlines = airlineQ === "ANY" ? [] : AIRLINE_CODES.has(airlineQ) ? [airlineQ]
      : (user?.airlines || "").split(",").filter((a) => AIRLINE_CODES.has(a));
    const pool = url.searchParams.get("nonstop") === "1" ? nonstopRows(rows) : rows;  // ?nonstop=1: nonstop flights only
    let fares = bestPerRoute(from ? pool.filter((r) => r.origin === from) : pool, { airlines });
    if (region) fares = fares.filter((f) => f.region === region);
    return json({ checked_at: checkedAt, ...(airlines.length ? { your_airlines: airlines.map(airlineName) } : {}),
      fares: sortFares(fares, url.searchParams.get("sort") === "price" ? "price" : "deal").map(fareOut) });
  }
  const rm = p.match(/^route\/([A-Z]{3})-([A-Z]{3})$/i);
  if (rm && method === "GET") {
    const [o, d] = [rm[1].toUpperCase(), rm[2].toUpperCase()];
    const { rows } = await latestRows(env);
    const mine = rows.filter((r) => r.origin === o && r.destination === d);
    const best = bestPerRoute(mine)[0];
    if (!best) return json({ error: "not checked yet" }, 404);
    const t = await env.DB.prepare("SELECT series FROM route_trends WHERE origin = ? AND destination = ? AND cabin = 'ECONOMY'").bind(o, d).first();
    return json({ best: fareOut(best), dates: mine.map((r) => ({ depart: r.depart_date, return: r.return_date, price: r.price })).sort((a, b) => a.depart.localeCompare(b.depart)),
      history: t ? JSON.parse(t.series || "[]") : [], advice: bookOrWait({ depart: best.depart, destination: d, origin: o, sale: best.sale }) });
  }
  if (p === "calendar" && method === "GET") {
    const from = (url.searchParams.get("from") || "ATL").toUpperCase();
    const m = /^\d{4}-\d{2}$/.test(url.searchParams.get("m") || "") ? url.searchParams.get("m") : new Date().toISOString().slice(0, 7);
    const { results } = await savedAll(env, `api-cal:${from}:${m}`, "prices", env.DB.prepare(
      `SELECT depart_date, MIN(price) AS price FROM price_rows_latest WHERE origin = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-3 days')
       AND substr(depart_date, 1, 7) = ? GROUP BY depart_date ORDER BY depart_date`).bind(from, m));
    return json({ from, month: m, days: results });
  }
  if (p === "weekends" && method === "GET") {
    const from = (url.searchParams.get("from") || "ATL").toUpperCase();
    const { results } = await env.DB.prepare(
      `SELECT w.destination, w.depart_date, w.return_date, w.price, w.typical, w.airline, w.stops FROM weekend_prices w
       JOIN (SELECT destination, depart_date, MAX(checked_at) AS m FROM weekend_prices WHERE origin = ? AND checked_at >= datetime('now', '-7 days')
             AND depart_date >= date('now') GROUP BY destination, depart_date) x
       ON x.destination = w.destination AND x.depart_date = w.depart_date AND x.m = w.checked_at
       WHERE w.origin = ? ORDER BY w.depart_date, w.price`).bind(from, from).all();
    return json({ from, trips: results.map((r) => ({ ...r, city: CITY[r.destination] || r.destination,
      airline: r.airline ? r.airline.split(",").slice(0, 2).map(airlineName).join(" + ") : null })) });
  }
  if (p === "calendar/day" && method === "GET") {
    const from = (url.searchParams.get("from") || "ATL").toUpperCase(), day = url.searchParams.get("day") || "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: "day must be YYYY-MM-DD" }, 400);
    const { results } = await savedAll(env, `api-day:${from}:${day}`, "prices", env.DB.prepare(
      `SELECT destination, return_date, MIN(price) AS price, typical, airline FROM price_rows_latest WHERE origin = ? AND cabin = 'ECONOMY'
       AND checked_at >= datetime('now', '-3 days') AND depart_date = ? GROUP BY destination ORDER BY price LIMIT 20`).bind(from, day));
    return json({ from, day, places: results.map((r) => ({ ...r, city: CITY[r.destination] || r.destination,
      airline: r.airline ? r.airline.split(",").slice(0, 2).map(airlineName).join(" + ") : null })) });
  }
  if (p === "finder/options" && method === "GET") {
    const today = isoToday();
    const months = Array.from({ length: 11 }, (_, i) => { const d = new Date(); d.setUTCDate(15); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7); });
    return json({ vibes: VIBES, lengths: FINDER_LENGTHS, months, origins: SIGNUP_ORIGINS.map((c) => ({ code: c, city: CITY[c] || c })),
      breaks: SCHOOL_KEYS.flatMap((k) => breaksFor(k, today).map((b) => ({ value: `b:${k}:${b.key}`, school: SCHOOLS[k].name, name: b.name, start: b.start, end: b.end }))) });
  }
  if (p === "finder" && method === "GET") {
    const q = readQuery(url, null);
    if (!q.start) return json({ error: "pick when you want to go" }, 400);
    const list = await findTrips(env, q);
    return json({ label: q.label, from: q.from, budget: q.budget, results: list.map((x) => ({ code: x.code, city: CITY[x.code] || x.code, vibes: x.match,
      weather: x.weather.note ? x.weather.note.replace("&deg;", "\u00b0") : "", status: x.status,
      price: x.real ? x.real.price : null, depart: x.real?.depart_date || null, return: x.real?.return_date || null,
      rough: x.status === "rough" ? Math.round((x.rough * 1.4) / 10) * 10 : null })) });
  }
  if (p === "auth/code" && method === "POST") {
    if (String(body.email || "").includes("@")) await sendCode(env, ctx, body.email);
    return json({ ok: true, note: "If that email has an account, a code is on its way." });
  }
  if (p === "auth/verify" && method === "POST") {
    const r = await checkCode(env, body.email, body.code);
    return typeof r === "string" ? json({ error: r }, 401) : json({ token: r.token, name: r.name });
  }

  const user = await bearer(request, env);
  if (!user) return json({ error: "sign in first" }, 401);
  if (p === "me" && method === "GET") {
    const { watches, fares } = await loadUser(env, user);
    const { results: trips } = await env.DB.prepare("SELECT * FROM bookings WHERE user_id = ? ORDER BY depart_date").bind(user.id).all();
    const { results: budgets } = await env.DB.prepare("SELECT id, origin, max_price, region, months_ahead FROM budget_watches WHERE user_id = ? ORDER BY id").bind(user.id).all();
    return json({ name: user.name, email: user.email, school: user.school, airlines: user.airlines, alerts_on: !!user.active,
      routes: watches.map((w) => ({ id: w.id, origin: w.origin, destination: w.destination, nights: [w.min_nights, w.max_nights], active: !!w.active })),
      fares: sortFares(fares, "deal").map(fareOut), trips, budgets });
  }
  if (p === "home" && method === "GET") {
    const h = await homeData(env, user);
    return json({ ...h, name: user.name, alerts_on: !!user.active, chat_on: chatEnabled(env), top: h.top.map(fareOut) });
  }
  if (p === "settings" && method === "GET") {
    const home = await env.DB.prepare("SELECT origin, COUNT(*) AS n FROM watches WHERE user_id = ? GROUP BY origin ORDER BY n DESC LIMIT 1").bind(user.id).first();
    const origin = home?.origin || "ATL";
    return json({ name: user.name, email: user.email, created_at: user.created_at, alerts_on: !!user.active, digest: !!user.digest,
      home: origin, home_routes: home?.n || 0, origins: [...new Set([...SIGNUP_ORIGINS, origin])].map((c) => ({ code: c, city: CITY[c] || c })),
      nearby: (user.nearby || "").split(",").filter(Boolean), nearby_options: (NEARBY[origin] || []).map(([c, h]) => ({ code: c, city: CITY[c] || c, hours: h })),
      nearby_savings: user.nearby_savings || 150, savings_options: NEARBY_SAVINGS,
      airlines: (user.airlines || "").split(",").filter(Boolean), airline_mode: user.airline_mode || "prefer", airline_options: AIRLINES.map(([code, name]) => ({ code, name })),
      other_airlines_pct: user.other_airlines_pct ?? null, other_pct_options: OTHER_PCTS, nonstop_only: user.max_stops === 0,
      windows: (user.windows || "").split(",").filter(Boolean), window_options: WINDOWS.map(([key, name, sub]) => ({ key, name, sub })),
      alert_mode: user.alert_mode || "all", alert_mode_options: ALERT_MODES.map(([key, name, sub]) => ({ key, name, sub })),
      school: user.school, breaks_only: !!user.breaks_only, schools: SCHOOL_KEYS.map((k) => ({ key: k, name: SCHOOLS[k].name })),
      packs: Object.entries(PACKS).map(([key, pk]) => ({ key, name: pk.name, blurb: pk.blurb, count: pk.dests.length, dests: pk.dests })),
      airports: AIRPORTS.map(([code, city]) => ({ code, city, region: regionOf(code), search: searchText(code) })) });
  }
  if (p === "map" && method === "GET") {
    const { watches, fares } = await loadUser(env, user);
    const homes = {};
    for (const w of watches) homes[w.origin] = (homes[w.origin] || 0) + 1;
    const home = Object.entries(homes).sort((a, b) => b[1] - a[1])[0]?.[0] || "ATL";
    const coords = { ...COORDS, ...MAP_EXTRA };
    const low = Object.fromEntries(fares.filter((f) => f.origin === home).map((f) => [f.destination, f]));
    const byDest = Object.fromEntries(watches.filter((w) => w.origin === home).map((w) => [w.destination, w]));
    return json({ home: { code: home, lat: (coords[home] || MAP_EXTRA.ATL)[0], lon: (coords[home] || MAP_EXTRA.ATL)[1] },
      airports: Object.entries(coords).filter(([c]) => c !== home).map(([c, [lat, lon]]) => ({ code: c, city: CITY[c] || EXTRA_NAMES[c] || c, lat, lon,
        watch_id: byDest[c]?.id || null, active: !!byDest[c]?.active, nights: byDest[c] ? [byDest[c].min_nights, byDest[c].max_nights] : null,
        price: low[c]?.price ?? null, sale: !!low[c]?.sale })) });
  }
  // Same actions as the website's forms: add, pack/KEY, watch/ID, watch/ID/delete, watch/ID/toggle, alerts, digest,
  // airlines (others_on, others_pct, stops_set + nonstop), alertprefs (window, alert_mode), nearby, school, home, booking-add, booking/ID/delete, budget-add, budget/ID/delete
  const act = p.match(/^action\/([a-z0-9/-]+)$/);
  if (act && method === "POST") {
    const form = new URLSearchParams();
    for (const [k, v] of Object.entries(body || {})) for (const x of Array.isArray(v) ? v : [v]) if (x != null && x !== false) form.append(k, String(x));
    const message = await userAction(env, user, act[1], form);
    return json({ ok: true, message });
  }
  // Apple's guideline 5.1.1(v): people who sign up in the app can delete their account in the app
  if (p === "account/delete" && method === "POST") {
    if (String(body?.confirm || "") !== "yes") return json({ error: "confirm must be yes" }, 400);
    await deleteAccount(env, user);
    return json({ ok: true, message: "Your account and everything in it is deleted." });
  }
  if (p === "devices" && method === "POST") {
    const t = String(body.token || "");
    if (!/^(ExponentPushToken|ExpoPushToken)\[[^\]]+\]$/.test(t)) return json({ error: "not an Expo push token" }, 400);
    await env.DB.prepare(`INSERT INTO devices (token, user_id, platform) VALUES (?, ?, ?)
      ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform`).bind(t, user.id, String(body.platform || "ios").slice(0, 10)).run();
    return json({ ok: true });
  }
  if (p === "devices/remove" && method === "POST") {
    await env.DB.prepare("DELETE FROM devices WHERE token = ? AND user_id = ?").bind(String(body.token || ""), user.id).run();
    return json({ ok: true });
  }
  return json({ error: "not found" }, 404);
}
