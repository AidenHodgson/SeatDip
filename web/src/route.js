// Route page: 60-day price chart, book-or-wait, and every date checked.
import { fareFor, flightsUrl } from "./board.js";
import { AIRLINES, AIRLINE_CODES, CITY, airlineName } from "./data.js";
import { routeCalendar, routeCalendarRows } from "./calendar.js";
import { saved, utcDay } from "./cache.js";
import { basicEconomyNote, bookOrWait, trueCost } from "./cost.js";
import { SHARE_SCRIPT, shareButton } from "./share.js";
import { nightlyStay } from "./stays.js";
import { ago, esc, money, niceDate, page } from "./ui.js";
import { latestPerFare, unpackChecks } from "./checks.js";

const nightsOf = (r) => Math.round((Date.parse(r.return_date) - Date.parse(r.depart_date)) / 86400000);

export async function routePage(env, url, origin, dest, me = null, ctx = null) {
  const cabin = "ECONOMY";
  const airline = AIRLINE_CODES.has(url.searchParams.get("airline")) ? url.searchParams.get("airline") : "";
  const lastCheck = await env.DB.prepare(
    `SELECT checked_at, fares FROM checks INDEXED BY idx_checks_route
     WHERE origin = ? AND destination = ? AND cabin = ? ORDER BY checked_at DESC LIMIT 1`
  ).bind(origin, dest, cabin).first();
  const lastFare = lastCheck ? unpackChecks([lastCheck])[0] : null;
  const last = lastFare ? { t: lastCheck.checked_at, nights: nightsOf(lastFare) } : null;
  if (!last?.t) {
    return page("Route not found", `<h1>No fares yet</h1><p class="lede">Seatdip isn't checking ${esc(origin)} to ${esc(dest)} yet. <a href="/fares">See all routes</a>.</p>`, { status: 404, me });
  }
  // Everything else this page reads from the database is saved once per new check of this route (and
  // once a day for the date-based parts), so repeat views cost 1 or 2 rows read instead of about 2,400.
  const data = await saved(env, `route:${origin}-${dest}:${cabin}`, `${utcDay()}|${last.t}`, async () => {
    // Newest saved fare for each departure date over the last day of checks (one row read per check; see checks.js).
    const { results: recentChecks } = await env.DB.prepare(
      `SELECT id, origin, destination, cabin, checked_at, fares FROM checks INDEXED BY idx_checks_route
       WHERE origin = ? AND destination = ? AND cabin = ? AND checked_at >= datetime(?, '-24 hours') ORDER BY id`
    ).bind(origin, dest, cabin, last.t).all();
    const trendRow = await env.DB.prepare(
      "SELECT * FROM route_trends WHERE origin = ? AND destination = ? AND cabin = ?"
    ).bind(origin, dest, cabin).first();
    const { results: daily } = await env.DB.prepare(
      `SELECT date(checked_at) AS day, MIN(low) AS low FROM checks INDEXED BY idx_checks_route
       WHERE origin = ? AND destination = ? AND cabin = ? AND checked_at >= datetime('now', '-60 days')
       GROUP BY day ORDER BY day`
    ).bind(origin, dest, cabin).all();
    const calRows = await routeCalendarRows(env, origin, dest, cabin);
    return { recentChecks, trendRow, daily, calRows };
  });
  const { recentChecks, trendRow, daily } = data;
  const rows = latestPerFare(unpackChecks(recentChecks).filter((r) => nightsOf(r) === last.nights))
    .sort((a, b) => a.depart_date.localeCompare(b.depart_date));
  const fares = rows.map((r) => fareFor(r, airline ? [airline] : [])).filter(Boolean);
  const best = [...fares].sort((a, b) => (b.pct ?? -999) - (a.pct ?? -999) || a.price - b.price)[0];
  const cheapest = [...fares].sort((a, b) => a.price - b.price)[0];
  const avg = fares.length ? Math.round(fares.reduce((t, f) => t + f.price, 0) / fares.length) : null;
  const series = trendRow ? JSON.parse(trendRow.series || "[]") : [];
  const v = verdict(series, trendRow && cheapest ? fares.find((f) => f.depart === trendRow.depart_date)?.price ?? cheapest.price : cheapest?.price);
  const from = CITY[origin] || origin, to = CITY[dest] || dest;
  const summary = cheapest ? summaryLine({ from, to, f: cheapest, checkedAt: last.t, airline }) : "";
  const call = best ? bookOrWait({ depart: best.depart, destination: dest, origin, sale: best.sale, trend: v }) : null;
  const cost = best ? trueCost(best) : null;
  const beNote = best ? basicEconomyNote(best) : "";
  const cal = routeCalendar(origin, dest, data.calRows);
  const stay = best ? await nightlyStay(env, ctx, dest, best.depart, best.ret) : null;
  const nights = best ? Math.round((new Date(best.ret) - new Date(best.depart)) / 86400000) : 0;

  const airlineSelect = `<form method="get" class="filters" style="margin:0">
    <select name="airline" onchange="this.form.submit()" aria-label="Airline">
      <option value="">Any airline</option>
      ${AIRLINES.map(([c, n]) => `<option value="${c}"${c === airline ? " selected" : ""}>${n}</option>`).join("")}
    </select><noscript><button class="small">Go</button></noscript></form>`;

  const body = `
    <a class="small" href="/fares">&lsaquo; All routes</a>
    <h1 style="margin-top:8px">${esc(from)} to ${esc(to)}</h1>
    <div class="stat"><span>Round trip, economy</span><span>Checked ${ago(last.t)}</span><span>${fares.length} departure dates</span></div>
    ${summary ? `<p class="lede summary">${esc(summary)}</p>` : ""}
    ${airlineSelect}
    ${best ? `
    <div class="card hero-fare">
      <div class="row between nowrap">
        <div><div class="muted small">Best deal right now</div>
          <div class="bigprice${best.sale ? " sale" : ""}">${money(best.price)}</div>
          ${best.typical ? `<div class="muted small">Typical ${money(best.typical)}${best.rangeLow ? `, usually ${money(best.rangeLow)} to ${money(best.rangeHigh)}` : ""}</div>` : ""}</div>
        <div style="text-align:right">${best.sale ? `<span class="badge sale">Sale &middot; ${best.pct}% off</span>` : best.pct > 0 ? `<span class="badge${best.good ? " good" : ""}">${best.pct}% under usual</span>` : `<span class="badge">About usual</span>`}</div>
      </div>
      <div class="meta" style="margin-top:8px">${niceDate(best.depart)} to ${niceDate(best.ret)} &middot; ${who(best)}</div>
      ${avg && fares.length > 1 ? `<div class="avgline big"><span>Average of all ${fares.length} dates checked</span><b>${money(avg)}</b>${avg > best.price ? `<span class="save">${money(avg - best.price)} less</span>` : ""}</div>` : ""}
      ${cost?.total ? `<div class="avgline"><span>With a checked bag${cost.lines.length > 1 ? " and carry-on" : ""}</span><b>about ${money(cost.total)}</b><span class="muted small" style="margin-left:auto">${esc(cost.lines.join(", "))}</span></div>` : ""}
      ${stay ? `<div class="avgline"><span>Whole trip with ${nights} nights' stay</span><b>about ${money(best.price + stay.cheapest * nights)}</b><span class="muted small" style="margin-left:auto">stays from ${money(stay.cheapest)}/night</span></div>` : ""}
      <div class="row" style="margin-top:12px"><a class="btn" href="${flightsUrl(origin, dest, best.depart, best.ret)}" target="_blank" rel="noopener">Open on Google Flights</a>
        ${shareButton({ title: `${from} to ${to}`, price: money(best.price), was: best.typical && best.typical > best.price ? `Usually ${money(best.typical)}` : "",
          lines: [`${niceDate(best.depart)} to ${niceDate(best.ret)}`, who(best)], path: `/r/${origin}-${dest}` })}</div>
      ${cost && !cost.total ? `<p class="muted small" style="margin:10px 0 0">${esc(cost.note)}</p>` : cost?.total ? `<p class="muted small" style="margin:10px 0 0">${esc(cost.note)}${beNote ? ` ${esc(beNote)}` : ""}</p>` : ""}
    </div>` : `<div class="card empty muted">No ${esc(airlineName(airline))} fares on this route in the latest check.</div>`}

    ${call ? `<div class="verdict ${call.tone}"><b>${call.call}.</b> ${esc(call.why)}</div>` : ""}
    ${v ? `<div class="verdict ${v.tone}"><b>${v.label}.</b> ${esc(v.detail)}</div>` : ""}

    ${series.length >= 10 ? `
    <h2>Price over the last 60 days</h2>
    <div class="card">${chart(series, best)}
      <p class="muted small" style="margin:8px 0 0">Google's price history for ${niceDate(trendRow.depart_date)} to ${niceDate(trendRow.return_date)}, the cheapest dates right now.
      The shaded band is the usual range for this trip.</p></div>` : daily.length >= 3 ? `
    <h2>Lowest fare Seatdip has seen, by day</h2>
    <div class="card">${chart(daily.map((d) => [d.day, d.low]), best)}</div>` : ""}

    ${cal}
    <h2>Every date checked</h2>
    <p class="muted small" style="margin-top:-4px">Compared to the average of all ${fares.length} dates${avg ? ` (${money(avg)})` : ""}. Tap a date to open it on Google Flights.</p>
    <div class="card dates">
      ${fares.map((f) => `<a class="daterow" href="${flightsUrl(origin, dest, f.depart, f.ret)}" target="_blank" rel="noopener">
        <div><b>${niceDate(f.depart)}</b> <span class="muted">to ${niceDate(f.ret)}</span><div class="muted small">${who(f)}</div></div>
        <div style="text-align:right"><b class="${f.sale ? "salecolor" : ""}">${money(f.price)}</b>
          <div class="small ${f.sale ? "salecolor" : "muted"}">${avg ? (f.price < avg ? `${money(avg - f.price)} under avg` : f.price > avg ? `${money(f.price - avg)} over avg` : "average") : ""}</div></div>
      </a>`).join("")}
    </div>
    ${me ? "" : `<div class="card" style="margin-top:22px;text-align:center">
      <b>Want an email when this route goes on sale?</b>
      <p class="muted small" style="margin:6px 0 12px">Free, and only for big sales. No account needed to browse.</p>
      <a class="btn" href="/start">Get free alerts</a>
    </div>`}
    <p class="muted small" style="margin-top:18px"><a href="/from/${origin}">More from ${esc(from)}</a> &middot; <a href="/to/${dest}">More to ${esc(to)}</a> &middot; <a href="/calendar?from=${origin}">Calendar</a></p>
    ${SHARE_SCRIPT}`;
  const title = cheapest ? `Cheap Flights ${from} to ${to} from ${money(cheapest.price)} | Seatdip` : `${from} to ${to} Flights | Seatdip`;
  return page(title, body, { me, active: "fares",
    description: summary || `Round-trip fares from ${from} to ${to}: today's best deal, 60-day price history and every date.`,
    head: airline ? "" : routeJsonLd({ origin, dest, from, to, fares, cheapest, checkedAt: last.t, summary }) });
}

