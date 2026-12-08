// Past sales, the anywhere page, monthly trends and guides.
//   /archive          every sale Seatdip has caught: how low, for which dates, how long it lasted
//   /anywhere         cheapest real fares from one airport to anywhere, under a budget
//   /trends           this month's price trends, written from Seatdip's own data
//   /guides/students  student travel discounts and tips
import { flightsUrl } from "./board.js";
import { CITY, DEFAULT_ORIGIN, REGIONS, SIGNUP_ORIGINS, airlineName, regionOf } from "./data.js";
import { ago, esc, money, niceDate, page } from "./ui.js";
import { shareButton, SHARE_SCRIPT } from "./share.js";
import { savedAll } from "./cache.js";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthOf = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

function hoursBetween(a, b) {
  return Math.max(0, (Date.parse(b.replace(" ", "T") + "Z") - Date.parse(a.replace(" ", "T") + "Z")) / 3600000);
}

function lasted(a, b) {
  const h = hoursBetween(a, b);
  if (h < 3) return "seen once";
  if (h < 48) return `lasted about ${Math.round(h)} hours`;
  return `lasted about ${Math.round(h / 24)} days`;
}

export async function archivePage(env, url, me) {
  const region = url.searchParams.get("region") || "all";
  const { results } = await env.DB.prepare(
    `SELECT * FROM deal_log WHERE cabin = 'ECONOMY' ORDER BY first_seen DESC LIMIT 300`).all();
  const list = results.filter((r) => region === "all" || regionOf(r.destination) === region);
  const live = (r) => hoursBetween(r.last_seen, new Date().toISOString().slice(0, 19).replace("T", " ")) < 4;
  const biggest = [...results].sort((a, b) => (b.pct || 0) - (a.pct || 0))[0];
  const pills = REGIONS.filter(([r]) => r === "all" || results.some((x) => regionOf(x.destination) === r))
    .map(([r, n]) => `<a class="pill${r === region ? " on" : ""}" href="/archive${r === "all" ? "" : `?region=${r}`}">${n}</a>`).join("");
  const body = `
    <h1>Deal archive</h1>
    <p class="lede">Every sale Seatdip has caught: how low it went, when, and how long it lasted. This is what a real sale looks like, and why it pays to have alerts on.</p>
    <div class="stat"><span>${results.length} sales logged</span>${biggest ? `<span>Biggest: ${esc(CITY[biggest.destination] || biggest.destination)} ${biggest.pct}% off</span>` : ""}
      <span>${results.filter((r) => r.mistake).length} possible mistake fares</span></div>
    <div class="pills">${pills}</div>
    ${list.length ? `<div class="card dates">${list.map((r) => `<div class="daterow">
      <div><b>${esc(CITY[r.origin] || r.origin)} to ${esc(CITY[r.destination] || r.destination)}</b>
        ${r.mistake ? `<span class="badge" style="background:var(--danger-soft);color:var(--danger)">Possible mistake fare</span>` : ""}
        ${live(r) ? `<span class="badge sale">Still on</span>` : ""}
        <div class="muted small">${monthOf(r.month)} trips &middot; ${r.depart_date ? `best ${niceDate(r.depart_date)} to ${niceDate(r.return_date)}` : ""}${r.airline ? ` &middot; ${esc(r.airline.split(",").slice(0, 2).map(airlineName).join(" + "))}` : ""}</div>
        <div class="muted small">Spotted ${ago(r.first_seen)}, ${lasted(r.first_seen, r.last_seen)}</div></div>
      <div style="text-align:right"><b class="salecolor">${money(r.best_price)}</b>${r.typical ? `<div class="small muted">usually ${money(r.typical)}</div>` : ""}<div class="small salecolor">${r.pct}% off</div>
        ${live(r) ? `<a class="small" href="/r/${r.origin}-${r.destination}">See it &rsaquo;</a>` : ""}</div></div>`).join("")}</div>`
      : `<div class="card empty muted">No sales logged yet. Every check adds to this, so it fills in over time.</div>`}`;
  return page("Deal archive: Seatdip", body, { me, active: "deals", description: "Every flight sale Seatdip has caught, how low it went and how long it lasted." });
}

// ---------- anywhere ----------

