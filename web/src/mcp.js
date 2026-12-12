// The remote MCP server behind POST /mcp: what the "Seatdip" connector in Claude talks to.
// oauth.js checks the access token first and hands over ctx.props.userId (the Seatdip user who
// approved it with an email code). Every tool acts as that user.
//
// Hand-rolled on purpose, like Basecamp's: a few tools, JSON answers, no SDK, no sessions.
// Dual-era: clients on protocol 2026-07-28 send the version in each request's _meta and the
// MCP-Protocol-Version header; older ones start with initialize. Every call stands on its own.
//
// Reads go through the phone app's JSON API (api.js) and writes through the same actions as the
// website's forms (userAction), so validation and limits live in one place. Nothing here calls an AI model.
import { api } from "./api.js";
import { userAction } from "./account.js";
import { CABINS, PACKS, REGIONS } from "./data.js";
import { SCHOOLS, SCHOOL_KEYS, breaksFor } from "./schools.js";

const MODERN_VERSIONS = ["2026-07-28"];
const LEGACY_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const SUPPORTED = [...MODERN_VERSIONS, ...LEGACY_VERSIONS];
const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const SITE = "https://seatdip.com";
const SERVER_INFO = {
  name: "seatdip", title: "Seatdip", version: "1.1.0", websiteUrl: `${SITE}/claude`,
  icons: [
    { src: `${SITE}/icon-512.png`, mimeType: "image/png", sizes: ["512x512"] },
    { src: `${SITE}/favicon.svg`, mimeType: "image/svg+xml", sizes: ["any"] },
  ],
};
const INSTRUCTIONS =
  "Seatdip is a free flight sale alert service. It checks real round-trip fares (mostly economy, from Google Flights data) on the routes people watch " +
  "and shows the same price for a given flight to everyone. Prices are the cheapest on any airline; on_your_airlines is the person's own airline pick. " +
  "It emails people when one goes on sale. A sale means below Google's usual range, and at least 30% under the typical price. " +
  "Prices are in US dollars, round trip, per person. Only quote prices a tool returned, and say fares can change before booking. " +
  "Use 3-letter airport codes (ATL, LIS) in tool calls. Pages on the site: /r/ATL-LIS for a route, /calendar, /weekends, /finder. " +
  "Only change the person's routes, trips, budget watches or settings when they ask. Write plainly and never use em dashes.";

const ALLOWED_ORIGINS = new Set(["https://claude.ai", "https://claude.com"]);

class ToolError extends Error {}

// ---------- helpers ----------

const AIRPORT = { type: "string", pattern: "^[A-Za-z]{3}$", description: "3-letter airport code, like ATL" };
const DAY = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" };
const MONTH = { type: "string", pattern: "^\\d{4}-\\d{2}$", description: "YYYY-MM" };
const REGION_KEYS = REGIONS.map(([r]) => r).filter((r) => r !== "all");
const obj = (properties, required = []) => ({ type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false });
const up = (v) => String(v || "").trim().toUpperCase();
const code = (v, what = "airport") => {
  const c = up(v);
  if (!/^[A-Z]{3}$/.test(c)) throw new ToolError(`${what} must be a 3-letter airport code, like ATL`);
  return c;
};
const intIn = (v, lo, hi, what) => {
  if (!Number.isInteger(v) || v < lo || v > hi) throw new ToolError(`${what} must be a whole number from ${lo} to ${hi}`);
  return v;
};

// Calls the phone app's JSON API as this user and returns the parsed body
async function get(c, path, params = {}) {
  const url = new URL(`${SITE}/api/v1/${path}`);
  for (const [k, v] of Object.entries(params)) for (const x of [].concat(v)) if (x != null && x !== "") url.searchParams.append(k, String(x));
  const req = new Request(url, { headers: c.user.token ? { authorization: `Bearer ${c.user.token}` } : {} });
  const res = await api(req, c.env, c.ctx, ["api", "v1", ...path.split("/")]);
  const data = await res.json();
  if (res.status >= 400) throw new ToolError(data.error || `request failed (${res.status})`);
  return data;
}