function who(f) {
  const a = f.carrier.length ? f.carrier.slice(0, 2).map(airlineName).join(" + ") : "Round trip";
  const s = f.stops === 0 ? ", nonstop" : f.stops ? `, ${f.stops} stop${f.stops > 1 ? "s" : ""}` : "";
  return `${a}${s}`;
}

// Same rules as flightwatch/trend.py
function verdict(series, current) {
  const prices = series.map((p) => p[1]);
  if (prices.length < 10 || !current) return null;
  const lo = Math.min(...prices);
  const srt = [...prices].sort((a, b) => a - b);
  const med = srt[Math.floor(srt.length / 2)], p25 = srt[Math.floor(srt.length / 4)];
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const recent = avg(prices.slice(-7));
  const priorPts = prices.slice(-30, -7).length ? prices.slice(-30, -7) : prices.slice(0, -7);
  const prior = priorPts.length ? avg(priorPts) : recent;
  const m = (n) => money(Math.round(n));
  if (current <= lo * 1.03) return { tone: "good", label: "Lowest in 60 days", detail: `${m(current)} is at or near the lowest price for this trip in the last 60 days. Good time to book.` };
  if (current <= p25) return { tone: "good", label: "Good time to book", detail: `${m(current)} is cheaper than most of the last 60 days (usually around ${m(med)}).` };
  if (recent > prior * 1.07) return { tone: "rising", label: "Prices rising", detail: `About ${m(prior)} before, ${m(recent)} this week. Waiting may cost more.` };
  if (recent < prior * 0.93) return { tone: "wait", label: "Dropping lately", detail: `About ${m(prior)} before, ${m(recent)} this week. Could be worth waiting.` };
  return { tone: "neutral", label: "Steady", detail: `About normal for this trip (usually around ${m(med)}). No rush either way.` };
}