export async function anywherePage(env, url, me) {
  const fromQ = (url.searchParams.get("from") || "").toUpperCase();
  const origin = /^[A-Z]{3}$/.test(fromQ) ? fromQ : DEFAULT_ORIGIN;
  const max = Math.min(5000, Math.max(50, parseInt(url.searchParams.get("max"), 10) || 600));
  const region = url.searchParams.get("region") || "any";
  const whenQ = url.searchParams.get("when") || "";  // YYYY-MM or ""
  const when = /^\d{4}-\d{2}$/.test(whenQ) ? whenQ : "";
  // Saved once per origin and month for every price up to $5,000; the budget is applied below, so
  // each budget someone tries doesn't become its own saved copy.
  const { results: all } = await savedAll(env, `anywhere:${origin}:${when}`, "prices", env.DB.prepare(
    `SELECT destination, depart_date, return_date, MIN(price) AS price, typical, range_low, airline FROM price_rows_latest
     WHERE origin = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-2 days') AND depart_date >= date('now') AND price <= 5000
       ${when ? "AND substr(depart_date, 1, 7) = ?" : ""}
     GROUP BY destination ORDER BY price`).bind(...[origin, when].filter((x) => x !== "")));
  const results = all.filter((r) => r.price <= max);
  const list = results.filter((r) => region === "any" || regionOf(r.destination) === region);
  const months = Array.from({ length: 9 }, (_, i) => { const d = new Date(); d.setUTCDate(15); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7); });
  const body = `
    <h1>Anywhere under ${money(max)}</h1>
    <p class="lede">The cheapest real round trip from ${esc(CITY[origin] || origin)} to every place Seatdip has checked in the last two days, under your budget.</p>
    <form method="get" action="/anywhere" class="card stack">
      <div class="row">
        <label style="max-width:110px">From <input name="from" value="${origin}" maxlength="3" class="code"></label>
        <label>Budget <input name="max" type="number" min="50" max="5000" step="25" value="${max}"></label>
      </div>
      <div class="row">
        <label>Where <select name="region"><option value="any">Anywhere</option>${REGIONS.filter(([r]) => r !== "all").map(([r, n]) => `<option value="${r}"${r === region ? " selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>When <select name="when"><option value="">Any time</option>${months.map((m) => `<option value="${m}"${m === when ? " selected" : ""}>${monthOf(m)}</option>`).join("")}</select></label>
      </div>
      <button>Show trips</button>
    </form>
    ${list.length ? `<div class="card dates">${list.map((r) => `<a class="daterow" href="/r/${origin}-${r.destination}">
      <div><b>${esc(CITY[r.destination] || r.destination)}</b><div class="muted small">${niceDate(r.depart_date)} to ${niceDate(r.return_date)}${r.airline ? ` &middot; ${esc(r.airline.split(",").slice(0, 2).map(airlineName).join(" + "))}` : ""}</div></div>
      <div style="text-align:right"><b>${money(r.price)}</b>${r.typical && r.typical > r.price ? `<div class="small muted">usually ${money(r.typical)}</div>` : ""}</div></a>`).join("")}</div>`
      : `<div class="card empty muted">Nothing under ${money(max)} from ${esc(CITY[origin] || origin)} in the latest checks. Try a bigger budget or another month.</div>`}
    <div class="card" style="margin-top:18px"><b>Get an email when something lands under ${money(max)}</b>
      <p class="muted small" style="margin:6px 0 12px">A budget watch checks every place, not just your routes. Leads from Google's Explore map get a real price check before Seatdip emails you.</p>
      ${me ? `<form method="post" action="/u/${me.token}/budget-add" class="row"><input type="hidden" name="origin" value="${origin}"><input type="hidden" name="max" value="${max}">
        <input type="hidden" name="region" value="${esc(region)}"><input type="hidden" name="back" value="routes"><button>Watch anywhere under ${money(max)}</button></form>`
        : `<a class="btn" href="/start">Sign up free to set one</a>`}</div>`;
  return page(`Anywhere under ${money(max)} from ${CITY[origin] || origin}: Seatdip`, body, { me, active: "anywhere",
    description: `Cheap round trips from ${CITY[origin] || origin} to anywhere, under a budget you pick.` });
}

// ---------- trends ----------

export async function trendsPage(env, url, me) {
  const fromQ = (url.searchParams.get("from") || "").toUpperCase();
  const origin = /^[A-Z]{3}$/.test(fromQ) ? fromQ : DEFAULT_ORIGIN;
  const [{ results: byMonth }, { results: moves }, { results: cheap }] = await Promise.all([
    savedAll(env, `from-months:${origin}`, "day", env.DB.prepare(`SELECT destination, substr(depart_date, 1, 7) AS m, MIN(price) AS low FROM price_rows_origin
      WHERE origin = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-30 days') GROUP BY destination, m`).bind(origin)),
    savedAll(env, `trends-moves:${origin}`, "day", env.DB.prepare(`SELECT destination,
        MIN(CASE WHEN checked_at >= datetime('now', '-3 days') THEN price END) AS now_low,
        MIN(CASE WHEN checked_at < datetime('now', '-3 days') AND checked_at >= datetime('now', '-14 days') THEN price END) AS was_low
      FROM price_rows_origin WHERE origin = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-14 days') GROUP BY destination`).bind(origin)),
    savedAll(env, `trends-cheap:${origin}`, "prices", env.DB.prepare(`SELECT destination, MIN(price) AS low, typical FROM price_rows_latest WHERE origin = ? AND cabin = 'ECONOMY'
      AND checked_at >= datetime('now', '-2 days') GROUP BY destination ORDER BY (typical - MIN(price)) * 1.0 / typical DESC LIMIT 6`).bind(origin)),
  ]);
  const regionMonths = {};
  for (const r of byMonth) {
    const g = regionOf(r.destination);
    ((regionMonths[g] ||= {})[r.m] ||= []).push(r.low);
  }
  const regionLines = Object.entries(regionMonths).filter(([, ms]) => Object.keys(ms).length >= 3).map(([g, ms]) => {
    const avg = Object.entries(ms).map(([m, l]) => [m, Math.round(l.reduce((a, b) => a + b, 0) / l.length)]).sort((a, b) => a[1] - b[1]);
    const name = (REGIONS.find(([k]) => k === g) || [g, g])[1];
    const [lo, hi] = [avg[0], avg[avg.length - 1]];
    return `<li><b>${esc(name)}:</b> leaving in ${monthOf(lo[0])} is cheapest right now (about ${money(lo[1])}). ${monthOf(hi[0])} is the priciest (about ${money(hi[1])}), ${money(hi[1] - lo[1])} more.</li>`;
  });
  const moved = moves.filter((r) => r.now_low && r.was_low).map((r) => ({ ...r, ch: (r.now_low - r.was_low) / r.was_low }));
  const drops = moved.filter((r) => r.ch <= -0.08).sort((a, b) => a.ch - b.ch).slice(0, 5);
  const rises = moved.filter((r) => r.ch >= 0.08).sort((a, b) => b.ch - a.ch).slice(0, 5);
  const today = new Date().toISOString().slice(0, 7);
  const body = `
    <p class="eyebrow">${monthOf(today)} &middot; from ${esc(CITY[origin] || origin)}</p>
    <h1>Flight price trends</h1>
    <p class="lede">Written fresh from Seatdip's own checks over the last 30 days, not from a press release. It changes as prices do.</p>
    <form method="get" class="filters"><select name="from" onchange="this.form.submit()">${SIGNUP_ORIGINS.map((c) => `<option value="${c}"${c === origin ? " selected" : ""}>From ${esc(CITY[c] || c)}</option>`).join("")}</select></form>
    ${regionLines.length ? `<h2>Cheapest month to go, by region</h2><ul class="list">${regionLines.join("")}</ul>` : ""}
    ${drops.length ? `<h2>Getting cheaper</h2><ul class="list">${drops.map((r) => `<li><a href="/r/${origin}-${r.destination}">${esc(CITY[r.destination] || r.destination)}</a>: lowest fare down ${Math.round(-100 * r.ch)}% in the last few days, from ${money(r.was_low)} to ${money(r.now_low)}.</li>`).join("")}</ul>` : ""}
    ${rises.length ? `<h2>Getting pricier</h2><ul class="list">${rises.map((r) => `<li><a href="/r/${origin}-${r.destination}">${esc(CITY[r.destination] || r.destination)}</a>: up ${Math.round(100 * r.ch)}%, from ${money(r.was_low)} to ${money(r.now_low)}.</li>`).join("")}</ul>` : ""}
    ${cheap.filter((r) => r.typical).length ? `<h2>Furthest under normal right now</h2><ul class="list">${cheap.filter((r) => r.typical).map((r) => `<li><a href="/r/${origin}-${r.destination}">${esc(CITY[r.destination] || r.destination)}</a> ${money(r.low)}, usually ${money(r.typical)} (${Math.round(100 * (r.typical - r.low) / r.typical)}% under)</li>`).join("")}</ul>` : ""}
    ${!regionLines.length && !drops.length ? `<div class="card empty muted">Not enough checks from ${esc(CITY[origin] || origin)} yet to spot trends.</div>` : ""}
    <p class="muted small" style="margin-top:20px">"Lowest fare" means the cheapest round trip Seatdip found on the dates it checked. Real fares on other dates can be lower or higher.</p>`;
  return page(`Flight price trends from ${CITY[origin] || origin}: Seatdip`, body, { me, active: "deals",
    description: `Which months are cheapest to fly from ${CITY[origin] || origin}, and which routes are getting cheaper, from real price checks.` });
}

