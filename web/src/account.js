// A person's pages. Their private link is their login: /u/<token>/...
//   /u/<token>           home: what Seatdip looks for, sales you got, your best fares
//   /u/<token>/fares     best current fare on each of your routes
//   /u/<token>/routes    add, edit and remove routes, route packs
//   /u/<token>/settings  alerts, check-in email, airlines, sign out on this device

import { nonstopRows } from "./checks.js";
import { bestPerRoute, fareCard, latestRows, sortFares, mineNote } from "./board.js";
import {
  AIRLINES, AIRLINE_CODES, AIRPORTS, CABINS, CABIN_NAMES, CITY, DEFAULT_ORIGIN, DEFAULT_ROUTES,
  ALERT_MODES, ALERT_MODE_KEYS, MAX_ROUTES, NEARBY, NEARBY_SAVINGS, OTHER_PCTS, PACKS, REGIONS, SIGNUP_ORIGINS, WINDOWS, wrongHome,
  airlineName, cleanWindows, findAirport, findAirports, regionOf, searchText, windowFits,
} from "./data.js";
import { HOLIDAYS, SCHOOLS, addDays, breaksFor, isoToday, schoolSelect } from "./schools.js";
import { savedAll } from "./cache.js";
import { VIBES } from "./finder.js";
import { COORDS } from "./places.js";
import { ago, chatOn, esc, money, niceDate, page } from "./ui.js";

function subnav(base, on) {
  const tabs = [["home", base, "Home"], ["fares", `${base}/fares`, "Fares"], ["routes", `${base}/routes`, "Routes"], ["trips", `${base}/trips`, "Trips"], ["settings", `${base}/settings`, "Settings"]];
  return `<div class="subnav">${tabs.map(([k, h, n]) => `<a href="${h}" class="${k === on ? "on" : ""}">${n}</a>`).join("")}</div>`;
}

// Turn "<h2>..</h2> card" runs into glass panels laid out in columns
function panels(body, cols = 3) {
  const i = body.indexOf("<h2");
  const head = body.slice(0, i), rest = body.slice(i);
  const chunks = rest.split(/(?=<h2[ >])/).filter((c) => c.trim());
  return `${head}<div class="cols c${cols}" data-live="cols">${chunks.map((c) => `<section class="glass panel colitem">${c}</section>`).join("")}</div>`;
}

function shell(user, base, on, title, body, msg, wide = false) {
  return page(title, `${msg ? `<div class="note flash">${esc(msg)}</div>` : ""}${body}`,
    { me: user, active: `you-${on}`, wide: wide || on === "fares" });
}