function chart(series, best) {
  const W = 640, H = 220, L = 44, R = 12, T = 12, B = 26;
  const ps = series.map((p) => p[1]);
  let lo = Math.min(...ps), hi = Math.max(...ps);
  if (best?.rangeLow) { lo = Math.min(lo, best.rangeLow); hi = Math.max(hi, best.rangeHigh); }
  const pad = Math.max(20, (hi - lo) * 0.1);
  lo = Math.max(0, lo - pad); hi = hi + pad;
  const x = (i) => L + (i * (W - L - R)) / Math.max(1, series.length - 1);
  const y = (v) => T + ((hi - v) * (H - T - B)) / (hi - lo || 1);
  const path = series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p[1]).toFixed(1)}`).join("");
  const area = `${path}L${x(series.length - 1).toFixed(1)},${H - B}L${L},${H - B}Z`;
  const band = best?.rangeLow ? `<rect x="${L}" y="${y(best.rangeHigh).toFixed(1)}" width="${W - L - R}" height="${(y(best.rangeLow) - y(best.rangeHigh)).toFixed(1)}" class="band"/>` : "";
  const typ = best?.typical ? `<line x1="${L}" x2="${W - R}" y1="${y(best.typical).toFixed(1)}" y2="${y(best.typical).toFixed(1)}" class="typ"/><text x="${W - R}" y="${(y(best.typical) - 5).toFixed(1)}" text-anchor="end" class="lbl">typical ${money(best.typical)}</text>` : "";
  const ticks = [hi - pad, (hi + lo) / 2, lo + pad].map((v) => `<text x="${L - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="lbl">${money(Math.round(v / 10) * 10)}</text><line x1="${L}" x2="${W - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="grid"/>`).join("");
  const lastI = series.length - 1;
  const fmt = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Price history chart">
    ${ticks}${band}${typ}
    <path d="${area}" class="area"/><path d="${path}" class="line"/>
    <circle cx="${x(lastI).toFixed(1)}" cy="${y(series[lastI][1]).toFixed(1)}" r="4.5" class="dot"/>
    <text x="${L}" y="${H - 6}" class="lbl">${fmt(series[0][0])}</text>
    <text x="${W - R}" y="${H - 6}" text-anchor="end" class="lbl">${fmt(series[lastI][0])} &middot; ${money(series[lastI][1])}</text>
  </svg>`;
}

