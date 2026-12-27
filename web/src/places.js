// Airport and destination pages.
//   /from/ATL   every deal from one airport, nearby airports, cheapest month by region, weekends
//   /to/LIS     cheapest way there from each home airport, the usual price, best month, weather
import { bestPerRoute, fareCard, latestRows, sortFares } from "./board.js";
import { CITY, NEARBY, REGIONS, SIGNUP_ORIGINS, regionOf, wrongHome } from "./data.js";
import { esc, money, page } from "./ui.js";
import { savedAll } from "./cache.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Rough coordinates for weather lookups (city level is plenty)
import PLACES_DATA from "../../data/places.json";
export const COORDS = Object.fromEntries(Object.entries(PLACES_DATA.places).map(([c, p]) => [c, [p.lat, p.lon]]));

// ---------- /from/ATL ----------

export async function airportPage(env, url, me, origin) {
  const { rows, checkedAt } = await latestRows(env);
  let fares = bestPerRoute(rows.filter((r) => r.origin === origin));
  if (!fares.length) {
    return page("Airport not found", `<h1>No fares from ${esc(CITY[origin] || origin)} yet</h1><p class="lede">Seatdip checks routes people watch. ${SIGNUP_ORIGINS.includes(origin) ? `<a href="/start">Sign up</a> and it starts right away.` : `${esc(wrongHome())}.`}</p>`, { status: 404, me });
  }
  const region = url.searchParams.get("region") || "all";
  const counts = Object.fromEntries(REGIONS.map(([r]) => [r, 0]));
  for (const f of fares) { counts.all++; counts[f.region]++; }
  const shown = sortFares(region === "all" ? fares : fares.filter((f) => f.region === region), "deal");
  const { results: months } = await savedAll(env, `from-months:${origin}`, "day", env.DB.prepare(
    `SELECT destination, substr(depart_date, 1, 7) AS m, MIN(price) AS low FROM price_rows_origin
     WHERE origin = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-30 days') GROUP BY destination, m`).bind(origin));
  const byRegion = {};
  for (const r of months) {
    const g = regionOf(r.destination);
    ((byRegion[g] ||= {})[r.m] ||= []).push(r.low);
  }
  const monthRows = Object.entries(byRegion).filter(([, ms]) => Object.keys(ms).length >= 2).map(([g, ms]) => {
    const avg = Object.entries(ms).map(([m, l]) => [m, Math.round(l.reduce((a, b) => a + b, 0) / l.length)]).sort((a, b) => a[1] - b[1]);
    const name = (REGIONS.find(([k]) => k === g) || [g, g])[1];
    return `<div class="daterow"><div><b>${esc(name)}</b><div class="muted small">Cheapest month to leave, from the last 30 days of checks</div></div>
      <div style="text-align:right"><b>${monthLabel(avg[0][0])}</b><div class="small muted">about ${money(avg[0][1])}</div></div></div>`;
  }).join("");
  const near = (NEARBY[origin] || []).filter(([c]) => rows.some((r) => r.origin === c));
  const sales = fares.filter((f) => f.sale).length;
  // Lead with the biggest real sale (a $121 Denver fare at the usual price says little); cheapest fare if none
  const lowest = [...fares].filter((f) => f.sale).sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))[0] || [...fares].sort((a, b) => a.price - b.price)[0];
  const pills = REGIONS.filter(([r]) => r === "all" || counts[r]).map(([r, n]) =>
    `<a class="pill${r === region ? " on" : ""}" href="/from/${origin}${r === "all" ? "" : `?region=${r}`}">${n} <span class="muted">${counts[r]}</span></a>`).join("");
  const body = `
    <h1>Cheap flights from ${esc(CITY[origin] || origin)}</h1>
    ${lowest ? `<p class="lede summary">${lowest.sale ? `The biggest sale from ${esc(CITY[origin] || origin)} right now` : `The cheapest round trip from ${esc(CITY[origin] || origin)} right now`} is ${esc(CITY[lowest.destination] || lowest.destination)} for ${money(lowest.price)}${lowest.typical && lowest.typical > lowest.price ? `, usually about ${money(lowest.typical)}` : ""}. ${fares.length} routes checked${sales ? `, ${sales} of them real sales` : ""}. Prices are economy, per person, from Google Flights.</p>` : ""}
    <div class="stat"><span>${fares.length} routes</span><span>${sales ? `<b style="color:var(--sale)">${sales} on sale</b>` : "No big sales right now"}</span>
      <a href="/calendar?from=${origin}">Calendar</a><a href="/weekends?from=${origin}">Weekends</a><a href="/anywhere?from=${origin}">Anywhere under a budget</a></div>
    <div class="pills">${pills}</div>
    <div class="fares">${shown.map((f) => fareCard(f)).join("")}</div>
    ${monthRows ? `<h2>Cheapest month by region</h2><div class="card dates">${monthRows}</div>` : ""}
    ${near.length ? `<h2>Nearby airports</h2><div class="row">${near.map(([c, h]) => `<a class="pill" href="/from/${c}">${esc(CITY[c] || c)} <span class="muted">${h} hr drive</span></a>`).join("")}</div>` : ""}`;
  return page(`Cheap Flights from ${CITY[origin] || origin} (${origin}): Today's Deals | Seatdip`, body, { me, wide: true, active: "fares",
    description: `The best current round-trip fares from ${CITY[origin] || origin}, compared to Google's typical price, plus the cheapest month to go.` });
}

function monthLabel(m) {
  const [y, mo] = m.split("-");
  return `${MONTHS[Number(mo) - 1]} ${y}`;
}

// ---------- /to/LIS ----------