function airlineSummary(user) {
  const wanted = (user.airlines || "").split(",").filter(Boolean);
  if (!wanted.length) return "Any airline";
  return `${wanted.map(airlineName).join(", ")}${user.airline_mode === "only" ? " only" : ", others where they don't fly"}`;
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const short = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const cityOf = (c) => esc(CITY[c] || c);

// What the home screen may put in front of someone (Aiden, Dec 12, 2026): with airlines picked, only fares on
// those airlines, unless another airline's sale clears their other_airlines_pct bar; and no sale outside their
// travel windows. Fares and Deals pages still show everything, with an airline filter.
export function forYou(fares, user) {
  const wanted = (user.airlines || "").split(",").filter(Boolean);
  const bar = user.other_airlines_pct;
  const out = [];
  for (const f of fares) {
    let pick = f;
    if (wanted.length) {
      const otherOk = bar && f.sale && f.pct >= bar;
      if (f.mine && (f.mine.sale || !otherOk)) pick = { ...f.mine, mine: f.mine, saleDates: f.saleDates, checked: f.checked, avg: f.avg };
      else if (otherOk) pick = { ...f, otherAirline: true };
      else continue;
    }
    if (pick.sale && !windowFits(user.windows, pick.depart, pick.ret)) continue;
    out.push(pick);
  }
  return out;
}

// Everything the home screen shows, as data (used by the phone app)
export async function homeData(env, user) {
  const { watches, fares, checkedAt } = await loadUser(env, user);
  const active = watches.filter((w) => w.active);
  const homes = {};
  for (const w of active) homes[w.origin] = (homes[w.origin] || 0) + 1;
  const home = Object.entries(homes).sort((a, b) => b[1] - a[1])[0]?.[0] || DEFAULT_ORIGIN;
  const today = isoToday();
  const [{ results: weekends }, { results: rows }] = await Promise.all([
    env.DB.prepare(`SELECT destination, depart_date, MIN(price) AS price, typical FROM weekend_prices
      WHERE origin = ? AND checked_at >= datetime('now', '-3 days') AND depart_date >= ? GROUP BY destination, depart_date ORDER BY price LIMIT 5`).bind(home, today).all(),
    savedAll(env, `home-days:${home}:${today}`, "prices", env.DB.prepare(`SELECT destination, depart_date, MIN(price) AS price FROM price_rows_latest WHERE origin = ? AND checked_at >= datetime('now', '-2 days')
      AND depart_date >= ? GROUP BY destination, depart_date`).bind(home, today)),
  ]);
  const mine = new Set(active.map((w) => w.destination));
  const yours = forYou(fares, user);
  const fromHome = yours.filter((f) => f.origin === home);
  const pool = fromHome.length ? fromHome : yours;
  const sales = sortFares(pool.filter((f) => f.sale), "deal");
  const top = [...sales, ...sortFares(pool.filter((f) => !f.sale), "deal")].slice(0, 3);
  const byDest = {};
  for (const r of rows) if (mine.has(r.destination) && (!byDest[r.destination] || r.price < byDest[r.destination].price)) byDest[r.destination] = r;
  const seenT = new Set();
  const tips = pool.filter((f) => !seenT.has(f.destination) && seenT.add(f.destination)).map((f) => ({ f, low: byDest[f.destination] }))
    .filter((x) => x.low && x.f.price - x.low.price >= 40 && x.low.depart_date.slice(0, 7) !== x.f.depart.slice(0, 7))
    .sort((a, b) => (b.f.price - b.low.price) - (a.f.price - a.low.price)).slice(0, 3)
    .map(({ f, low }) => ({ city: CITY[f.destination] || f.destination, price: low.price, depart: low.depart_date, instead: f.depart }));
  const coming = [];
  if (user.school && SCHOOLS[user.school]) for (const b of breaksFor(user.school).slice(0, 2)) coming.push({ date: b.start, end: b.end, name: b.name });
  for (const [d, n] of Object.entries(HOLIDAYS)) if (d >= today && coming.length < 4) coming.push({ date: d, name: n });
  coming.sort((a, b) => a.date.localeCompare(b.date));
  const seen = new Set(), cheapDays = [];
  for (const r of rows.filter((r) => mine.has(r.destination) && r.depart_date <= addDays(today, 120)).sort((a, b) => a.price - b.price)) {
    if (seen.has(r.destination) || cheapDays.some((c) => c.depart_date === r.depart_date)) continue;
    seen.add(r.destination); cheapDays.push(r); if (cheapDays.length === 3) break;
  }
  return { home, home_city: CITY[home] || home, checkedAt, routes: active.length, sales: sales.length, fares: fares.length, top,
    weekends: weekends.map((w) => ({ city: CITY[w.destination] || w.destination, destination: w.destination, depart: w.depart_date, price: w.price, typical: w.typical })),
    tips, coming: coming.slice(0, 4), cheapDays: cheapDays.map((r) => ({ depart: r.depart_date, city: CITY[r.destination] || r.destination, destination: r.destination, price: r.price })) };
}

export async function accountHome(env, user, base, msg) {
  const { watches, fares, checkedAt } = await loadUser(env, user);
  const active = watches.filter((w) => w.active);
  const homes = {};
  for (const w of active) homes[w.origin] = (homes[w.origin] || 0) + 1;
  const home = Object.entries(homes).sort((a, b) => b[1] - a[1])[0]?.[0] || DEFAULT_ORIGIN;
  const today = isoToday();
  const [{ results: weekends }, { results: rows }] = await Promise.all([
    env.DB.prepare(`SELECT destination, depart_date, MIN(price) AS price, typical FROM weekend_prices
      WHERE origin = ? AND checked_at >= datetime('now', '-3 days') AND depart_date >= ? GROUP BY destination, depart_date ORDER BY price LIMIT 5`).bind(home, today).all(),
    savedAll(env, `home-days:${home}:${today}`, "prices", env.DB.prepare(`SELECT destination, depart_date, MIN(price) AS price FROM price_rows_latest WHERE origin = ? AND checked_at >= datetime('now', '-2 days')
      AND depart_date >= ? GROUP BY destination, depart_date`).bind(home, today)),
  ]);
  const mine = new Set(active.map((w) => w.destination));
  // Lead with fares from the home airport; nearby airports only fill in if home has none
  const yours = forYou(fares, user);
  const fromHome = yours.filter((f) => f.origin === home);
  const pool = fromHome.length ? fromHome : yours;
  const sales = sortFares(pool.filter((f) => f.sale), "deal");
  // Always three cards: sales first, then the routes closest to a sale
  const top = [...sales, ...sortFares(pool.filter((f) => !f.sale), "deal")].slice(0, 3);
  const lead = sales[0];
  const hr = Number(new Date().toLocaleString("en-US", { hour: "numeric", hour12: false, timeZone: "America/New_York" }));
  const hi = hr < 12 ? "Morning" : hr < 18 ? "Afternoon" : "Evening";
  const headline = lead
    ? `${hi}, ${esc(user.name)}. ${sales.length} of your routes ${sales.length === 1 ? "is" : "are"} on sale. ${cityOf(lead.destination)} is the one to look at: ${money(lead.price)}, which is ${money(lead.typical - lead.price)} under normal.`
    : `${hi}, ${esc(user.name)}. No big sales on your routes right now.${top[0] ? ` The closest is ${cityOf(top[0].destination)} at ${money(top[0].price)}.` : " Prices show up after the next check."}`;

  // Worth knowing: routes that get a lot cheaper on other dates
  const byDest = {};
  for (const r of rows) if (mine.has(r.destination) && (!byDest[r.destination] || r.price < byDest[r.destination].price)) byDest[r.destination] = r;
  const tipSeen = new Set();
  const tips = pool.filter((f) => !tipSeen.has(f.destination) && tipSeen.add(f.destination)).map((f) => ({ f, low: byDest[f.destination] })).filter((x) => x.low && x.f.price - x.low.price >= 40 && x.low.depart_date.slice(0, 7) !== x.f.depart.slice(0, 7))
    .sort((a, b) => (b.f.price - b.low.price) - (a.f.price - a.low.price)).slice(0, 3)
    .map(({ f, low }) => `${cityOf(f.destination)} drops to <b>${money(low.price)}</b> if you leave ${short(low.depart_date)} instead of ${short(f.depart)}.`);

  // Coming up: school breaks, holidays, next check-in
  const coming = [];
  if (user.school && SCHOOLS[user.school]) for (const b of breaksFor(user.school).slice(0, 2)) coming.push([b.start, `<b>${esc(b.name)}</b> <span class="muted">${short(b.start)} to ${short(b.end)}</span>`]);
  for (const [d, n] of Object.entries(HOLIDAYS)) if (d >= today && coming.length < 4) coming.push([d, `<b>${esc(n)}</b> <span class="muted">${DOW[new Date(d + "T12:00:00Z").getUTCDay()]}, ${short(d)}</span>`]);
  coming.sort((a, b) => a[0].localeCompare(b[0]));
  const days = (d) => Math.round((new Date(d + "T12:00:00Z") - new Date(today + "T12:00:00Z")) / 86400000);

  // Cheapest days to leave (your routes, next 4 months)
  const byDay = {};
  for (const r of rows) if (mine.has(r.destination) && r.depart_date <= addDays(today, 120) && (!byDay[r.depart_date] || r.price < byDay[r.depart_date].price)) byDay[r.depart_date] = r;
  const seen = new Set(), cheapDays = [];
  for (const r of rows.filter((r) => mine.has(r.destination) && r.depart_date <= addDays(today, 120)).sort((a, b) => a.price - b.price)) {
    if (seen.has(r.destination) || cheapDays.some((c) => c.depart_date === r.depart_date)) continue;
    seen.add(r.destination); cheapDays.push(r); if (cheapDays.length === 3) break;
  }

  const li = (l, r) => `<div class="li"><span>${l}</span><span style="white-space:nowrap">${r}</span></div>`;
  const saleCard = (f) => `<a class="sale3 glass" href="/r/${f.origin}-${f.destination}">
      <div class="row between small muted nowrap"><span>${f.origin} &rarr; ${f.destination}</span>${f.pct > 0 ? `<b class="salecolor">${f.pct}% under</b>` : ""}</div>
      <div class="c">${cityOf(f.destination)}</div>
      <div class="row nowrap" style="gap:8px;align-items:baseline"><span class="p${f.sale ? " salecolor" : ""}">${money(f.price)}</span>${f.typical > f.price ? `<s class="muted small">${money(f.typical)}</s>` : ""}</div>
      <div class="small" style="color:#c7d3d9">${short(f.depart)} to ${short(f.ret)}${f.carrier.length ? ` &middot; ${esc(airlineName(f.carrier[0]))}` : ""}</div>${mineNote(f) ? `<div class="small mine">${esc(mineNote(f))}</div>` : ""}</a>`;
  const nearby = (user.nearby || "").split(",").filter(Boolean);
  const body = `
  <div class="homegrid${chatOn() ? " withchat" : ""}">
      <section class="glass hero-card hg-hero">
        <div class="small muted">${new Date().toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "America/New_York" })} &middot; checked ${ago(checkedAt)}</div>
        <h1 class="say">${headline}</h1>
      </section>
      <section class="hg-sales">
        <div class="row between" style="margin:0 4px 8px"><h2 style="margin:0">${sales.length ? "Best sales right now" : "Closest to a sale"}</h2><a class="small" href="${base}/fares"><b>See all ${fares.length} fares &rsaquo;</b></a></div>
        ${top.length ? `<div class="grid3">${top.map(saleCard).join("")}</div>` : `<div class="card muted">Fares show up after the next check.</div>`}
      </section>
      <div class="grid3 hg-panels">
        <section class="glass panel"><div class="row between nowrap"><h2>Weekends</h2><a class="small" href="/weekends">All &rsaquo;</a></div>
          <div class="small muted" style="margin-bottom:4px">Leave Friday, back Sunday</div>
          ${weekends.length ? weekends.map((w) => li(`<b>${cityOf(w.destination)}</b> <span class="muted">${short(w.depart_date)}</span>`, `<b>${money(w.price)}</b>`)).join("") : `<div class="muted small">Weekend prices fill in over the next few checks.</div>`}</section>
        <section class="glass panel"><h2>Worth knowing</h2>
          ${tips.length ? tips.map((t) => `<div class="li" style="display:block">${t}</div>`).join("") : `<div class="li" style="display:block">Your routes are priced about the same on every date right now.</div>`}</section>
        <section class="glass panel"><div class="row between"><h2>Trip finder</h2><a class="small" href="/finder">Open &rsaquo;</a></div>
          <div class="small muted" style="margin-bottom:8px">Know the feel, not the place? Pick a vibe and dates.</div>
          <div class="row" style="gap:6px">${["beach", "mountains", "city", "snow", "culture"].filter((v) => VIBES[v]).map((v) => `<a class="pill" href="/finder?vibe=${v}">${esc(VIBES[v])}</a>`).join("")}</div></section>
      </div>
    <aside class="daside hg-aside">
      <section class="glass panel">
        <div class="row nowrap" style="gap:12px"><span class="av" style="width:42px;height:42px">${esc((user.name || "?")[0].toUpperCase())}</span><div><b>${esc(user.name)}</b><div class="small ${user.active ? "salecolor" : "muted"}">${user.active ? "Alerts on" : "Alerts paused"}</div></div><a class="small" style="margin-left:auto" href="${base}/settings">Edit</a></div>
        <div style="margin-top:10px">${li(`<span class="muted">Home airport</span>`, `<b>${cityOf(home)} (${home})</b>`)}${li(`<span class="muted">Routes watched</span>`, `<b><a href="${base}/routes">${active.length}</a></b>`)}
        ${nearby.length ? li(`<span class="muted">Also checks</span>`, `<b>${nearby.join(", ")}</b>`) : ""}${li(`<span class="muted">Airlines</span>`, `<b>${esc(airlineSummary(user).split(",")[0])}</b>`)}${user.digest ? li(`<span class="muted">Check-ins</span>`, `<b>Sun and Wed, 10 AM</b>`) : ""}</div>
      </section>
      <section class="glass panel grow"><h2>Coming up</h2>
        ${coming.length ? coming.slice(0, 4).map(([d, t]) => li(t, `<span class="muted small">${days(d) <= 0 ? "now" : `in ${days(d)} days`}</span>`)).join("") : `<div class="muted small">Add your school in Settings to see your breaks here.</div>`}</section>
      <section class="glass panel grow"><div class="row between nowrap"><h2>Cheapest days to leave</h2><a class="small" href="/calendar">Calendar &rsaquo;</a></div>
        ${cheapDays.length ? cheapDays.map((r) => li(`<b>${DOW[new Date(r.depart_date + "T12:00:00Z").getUTCDay()]}, ${short(r.depart_date)}</b> <span class="muted">${cityOf(r.destination)}</span>`, `<b>${money(r.price)}</b>`)).join("") : `<div class="muted small">Shows up after the next check.</div>`}</section>
    </aside>
  ${chatOn() ? `<section class="glass chatbar hg-chat">
    <div class="row between"><div class="row nowrap" style="gap:8px"><span class="orb"></span><b>Ask Seatdip</b></div><span class="small muted">It only quotes prices Seatdip has checked.</span></div>
    <form class="askrow" action="/chat" method="get"><input name="q" autocomplete="off" placeholder="Try: somewhere warm in March under $500" maxlength="500" required><button>Ask</button></form>
  </section>` : ""}
  </div>
  <script>(function(){
    // Desktop home fits one screen: show only the rows and buttons that fit whole in each card
    function fit(){var app=document.querySelector(".app.fit");var on=app&&getComputedStyle(app).overflow==="hidden";
      document.querySelectorAll(".homegrid .panel").forEach(function(p){var items=p.querySelectorAll(".li, .pill");items.forEach(function(i){i.classList.remove("cut")});
        if(!on)return;var cs=getComputedStyle(p),bottom=p.getBoundingClientRect().bottom-parseFloat(cs.paddingBottom)+1;
        items.forEach(function(i){if(i.getBoundingClientRect().bottom>bottom)i.classList.add("cut")})})}
    fit();addEventListener("resize",fit);if(document.fonts)document.fonts.ready.then(fit);})();</script>`;
  return page("Your Seatdip", `${msg ? `<div class="note flash">${esc(msg)}</div>` : ""}${body}`, { me: user, active: "you-home", wide: true, fit: true });
}

export async function accountFares(env, user, base, url, msg) {
  // Airline filter (Dec 12, 2026): every airline by default, or just yours, or any one airline
  const wantedList = (user.airlines || "").split(",").filter(Boolean);
  const aParam = (url.searchParams.get("airline") || "").toUpperCase();
  const only = aParam === "MINE" && wantedList.length ? wantedList : AIRLINE_CODES.has(aParam) ? [aParam] : null;
  const nonstop = url.searchParams.get("nonstop") === "1";
  const { fares, checkedAt } = await loadUser(env, user, only, nonstop);
  const sort = url.searchParams.get("sort") === "price" ? "price" : "deal";
  const region = url.searchParams.get("region") || "all";
  const aq = (only ? `&airline=${aParam === "MINE" ? "mine" : aParam}` : "") + (nonstop ? "&nonstop=1" : "");
  const airlineBar = `<form method="get" action="${base}/fares" class="filters" style="align-items:center">
      <input type="hidden" name="region" value="${esc(region)}"><input type="hidden" name="sort" value="${sort}">${nonstop ? '<input type="hidden" name="nonstop" value="1">' : ""}
      <a class="pill${!only ? " on" : ""}" href="${base}/fares?region=${region}&sort=${sort}${nonstop ? "&nonstop=1" : ""}">All airlines</a>
      ${wantedList.length ? `<a class="pill${aParam === "MINE" ? " on" : ""}" href="${base}/fares?region=${region}&sort=${sort}&airline=mine${nonstop ? "&nonstop=1" : ""}">Your airlines</a>` : ""}
      <a class="pill${nonstop ? " on" : ""}" href="${base}/fares?region=${region}&sort=${sort}${only ? `&airline=${aParam === "MINE" ? "mine" : aParam}` : ""}${nonstop ? "" : "&nonstop=1"}">Nonstop only</a>
      <select name="airline" aria-label="Filter by airline" onchange="this.form.submit()" style="width:auto"><option value="">One airline...</option>${AIRLINES.map(([c, n]) => `<option value="${c}"${aParam === c ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>
      <noscript><button class="small">Filter</button></noscript></form>`;
  const counts = Object.fromEntries(REGIONS.map(([r]) => [r, 0]));
  for (const f of fares) { counts.all++; counts[f.region]++; }
  const shown = sortFares(region === "all" ? fares : fares.filter((f) => f.region === region), sort);
  const pills = REGIONS.filter(([r]) => r === "all" || counts[r])
    .map(([r, n]) => `<a class="pill${r === region ? " on" : ""}" href="${base}/fares?region=${r}&sort=${sort}${aq}">${n} <span class="muted">${counts[r]}</span></a>`).join("");
  const body = `
    <h1>Your fares</h1>
    <p class="lede">The best current fare on each of your routes${only ? `, on ${esc(only.map(airlineName).join(", "))} only` : ", on any airline, with yours shown beside it"}.</p>
    <div class="stat"><span>Checked ${ago(checkedAt)}</span><span>${fares.filter((f) => f.sale).length} on sale</span></div>
    ${airlineBar}
    <div class="pills">${pills}</div>
    <div class="filters"><a class="pill${sort === "deal" ? " on" : ""}" href="${base}/fares?region=${region}${aq}">Biggest discount</a><a class="pill${sort === "price" ? " on" : ""}" href="${base}/fares?region=${region}&sort=price${aq}">Lowest price</a></div>
    ${shown.length ? `<div class="fares">${shown.map((f) => fareCard(f)).join("")}</div>` : `<div class="card empty muted">Nothing here yet.</div>`}`;
  return shell(user, base, "fares", "Your fares", body, msg);
}

// Big airports that aren't Seatdip destinations, for the route map
export const MAP_EXTRA = { ATL: [33.64, -84.43], CLT: [35.21, -80.94], BNA: [36.12, -86.68], BHM: [33.56, -86.75], CHA: [35.04, -85.2], SAV: [32.13, -81.2],
  JFK: [40.64, -73.78], LAX: [33.94, -118.41], ORD: [41.98, -87.9], DFW: [32.9, -97.04], DEN: [39.86, -104.67], SFO: [37.62, -122.38], SEA: [47.45, -122.31],
  MIA: [25.8, -80.29], BOS: [42.36, -71.0], LAS: [36.08, -115.15], IAH: [29.98, -95.34], MCO: [28.43, -81.31], DCA: [38.85, -77.04], MSP: [44.88, -93.22],
  FRA: [50.03, 8.57], PVG: [31.14, 121.81], DXB: [25.25, 55.36], DOH: [25.27, 51.61], MEX: [19.44, -99.07], GRU: [-23.43, -46.47], EZE: [-34.82, -58.54],
  BOG: [4.7, -74.15], LIM: [-12.02, -77.11], SCL: [-33.39, -70.79], JNB: [-26.14, 28.24], CPT: [-33.97, 18.6], CAI: [30.12, 31.41], NBO: [-1.32, 36.93],
  SYD: [-33.94, 151.18], MEL: [-37.67, 144.84], AKL: [-37.01, 174.79], BOM: [19.09, 72.87], PEK: [40.08, 116.58] };
export const EXTRA_NAMES = { DXB: "Dubai", DOH: "Doha", MEX: "Mexico City", GRU: "Sao Paulo", EZE: "Buenos Aires", BOG: "Bogota", LIM: "Lima", SCL: "Santiago",
  JNB: "Johannesburg", CPT: "Cape Town", CAI: "Cairo", NBO: "Nairobi", SYD: "Sydney", MEL: "Melbourne", AKL: "Auckland", BOM: "Mumbai", PEK: "Beijing",
  FRA: "Frankfurt", PVG: "Shanghai", LAX: "Los Angeles", SFO: "San Francisco", SEA: "Seattle", LAS: "Las Vegas", IAH: "Houston", MCO: "Orlando", MSP: "Minneapolis" };

export async function accountRoutes(env, user, base, msg, tab = "list") {
  const { watches, fares } = await loadUser(env, user);
  const lowBy = Object.fromEntries(fares.map((f) => [`${f.origin}-${f.destination}`, f]));
  const homes = {};
  for (const w of watches) homes[w.origin] = (homes[w.origin] || 0) + 1;
  const home = Object.entries(homes).sort((a, b) => b[1] - a[1])[0]?.[0] || DEFAULT_ORIGIN;
  const tabs = `<div class="row" style="gap:6px"><a class="pill${tab === "list" ? " on" : ""}" href="${base}/routes">Your routes</a><a class="pill${tab === "map" ? " on" : ""}" href="${base}/routes?tab=map">Route map</a></div>`;
  const head = `<section class="glass panel" style="border-radius:26px;padding:18px 24px;margin-bottom:16px"><div class="row between">
      <div><div class="small muted">Routes and alerts &middot; from ${esc(CITY[home] || home)} (${home})</div>
      <h1 style="font-size:24px;margin:4px 0 0">You're watching ${watches.filter((w) => w.active).length} routes.${tab === "map" ? " Tap any airport to add it." : ""}</h1></div>${tabs}</div></section>`;
  if (tab === "map") {
    const coords = { ...Object.fromEntries(Object.entries(COORDS)), ...MAP_EXTRA };
    const byDest = {};
    for (const w of watches) if (w.origin === home) byDest[w.destination] = w;
    const pts = Object.entries(coords).filter(([c]) => c !== home).map(([c, [lat, lon]]) => {
      const w = byDest[c], f = lowBy[`${home}-${c}`];
      return { c, n: CITY[c] || EXTRA_NAMES[c] || c, lat, lon, w: w ? w.id : 0, a: w ? w.active : 0, nights: w ? `${w.min_nights} to ${w.max_nights}` : "", p: f ? f.price : 0, s: f && f.sale ? 1 : 0 };
    });
    const hc = coords[home] || MAP_EXTRA.ATL;
    const body = `<div data-live="head">${head}</div>
    <section class="glass" style="border-radius:26px;padding:8px;position:relative">
      <div id="map" style="height:min(72vh,640px);border-radius:20px;overflow:hidden;background:#0b1218"></div>
      <div class="maplegend"><span><i style="background:#f6a46b"></i>Home</span><span><i style="background:#9fe3c4"></i>Watching</span><span><i style="background:#c7d3d9"></i>Tap to add</span></div>
    </section>
    <form id="mapform" method="post" style="display:none"><input type="hidden" name="back" value="map"><input type="hidden" name="origin" value="${home}"><input type="hidden" name="destinations" id="mf-dest"><input type="hidden" name="min_nights" value="5"><input type="hidden" name="max_nights" value="10"></form>
    <link rel="stylesheet" href="https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.css">
    <script src="https://unpkg.com/maplibre-gl@5/dist/maplibre-gl.js"></script>
    <script>
    (function(){
      var PTS=${JSON.stringify(pts)}, HOME=${JSON.stringify({ c: home, lat: hc[0], lon: hc[1] })}, BASE=${JSON.stringify(base)};
      if(!window.maplibregl){document.getElementById("map").innerHTML='<div class="muted" style="padding:30px">The map could not load. Your routes are on the other tab.</div>';return}
      var map=new maplibregl.Map({container:"map",style:"https://tiles.openfreemap.org/styles/dark",center:[-30,32],zoom:1.5,attributionControl:{compact:true}});
      map.addControl(new maplibregl.NavigationControl({showCompass:false}),"top-right");
      function arc(a,b){var r=Math.PI/180,p1=[a[0]*r,a[1]*r],p2=[b[0]*r,b[1]*r],d=2*Math.asin(Math.sqrt(Math.pow(Math.sin((p2[1]-p1[1])/2),2)+Math.cos(p1[1])*Math.cos(p2[1])*Math.pow(Math.sin((p2[0]-p1[0])/2),2))),out=[];
        if(!d)return[a,b];for(var i=0;i<=64;i++){var f=i/64,A=Math.sin((1-f)*d)/Math.sin(d),B=Math.sin(f*d)/Math.sin(d),x=A*Math.cos(p1[1])*Math.cos(p1[0])+B*Math.cos(p2[1])*Math.cos(p2[0]),y=A*Math.cos(p1[1])*Math.sin(p1[0])+B*Math.cos(p2[1])*Math.sin(p2[0]),z=A*Math.sin(p1[1])+B*Math.sin(p2[1]);
          var lon=Math.atan2(y,x)/r,lat=Math.atan2(z,Math.sqrt(x*x+y*y))/r;if(out.length&&Math.abs(lon-out[out.length-1][0])>180)lon+=lon<0?360:-360;out.push([lon,lat])}return out}
      var h=[HOME.lon,HOME.lat];
      map.on("load",function(){
        map.addSource("arcs",{type:"geojson",data:{type:"FeatureCollection",features:PTS.filter(function(p){return p.w&&p.a}).map(function(p){return{type:"Feature",properties:{c:p.c},geometry:{type:"LineString",coordinates:arc(h,[p.lon,p.lat])}}})}});
        map.addLayer({id:"arcs-base",type:"line",source:"arcs",paint:{"line-color":"#9fe3c4","line-opacity":.25,"line-width":1.2}});
        map.addLayer({id:"arcs-dash",type:"line",source:"arcs",paint:{"line-color":"#9fe3c4","line-opacity":.8,"line-width":1.4,"line-dasharray":[0,4,3]}});
        map.addSource("pts",{type:"geojson",data:{type:"FeatureCollection",features:PTS.map(function(p){return{type:"Feature",properties:p,geometry:{type:"Point",coordinates:[p.lon,p.lat]}}})}});
        map.addLayer({id:"pts-hit",type:"circle",source:"pts",paint:{"circle-radius":11,"circle-opacity":0}});
        map.addLayer({id:"pts",type:"circle",source:"pts",paint:{"circle-radius":["case",["==",["get","w"],0],3.5,5],"circle-color":["case",["==",["get","w"],0],"#c7d3d9",["==",["get","s"],1],"#9fe3c4","#9fe3c4"],"circle-stroke-color":"#0b1218","circle-stroke-width":1.5}});
        map.addLayer({id:"pts-label",type:"symbol",source:"pts",minzoom:3,layout:{"text-field":["get","n"],"text-size":11,"text-offset":[0,1.1],"text-anchor":"top"},paint:{"text-color":"#c7d3d9","text-halo-color":"#0b1218","text-halo-width":1.2}});
        var el=document.createElement("div");el.className="homepin";new maplibregl.Marker({element:el}).setLngLat(h).addTo(map);
        var seq=[[0,4,3],[.5,4,2.5],[1,4,2],[1.5,4,1.5],[2,4,1],[2.5,4,.5],[3,4,0],[0,.5,3,3.5],[0,1,3,3],[0,1.5,3,2.5],[0,2,3,2],[0,2.5,3,1.5],[0,3,3,1],[0,3.5,3,.5]],k=-1;
        setInterval(function(){k=(k+1)%seq.length;if(map.getLayer("arcs-dash"))map.setPaintProperty("arcs-dash","line-dasharray",seq[k])},90);
        map.on("mouseenter","pts-hit",function(){map.getCanvas().style.cursor="pointer"});map.on("mouseleave","pts-hit",function(){map.getCanvas().style.cursor=""});
        map.on("click","pts-hit",function(e){var p=e.features[0].properties;var esc=function(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})};
          var html='<div class="pop"><b>'+esc(p.n)+'</b> <span class="muted">'+esc(p.c)+'</span><div class="small" style="margin:4px 0 10px;color:'+(p.w?'#9fe3c4':'#a6b6bf')+'">'+(p.w?(p.p?'Watching. Best round trip now: $'+Number(p.p).toLocaleString():'Watching. Prices come with the next check.')+(p.nights?'<br>'+esc(p.nights)+' nights':''):'Not watched yet')+'</div>'+
            (p.w?'<button data-del="'+p.w+'" class="ghost small">Stop watching</button> <a class="small" href="/r/'+HOME.c+'-'+esc(p.c)+'">Prices &rsaquo;</a>':'<button data-add="'+esc(p.c)+'" class="small">Watch from '+HOME.c+'</button>')+'</div>';
          new maplibregl.Popup({closeButton:true,maxWidth:"260px"}).setLngLat(e.features[0].geometry.coordinates).setHTML(html).addTo(map)});
      });
      function fcPts(){return{type:"FeatureCollection",features:PTS.map(function(p){return{type:"Feature",properties:p,geometry:{type:"Point",coordinates:[p.lon,p.lat]}}})}}
      function fcArcs(){return{type:"FeatureCollection",features:PTS.filter(function(p){return p.w&&p.a}).map(function(p){return{type:"Feature",properties:{c:p.c},geometry:{type:"LineString",coordinates:arc(h,[p.lon,p.lat])}}})}}
      document.addEventListener("sd:refreshed",function(e){var m=(e.detail||"").match(/var PTS=(\\[[\\s\\S]*?\\]), HOME=/);if(!m)return;try{PTS=JSON.parse(m[1])}catch(x){return}
        if(map.getSource("pts"))map.getSource("pts").setData(fcPts());if(map.getSource("arcs"))map.getSource("arcs").setData(fcArcs())});
      document.addEventListener("click",function(e){var t=e.target,f=document.getElementById("mapform");if(!t.dataset||!(t.dataset.add||t.dataset.del))return;
        t.disabled=true;t.textContent=t.dataset.add?"Adding...":"Removing...";
        if(t.dataset.add)document.getElementById("mf-dest").value=t.dataset.add;
        f.action=t.dataset.add?BASE+"/add":BASE+"/watch/"+t.dataset.del+"/delete";
        sdPost(f).then(function(m){sdToast(m);document.querySelectorAll(".maplibregl-popup").forEach(function(p){p.remove()});return sdRefresh()}).catch(function(){sdToast("Couldn't save. Try again.",1);t.disabled=false})});
    })();
    </script>`;
    return shell(user, base, "routes", "Route map", body, msg, true);
  }
  // Packs with something left to add come first
  const packs = [["starter", { name: "Starter routes", blurb: "Popular trips to Europe, Canada and Asia", dests: DEFAULT_ROUTES.map(([d]) => d) }], ...Object.entries(PACKS)]
    .map(([k, pk]) => ({ k, ...pk, missing: pk.dests.filter((d) => d !== home && !watches.some((w) => w.origin === home && w.destination === d)).length }))
    .sort((x, y) => (y.missing > 0) - (x.missing > 0));
  const on = watches.filter((w) => w.active).length;
  const body = `<div data-live="head">${head}</div>
    <section class="glass panel" style="margin-bottom:16px" id="packs"><h2>Route packs</h2>
    <p class="muted small" style="margin:0">Add a whole set in one tap. Ones you already have are skipped. Up to ${MAX_ROUTES} routes.</p>
    <div class="rpacks" data-live="packs">${packs.map((p) => packCard(base, p)).join("")}</div></section>
    <div class="dash rdash"><div class="dmain">
    <details class="glass panel fold" data-fold="routes" open><summary><h2>Your routes</h2><span class="row nowrap"><span class="muted small" data-live="count">${on} watching</span><span class="chev">&rsaquo;</span></span></summary>
      <div data-live="routes">${routesList(watches, base, lowBy)}</div>
    </details>
    </div><aside class="daside">
    <section class="glass panel" id="add"><h2>Add airports</h2>
    <form data-ajax data-reset method="post" action="${base}/add" class="stack">
      <input type="hidden" name="back" value="routes">
      <div class="row nowrap"><input id="find" name="destinations" type="search" autocomplete="off" placeholder="City or code" aria-label="Search by city or airport code" required style="flex:1;min-width:0"><button>Add</button></div>
      <p class="muted small" id="findnote" style="margin:-4px 0 0">Filters your routes and the airports below as you type. For several at once, use commas: Rome, LIS, Athens.</p>
      <details><summary class="small muted" style="cursor:pointer">Different home airport, trip length and more</summary><div class="stack" style="margin-top:10px">
        <label>From <input name="origin" value="${esc(home)}" required placeholder="City or code"></label>
        ${optionFields({ cabin: "ECONOMY", min_nights: 5, max_nights: 10, months_ahead: 6, drop_pct: 30, max_price: "" })}</div></details>
    </form>
    <h2 style="margin-top:16px">Other airports we watch</h2>
    <p class="muted small" style="margin:0 0 10px">Tap + to watch one from ${esc(CITY[home] || home)}.</p>
    <div data-live="others">${otherAirports(watches, base, home)}</div>
    </section>
    </aside></div>
    <script>${ROUTES_JS}</script>`;
  return shell(user, base, "routes", "Your routes", body, msg, true);
}

export async function accountTrips(env, user, base, msg) {
  const [{ results: trips }, { results: budgets }, home] = await Promise.all([
    env.DB.prepare("SELECT * FROM bookings WHERE user_id = ? ORDER BY depart_date").bind(user.id).all(),
    env.DB.prepare("SELECT * FROM budget_watches WHERE user_id = ? ORDER BY id").bind(user.id).all(),
    env.DB.prepare("SELECT origin, COUNT(*) AS n FROM watches WHERE user_id = ? GROUP BY origin ORDER BY n DESC LIMIT 1").bind(user.id).first(),
  ]);
  const origin = home?.origin || DEFAULT_ORIGIN;
  const today = new Date().toISOString().slice(0, 10);
  const tripRow = (t) => {
    const diff = t.last_price != null ? t.price_paid - t.last_price : null;
    return `<div class="toggle"><div><b>${esc(CITY[t.origin] || t.origin)} to ${esc(CITY[t.destination] || t.destination)}</b>
      <div class="muted small">${niceDate(t.depart_date)} to ${niceDate(t.return_date)}${t.airline ? ` &middot; ${esc(airlineName(t.airline))}` : ""} &middot; paid ${money(t.price_paid)}</div>
      <div class="small ${diff > 0 ? "salecolor" : "muted"}">${t.last_price == null ? "First check within a few hours" : diff > 0 ? `Now ${money(t.last_price)}, ${money(diff)} less than you paid` : `Now ${money(t.last_price)}`}${t.last_checked ? ` &middot; checked ${ago(t.last_checked)}` : ""}</div></div>
      <form data-ajax data-reset method="post" action="${base}/booking/${t.id}/delete"><input type="hidden" name="back" value="trips"><button class="ghost small">Remove</button></form></div>`;
  };
  const body = `
    <h1>Trips</h1>
    <h2>Booked trips</h2>
    <p class="muted small" style="margin-top:-4px">Already bought a ticket? Add it and Seatdip re-checks the price every few hours. If it drops, you get an email: many fares let you rebook and keep the difference as a credit.</p>
    <div class="card">${trips.filter((t) => t.return_date >= today).map(tripRow).join("") || `<p class="muted" style="margin:0">No trips yet.</p>`}</div>
    <form data-ajax data-reset method="post" action="${base}/booking-add" class="card stack">
      <input type="hidden" name="back" value="trips">
      <div class="row">
        <label style="max-width:150px">From <input name="origin" value="${esc(origin)}" required placeholder="City or code" list="airports"></label>
        <label style="max-width:150px">To <input name="destination" required placeholder="City or code" list="airports"></label>
        <label>Airline <select name="airline"><option value="">Any</option>${AIRLINES.map(([c, n]) => `<option value="${c}">${n}</option>`).join("")}</select></label>
      </div>
      <div class="row">
        <label>Leave <input type="date" name="depart" min="${today}" required></label>
        <label>Return <input type="date" name="return" min="${today}" required></label>
      </div>
      <div class="row">
        <label>Price you paid <input type="number" name="paid" min="20" max="20000" required placeholder="642"></label>
        <label>Tell me if it drops by <select name="min_drop">${[25, 40, 75, 100, 150].map((n) => `<option value="${n}"${n === 40 ? " selected" : ""}>${money(n)}+</option>`).join("")}</select></label>
      </div>
      <button>Add trip</button>
    </form>

    <h2>Anywhere under a budget</h2>
    <p class="muted small" style="margin-top:-4px">Get an email when any place, not just your routes, drops under your budget. Explore leads get a real price check first.</p>
    <div class="card">${budgets.map((b) => `<div class="toggle"><div><b>Anywhere under ${money(b.max_price)}</b>
      <div class="muted small">From ${esc(CITY[b.origin] || b.origin)} &middot; ${b.region === "any" ? "any region" : esc((REGIONS.find(([k]) => k === b.region) || [0, b.region])[1])} &middot; next ${b.months_ahead} months</div></div>
      <div class="row nowrap"><a class="btn ghost small" href="/anywhere?from=${b.origin}&max=${b.max_price}${b.region !== "any" ? `&region=${b.region}` : ""}">See now</a>
      <form data-ajax data-reset method="post" action="${base}/budget/${b.id}/delete"><input type="hidden" name="back" value="trips"><button class="ghost small">Remove</button></form></div></div>`).join("") || `<p class="muted" style="margin:0">None yet.</p>`}</div>
    <form data-ajax data-reset method="post" action="${base}/budget-add" class="card stack">
      <input type="hidden" name="back" value="trips">
      <div class="row">
        <label style="max-width:150px">From <input name="origin" value="${esc(origin)}" required placeholder="City or code" list="airports"></label>
        <label>Under <input type="number" name="max" min="50" max="5000" step="25" value="400" required></label>
        <label>Where <select name="region"><option value="any">Anywhere</option>${REGIONS.filter(([r]) => r !== "all").map(([r, n]) => `<option value="${r}">${n}</option>`).join("")}</select></label>
      </div>
      <button>Add budget watch</button>
    </form>
    <h2>How a drop alert works</h2>
    <div class="card"><p class="small" style="margin:0;color:#c7d3d9;line-height:1.6">Delta, United, American, Southwest and Alaska don't charge to change most main cabin tickets. If the same flight gets cheaper, you can often rebook and keep the difference as a travel credit. Basic economy usually can't be changed.</p>
      <p class="small muted" style="margin:10px 0 0">Seatdip only reads prices. It never books, changes or cancels anything for you.</p></div>
    <datalist id="airports">${AIRPORTS.map(([c, n]) => `<option value="${c}">${n}</option>`).join("")}</datalist>`;
  return shell(user, base, "trips", "Trips", panels(body.replace("<h1>Trips</h1>", `<section class="glass panel" style="border-radius:26px;padding:18px 24px;margin-bottom:16px"><div class="small muted">Trips &middot; flights you already booked, and budget watches</div><h1 style="font-size:24px;margin:4px 0 0">${trips.length ? `Seatdip is re-checking ${trips.length} booked trip${trips.length > 1 ? "s" : ""}.` : "Add a trip you booked and Seatdip tells you if the price drops."}</h1></section>`), 3), msg, true);
}

export async function accountSettings(env, user, base, msg) {
  const wanted = new Set((user.airlines || "").split(",").filter(Boolean));
  const home = await env.DB.prepare(
    "SELECT origin, COUNT(*) AS n FROM watches WHERE user_id = ? GROUP BY origin ORDER BY n DESC LIMIT 1"
  ).bind(user.id).first();
  const cur = home?.origin || DEFAULT_ORIGIN;
  const options = [...new Set([...SIGNUP_ORIGINS, cur])].sort((a, b) => (CITY[a] || a).localeCompare(CITY[b] || b));
  const near = NEARBY[cur] || [];
  const chosenNear = new Set((user.nearby || "").split(",").filter(Boolean));
  const mode = user.airline_mode || "prefer";
  const winSet = new Set((user.windows || "").split(",").filter((k) => k && k !== "any"));
  const since = user.created_at ? new Date(user.created_at.replace(" ", "T") + "Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  const hid = `<input type="hidden" name="back" value="settings">`;
  const sw = (on, action, label, sub) => `<form data-ajax method="post" action="${base}/${action}" class="li setrow">${hid}
      <span><b>${label}</b><br><span class="small muted">${sub}</span></span>
      <button class="switch${on ? " on" : ""}" aria-label="${on ? "Turn off" : "Turn on"} ${label}"><i></i></button></form>`;
  const tick = (name, value, on, text, extra = "") => `<label class="tick"><input type="checkbox" name="${name}" value="${value}"${on ? " checked" : ""}><span>${text}${extra ? ` <small>${extra}</small>` : ""}</span></label>`;
  const body = `
    <section class="glass panel setpage-head" style="border-radius:26px;padding:18px 24px;margin-bottom:16px">
      <div class="small muted">Settings &middot; signed in as ${esc(user.email)}</div>
      <h1 style="font-size:24px;margin:4px 0 0">Your account, where you fly from, and how Seatdip reaches you.</h1>
    </section>
    <div class="setgrid" data-live="settings">
      <div class="setcol">
        <section class="glass panel"><h2>Account</h2>
          <div class="li"><span class="muted">Name</span><b>${esc(user.name)}</b></div>
          <div class="li"><span class="muted">Email</span><b>${esc(user.email)}</b></div>
          <div class="li"><span class="muted">Sign in</span><b>Email code</b></div>
          ${since ? `<div class="li"><span class="muted">Member since</span><b>${since}</b></div>` : ""}
        </section>
        <section class="glass panel"><h2>Emails</h2>
          ${sw(user.active, "alerts", "Sale emails", "Sales on your places and dates")}
          ${sw(user.digest, "digest", "Check-in emails", "Sun and Wed, 10 AM, closest fares")}
        </section>
        <section class="glass panel" id="when"><h2>When and how often</h2>
          <form data-dirty method="post" action="${base}/alertprefs" class="stack" style="gap:10px">${hid}
            <div class="small muted">Only email me about trips in these windows. Everything else still shows on the site.</div>
            <div class="ticks">${WINDOWS.map(([k, n, sub]) => tick("window", k, k === "any" ? !winSet.size : winSet.has(k), esc(n), esc(sub))).join("")}</div>
            <div class="small muted" style="margin-top:4px">How often</div>
            ${ALERT_MODES.map(([k, n, sub]) => `<label class="inline small"><input type="radio" name="alert_mode" value="${k}"${(user.alert_mode || "all") === k ? " checked" : ""}> <span><b>${esc(n)}</b><br><span class="muted">${esc(sub)}</span></span></label>`).join("")}
            <button class="small savebtn">Save</button>
          </form>
        </section>
        <section class="glass panel grow"><h2>This device</h2>
          <div class="li"><span><b>Sign out here</b><br><span class="small muted">Your email link still works</span></span><a class="btn ghost small" href="/logout">Sign out</a></div>
          <details class="danger-zone"><summary class="small muted">Delete my account</summary>
            <form method="post" action="${base}/delete" class="stack" style="margin-top:10px">
              <p class="small muted" style="margin:0">Removes your name, email, routes and history right away. This can't be undone.</p>
              <label class="inline"><input type="checkbox" name="confirm" value="yes" required> Yes, delete everything</label>
              <button class="danger small">Delete my account</button>
            </form></details>
        </section>
      </div>
      <div class="setcol">
        <section class="glass panel"><h2>Home airport</h2>
          <form data-dirty method="post" action="${base}/home" class="row nowrap" style="gap:8px">${hid}
            <select name="origin" aria-label="Home airport">${options.map((c) => `<option value="${c}"${c === cur ? " selected" : ""}>${esc(CITY[c] || c)} (${c})</option>`).join("")}</select>
            <button class="small savebtn">Save</button></form>
          <div class="small muted" style="margin-top:8px">Moves your ${home?.n || 0} routes to the new airport.</div>
        </section>
        <section class="glass panel" id="nearby"><h2>Nearby airports</h2>
          ${near.length ? `<form data-dirty method="post" action="${base}/nearby" class="stack" style="gap:10px">${hid}
            <div class="small muted">Also check these. You only hear about one when it beats ${esc(CITY[cur] || cur)} by:</div>
            <div class="ticks">${near.map(([c, h]) => tick("airport", c, chosenNear.has(c), esc(CITY[c] || c), `${h}h`)).join("")}</div>
            <div class="row nowrap" style="gap:8px"><select name="savings" aria-label="Minimum savings">${NEARBY_SAVINGS.map((v) => `<option value="${v}"${v === (user.nearby_savings || 150) ? " selected" : ""}>$${v} or more cheaper</option>`).join("")}</select><button class="small savebtn">Save</button></div>
          </form>` : `<div class="small muted">No nearby airports listed for ${esc(CITY[cur] || cur)} yet.</div>`}
        </section>
        <section class="glass panel grow" id="school"><h2>School <span class="muted small" style="font-weight:500">optional</span></h2>
          <form data-dirty method="post" action="${base}/school" class="stack" style="gap:10px">${hid}
            <div class="row nowrap" style="gap:8px">${schoolSelect("school", user.school || "")}<button class="small savebtn">Save</button></div>
            <label class="inline small"><input type="checkbox" name="breaks_only" value="1"${user.breaks_only ? " checked" : ""}> Only email me about trips that fit my breaks</label>
            <div class="small muted">Adds your break dates to the calendar.</div>
          </form>
        </section>
      </div>
      <div class="setcol">
        <section class="glass panel grow" id="airlines"><h2>Airlines</h2>
          <form data-dirty method="post" action="${base}/airlines" class="stack" style="gap:12px">${hid}
            <div class="small muted">Alerts and your home page only show sales on these (partners count too). Fares and Deals still show every airline, with a filter.</div>
            <div class="ticks">${AIRLINES.map(([c, n]) => tick("airline", c, wanted.has(c), esc(n))).join("")}</div>
            <div class="seg"><label><input type="radio" name="mode" value="only"${mode === "only" ? " checked" : ""}><span>Only these</span></label><label><input type="radio" name="mode" value="prefer"${mode !== "only" ? " checked" : ""}><span>Prefer these</span></label></div>
            <label class="inline small"><input type="checkbox" name="others_on" value="1"${user.other_airlines_pct ? " checked" : ""}> <span>With "Only these", also tell me about other airlines' sales at
              <select name="others_pct" aria-label="How far off" style="display:inline-block;width:auto;margin:0 4px">${OTHER_PCTS.map((n) => `<option value="${n}"${n === (user.other_airlines_pct || 40) ? " selected" : ""}>${n}%</option>`).join("")}</select> off or more</span></label>
            <input type="hidden" name="stops_set" value="1">
            <label class="inline small"><input type="checkbox" name="nonstop" value="1"${user.max_stops === 0 ? " checked" : ""}> <span>Nonstop flights only (alerts and your home page)</span></label>
            <button class="savebtn">Save airlines</button>
          </form>
        </section>
      </div>
    </div>
    <div id="savebar" class="savebar" role="region" aria-label="Unsaved changes"><span>You have unsaved changes</span><button type="button" class="ghost small" id="sb-discard">Discard</button><button type="button" class="small" id="sb-save">Save changes</button></div>
    <script>(function(){var bar=document.getElementById("savebar"),dirty=new Set();
      function mark(e){var f=e.target.closest&&e.target.closest("form[data-dirty]");if(!f)return;dirty.add(f);bar.classList.add("show")}
      document.addEventListener("input",mark);document.addEventListener("change",mark);
      document.addEventListener("submit",function(e){if(e.target.matches("form[data-dirty]")){e.preventDefault();document.getElementById("sb-save").click()}});
      document.getElementById("sb-discard").onclick=function(){dirty.forEach(function(f){f.reset()});dirty.clear();bar.classList.remove("show")};
      document.getElementById("sb-save").onclick=function(){var btn=this,list=Array.from(dirty);if(!list.length)return;btn.disabled=true;
        list.reduce(function(p,f){return p.then(function(){return sdPost(f)})},Promise.resolve()).then(function(m){dirty.clear();bar.classList.remove("show");sdToast(list.length>1?"Changes saved":m);return sdRefresh()})
        .catch(function(){sdToast("Couldn't save. Try again.",1)}).then(function(){btn.disabled=false})};
      window.addEventListener("beforeunload",function(e){if(dirty.size){e.preventDefault();e.returnValue=""}});})();</script>`;
  return shell(user, base, "settings", "Settings", body, msg, true);
}

// Deletes a person and everything tied to them, right away (site settings and the app's Delete account button)
export async function deleteAccount(env, user) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM alerts WHERE watch_id IN (SELECT id FROM watches WHERE user_id = ?)").bind(user.id),
    env.DB.prepare("DELETE FROM watches WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM outbox WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM digests WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM bookings WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM budget_alerts WHERE budget_id IN (SELECT id FROM budget_watches WHERE user_id = ?)").bind(user.id),
    env.DB.prepare("DELETE FROM budget_watches WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM devices WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM login_codes WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM chat_usage WHERE user_id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM signups WHERE email = ?").bind(user.email),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id),
  ]);
}