// ---------- guides ----------

export function guidesIndex(me) {
  const body = `<h1>Guides</h1>
    <div class="stack">
      <a class="card" style="margin:0;text-decoration:none;color:var(--ink)" href="/guides/students"><b>Student travel on a budget</b><div class="muted small">Student fares, discount cards, rail passes and when to book</div></a>
      <a class="card" style="margin:0;text-decoration:none;color:var(--ink)" href="/trends"><b>This month's price trends</b><div class="muted small">Cheapest months and routes on the move, from Seatdip's own checks</div></a>
      <a class="card" style="margin:0;text-decoration:none;color:var(--ink)" href="/breaks"><b>Flights that fit your school breaks</b><div class="muted small">UGA, Georgia Southern, Kennesaw State, Samford, Virginia Tech</div></a>
      <a class="card" style="margin:0;text-decoration:none;color:var(--ink)" href="/how"><b>How Seatdip finds sales</b><div class="muted small">What counts as a sale and why most days are quiet</div></a>
    </div>`;
  return page("Guides: Seatdip", body, { me, active: "guides" });
}

export function studentGuide(me) {
  const body = `
    <a class="small" href="/guides">&lsaquo; Guides</a>
    <h1 style="margin-top:8px">Student travel on a budget</h1>
    <p class="lede">The discounts worth knowing about, and a few habits that save more than any of them.</p>
    <h2>Book like a student</h2>
    <ul class="list">
      <li><b>Plan around your breaks, not the calendar.</b> Everyone flies the first Saturday of spring break. Leaving the Friday after your last class, or flying back a day early, is often much cheaper. The <a href="/calendar">calendar</a> shows the cheapest day to leave.</li>
      <li><b>Look at nearby airports.</b> From Athens or Atlanta, Charlotte, Nashville and Birmingham are a few hours' drive and sometimes hundreds less. Turn on nearby airports in your settings.</li>
      <li><b>Count bags before you compare.</b> A cheap budget-airline fare plus a carry-on and a checked bag can cost more than a regular one. Seatdip shows a with-a-bag estimate on each route.</li>
      <li><b>Book sales fast.</b> Big sales often last hours, not days. Under U.S. rules, airlines generally let you cancel for free within 24 hours (or hold the fare) when you book at least a week before the flight, so you can grab it and confirm plans with friends after. Check the airline's rule first.</li>
      <li><b>Keep watching after you book.</b> Add your trip under Booked trips. If the fare drops, many airlines let you rebook and keep the difference as a credit.</li>
    </ul>
    <h2>Discounts and cards</h2>
    <ul class="list">
      <li><b>StudentUniverse</b> (studentuniverse.com) sells student and youth fares, sometimes below what airlines show the public. Worth a quick comparison on long trips.</li>
      <li><b>ISIC</b>, the International Student Identity Card, proves you're a student abroad and unlocks discounts on museums, transport and some travel. Check what's covered in the country you're visiting before you pay for one.</li>
      <li><b>Rail passes in Europe.</b> Eurail (for non-Europeans) has youth pricing for travelers under 28. For two or three train rides, single tickets booked early are often cheaper than a pass, so add it up first.</li>
      <li><b>Amtrak and buses at home.</b> Amtrak has had student discounts on many routes, and buses are often the cheapest way between nearby cities. Prices and rules change, so check before you plan around them.</li>
      <li><b>Your school.</b> Study-abroad offices and student travel clubs sometimes have group fares or travel grants. Ask before you book.</li>
    </ul>
    <h2>When to book</h2>
    <p>As a rough rule, trips within North America are often cheapest about 3 weeks to 3 months out, and international trips about 2 to 8 months out. Close to departure, prices usually go up. Each route page on Seatdip gives a book-or-wait call using its own price history.</p>
    <p class="muted small">These are general tips, not guarantees. Discount programs change their rules, so check the official site before you count on one.</p>`;
  return page("Student travel on a budget: Seatdip", body, { me, active: "guides",
    description: "Student flight discounts, ISIC, rail passes, nearby airports and when to book, in plain English." });
}

export { SHARE_SCRIPT, shareButton, flightsUrl };