// Runs one of the website's form actions as this user. Returns its message.
const FAILED = /^(Use |Check |Enter |Pick |That's|That route|You're|Unknown|Nothing)/;
async function act(c, action, fields = {}) {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) for (const x of [].concat(v)) if (x != null && x !== false) form.append(k, String(x));
  const message = await userAction(c.env, c.user, action, form);
  // Fresh copy of the user so a second action in the same call sees the change
  c.user = await c.env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(c.user.id).first();
  if (FAILED.test(message)) throw new ToolError(message);
  return message;
}

async function myWatch(c, id) {
  const w = await c.env.DB.prepare("SELECT * FROM watches WHERE id = ? AND user_id = ?").bind(id, c.user.id).first();
  if (!w) throw new ToolError(`Route #${id} isn't one of yours. Find ids with get_my_account.`);
  return w;
}

const ROUTE_OPTIONS = {
  min_nights: { type: "integer", minimum: 1, maximum: 30, description: "Shortest trip in nights (default 5)" },
  max_nights: { type: "integer", minimum: 1, maximum: 30, description: "Longest trip in nights (default 10)" },
  cabin: { type: "string", enum: CABINS, description: "Default ECONOMY" },
  months_ahead: { type: "integer", minimum: 1, maximum: 11, description: "How far ahead to look for dates (default 6)" },
  drop_pct: { type: "integer", minimum: 5, maximum: 80, description: "Also alert when this many percent under typical (default 30)" },
  max_price: { type: ["integer", "null"], minimum: 1, description: "Also alert when under this price. null clears it" },
  nonstop_only: { type: "boolean" },
};
function optionFields(args, w = null) {
  const pick = (k, wk) => (args[k] !== undefined ? args[k] : w ? w[wk] : undefined);
  const nonstop = args.nonstop_only !== undefined ? args.nonstop_only : w ? w.max_stops === 0 : false;
  return {
    min_nights: pick("min_nights", "min_nights"), max_nights: pick("max_nights", "max_nights"), cabin: pick("cabin", "cabin"),
    months_ahead: pick("months_ahead", "months_ahead"), drop_pct: pick("drop_pct", "drop_pct"),
    max_price: pick("max_price", "max_price") ?? "", max_stops: nonstop ? "0" : "",
  };
}

const short = (f) => ({ to: `${f.city} (${f.destination})`, from: f.origin, price: f.price, typical: f.typical, pct_off: f.pct_off, on_sale: f.sale,
  leave: f.depart, back: f.return, airlines: f.airlines, stops: f.stops, region: f.region, page: `${SITE}/r/${f.origin}-${f.destination}` });

// ---------- tools ----------