export async function loadUser(env, user, onlyAirlines = null, nonstop = user.max_stops === 0) {
  const { results: watches } = await env.DB.prepare("SELECT * FROM watches WHERE user_id = ? ORDER BY id").bind(user.id).all();
  const { rows: allRows, checkedAt } = await latestRows(env);
  const rows = nonstop ? nonstopRows(allRows) : allRows;
  const wanted = (user.airlines || "").split(",").filter(Boolean);
  const active = new Set(watches.filter((w) => w.active).map((w) => `${w.origin}-${w.destination}-${w.cabin}`));
  const near = new Set((user.nearby || "").split(",").filter(Boolean));
  const activeDests = new Set(watches.filter((w) => w.active).map((w) => `${w.destination}-${w.cabin}`));
  const fares = bestPerRoute(rows, {
    airlines: onlyAirlines || wanted,
    mode: onlyAirlines ? "only" : "prefer",
    keep: (r) => active.has(`${r.origin}-${r.destination}-${r.cabin}`) ||
      (near.has(r.origin) && activeDests.has(`${r.destination}-${r.cabin}`)),
  });
  return { watches, fares, checkedAt, wanted };
}

function nearbyForm(user, base, home) {
  const options = NEARBY[home] || [];
  if (!options.length) return `<div class="card muted">No nearby airports listed for ${esc(CITY[home] || home)} yet.</div>`;
  const chosen = new Set((user.nearby || "").split(",").filter(Boolean));
  return `<form method="post" action="${base}/nearby" class="card stack">
    <input type="hidden" name="back" value="settings">
    <p class="muted small" style="margin:0">Also watch your routes from airports you'd drive to. You only hear about a nearby sale when it's a real sale and cheaper than the best fare from ${esc(CITY[home] || home)} by at least the amount below.</p>
    <div class="chips">${options.map(([c, h]) => `<label class="chip"><input type="checkbox" name="airport" value="${c}"${chosen.has(c) ? " checked" : ""}> ${esc(CITY[c] || c)} <span class="muted small">${h}h</span></label>`).join("")}</div>
    <label style="max-width:260px">Worth the drive if it saves
      <select name="savings">${NEARBY_SAVINGS.map((v) => `<option value="${v}"${v === (user.nearby_savings || 150) ? " selected" : ""}>$${v} or more</option>`).join("")}</select></label>
    <p class="muted small" style="margin:0">Each nearby airport adds your routes to the checks, so with several picked, each route may be checked a little less often.</p>
    <button>Save nearby airports</button>
  </form>`;
}