export async function destinationPage(env, url, me, dest, ctx) {
  const { rows } = await latestRows(env);
  const fares = sortFares(bestPerRoute(rows.filter((r) => r.destination === dest)), "price");
  const { results: months } = await savedAll(env, `to-months:${dest}`, "day", env.DB.prepare(
    `SELECT substr(depart_date, 6, 2) AS mo, MIN(price) AS low, AVG(typical) AS typ FROM price_rows_dest
     WHERE destination = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-60 days') GROUP BY mo ORDER BY mo`).bind(dest));
  if (!fares.length && !months.length) {
    return page("Not found", `<h1>No fares to ${esc(CITY[dest] || dest)} yet</h1><p class="lede"><a href="/fares">See every route</a>.</p>`, { status: 404, me });
  }
  const weather = await climate(dest, ctx);
  const bestMonth = [...months].sort((a, b) => a.low - b.low)[0];
  const typical = fares.find((f) => f.typical)?.typical;
  const name = CITY[dest] || dest;
  const body = `
    <h1>Flights to ${esc(name)}</h1>
    <div class="stat">${typical ? `<span>Usually about ${money(typical)} round trip</span>` : ""}${bestMonth ? `<span>Cheapest month to leave: <b>${MONTHS[Number(bestMonth.mo) - 1]}</b></span>` : ""}</div>
    ${fares.length ? `<h2>Cheapest from each airport</h2><div class="fares">${fares.map((f) => fareCard(f)).join("")}</div>` : ""}
    ${months.length >= 2 ? `<h2>Price by month you leave</h2><div class="card">${monthBars(months)}<p class="muted small" style="margin:8px 0 0">Lowest fare Seatdip has seen for each departure month, any home airport, last 60 days of checks.</p></div>` : ""}
    ${weather ? `<h2>Weather by month</h2><div class="card">${weatherTable(weather)}<p class="muted small" style="margin:8px 0 0">Average daily high and rainy days per month over the last 3 years (Open-Meteo).</p></div>` : ""}
    ${me ? "" : `<div class="card" style="margin-top:22px;text-align:center"><b>Want an email when ${esc(name)} goes on sale?</b>
      <p class="muted small" style="margin:6px 0 12px">Free. Only the places, dates and airlines you pick.</p><a class="btn" href="/start">Get free alerts</a></div>`}`;
  // Titles and descriptions lead with a real price and date, like route pages (Dec 21, 2026): these pages get
  // Google impressions for "flight deals to <city>" at about position 11 but almost no clicks.
  const cheapest = fares[0];
  const asOf = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" });
  const title = cheapest ? `Flight Deals to ${name} from ${money(cheapest.price)} | Seatdip` : `Cheap Flights to ${name}: Prices and Best Month | Seatdip`;
  const description = cheapest
    ? `As of ${asOf}, the cheapest round trip to ${name} Seatdip found is ${money(cheapest.price)} from ${CITY[cheapest.origin] || cheapest.origin}${typical && typical > cheapest.price ? `, usually about ${money(typical)}` : ""}.${bestMonth ? ` Cheapest month to go: ${MONTHS[Number(bestMonth.mo) - 1]}.` : ""} Free sale alerts.`
    : `Cheap round trips to ${name}: best current fare from each airport, the cheapest month to go, and the weather by month.`;
  return page(title, body, { me, wide: true, active: "fares", description });
}

function monthBars(months) {
  const max = Math.max(...months.map((m) => m.low));
  const min = Math.min(...months.map((m) => m.low));
  return `<div class="bars">${months.map((m) => `<div class="bar${m.low === min ? " low" : ""}"><span class="bv">${money(m.low)}</span>
    <i style="height:${Math.max(8, Math.round((m.low / max) * 100))}%"></i><span class="bl">${MONTHS[Number(m.mo) - 1]}</span></div>`).join("")}</div>`;
}

function weatherTable(w) {
  return `<div class="wx">${w.map((m, i) => `<div><span class="bl">${MONTHS[i]}</span><b>${Math.round(m.high)}&deg;</b><span class="small muted">${Math.round(m.rain)} rainy</span></div>`).join("")}</div>`;
}

// Monthly climate from Open-Meteo's free archive, cached for a month
async function climate(dest, ctx) {
  const c = COORDS[dest];
  if (!c) return null;
  const y = new Date().getUTCFullYear();
  const api = `https://archive-api.open-meteo.com/v1/archive?latitude=${c[0]}&longitude=${c[1]}&start_date=${y - 3}-01-01&end_date=${y - 1}-12-31&daily=temperature_2m_max,precipitation_sum&temperature_unit=fahrenheit&timezone=UTC`;
  const cache = caches.default;
  const key = new Request(`https://seatdip-cache/climate/${dest}/${y}`);
  try {
    const hit = await cache.match(key);
    if (hit) return await hit.json();
    const r = await fetch(api, { cf: { cacheTtl: 2592000 } });
    if (!r.ok) return null;
    const d = await r.json();
    const sums = Array.from({ length: 12 }, () => ({ t: 0, n: 0, rainDays: 0 }));
    d.daily.time.forEach((t, i) => {
      const m = Number(t.slice(5, 7)) - 1;
      if (d.daily.temperature_2m_max[i] != null) { sums[m].t += d.daily.temperature_2m_max[i]; sums[m].n++; }
      if ((d.daily.precipitation_sum[i] || 0) >= 1) sums[m].rainDays++;
    });
    const out = sums.map((s) => ({ high: s.n ? s.t / s.n : 0, rain: s.rainDays / 3 }));
    const res = new Response(JSON.stringify(out), { headers: { "content-type": "application/json", "cache-control": "public, max-age=2592000" } });
    ctx?.waitUntil(cache.put(key, res.clone()));
    return out;
  } catch {
    return null;
  }
}