const tools = [
  // Public fare data
  {
    name: "search_deals", title: "Search current fares", readOnly: true,
    description: "Best current round-trip fare on every route Seatdip checks, sales first. Filter by departure airport, region, top price or departure month. " +
      "Leave out from to use the person's home airport.",
    inputSchema: obj({ from: AIRPORT, region: { type: "string", enum: REGION_KEYS }, max_price: { type: "integer", minimum: 1 }, month: MONTH,
      sort: { type: "string", enum: ["deal", "price"], description: "deal (default): biggest savings first. price: cheapest first" },
      limit: { type: "integer", minimum: 1, maximum: 50, description: "Default 20" } }),
    async run(a, c) {
      const from = a.from ? code(a.from, "from") : await home(c);
      const d = await get(c, "deals", { from, region: a.region, sort: a.sort });
      let fares = d.fares;
      if (a.max_price) fares = fares.filter((f) => f.price <= a.max_price);
      if (a.month) fares = fares.filter((f) => (f.depart || "").startsWith(a.month));
      return { checked_at: d.checked_at, from, total: fares.length, fares: fares.slice(0, a.limit || 20).map(short) };
    },
  },
  {
    name: "get_route", title: "Look at one route", readOnly: true,
    description: "One route: today's best fare, Google's typical price and usual range, the cheapest dates, the 60-day trend, and Seatdip's book-or-wait advice.",
    inputSchema: obj({ origin: AIRPORT, destination: AIRPORT }, ["origin", "destination"]),
    async run(a, c) {
      const o = code(a.origin, "origin"), dest = code(a.destination, "destination");
      let d;
      try { d = await get(c, `route/${o}-${dest}`); } catch (e) {
        if (e instanceof ToolError && /not checked/.test(e.message)) throw new ToolError(`Seatdip isn't checking ${o} to ${dest} yet. add_routes would start checking it within about an hour.`);
        throw e;
      }
      const s = (d.history || []).map((p) => p[1]).filter((x) => typeof x === "number");
      const avg = (x) => (x.length ? Math.round(x.reduce((p, q) => p + q, 0) / x.length) : null);
      return { best: short(d.best), usual_range: d.best.range, average_of_dates: d.best.average, with_a_bag: d.best.with_bag, advice: d.advice,
        cheapest_dates: [...d.dates].sort((x, y) => x.price - y.price).slice(0, 10), dates_checked: d.dates.length,
        trend: { last_7_days_avg: avg(s.slice(-7)), before_that_avg: avg(s.slice(-30, -7)), low_60_days: s.length ? Math.min(...s.slice(-60)) : null } };
    },
  },
  {
    name: "fare_calendar", title: "Cheapest fare by day", readOnly: true,
    description: "For one month, the cheapest fare leaving each day from an airport. Pass day instead to list the places you can go leaving that exact day.",
    inputSchema: obj({ from: AIRPORT, month: MONTH, day: { ...DAY, description: "YYYY-MM-DD: list destinations leaving this day" } }),
    async run(a, c) {
      const from = a.from ? code(a.from, "from") : await home(c);
      if (a.day) return get(c, "calendar/day", { from, day: a.day });
      return get(c, "calendar", { from, m: a.month });
    },
  },
  {
    name: "weekend_trips", title: "Weekend trips", readOnly: true,
    description: "Friday-to-Sunday style short trips Seatdip checked from an airport, by weekend, cheapest first within each.",
    inputSchema: obj({ from: AIRPORT, limit: { type: "integer", minimum: 1, maximum: 60, description: "Default 30" } }),
    async run(a, c) {
      const from = a.from ? code(a.from, "from") : await home(c);
      const d = await get(c, "weekends", { from });
      return { from, total: d.trips.length, trips: d.trips.slice(0, a.limit || 30) };
    },
  },
  {
    name: "find_trips", title: "Trip finder", readOnly: true,
    description: "Suggests places to go in a time window, matched to vibes, weather and budget. 'when' is m:YYYY-MM for a month, or a school break value " +
      "from trip_finder_options (like b:uga:spring). Results with status 'real' have a checked fare; 'rough' ones are estimates.",
    inputSchema: obj({ when: { type: "string", description: "m:2027-03 or a break value like b:uga:spring" }, from: AIRPORT,
      vibes: { type: "array", items: { type: "string" }, description: "Any of the vibes from trip_finder_options, like beach or city" },
      length: { type: "string", enum: ["weekend", "short", "week", "long"], description: "Default week" },
      budget: { type: "integer", minimum: 100, maximum: 5000, description: "Round-trip budget in dollars (default 800)" } }, ["when"]),
    async run(a, c) {
      const from = a.from ? code(a.from, "from") : await home(c);
      return get(c, "finder", { when: a.when, from, vibe: a.vibes || [], len: a.length, budget: a.budget });
    },
  },
  {
    name: "trip_finder_options", title: "Trip finder choices", readOnly: true,
    description: "The vibes, trip lengths, months and school breaks find_trips accepts.",
    inputSchema: obj({}),
    run: (a, c) => get(c, "finder/options"),
  },
  {
    name: "school_breaks", title: "School breaks", readOnly: true,
    description: `Upcoming break dates for a school (${SCHOOL_KEYS.join(", ")}). Leave out school to use the person's school.`,
    inputSchema: obj({ school: { type: "string", enum: SCHOOL_KEYS } }),
    async run(a, c) {
      const k = a.school || c.user.school;
      if (!k || !SCHOOLS[k]) return { schools: SCHOOL_KEYS.map((x) => ({ key: x, name: SCHOOLS[x].name })) };
      return { school: SCHOOLS[k].full || SCHOOLS[k].name, breaks: breaksFor(k), note: "Summer dates are estimates." };
    },
  },

  // Their account
  {
    name: "get_home", title: "Their home screen", readOnly: true,
    description: "What the person's Seatdip home shows: top deals on their routes, recent alerts, upcoming breaks and trip summaries.",
    inputSchema: obj({}),
    async run(a, c) {
      const d = await get(c, "home");
      return { ...d, top: (d.top || []).map(short) };
    },
  },
  {
    name: "get_my_account", title: "Their routes, trips and watches", readOnly: true,
    description: "The person's watched routes (with ids), best fare on each, booked trips being watched for price drops, and budget watches. Use the ids to change things.",
    inputSchema: obj({}),
    async run(a, c) {
      const d = await get(c, "me");
      const { results: opts } = await c.env.DB.prepare(
        "SELECT id, cabin, months_ahead, drop_pct, max_price, max_stops FROM watches WHERE user_id = ?").bind(c.user.id).all();
      const byId = Object.fromEntries(opts.map((o) => [o.id, o]));
      const best = Object.fromEntries(d.fares.map((f) => [`${f.origin}-${f.destination}`, f]));
      return {
        name: d.name, email: d.email, sale_emails_on: d.alerts_on,
        routes: d.routes.map((r) => {
          const o = byId[r.id] || {}, f = best[`${r.origin}-${r.destination}`];
          return { id: r.id, route: `${r.origin}-${r.destination}`, nights: r.nights, paused: !r.active, cabin: o.cabin, months_ahead: o.months_ahead,
            drop_pct: o.drop_pct, max_price: o.max_price, nonstop_only: o.max_stops === 0, best_now: f ? { price: f.price, typical: f.typical, on_sale: f.sale, leave: f.depart, back: f.return,
              ...(f.on_your_airlines !== undefined ? { on_your_airlines: f.on_your_airlines } : {}) } : null };
        }),
        trips: d.trips.map((t) => ({ id: t.id, route: `${t.origin}-${t.destination}`, leave: t.depart_date, back: t.return_date, paid: t.price_paid,
          airline: t.airline, alert_when_drops_by: t.min_drop, last_price: t.last_price ?? null })),
        budget_watches: d.budgets,
      };
    },
  },
  {
    name: "get_settings", title: "Their settings", readOnly: true,
    description: "Email settings, home airport, nearby airports, airlines, school, plus the choices each setting accepts.",
    inputSchema: obj({}),
    async run(a, c) {
      const d = await get(c, "settings");
      return { ...d, checkin_emails_on: d.digest, sale_emails_on: d.alerts_on, alerts_on: undefined, digest: undefined };
    },
  },
  {
    name: "add_routes", title: "Watch new routes", readOnly: false,
    description: "Starts watching routes from one airport (the home airport if left out). Prices show up after the next check, within about an hour. " +
      "Skips routes they already watch. There's a limit on routes per person.",
    inputSchema: obj({ destinations: { type: "array", items: AIRPORT, minItems: 1, maxItems: 20 }, origin: AIRPORT, ...ROUTE_OPTIONS }, ["destinations"]),
    async run(a, c) {
      const origin = a.origin ? code(a.origin, "origin") : await home(c);
      const dests = a.destinations.map((d) => code(d, "each destination"));
      const msg = await act(c, "add", { origin, destinations: dests.join(","), ...optionFields(a) });
      return { message: msg };
    },
  },
  {
    name: "update_route", title: "Change a route", readOnly: false, destructive: true,
    description: "Changes a watched route's trip length, cabin, how far ahead to look, sale threshold, price alert or nonstop setting. Fields left out stay as they are. " +
      "Use paused to pause or resume it.",
    inputSchema: obj({ id: { type: "integer", minimum: 1 }, paused: { type: "boolean" }, ...ROUTE_OPTIONS }, ["id"]),
    async run(a, c) {
      const w = await myWatch(c, a.id);
      const out = [];
      if (Object.keys(ROUTE_OPTIONS).some((k) => a[k] !== undefined)) out.push(await act(c, `watch/${w.id}`, optionFields(a, w)));
      if (a.paused !== undefined && a.paused === !!w.active) out.push(await act(c, `watch/${w.id}/toggle`));
      if (!out.length) return { message: "Nothing changed" };
      return { message: out.join(". ") };
    },
  },
  {
    name: "remove_route", title: "Stop watching a route", readOnly: false, destructive: true,
    description: "Stops watching one route and drops its alert history. Get the id from get_my_account.",
    inputSchema: obj({ id: { type: "integer", minimum: 1 } }, ["id"]),
    async run(a, c) {
      await myWatch(c, a.id);
      return { message: await act(c, `watch/${a.id}/delete`) };
    },
  },
  {
    name: "add_route_pack", title: "Add a pack of routes", readOnly: false,
    description: "Adds a ready-made set of destinations from their home airport: " +
      ["starter: the starter set", ...Object.entries(PACKS).map(([k, p]) => `${k}: ${p.name} (${p.blurb})`)].join("; ") + ".",
    inputSchema: obj({ pack: { type: "string", enum: ["starter", ...Object.keys(PACKS)] } }, ["pack"]),
    async run(a, c) { return { message: await act(c, `pack/${a.pack}`) }; },
  },
  {
    name: "add_trip", title: "Watch a booked trip", readOnly: false,
    description: "Watches a flight they already booked and emails them if the same trip gets cheaper by min_drop dollars, so they can ask the airline for credit. Up to 10 trips.",
    inputSchema: obj({ origin: AIRPORT, destination: AIRPORT, leave: DAY, back: DAY, paid: { type: "integer", minimum: 20, maximum: 20000 },
      airline: { type: "string", description: "2-letter code like DL, optional" },
      min_drop: { type: "integer", enum: [25, 40, 75, 100, 150], description: "Default 40" } }, ["origin", "destination", "leave", "back", "paid"]),
    async run(a, c) {
      return { message: await act(c, "booking-add", { origin: code(a.origin), destination: code(a.destination), depart: a.leave, return: a.back,
        paid: a.paid, airline: a.airline ? up(a.airline) : "", min_drop: a.min_drop || 40 }) };
    },
  },
  {
    name: "remove_trip", title: "Stop watching a booked trip", readOnly: false, destructive: true,
    description: "Stops watching a booked trip. Get the id from get_my_account.",
    inputSchema: obj({ id: { type: "integer", minimum: 1 } }, ["id"]),
    async run(a, c) {
      const t = await c.env.DB.prepare("SELECT id FROM bookings WHERE id = ? AND user_id = ?").bind(a.id, c.user.id).first();
      if (!t) throw new ToolError(`Trip #${a.id} isn't one of yours`);
      return { message: await act(c, `booking/${a.id}/delete`) };
    },
  },
  {
    name: "add_budget_watch", title: "Watch anywhere under a price", readOnly: false,
    description: "Emails them when anywhere (or anywhere in one region) drops under a price from an airport. Up to 5.",
    inputSchema: obj({ max_price: { type: "integer", minimum: 50, maximum: 5000 }, origin: AIRPORT, region: { type: "string", enum: REGION_KEYS } }, ["max_price"]),
    async run(a, c) {
      const origin = a.origin ? code(a.origin, "origin") : await home(c);
      return { message: await act(c, "budget-add", { origin, max: a.max_price, region: a.region || "any" }) };
    },
  },
  {
    name: "remove_budget_watch", title: "Remove a budget watch", readOnly: false, destructive: true,
    description: "Removes a budget watch. Get the id from get_my_account.",
    inputSchema: obj({ id: { type: "integer", minimum: 1 } }, ["id"]),
    async run(a, c) {
      const b = await c.env.DB.prepare("SELECT id FROM budget_watches WHERE id = ? AND user_id = ?").bind(a.id, c.user.id).first();
      if (!b) throw new ToolError(`Budget watch #${a.id} isn't one of yours`);
      return { message: await act(c, `budget/${a.id}/delete`) };
    },
  },
  {
    name: "update_settings", title: "Change settings", readOnly: false, destructive: true,
    description: "Changes their settings. Fields left out stay as they are. home_airport moves every route from the old home to the new one. " +
      "airlines: codes like DL, AA (empty list means any airline); airline_mode only shows and alerts sales on those airlines, " +
      "prefer falls back to others on routes they don't fly. other_airlines_pct (30, 40, 50 or 60, null for never): with only, " +
      "another airline's sale still alerts at that % off. travel_windows: summer, winter, spring, weekends or any; sales outside " +
      "them never email. alert_mode: all (every sale right away), big (only 40%+ off) or weekly (one Sunday roundup). " +
      "nearby_airports must be from the nearby_options get_settings lists.",
    inputSchema: obj({
      sale_emails: { type: "boolean", description: "Sale alert emails on or off" },
      checkin_emails: { type: "boolean", description: "The regular check-in email on or off" },
      home_airport: AIRPORT,
      airlines: { type: "array", items: { type: "string" } },
      airline_mode: { type: "string", enum: ["prefer", "only"] },
      other_airlines_pct: { type: ["integer", "null"], enum: [30, 40, 50, 60, null] },
      travel_windows: { type: "array", items: { type: "string", enum: ["summer", "winter", "spring", "weekends", "any"] } },
      alert_mode: { type: "string", enum: ["all", "big", "weekly"] },
      nonstop_only: { type: "boolean", description: "Only alert on, and show on home, nonstop flights" },
      school: { type: ["string", "null"], enum: [...SCHOOL_KEYS, null], description: "null clears it" },
      breaks_only: { type: "boolean", description: "Only alert on dates during school breaks" },
      nearby_airports: { type: "array", items: AIRPORT },
      nearby_savings: { type: "integer", description: "Only show a nearby airport when it saves at least this much" },
    }),
    async run(a, c) {
      const out = [];
      const u = () => c.user;
      if (a.sale_emails !== undefined && a.sale_emails !== !!u().active) out.push(await act(c, "alerts"));
      if (a.checkin_emails !== undefined && a.checkin_emails !== !!u().digest) out.push(await act(c, "digest"));
      if (a.home_airport) out.push(await act(c, "home", { origin: code(a.home_airport, "home_airport") }));
      if (a.airlines !== undefined || a.airline_mode !== undefined || a.other_airlines_pct !== undefined || a.nonstop_only !== undefined) {
        const list = a.airlines !== undefined ? a.airlines.map(up) : (u().airlines || "").split(",").filter(Boolean);
        const pct = a.other_airlines_pct !== undefined ? a.other_airlines_pct : u().other_airlines_pct;
        out.push(await act(c, "airlines", { airline: list, mode: a.airline_mode || u().airline_mode || "prefer",
          others_on: pct ? "1" : "", others_pct: String(pct || 40), stops_set: "1",
          nonstop: (a.nonstop_only !== undefined ? a.nonstop_only : u().max_stops === 0) ? "1" : "" }));
      }
      if (a.travel_windows !== undefined || a.alert_mode !== undefined) {
        out.push(await act(c, "alertprefs", {
          window: a.travel_windows !== undefined ? a.travel_windows : (u().windows || "any").split(","),
          alert_mode: a.alert_mode || u().alert_mode || "all" }));
      }
      if (a.school !== undefined || a.breaks_only !== undefined) {
        const school = a.school !== undefined ? a.school : u().school;
        out.push(await act(c, "school", { school: school || "", breaks_only: (a.breaks_only !== undefined ? a.breaks_only : !!u().breaks_only) ? "1" : "" }));
      }
      if (a.nearby_airports !== undefined || a.nearby_savings !== undefined) {
        const list = a.nearby_airports !== undefined ? a.nearby_airports.map(up) : (u().nearby || "").split(",").filter(Boolean);
        out.push(await act(c, "nearby", { airport: list, savings: a.nearby_savings ?? u().nearby_savings ?? 150 }));
      }
      return { message: out.length ? out.join(". ") : "Nothing changed" };
    },
  },
];