function airlineForm(user, base, wanted) {
  const chosen = new Set(wanted);
  const mode = user.airline_mode || "prefer";
  return `<form method="post" action="${base}/airlines" class="card stack">
    <input type="hidden" name="back" value="settings">
    <p class="muted small" style="margin:0">Pick the airlines you'd fly. Sale alerts count a trip if any flight in it is on one of them, so Delta includes partners like KLM or Korean Air. Prices on pages stay the cheapest on any airline, with yours shown beside them. Pick none for any airline.</p>
    <div class="chips">${AIRLINES.map(([c, n]) => `<label class="chip"><input type="checkbox" name="airline" value="${c}"${chosen.has(c) ? " checked" : ""}> ${n}</label>`).join("")}</div>
    <label class="inline"><input type="radio" name="mode" value="prefer"${mode !== "only" ? " checked" : ""}> Use these, but show other airlines on routes they don't fly</label>
    <label class="inline"><input type="radio" name="mode" value="only"${mode === "only" ? " checked" : ""}> Only these airlines, always</label>
    <button>Save airlines</button>
  </form>`;
}

function packCard(base, p) {
  return `<form data-ajax method="post" action="${base}/pack/${p.k}" class="pack">
    <input type="hidden" name="back" value="routes">
    <b>${esc(p.name)}</b>
    <div class="muted small" style="flex:1">${p.dests.slice(0, 5).map((d) => esc(CITY[d] || d)).join(", ")}${p.dests.length > 5 ? ` and ${p.dests.length - 5} more` : ""}</div>
    ${p.missing ? `<button class="small">Add ${p.missing} route${p.missing > 1 ? "s" : ""}</button>` : `<span class="muted small">All added</span>`}
  </form>`;
}

