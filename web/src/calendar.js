// Everything with a date feeds one calendar:
//   /calendar                 month view: cheapest fare leaving each day, school breaks, holidays,
//                             weekend trips and your booked trips; tap a day for every fare that day
//   /breaks/<school>/<break>  fares that fit a school break
//   /weekends                 Friday to Sunday trips
// Plus the cheapest-dates grid on each route page (routeCalendar).
import { flightsUrl } from "./board.js";
import { CITY, DEFAULT_ORIGIN, MIN_SAVINGS, SIGNUP_ORIGINS, airlineName, regionOf } from "./data.js";
import { HOLIDAYS, SCHOOLS, SCHOOL_KEYS, addDays, breakOn, breaksFor, isoToday } from "./schools.js";
import { esc, money, niceDate, page } from "./ui.js";
import { savedAll } from "./cache.js";

const DOW = ["S", "M", "T", "W", "T", "F", "S"];

function monthName(m) {
  return new Date(m + "-15T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}
function monthAdd(m, n) {
  const d = new Date(m + "-15T12:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}
function daysIn(m) {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

// cell(day) -> { html, cls, href }
export function monthGrid(m, cell) {
  const first = new Date(m + "-01T12:00:00Z").getUTCDay();
  const n = daysIn(m);
  const cells = [];
  for (let i = 0; i < first; i++) cells.push(`<div class="cd empty"></div>`);
  for (let d = 1; d <= n; d++) {
    const day = `${m}-${String(d).padStart(2, "0")}`;
    const c = cell(day) || {};
    const inner = `<span class="dn">${d}</span>${c.html || ""}`;
    cells.push(c.href ? `<a class="cd ${c.cls || ""}" href="${c.href}">${inner}</a>` : `<div class="cd ${c.cls || ""}">${inner}</div>`);
  }
  return `<div class="cal"><div class="calhead">${DOW.map((x) => `<span>${x}</span>`).join("")}</div><div class="calgrid">${cells.join("")}</div></div>`;
}

function tiers(prices) {
  const s = [...prices].sort((a, b) => a - b);
  if (!s.length) return () => "";
  const lo = s[Math.floor(s.length / 3)], hi = s[Math.floor((2 * s.length) / 3)];
  return (p) => (p <= lo ? "t1" : p <= hi ? "t2" : "t3");
}

// ---------- the route page grid ----------

// The grid's rows: lowest fare per departure day from the last 14 days of checks. The route page saves
// these with the rest of its data (route.js), so this query runs once per new check, not per view.
export async function routeCalendarRows(env, origin, dest, cabin = "ECONOMY") {
  const { results } = await env.DB.prepare(
    `SELECT depart_date, return_date, MIN(price) AS price FROM price_rows_route
     WHERE origin = ? AND destination = ? AND cabin = ? AND checked_at >= datetime('now', '-14 days') AND depart_date >= date('now')
     GROUP BY depart_date ORDER BY depart_date`
  ).bind(origin, dest, cabin).all();
  return results;
}

export function routeCalendar(origin, dest, rows) {
  const results = rows.filter((r) => r.depart_date >= isoToday());
  if (results.length < 3) return "";
  const by = Object.fromEntries(results.map((r) => [r.depart_date, r]));
  const tier = tiers(results.map((r) => r.price));
  const months = [...new Set(results.map((r) => r.depart_date.slice(0, 7)))].slice(0, 8);
  const grids = months.map((m) => `<div class="calmonth"><b>${monthName(m)}</b>${monthGrid(m, (day) => {
    const r = by[day];
    if (!r) return { cls: day < isoToday() ? "past" : "" };
    return { cls: `has ${tier(r.price)}`, html: `<span class="cp">${money(r.price)}</span>`, href: flightsUrl(origin, dest, r.depart_date, r.return_date) };
  })}</div>`).join("");
  return `<h2>Cheapest dates</h2>
    <p class="muted small" style="margin-top:-4px">Lowest round trip Seatdip has seen leaving each day, from the last two weeks of checks.
      Green is the cheapest third. This fills in as more dates get checked. Tap a price to open it.</p>
    <div class="calmonths">${grids}</div>`;
}

// ---------- the one calendar ----------

export async function calendarPage(env, url, me) {
  const today = isoToday();
  const home = me ? await homeOf(env, me.id) : null;
  const fromQ = (url.searchParams.get("from") || "").toUpperCase();
  const origin = /^[A-Z]{3}$/.test(fromQ) ? fromQ : home || DEFAULT_ORIGIN;
  const schoolQ = url.searchParams.get("school");
  const school = schoolQ === "" ? "" : SCHOOLS[schoolQ] ? schoolQ : me?.school || "";
  let m = url.searchParams.get("m") || today.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(m) || m < today.slice(0, 7)) m = today.slice(0, 7);
  const start = `${m}-01`, end = `${m}-${daysIn(m)}`;
  const dayQ = url.searchParams.get("day");
  let day = dayQ && dayQ.startsWith(m) ? dayQ : null;

  const [{ results: fares }, { results: weekends }, { results: trips }, { results: origins }] = await Promise.all([
    savedAll(env, `cal:${origin}:${m}`, "prices", env.DB.prepare(
      `SELECT destination, depart_date, return_date, MIN(price) AS price, typical, range_low, airline FROM price_rows_latest
       WHERE origin = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-3 days') AND depart_date BETWEEN ? AND ?
       GROUP BY depart_date, destination`).bind(origin, start, end)),
    env.DB.prepare(
      `SELECT destination, depart_date, return_date, MIN(price) AS price, typical, airline FROM weekend_prices
       WHERE origin = ? AND checked_at >= datetime('now', '-7 days') AND depart_date BETWEEN ? AND ?
       GROUP BY depart_date, destination`).bind(origin, start, end).all(),
    me ? env.DB.prepare("SELECT * FROM bookings WHERE user_id = ? AND return_date >= ? AND depart_date <= ?").bind(me.id, start, end).all() : { results: [] },
    savedAll(env, "cal-origins", "day", env.DB.prepare("SELECT DISTINCT origin FROM checks INDEXED BY idx_checks_checked WHERE checked_at >= datetime('now', '-3 days')")),
  ]);
  const byDay = {};
  for (const f of fares) (byDay[f.depart_date] ||= []).push({ ...f, kind: "trip" });
  for (const f of weekends) (byDay[f.depart_date] ||= []).push({ ...f, kind: "weekend" });
  const best = Object.fromEntries(Object.entries(byDay).map(([d, l]) => [d, Math.min(...l.map((x) => x.price))]));
  const tier = tiers(Object.values(best));
  const cheapTo = Object.fromEntries(Object.entries(byDay).map(([d, l]) => [d, l.reduce((a, b) => (b.price < a.price ? b : a)).destination]));
  if (!day) day = Object.entries(best).filter(([d]) => d >= today).sort((a, b) => a[1] - b[1])[0]?.[0] || null;
  const sale = (f) => f.typical && f.range_low && f.price < f.range_low && (f.typical - f.price) / f.typical >= 0.3 && f.typical - f.price >= MIN_SAVINGS;
  const q = (o) => {
    const p = new URLSearchParams({ from: origin, school, m, ...o });
    if (!p.get("day")) p.delete("day");
    return `/calendar?${p}`;
  };

  const grid = monthGrid(m, (d) => {
    const br = school ? breakOn(school, d) : null;
    const hol = HOLIDAYS[d];
    const booked = trips.find((t) => t.depart_date <= d && d <= t.return_date);
    const list = byDay[d] || [];
    const cls = [d < today ? "past" : "", best[d] ? `has ${tier(best[d])}` : "", br ? "brk" : "", d === day ? "sel" : "",
      list.some(sale) ? "onsale" : ""].filter(Boolean).join(" ");
    const html = (best[d] ? `<span class="cp">${money(best[d])}</span><span class="cto">${esc(CITY[cheapTo[d]] || cheapTo[d])}</span>` : "")
      + (hol ? `<span class="ch">${esc(hol)}</span>` : "") + (booked ? `<span class="cb">Trip</span>` : "")
      + (list.some((x) => x.kind === "weekend") ? `<span class="cw">Wknd</span>` : "");
    return { cls, html, href: best[d] || booked || hol ? q({ day: d }) : null };
  });

  const originOpts = [...new Set([...SIGNUP_ORIGINS, ...origins.map((r) => r.origin), origin])]
    .sort((a, b) => (CITY[a] || a).localeCompare(CITY[b] || b));
  const breaksHere = school ? breaksFor(school).filter((b) => b.start <= end && b.end >= start) : [];
  const dayList = day ? dayDetail(day, byDay[day] || [], trips.filter((t) => t.depart_date <= day && day <= t.return_date), origin, school) : "";

  const body = `
    <section class="glass panel" style="border-radius:26px;padding:18px 24px;margin-bottom:16px">
      <div class="row between"><div><div class="small muted">Calendar &middot; prices, school breaks and holidays in one place</div>
        <h1 style="font-size:24px;margin:4px 0 0">The cheapest round trip leaving each day from ${esc(CITY[origin] || origin)}.</h1></div>
      <form method="get" action="/calendar" class="row" style="gap:8px">
        <input type="hidden" name="m" value="${m}">
        <select name="from" onchange="this.form.submit()" aria-label="From" style="width:auto">${originOpts.map((c) => `<option value="${c}"${c === origin ? " selected" : ""}>From ${esc(CITY[c] || c)}</option>`).join("")}</select>
        <select name="school" onchange="this.form.submit()" aria-label="School" style="width:auto"><option value="">No school breaks</option>${SCHOOL_KEYS.map((k) => `<option value="${k}"${k === school ? " selected" : ""}>${esc(SCHOOLS[k].name)} breaks</option>`).join("")}</select>
        <noscript><button class="small">Go</button></noscript>
      </form></div>
    </section>
    <div class="dash">
      <section class="glass panel dmain calcard">
        <div class="row between nowrap calnav" style="margin:0 0 10px">
          ${m > today.slice(0, 7) ? `<a class="btn ghost small" href="${q({ m: monthAdd(m, -1), day: "" })}">&lsaquo; ${monthName(monthAdd(m, -1)).split(" ")[0]}</a>` : "<span></span>"}
          <b style="font-size:20px">${monthName(m)}</b>
          ${m < monthAdd(today.slice(0, 7), 11) ? `<a class="btn ghost small" href="${q({ m: monthAdd(m, 1), day: "" })}">${monthName(monthAdd(m, 1)).split(" ")[0]} &rsaquo;</a>` : "<span></span>"}
        </div>
        ${grid}
        <div class="legend small muted"><span><i class="lg t1"></i>Cheapest third</span><span><i class="lg brk"></i>School break</span><span><i class="lg sale"></i>Has a sale</span><span>Wknd: Friday to Sunday trip</span><span>Tap a day for every place</span></div>
        ${Object.keys(best).length ? "" : `<div class="muted small" style="margin-top:8px">No fares from ${esc(CITY[origin] || origin)} leaving in ${monthName(m)} yet. Each check adds more dates.</div>`}
      </section>
      <aside class="daside">
        <section class="glass panel">${dayList || `<h2>Pick a day</h2><p class="muted small" style="margin:0">Tap any day with a price to see every place you can go.</p>`}</section>
        ${breaksHere.map((b) => `<a class="glass panel row between nowrap" style="text-decoration:none;color:var(--ink)" href="/breaks/${school}/${b.key}?from=${origin}">
          <div><b>${esc(SCHOOLS[school].name)} ${esc(b.name.toLowerCase())}</b><div class="muted small">${niceDate(b.start)} to ${niceDate(b.end)}${b.approx ? " (estimated)" : ""}</div></div><span class="muted">Fares &rsaquo;</span></a>`).join("")}
        <p class="muted small" style="margin:0 6px">School dates come from each school's published calendar (checked Nov 2026). Summer dates are estimates until schools post them, so check yours before booking.</p>
      </aside>
    </div>`;
  return page(`Calendar: Seatdip`, body, { me, wide: true, active: "calendar", description: "Cheapest flights by day, school breaks, holidays and weekend trips on one calendar." });
}

function dayDetail(day, list, trips, origin, school) {
  const br = school ? breakOn(school, day) : null;
  const hol = HOLIDAYS[day];
  const sorted = [...list].sort((a, b) => a.price - b.price).slice(0, 12);
  return `<div class="small muted">Leaving ${esc(CITY[origin] || origin)} &middot; ${list.length} place${list.length === 1 ? "" : "s"} priced</div><h2 style="font-size:20px;margin:2px 0 6px">${niceDate(day)}${hol ? ` &middot; ${esc(hol)}` : ""}</h2>
    ${br ? `<p class="muted small" style="margin-top:-4px">During ${esc(SCHOOLS[school].name)} ${esc(br.name.toLowerCase())}.</p>` : ""}
    ${trips.map((t) => `<div class="card"><b>Your trip:</b> ${esc(CITY[t.origin] || t.origin)} to ${esc(CITY[t.destination] || t.destination)}, ${niceDate(t.depart_date)} to ${niceDate(t.return_date)}. Paid ${money(t.price_paid)}${t.last_price ? `, now ${money(t.last_price)}` : ""}.</div>`).join("")}
    ${sorted.length ? `<div class="card dates">${sorted.map((f) => {
      const nights = Math.round((new Date(f.return_date) - new Date(f.depart_date)) / 86400000);
      return `<a class="daterow" href="${f.kind === "weekend" ? flightsUrl(origin, f.destination, f.depart_date, f.return_date) : `/r/${origin}-${f.destination}`}">
        <div><b>${esc(CITY[f.destination] || f.destination)}</b> <span class="muted">${nights} nights${f.kind === "weekend" ? ", weekend" : ""}</span>
          <div class="muted small">${f.airline ? esc(f.airline.split(",").slice(0, 2).map(airlineName).join(" + ")) : "Round trip"} &middot; back ${niceDate(f.return_date)}</div></div>
        <div style="text-align:right"><b>${money(f.price)}</b>${f.typical && f.typical > f.price ? `<div class="small muted">usually ${money(f.typical)}</div>` : ""}</div></a>`;
    }).join("")}</div>` : `<p class="muted">No fares checked for this day yet.</p>`}`;
}

async function homeOf(env, userId) {
  const r = await env.DB.prepare("SELECT origin, COUNT(*) AS n FROM watches WHERE user_id = ? GROUP BY origin ORDER BY n DESC LIMIT 1").bind(userId).first();
  return r?.origin || null;
}

// ---------- break pages ----------

export async function breakPage(env, url, me, schoolKey, breakKey) {
  const s = SCHOOLS[schoolKey];
  const b = s?.breaks.find((x) => x.key === breakKey);
  if (!b) return page("Not found", `<h1>Break not found</h1><p class="lede"><a href="/breaks">See every school break</a>.</p>`, { status: 404, me });
  const fromQ = (url.searchParams.get("from") || "").toUpperCase();
  const origin = /^[A-Z]{3}$/.test(fromQ) ? fromQ : (me ? await homeOf(env, me.id) : null) || s.home;
  const { results } = await savedAll(env, `break:${origin}:${b.start}:${b.end}`, "prices", env.DB.prepare(
    `SELECT destination, depart_date, return_date, MIN(price) AS price, typical, range_low, airline FROM price_rows_latest
     WHERE origin = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-3 days')
       AND depart_date >= ? AND return_date <= ? GROUP BY destination ORDER BY price`
  ).bind(origin, addDays(b.start, -1), addDays(b.end, 1)));
  const { results: wk } = await env.DB.prepare(
    `SELECT destination, depart_date, return_date, MIN(price) AS price, typical, airline FROM weekend_prices
     WHERE origin = ? AND checked_at >= datetime('now', '-7 days') AND depart_date >= ? AND return_date <= ? GROUP BY destination ORDER BY price`
  ).bind(origin, addDays(b.start, -1), addDays(b.end, 1)).all();
  const all = [...results, ...wk.map((w) => ({ ...w, weekend: true }))].sort((a, b2) => a.price - b2.price);
  const seen = new Set();
  const list = all.filter((f) => !seen.has(f.destination) && seen.add(f.destination));
  const days = Math.round((new Date(b.end) - new Date(b.start)) / 86400000) + 1;
  const body = `
    <a class="small" href="/breaks">&lsaquo; All school breaks</a>
    <h1 style="margin-top:8px">${esc(s.name)} ${esc(b.name.toLowerCase())}</h1>
    <p class="lede">${niceDate(b.start)} to ${niceDate(b.end)}, ${days} days${b.approx ? " (estimated dates)" : ""}. Round trips from ${esc(CITY[origin] || origin)} that fit inside it, cheapest first.</p>
    ${list.length ? `<div class="card dates">${list.map((f) => {
      const nights = Math.round((new Date(f.return_date) - new Date(f.depart_date)) / 86400000);
      return `<a class="daterow" href="${f.weekend ? flightsUrl(origin, f.destination, f.depart_date, f.return_date) : `/r/${origin}-${f.destination}`}">
        <div><b>${esc(CITY[f.destination] || f.destination)}</b><div class="muted small">${niceDate(f.depart_date)} to ${niceDate(f.return_date)}, ${nights} nights${f.airline ? ` &middot; ${esc(f.airline.split(",").slice(0, 2).map(airlineName).join(" + "))}` : ""}</div></div>
        <div style="text-align:right"><b>${money(f.price)}</b>${f.typical && f.typical > f.price ? `<div class="small muted">usually ${money(f.typical)}</div>` : ""}</div></a>`;
    }).join("")}</div>` : `<div class="card empty muted">No fares that fit this break yet. People who set ${esc(s.name)} as their school in Settings get these dates checked on their routes, so this fills in as they do.</div>`}
    <div class="card" style="margin-top:18px"><b>Only hear about trips that fit your breaks</b>
      <p class="muted small" style="margin:6px 0 12px">Pick your school in Settings and turn on "Only during my breaks". Seatdip checks the first day of each break on your routes.</p>
      ${me ? `<a class="btn" href="/u/${me.token}/settings#school">Open settings</a>` : `<a class="btn" href="/start">Get free alerts</a>`}</div>
    <p class="muted small">Dates from <a href="${esc(s.source)}" rel="noopener">${esc(s.full)}'s calendar</a>. Check it before you book.</p>`;
  return page(`${s.name} ${b.name.toLowerCase()} flights: Seatdip`, body, { me, active: "calendar",
    description: `Cheap round trips from ${CITY[origin] || origin} that fit ${s.name}'s ${b.name.toLowerCase()}, ${b.start} to ${b.end}.` });
}

export function breaksIndex(me) {
  const today = isoToday();
  const body = `<h1>School breaks</h1>
    <p class="lede">Trips that fit inside each break. Pick yours.</p>
    ${SCHOOL_KEYS.map((k) => `<h2>${esc(SCHOOLS[k].full)}</h2><div class="stack">${breaksFor(k, today).map((b) =>
      `<a class="card row between nowrap" style="margin:0;text-decoration:none;color:var(--ink)" href="/breaks/${k}/${b.key}">
        <div><b>${esc(b.name)}</b><div class="muted small">${niceDate(b.start)} to ${niceDate(b.end)}${b.approx ? " (estimated)" : ""}</div></div><span class="muted">&rsaquo;</span></a>`).join("")}</div>`).join("")}
    <p class="muted small" style="margin-top:20px">Want another school? It's one line in <a href="https://github.com/AidenHodgson/Seatdip/blob/main/data/schools.json">schools.json</a>.</p>`;
  return page("School breaks: Seatdip", body, { me, active: "calendar", description: "Flights that fit UGA, Georgia Southern, Kennesaw State, Samford and Virginia Tech breaks." });
}

// ---------- weekends ----------

export async function weekendsPage(env, url, me) {
  const fromQ = (url.searchParams.get("from") || "").toUpperCase();
  const { results: origins } = await savedAll(env, "wk-origins", "day", env.DB.prepare(
    "SELECT DISTINCT origin FROM weekend_prices WHERE checked_at >= datetime('now', '-7 days') ORDER BY origin"));
  const list = origins.map((r) => r.origin);
  const origin = list.includes(fromQ) ? fromQ : (me && list.includes(await homeOf(env, me.id)) ? await homeOf(env, me.id) : list[0] || DEFAULT_ORIGIN);
  const { results } = await env.DB.prepare(
    `SELECT w.* FROM weekend_prices w JOIN (SELECT destination, depart_date, MAX(checked_at) AS m FROM weekend_prices
       WHERE origin = ? AND checked_at >= datetime('now', '-7 days') AND depart_date >= date('now') GROUP BY destination, depart_date) x
     ON x.destination = w.destination AND x.depart_date = w.depart_date AND x.m = w.checked_at
     WHERE w.origin = ? ORDER BY w.depart_date, w.price`).bind(origin, origin).all();
  const byFri = {};
  for (const r of results) (byFri[r.depart_date] ||= []).push(r);
  const all = results;
  const cheapest = [...all].sort((a, b) => a.price - b.price)[0];
  const nonstop = [...all].filter((r) => r.stops === 0).sort((a, b) => a.price - b.price)[0];
  const under200 = all.filter((r) => r.price < 200);
  const most = Object.entries(byFri).sort((a, b) => b[1].length - a[1].length)[0];
  const tile = (k, v, n) => `<div class="glass panel"><div class="small muted">${k}</div><div style="font-size:22px;font-weight:800;margin-top:2px">${v}</div><div class="small muted">${n}</div></div>`;
  const body = `
    <section class="glass panel" style="border-radius:26px;padding:18px 24px;margin-bottom:16px"><div class="row between">
      <div><div class="small muted">Weekends &middot; leave Friday, back Sunday &middot; from ${esc(CITY[origin] || origin)}</div>
      <h1 style="font-size:24px;margin:4px 0 0">${all.length ? `${all.length} weekend trips priced over the next ${Object.keys(byFri).length} weekends.${cheapest ? ` ${esc(CITY[cheapest.destination] || cheapest.destination)} on ${niceDate(cheapest.depart_date)} is the cheapest at ${money(cheapest.price)}.` : ""}` : "Weekend prices start filling in with the next few checks."}</h1></div>
      ${list.length > 1 ? `<form method="get"><select name="from" onchange="this.form.submit()" style="width:auto">${list.map((c) => `<option value="${c}"${c === origin ? " selected" : ""}>From ${esc(CITY[c] || c)}</option>`).join("")}</select></form>` : ""}</div></section>
    ${all.length ? `<div class="grid3" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin-bottom:16px">
      ${cheapest ? tile("Cheapest weekend", money(cheapest.price), `${esc(CITY[cheapest.destination] || cheapest.destination)}, ${niceDate(cheapest.depart_date)}`) : ""}
      ${nonstop ? tile("Best nonstop", money(nonstop.price), `${esc(CITY[nonstop.destination] || nonstop.destination)}, ${niceDate(nonstop.depart_date)}`) : ""}
      ${tile("Under $200", `${under200.length} trip${under200.length === 1 ? "" : "s"}`, esc([...new Set(under200.map((r) => CITY[r.destination] || r.destination))].slice(0, 4).join(", ") || "None this time"))}
      ${most ? tile("Most options", `${most[1].length} trips`, `${niceDate(most[0])} to ${niceDate(addDays(most[0], 2))}`) : ""}
    </div>
    <p class="muted small" style="margin:0 6px 10px">Weekend fares usually run above a route's typical price, so each one shows how it compares.</p>
    <div class="grid3" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${Object.entries(byFri).map(([fri, l]) => `<section class="glass panel"><h2>${niceDate(fri)} to ${niceDate(addDays(fri, 2))}</h2>
      ${l.slice(0, 6).map((r) => `<a class="li" style="text-decoration:none;color:inherit;align-items:center" href="${flightsUrl(origin, r.destination, r.depart_date, r.return_date)}" target="_blank" rel="noopener">
        <span><b>${esc(CITY[r.destination] || r.destination)}</b><br><span class="small muted">${r.airline ? esc(r.airline.split(",").slice(0, 2).map(airlineName).join(" + ")) : "Round trip"} &middot; ${r.stops === 0 ? "Nonstop" : r.stops ? `${r.stops} stop` : "Round trip"}</span></span>
        <span style="text-align:right;white-space:nowrap"><b class="${r.typical && r.price <= r.typical ? "salecolor" : ""}">${money(r.price)}</b><br><span class="small muted">${r.typical ? (r.price <= r.typical ? "at or under typical" : `+${Math.round((100 * (r.price - r.typical)) / r.typical)}% vs typical`) : ""}</span></span></a>`).join("")}</section>`).join("")}</div>`
      : `<div class="card empty muted">Weekend prices start filling in with the next few checks. Seatdip looks at a handful of weekends every hour.</div>`}`;
  return page("Weekend trips: Seatdip", body, { me, wide: true, active: "weekends", description: "Cheap Friday to Sunday round trips, checked every hour." });
}

export { regionOf };