async function home(c) {
  const r = await c.env.DB.prepare("SELECT origin, COUNT(*) n FROM watches WHERE user_id = ? GROUP BY origin ORDER BY n DESC LIMIT 1").bind(c.user.id).first();
  return r?.origin || "ATL";
}

const byName = new Map(tools.map((t) => [t.name, t]));
const toolList = () => tools.map((t) => ({
  name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema,
  annotations: { title: t.title, readOnlyHint: t.readOnly, ...(t.readOnly ? {} : { destructiveHint: !!t.destructive, idempotentHint: false }), openWorldHint: false },
}));

// ---------- JSON-RPC over HTTP ----------

const JSON_HEADERS = { "content-type": "application/json" };
const reply = (id, result) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { headers: JSON_HEADERS });
function rpcError(id, code, message, status, data) {
  const error = { code, message };
  if (data !== undefined) error.data = data;
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: id ?? null, error }), { status, headers: JSON_HEADERS });
}

function headerValue(req, name) {
  const v = req.headers.get(name);
  if (v === null) return null;
  const m = /^=\?base64\?([A-Za-z0-9+/=]*)\?=$/.exec(v);
  if (!m) return v;
  try { return new TextDecoder().decode(Uint8Array.from(atob(m[1]), (ch) => ch.charCodeAt(0))); } catch { return null; }
}