// Every airport Seatdip knows that this person isn't watching yet, by region, each with a + button.
const REGION_ORDER = ["latam", "caribbean", "europe", "asia", "canada", "us", "other"];
const REGION_NIGHTS = { us: [3, 5], canada: [3, 7], caribbean: [4, 7], latam: [5, 10], europe: [5, 10], asia: [7, 14], other: [7, 14] };
function otherAirports(watches, base, home) {
  const have = new Set(watches.filter((w) => w.origin === home).map((w) => w.destination));
  const names = Object.fromEntries(REGIONS), groups = {};
  for (const [c, n] of AIRPORTS) if (c !== home && !have.has(c)) (groups[regionOf(c)] ||= []).push([c, n]);
  return REGION_ORDER.filter((g) => groups[g]).map((g) => `<details class="others" data-fold="o-${g}"><summary><b>${names[g]}</b><span class="row nowrap"><span class="muted small">${groups[g].length}</span><span class="chev">&rsaquo;</span></span></summary>
    <form data-ajax method="post" action="${base}/add"><input type="hidden" name="back" value="routes"><input type="hidden" name="origin" value="${home}">
    <input type="hidden" name="min_nights" value="${REGION_NIGHTS[g][0]}"><input type="hidden" name="max_nights" value="${REGION_NIGHTS[g][1]}">
    ${groups[g].sort((x, y) => x[1].localeCompare(y[1])).map(([c, n]) => `<div class="oa" data-s="${esc(searchText(c))}"><span>${esc(n)} <span class="muted small">${c}</span></span><button class="plus" name="destinations" value="${c}" aria-label="Watch ${esc(n)}">+</button></div>`).join("")}</form></details>`).join("");
}