// ---------- for search engines and AI assistants ----------

const longDate = (t) => new Date(isoTime(t)).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const isoTime = (t) => (t.length === 10 ? `${t}T12:00:00` : t.includes("T") ? t : t.replace(" ", "T")) + (/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? "" : "Z");

// One plain, dated sentence that answers "how much is X to Y right now?" so an assistant can quote it
// and credit the page. Also used as the meta description.
export function summaryLine({ from, to, f, checkedAt, airline }) {
  const on = airline ? ` on ${airlineName(airline)}` : "";
  const how = f.carrier.length ? ` (${who(f)})` : "";
  let s = `As of ${longDate(checkedAt)}, the cheapest ${from} to ${to} round trip${on} Seatdip found is ${money(f.price)}, ` +
    `leaving ${longDate(f.depart)} and returning ${longDate(f.ret)}${how}.`;
  if (f.typical) {
    s += f.pct > 0
      ? ` Google's typical price for that trip is ${money(f.typical)}, so it's ${f.pct}% under usual${f.sale ? " and a real sale" : ""}.`
      : ` Google's typical price for that trip is ${money(f.typical)}, so it's about the usual price.`;
  }
  return s;
}

function routeJsonLd({ origin, dest, from, to, fares, cheapest, checkedAt, summary }) {
  if (!cheapest) return "";
  const url = `https://seatdip.com/r/${origin}-${dest}`;
  const prices = fares.map((f) => f.price);
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage", "@id": url, url, name: `${from} to ${to} round-trip fares`, description: summary,
        dateModified: isoTime(checkedAt), inLanguage: "en-US",
        isPartOf: { "@type": "WebSite", name: "Seatdip", url: "https://seatdip.com" },
        publisher: { "@type": "Organization", name: "Seatdip", url: "https://seatdip.com", logo: "https://seatdip.com/icon-512.png" },
        mainEntity: { "@id": `${url}#trip` },
        breadcrumb: { "@id": `${url}#crumbs` },
      },
      {
        "@type": "Trip", "@id": `${url}#trip`, name: `${from} to ${to} round trip`,
        itinerary: [
          { "@type": "Airport", iataCode: origin, name: from },
          { "@type": "Airport", iataCode: dest, name: to },
        ],
        offers: {
          "@type": "AggregateOffer", priceCurrency: "USD", lowPrice: Math.min(...prices), highPrice: Math.max(...prices), offerCount: fares.length,
          offers: [{
            "@type": "Offer", price: cheapest.price, priceCurrency: "USD", validFrom: isoTime(checkedAt),
            description: `Economy round trip, ${cheapest.depart} to ${cheapest.ret}${cheapest.carrier.length ? `, ${cheapest.carrier.map(airlineName).join(" + ")}` : ""}`,
            url: flightsUrl(origin, dest, cheapest.depart, cheapest.ret),
          }],
        },
      },
      {
        "@type": "BreadcrumbList", "@id": `${url}#crumbs`,
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Seatdip", item: "https://seatdip.com/" },
          { "@type": "ListItem", position: 2, name: "All fares", item: "https://seatdip.com/deals" },
          { "@type": "ListItem", position: 3, name: `${from} to ${to}`, item: url },
        ],
      },
    ],
  };
  return `<link rel="canonical" href="${url}"><script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;
}