async function callTool(params, c) {
  const tool = typeof params.name === "string" ? byName.get(params.name) : undefined;
  if (!tool) return { unknown: String(params.name) };
  const args = params.arguments ?? {};
  try {
    if (!args || typeof args !== "object" || Array.isArray(args)) throw new ToolError("arguments must be an object");
    const data = await tool.run(args, c);
    const text = data && typeof data.message === "string" && Object.keys(data).length === 1 ? data.message : JSON.stringify(data);
    return { content: [{ type: "text", text }], structuredContent: data && typeof data === "object" && !Array.isArray(data) ? data : { value: data }, isError: false };
  } catch (err) {
    if (!(err instanceof ToolError)) throw err;
    return { content: [{ type: "text", text: err.message }], isError: true };
  }
}

export async function handleMcp(req, env, ctx) {
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin && !ALLOWED_ORIGINS.has(origin)) return rpcError(null, -32600, "origin not allowed", 403);
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });

  let msg;
  try { msg = JSON.parse(await req.text()); } catch { return rpcError(null, -32700, "Parse error", 400); }
  if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcError(null, -32600, "Invalid request: send one JSON-RPC 2.0 request per POST", 400);
  }
  const method = msg.method;
  const params = msg.params && typeof msg.params === "object" ? msg.params : {};
  const isNotification = !("id" in msg);
  const meta = params._meta && typeof params._meta === "object" ? params._meta : {};
  const requested = meta[META_VERSION];
  const modern = requested !== undefined;

  if (modern) {
    if (typeof requested !== "string" || !MODERN_VERSIONS.includes(requested)) {
      return rpcError(msg.id, -32022, "Unsupported protocol version", 400, { supported: SUPPORTED, requested });
    }
    const header = req.headers.get("mcp-protocol-version");
    if (header !== requested) return rpcError(msg.id, -32020, `Header mismatch: MCP-Protocol-Version is ${header ?? "missing"}, body says ${requested}`, 400);
    if (!isNotification) {
      const hm = req.headers.get("mcp-method");
      if (hm !== method) return rpcError(msg.id, -32020, `Header mismatch: Mcp-Method is ${hm ?? "missing"}, body says ${method}`, 400);
      if (method === "tools/call" && headerValue(req, "mcp-name") !== params.name) {
        return rpcError(msg.id, -32020, "Header mismatch: Mcp-Name does not match params.name", 400);
      }
    }
  }

  if (isNotification) return new Response(null, { status: 202 });
  const id = msg.id;
  const done = (result) => reply(id, modern ? { resultType: "complete", ...result } : result);
  const capabilities = { tools: { listChanged: false } };

  switch (method) {
    case "initialize": {
      if (modern) return rpcError(id, -32601, "Method not found: initialize is for protocol versions before 2026-07-28", 404);
      const asked = params.protocolVersion;
      const protocolVersion = typeof asked === "string" && LEGACY_VERSIONS.includes(asked) ? asked : LEGACY_VERSIONS[0];
      return reply(id, { protocolVersion, capabilities, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS });
    }
    case "server/discover":
      return done({ supportedVersions: SUPPORTED, capabilities, instructions: INSTRUCTIONS, _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
        ttlMs: 3600000, cacheScope: "private" });
    case "ping":
      return done({});
    case "tools/list":
      return done(modern ? { tools: toolList(), ttlMs: 3600000, cacheScope: "private" } : { tools: toolList() });
    case "tools/call": {
      const userId = ctx?.props?.userId;
      const user = userId ? await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(userId).first() : null;
      if (!user) return rpcError(id, -32001, "This Seatdip account no longer exists. Reconnect the connector.", 401);
      const r = await callTool(params, { env, ctx, user });
      if ("unknown" in r) return rpcError(id, -32602, `Unknown tool: ${r.unknown}`, modern ? 400 : 200);
      return done(r);
    }
    default:
      return rpcError(id, -32601, `Method not found: ${method}`, modern ? 404 : 200);
  }
}

// Exported for tests
export const TOOL_NAMES = tools.map((t) => t.name);
// Public summary of the connector for discovery files (/.well-known/mcp.json, /llms.txt).
export const CONNECTOR = {
  ...SERVER_INFO,
  description: "Free flight sale alerts. Look up current round-trip fares, typical prices and cheapest dates on the routes Seatdip checks, and manage your own watched routes.",
  instructions: INSTRUCTIONS,
  tools: tools.map((t) => ({ name: t.name, title: t.title, description: t.description, readOnly: !!t.readOnly })),
};