// Remembers which sections are folded, and filters both lists by city, country or code while typing
const ROUTES_JS = `(function(){
  var KEY="sd-folds",folds={};try{folds=JSON.parse(localStorage.getItem(KEY))||{}}catch(e){}
  var find=document.getElementById("find"),note=document.getElementById("findnote"),hint=note.textContent,busy=false;
  function norm(s){return s.normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim()}
  function apply(){
    var raw=find.value.split(",").pop(),q=norm(raw),mine=0,other=0;
    document.querySelectorAll("[data-s]").forEach(function(el){var hit=!q||(" "+el.dataset.s).indexOf(" "+q)>=0;el.hidden=!hit;if(hit){if(el.classList.contains("oa"))other++;else mine++}});
    document.querySelectorAll(".routes .group").forEach(function(g){var n=g.nextElementSibling,any=false;while(n&&!n.classList.contains("group")){if(!n.hidden)any=true;n=n.nextElementSibling}g.hidden=!any});
    busy=true;
    document.querySelectorAll("details[data-fold]").forEach(function(d){var k=d.dataset.fold,some=d.querySelector("[data-s]:not([hidden])");
      if(k!=="routes")d.hidden=!!q&&!some;
      d.open=q?!!some:(k in folds?!!folds[k]:k==="routes")});
    setTimeout(function(){busy=false},60);
    note.textContent=!q?hint:mine+other===0?(/^[a-z]{3}$/.test(q)?"Not on our list yet. Tap Add to watch "+q.toUpperCase()+" anyway.":"No match. Try the 3-letter airport code."):other+" to add"+(mine?", "+mine+" you already watch":"");
  }
  document.addEventListener("toggle",function(e){var d=e.target;if(busy||!d.dataset||!d.dataset.fold||norm(find.value))return;folds[d.dataset.fold]=d.open?1:0;try{localStorage.setItem(KEY,JSON.stringify(folds))}catch(x){}},true);
  find.addEventListener("input",apply);document.addEventListener("sd:refreshed",apply);apply();
})();`;

function routesList(watches, base, lowBy) {
  if (!watches.length) return `<div class="card empty muted">No routes yet. Add a pack, or search for a city.</div>`;
  const order = ["europe", "canada", "asia", "latam", "caribbean", "us", "other"];
  const names = Object.fromEntries(REGIONS);
  const groups = {};
  for (const w of watches) (groups[regionOf(w.destination)] ||= []).push(w);
  return `<div class="routes">${order.filter((g) => groups[g]).map((g) => `
    <div class="group">${names[g]} &middot; ${groups[g].length}</div>
    ${groups[g].sort((a, b) => (CITY[a.destination] || a.destination).localeCompare(CITY[b.destination] || b.destination)).map((w) => {
      const f = lowBy[`${w.origin}-${w.destination}`];
      return `<details class="${w.active ? "" : "paused"}" data-s="${esc(searchText(w.destination))}">
        <summary><div><b>${esc(CITY[w.destination] || w.destination)}</b> <span class="muted small">${w.destination}</span>
          <div class="muted small">${w.origin !== DEFAULT_ORIGIN ? `from ${w.origin}, ` : ""}${CABIN_NAMES[w.cabin] || w.cabin}, ${w.min_nights}-${w.max_nights} nights${w.max_stops === 0 ? ", nonstop" : w.max_stops === 1 ? ", 1 stop max" : ""}, next ${w.months_ahead} mo${w.active ? "" : " &middot; paused"}</div></div>
          <div class="row nowrap">${f ? `<span class="${f.sale ? "badge sale" : "muted small"}"${mineNote(f) ? ` title="${esc(mineNote(f))}"` : ""}>${money(f.price)}</span>` : ""}<span class="chev">&rsaquo;</span></div></summary>
        <form data-ajax method="post" action="${base}/watch/${w.id}" class="stack">
          <input type="hidden" name="back" value="routes">
          <a class="small" href="/r/${w.origin}-${w.destination}">Price history and every date for this route &rsaquo;</a>
          ${optionFields(w)}
          <div class="row">
            <button>Save</button>
            <button formaction="${base}/watch/${w.id}/toggle" class="ghost">${w.active ? "Pause" : "Resume"}</button>
            <button formaction="${base}/watch/${w.id}/delete" class="danger">Remove</button>
          </div>
        </form>
      </details>`;
    }).join("")}`).join("")}</div>`;
}

function optionFields(w) {
  return `
    <div class="row">
      <label>Cabin <select name="cabin">${CABINS.map((c) => `<option value="${c}"${c === w.cabin ? " selected" : ""}>${CABIN_NAMES[c]}</option>`).join("")}</select></label>
      <label>Look ahead <select name="months_ahead">${[1, 2, 3, 4, 6, 9, 11].map((m) => `<option value="${m}"${m == w.months_ahead ? " selected" : ""}>${m} month${m > 1 ? "s" : ""}</option>`).join("")}</select></label>
    </div>
    <div class="row">
      <label>Shortest trip <input name="min_nights" type="number" inputmode="numeric" min="1" max="30" value="${w.min_nights}"></label>
      <label>Longest trip <input name="max_nights" type="number" inputmode="numeric" min="1" max="30" value="${w.max_nights}"></label>
    </div>
    <label>Stops <select name="max_stops">
      <option value=""${w.max_stops == null ? " selected" : ""}>Any (up to 1 stop each way)</option>
      <option value="0"${w.max_stops === 0 ? " selected" : ""}>Nonstop only</option>
    </select></label>
    <div class="row">
      <label>Sale means at least <select name="drop_pct">${[15, 20, 25, 30, 40, 50].map((p) => `<option value="${p}"${p == w.drop_pct ? " selected" : ""}>${p}% off</option>`).join("")}</select></label>
      <label>Or alert under <input name="max_price" type="number" inputmode="numeric" min="1" value="${w.max_price ?? ""}" placeholder="No limit"></label>
    </div>`;
}

export function readOptions(form) {
  const int = (k, d, lo, hi) => {
    const v = parseInt(form.get(k), 10);
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
  };
  let min = int("min_nights", 5, 1, 30), max = int("max_nights", 10, 1, 30);
  if (min > max) [min, max] = [max, min];
  const cabin = CABINS.includes(form.get("cabin")) ? form.get("cabin") : "ECONOMY";
  const mp = parseInt(form.get("max_price"), 10);
  const ms = String(form.get("max_stops") ?? "");
  return {
    cabin, min, max,
    maxStops: ms === "0" ? 0 : ms === "1" ? 1 : null,
    months: int("months_ahead", 6, 1, 11),
    drop: int("drop_pct", 30, 5, 80),
    maxPrice: Number.isFinite(mp) && mp > 0 ? mp : null,
  };
}

export function packInserts(env, userId, origin, key, existing) {
  if (key === "starter") return starterInserts(env, userId, origin, existing);
  const pk = PACKS[key];
  const have = new Set(existing);
  return pk.dests.filter((d) => d !== origin && !have.has(d)).map((d) =>
    env.DB.prepare("INSERT INTO watches (user_id, origin, destination, min_nights, max_nights) VALUES (?, ?, ?, ?, ?)")
      .bind(userId, origin, d, pk.nights[0], pk.nights[1]));
}

export function starterInserts(env, userId, origin, existing) {
  const have = new Set(existing);
  return DEFAULT_ROUTES.filter(([d]) => d !== origin && !have.has(d)).map(([d, lo, hi]) =>
    env.DB.prepare("INSERT INTO watches (user_id, origin, destination, min_nights, max_nights) VALUES (?, ?, ?, ?, ?)")
      .bind(userId, origin, d, lo, hi));
}

export async function userAction(env, user, action, form) {
  if (action === "school") {
    const school = SCHOOLS[form.get("school")] ? String(form.get("school")) : null;
    await env.DB.prepare("UPDATE users SET school = ?, breaks_only = ? WHERE id = ?")
      .bind(school, school && form.get("breaks_only") ? 1 : 0, user.id).run();
    return school ? `Saved. ${SCHOOLS[school].name} breaks are on your calendar.` : "No school set";
  }
  if (action === "booking-add") {
    const o = findAirport(form.get("origin")), d = findAirport(form.get("destination"));
    const dep = String(form.get("depart") || ""), ret = String(form.get("return") || "");
    const paid = parseInt(form.get("paid"), 10);
    const airline = AIRLINE_CODES.has(form.get("airline")) ? form.get("airline") : null;
    const drop = [25, 40, 75, 100, 150].includes(parseInt(form.get("min_drop"), 10)) ? parseInt(form.get("min_drop"), 10) : 40;
    const today = new Date().toISOString().slice(0, 10);
    if (!o || !d || o === d) return "Use 3-letter airport codes, like ATL and LIS";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dep) || !/^\d{4}-\d{2}-\d{2}$/.test(ret) || dep <= today || ret <= dep) return "Check the dates: leave after today, return after you leave";
    if (!(paid >= 20 && paid <= 20000)) return "Enter the price you paid";
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM bookings WHERE user_id = ?").bind(user.id).first();
    if (n.n >= 10) return "That's 10 trips, the limit. Remove an old one first.";
    await env.DB.prepare("INSERT INTO bookings (user_id, origin, destination, depart_date, return_date, airline, price_paid, min_drop) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(user.id, o, d, dep, ret, airline, paid, drop).run();
    return `Watching your ${CITY[d] || d} trip. First check within a few hours.`;
  }
  const bm = action.match(/^(booking|budget)\/(\d+)\/delete$/);
  if (bm) {
    const table = bm[1] === "booking" ? "bookings" : "budget_watches";
    await env.DB.prepare(`DELETE FROM ${table} WHERE id = ? AND user_id = ?`).bind(bm[2], user.id).run();
    if (bm[1] === "budget") await env.DB.prepare("DELETE FROM budget_alerts WHERE budget_id = ?").bind(bm[2]).run();
    return "Removed";
  }
  if (action === "budget-add") {
    const o = findAirport(form.get("origin"));
    const max = parseInt(form.get("max"), 10);
    const region = REGIONS.some(([r]) => r === form.get("region")) && form.get("region") !== "all" ? String(form.get("region")) : "any";
    if (!o) return "Use a 3-letter airport code, like ATL";
    if (!SIGNUP_ORIGINS.includes(o)) return wrongHome();
    if (!(max >= 50 && max <= 5000)) return "Pick a budget between $50 and $5,000";
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM budget_watches WHERE user_id = ?").bind(user.id).first();
    if (n.n >= 5) return "That's 5 budget watches, the limit";
    await env.DB.prepare("INSERT INTO budget_watches (user_id, origin, max_price, region) VALUES (?, ?, ?, ?)").bind(user.id, o, max, region).run();
    return `Watching anywhere under ${money(max)} from ${CITY[o] || o}`;
  }
  if (action === "alertprefs") {
    const windows = cleanWindows(form.getAll("window"));
    const mode = ALERT_MODE_KEYS.has(String(form.get("alert_mode"))) ? String(form.get("alert_mode")) : (user.alert_mode || "all");
    await env.DB.prepare("UPDATE users SET windows = ?, alert_mode = ? WHERE id = ?").bind(windows, mode, user.id).run();
    return "Saved. " + (mode === "weekly" ? "Sales come in one Sunday roundup." : mode === "big" ? "Only 40%+ sales email you." : "Every sale emails you right away.");
  }
  if (action === "alerts") {
    await env.DB.prepare("UPDATE users SET active = ? WHERE id = ?").bind(user.active ? 0 : 1, user.id).run();
    return user.active ? "Sale emails paused" : "Sale emails are back on";
  }
  if (action === "digest") {
    await env.DB.prepare("UPDATE users SET digest = ? WHERE id = ?").bind(user.digest ? 0 : 1, user.id).run();
    return user.digest ? "Check-in emails off" : "Check-in emails on";
  }
  if (action === "home") {
    const to = String(form.get("origin") || "").toUpperCase();
    if (!/^[A-Z]{3}$/.test(to)) return "Pick an airport";
    if (!SIGNUP_ORIGINS.includes(to)) return wrongHome();
    const { results: ws } = await env.DB.prepare("SELECT id, origin, destination FROM watches WHERE user_id = ?").bind(user.id).all();
    const counts = {};
    for (const w of ws) counts[w.origin] = (counts[w.origin] || 0) + 1;
    const from = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!from || from === to) return "That's already your home airport";
    const taken = new Set(ws.filter((w) => w.origin === to).map((w) => w.destination));
    const stmts = [];
    for (const w of ws.filter((x) => x.origin === from)) {
      if (w.destination === to || taken.has(w.destination)) {
        stmts.push(env.DB.prepare("DELETE FROM alerts WHERE watch_id = ?").bind(w.id), env.DB.prepare("DELETE FROM watches WHERE id = ?").bind(w.id));
      } else {
        stmts.push(env.DB.prepare("UPDATE watches SET origin = ? WHERE id = ?").bind(to, w.id));
        taken.add(w.destination);
      }
    }
    stmts.push(env.DB.prepare("UPDATE users SET nearby = NULL WHERE id = ?").bind(user.id));
    if (stmts.length) await env.DB.batch(stmts);
    return `Home airport is now ${CITY[to] || to}. New fares show up after the next check.`;
  }
  if (action === "nearby") {
    const { results: ws } = await env.DB.prepare("SELECT origin, COUNT(*) AS n FROM watches WHERE user_id = ? GROUP BY origin ORDER BY n DESC").bind(user.id).all();
    const home = ws[0]?.origin || DEFAULT_ORIGIN;
    const allowed = new Set((NEARBY[home] || []).map(([c]) => c));
    const picked = form.getAll("airport").map(String).filter((c) => allowed.has(c));
    const sv = parseInt(form.get("savings"), 10);
    const savings = NEARBY_SAVINGS.includes(sv) ? sv : 150;
    await env.DB.prepare("UPDATE users SET nearby = ?, nearby_savings = ? WHERE id = ?")
      .bind(picked.length ? picked.join(",") : null, savings, user.id).run();
    return picked.length ? `Also watching from ${picked.map((c) => CITY[c] || c).join(", ")}. Fares show up after the next check.` : "Home airport only";
  }
  if (action === "airlines") {
    const picked = form.getAll("airline").map(String).filter((c) => AIRLINE_CODES.has(c));
    const mode = form.get("mode") === "only" ? "only" : "prefer";
    // A form without others_pct (older app builds, the connector) keeps the current bar
    const pct = !form.has("others_pct") ? (user.other_airlines_pct ?? null)
      : form.get("others_on") && OTHER_PCTS.includes(parseInt(form.get("others_pct"), 10)) ? parseInt(form.get("others_pct"), 10) : null;
    // stops_set marks a form that has the nonstop box; others (older app builds) keep the current setting
    const stops = form.has("stops_set") ? (form.get("nonstop") ? 0 : null) : (user.max_stops ?? null);
    await env.DB.prepare("UPDATE users SET airlines = ?, airline_mode = ?, other_airlines_pct = ?, max_stops = ? WHERE id = ?")
      .bind(picked.length ? picked.join(",") : null, mode, pct, stops, user.id).run();
    return picked.length ? `Airlines saved: ${picked.map(airlineName).join(", ")}` : "Any airline now counts";
  }
  const { results: mine } = await env.DB.prepare("SELECT origin, destination FROM watches WHERE user_id = ?").bind(user.id).all();
  const pm = action.match(/^(?:pack\/)?(starter|[a-z0-9]+)$/);
  if (pm && (pm[1] === "starter" || PACKS[pm[1]])) {
    const origin = mine[0]?.origin || DEFAULT_ORIGIN;
    const have = mine.filter((w) => w.origin === origin).map((w) => w.destination);
    const inserts = packInserts(env, user.id, origin, pm[1], have).slice(0, Math.max(0, MAX_ROUTES - mine.length));
    if (!inserts.length) return mine.length >= MAX_ROUTES ? `You're at the limit of ${MAX_ROUTES} routes` : "You already have all of those";
    await env.DB.batch(inserts);
    return `Added ${inserts.length} route${inserts.length > 1 ? "s" : ""}`;
  }
  if (action === "add") {
    const origin = findAirport(form.get("origin"));
    const { codes: dests, missed } = findAirports(form.get("destinations"));
    if (!origin) return "Couldn't find your home airport. Try its 3-letter code, like ATL";
    if (!SIGNUP_ORIGINS.includes(origin)) return wrongHome();
    if (dests.length === 0) return missed.length ? `Couldn't find ${missed[0].slice(0, 40)}. Try the 3-letter airport code` : "Type a city or airport code, like Rome or FCO";
    const o = readOptions(form);
    const have = new Set(mine.map((w) => `${w.origin}-${w.destination}`));
    const adding = [...new Set(dests)].filter((d) => d !== origin && !have.has(`${origin}-${d}`))
      .slice(0, Math.max(0, MAX_ROUTES - mine.length));
    if (adding.length === 0) return mine.length >= MAX_ROUTES ? `You're at the limit of ${MAX_ROUTES} routes. Remove one first.` : "You're already watching those";
    await env.DB.batch(adding.map((d) =>
      env.DB.prepare(`INSERT INTO watches (user_id, origin, destination, cabin, min_nights, max_nights, months_ahead, drop_pct, max_price, max_stops)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(user.id, origin, d, o.cabin, o.min, o.max, o.months, o.drop, o.maxPrice, o.maxStops)));
    return `Added ${adding.map((d) => CITY[d] || d).join(", ")}${missed.length ? `. Couldn't find ${missed.join(", ").slice(0, 60)}` : ""}`;
  }
  const m = action.match(/^watch\/(\d+)(?:\/(toggle|delete))?$/);
  if (m) {
    const id = m[1];
    const w = await env.DB.prepare("SELECT * FROM watches WHERE id = ? AND user_id = ?").bind(id, user.id).first();
    if (!w) return "That route isn't yours";
    const label = CITY[w.destination] || w.destination;
    if (m[2] === "toggle") {
      await env.DB.prepare("UPDATE watches SET active = ? WHERE id = ?").bind(w.active ? 0 : 1, id).run();
      return `${label} ${w.active ? "paused" : "resumed"}`;
    }
    if (m[2] === "delete") {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM alerts WHERE watch_id = ?").bind(id),
        env.DB.prepare("DELETE FROM watches WHERE id = ?").bind(id),
      ]);
      return `Removed ${label}`;
    }
    const o = readOptions(form);
    await env.DB.prepare(`UPDATE watches SET cabin = ?, min_nights = ?, max_nights = ?, months_ahead = ?, drop_pct = ?, max_price = ?, max_stops = ? WHERE id = ?`)
      .bind(o.cabin, o.min, o.max, o.months, o.drop, o.maxPrice, o.maxStops, id).run();
    return `Saved ${label}`;
  }
  return "Unknown action";
}
