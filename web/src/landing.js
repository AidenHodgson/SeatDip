// Public pages: landing, deals, how it works. Browsing never needs an account.
import { bestPerRoute, fareCard, latestRows, sortFares, splitByAirline } from "./board.js";
import { nonstopRows } from "./checks.js";
import { AIRLINES, AIRLINE_CODES, CITY, DEFAULT_ROUTES, PACKS, REGIONS, SIGNUP_ORIGINS, airlineName, homeNames } from "./data.js";
import { ago, esc, money, page } from "./ui.js";

async function liveData(env) {
  const { rows, checkedAt } = await latestRows(env);
  const fares = sortFares(bestPerRoute(rows), "deal");
  return { fares, checkedAt, sales: fares.filter((f) => f.sale) };
}

function regionTiles(fares) {
  const names = Object.fromEntries(REGIONS);
  const by = {};
  for (const f of fares) (by[f.region] ||= []).push(f);
  return Object.entries(by).sort((a, b) => b[1].length - a[1].length).map(([r, list]) => {
    const low = Math.min(...list.map((f) => f.price));
    const sale = list.filter((f) => f.sale).length;
    return `<a class="region" href="/fares?region=${r}&sort=price"><b>${names[r] || r}</b>
      <span class="muted small">Round trips from</span><span class="from">${money(low)}</span>
      <span class="small ${sale ? "salecolor" : "muted"}">${sale ? `${sale} on sale` : `${list.length} routes`}</span></a>`;
  }).join("");
}

function signupBlock(open, msg) {
  return `<section id="signup" class="card signup">
      ${msg ? `<div class="note">${esc(msg)}</div>` : ""}
      <div class="row between"><h2 style="margin:0">Get free sale alerts</h2><a class="small" href="/signin">Already signed up? Sign in</a></div>
      ${open ? `
      <p class="muted" style="margin-top:0">Optional. Everything on this site is free to browse. An account just means Seatdip emails you when a trip you'd take goes on sale. Five quick questions, no password.</p>
      <div class="row"><a class="btn big" href="/start">Get started, it takes a minute</a><a class="btn ghost big" href="/finder">Or try the trip finder</a></div>` : `<p class="muted">Sign-ups are closed for the moment. Everything else is still free to browse.</p>`}

    </section>`;
}

export async function landingPage(env, url, me) {
  const { fares, checkedAt, sales } = await liveData(env);
  // Fares checked this week, from the id range instead of counting rows (a COUNT read the whole
  // week of prices on every visit). Ids only go up, so newest id minus the first id this week is close.
  const week = await env.DB.prepare(
    // Checks this week (ids rise with time) times the fares in a typical recent check: a few dozen
    // rows read instead of counting every fare.
    `SELECT CAST(((SELECT MAX(id) FROM checks) - (SELECT id FROM checks INDEXED BY idx_checks_checked WHERE checked_at >= datetime('now', '-7 days')
              ORDER BY checked_at LIMIT 1) + 1) * (SELECT AVG(json_array_length(fares)) FROM (SELECT fares FROM checks ORDER BY id DESC LIMIT 40)) AS INTEGER) AS fares,
            (SELECT value FROM settings WHERE key = 'signups_open') AS open`
  ).first();
  const feature = sales[0] || fares[0];
  const preview = (sales.length >= 3 ? sales : fares).slice(1, 7);
  const origins = [...new Set(fares.map((f) => f.origin))];
  const from = origins.length === 1 ? (CITY[origins[0]] || origins[0]) : `${origins.length} U.S. cities`;

  const body = `
    ${me ? `<div class="note row between"><span>Welcome back, ${esc(me.name)}.</span><a href="/u/${me.token}">Go to your page &rsaquo;</a></div>` : ""}
    <section class="hero hero-grid">
      <div>
        <div class="eyebrow">Free flight sale alerts &middot; ${SIGNUP_ORIGINS.length === 1 ? `From ${esc(homeNames())}` : `${SIGNUP_ORIGINS.length} home airports`}</div>
        <h1 class="display">Catch the big flight sales without hunting for them.</h1>
        <p class="lede big">Seatdip checks Google Flights every few hours across ${fares.length} routes and months of dates, and compares every fare to its normal price. Browse it all free, no account needed. Sign up only if you want an email when a sale hits.</p>
        <div class="row"><a class="btn big" href="/deals">See today's deals</a><a class="btn big ghost" href="#signup">Get free alerts</a></div>
        ${me ? "" : `<p class="muted small" style="margin:10px 0 0">Already have alerts? <a href="/signin">Sign in</a></p>`}
        <div class="stats">
          <div><b>${sales.length}</b><span>on sale right now</span></div>
          <div><b>${fares.length}</b><span>routes watched</span></div>
          <div><b>${(week?.fares || 0).toLocaleString("en-US")}</b><span>fares checked this week</span></div>
        </div>
      </div>
      ${feature ? `<div><div class="muted small" style="margin-bottom:6px">${feature.sale ? "Biggest sale right now" : "Best deal right now"} from ${esc(from)} &middot; updated ${ago(checkedAt)}</div>${fareCard(feature)}</div>` : ""}
    </section>

    <h2 style="margin-top:44px">Browse by region</h2>
    <div class="regions">${regionTiles(fares)}</div>

    <div class="row between" style="margin-top:40px"><h2 style="margin:0">${sales.length >= 3 ? "More on sale" : "More good fares"}</h2><a class="small" href="/deals">All deals &rsaquo;</a></div>
    <div class="fares">${preview.map((f) => fareCard(f)).join("")}</div>

    <h2 style="margin-top:44px">How it works</h2>
    <div class="steps">
      <div class="card"><div class="num">1</div><b>Watching ${fares.length} routes</b><p class="muted">Europe, Asia, Canada, beaches and more, across departure dates for the next several months.</p></div>
      <div class="card"><div class="num">2</div><b>Compared to normal</b><p class="muted">Each fare is checked against Google's typical price and 60-day history for that exact trip.</p></div>
      <div class="card"><div class="num">3</div><b>Only real sales</b><p class="muted">Below the usual range and 30%+ off. That's the bar for an email.</p></div>
    </div>
    <p style="margin-top:12px"><a href="/how">More on how it works &rsaquo;</a></p>

    ${me ? "" : signupBlock(week?.open !== "0", url.searchParams.get("m"))}`;
  return page("Seatdip: Free Flight Deal Alerts from Your Airport", body, {
    head: SITE_JSONLD,
    wide: true, me, active: "",
    description: "Free flight sale alerts. Seatdip checks Google Flights every few hours and shows which fares are way below normal. Browse free, no account needed.",
  });
}

// Tells search engines what Seatdip is, so the name, logo and site link up in results.
const SITE_JSONLD = `<script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": "https://seatdip.com/#org", name: "Seatdip", url: "https://seatdip.com/",
      logo: "https://seatdip.com/icon-512.png", sameAs: ["https://github.com/AidenHodgson/Seatdip"],
      description: "Free flight sale alerts. Seatdip checks real round-trip fares and emails you when one is far below Google's typical price." },
    { "@type": "WebSite", "@id": "https://seatdip.com/#site", name: "Seatdip", url: "https://seatdip.com/", publisher: { "@id": "https://seatdip.com/#org" }, inLanguage: "en-US" },
  ],
})}</script>`;

// "Delta", "Delta or United", "Delta, United and 2 more"
export function airlineLabel(codes) {
  const names = codes.map(airlineName);
  return names.length > 2 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(" or ");
}

// Deals: your airline's deals first (from your settings, or picked here), then every other
// airline below. "Best deals only" (best=1) keeps just the real sales.
export async function dealsPage(env, url, me) {
  const { rows, checkedAt } = await latestRows(env);
  const params = url.searchParams;
  const region = REGIONS.some(([r]) => r === params.get("region")) ? params.get("region") : "all";
  const view = params.get("view") === "list" ? "list" : "cards";
  const best = params.get("best") === "1";
  const nonstop = params.get("nonstop") === "1";  // nonstop flights only (Dec 12, 2026)
  // Airlines to put first: ?airline=DL, ?airline=any for none, else the signed-in person's own
  const myAirlines = (me?.airlines || "").split(",").filter((a) => AIRLINE_CODES.has(a));
  const airlineQ = (params.get("airline") || "").toUpperCase();
  const airlines = airlineQ === "ANY" ? [] : AIRLINE_CODES.has(airlineQ) ? [airlineQ] : myAirlines;
  const fares = sortFares(bestPerRoute(nonstop ? nonstopRows(rows) : rows, { airlines }), "deal");
  const origins = [...new Set(fares.map((f) => f.origin))].sort();
  // Signed in: start on your home airport. "from=any" shows every airport.
  const fromQ = (params.get("from") || "").toUpperCase();
  const mine = me && fromQ !== "ANY" && !fromQ ? (await env.DB.prepare("SELECT origin, COUNT(*) AS n FROM watches WHERE user_id = ? GROUP BY origin ORDER BY n DESC LIMIT 1").bind(me.id).first())?.origin : null;
  const from = origins.includes(fromQ) ? fromQ : origins.includes(mine) ? mine : "";

  // Every link on the page keeps the other choices
  const state = { region, from: from || (me ? "any" : ""), view, airline: airlineQ === "ANY" ? "any" : AIRLINE_CODES.has(airlineQ) ? airlineQ : "", best, nonstop };
  const link = (change = {}) => {
    const s = { ...state, ...change };
    return `/deals?${new URLSearchParams({
      ...(s.region !== "all" ? { region: s.region } : {}), ...(s.from ? { from: s.from } : {}), ...(s.view === "list" ? { view: "list" } : {}),
      ...(s.airline ? { airline: s.airline } : {}), ...(s.best ? { best: "1" } : {}), ...(s.nonstop ? { nonstop: "1" } : {}) })}`;
  };

  // A route counts as a deal if its cheapest fare is one, or its fare on your airlines is
  const isDeal = (f) => (best ? f.sale : f.sale || f.good) || (!!f.mine && (best ? f.mine.sale : f.mine.sale || f.mine.good));
  const counts = {};
  for (const f of fares) if (isDeal(f)) counts[f.region] = (counts[f.region] || 0) + 1;
  const pills = REGIONS.filter(([r]) => r === "all" || counts[r])
    .map(([r, n]) => `<a class="pill${r === region ? " on" : ""}" href="${link({ region: r })}">${n}</a>`).join("");
  const here = fares.filter((f) => (region === "all" || f.region === region) && (!from || f.origin === from));
  const s = here.filter((f) => f.sale);

  const short = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  // Cards priced on one airline open that route filtered to it
  const only = (f) => f.carrier.length === 1 && airlines.includes(f.carrier[0]) ? f.carrier[0] : "";
  const routeHref = (f, own) => `/r/${f.origin}-${f.destination}${own && only(f) ? `?airline=${only(f)}` : ""}`;
  const table = (list, own) => `<div class="card dealtable"><div class="dt head"><span>Route</span><span>Leave</span><span>Airline</span><span>Price</span><span>Usual range</span><span style="text-align:right">vs typical</span></div>
    ${list.map((f) => `<a class="dt" href="${routeHref(f, own)}"><span><b>${esc(CITY[f.destination] || f.destination)}</b> <span class="muted">${f.origin} &rarr; ${f.destination}</span></span>
      <span>${short(f.depart)}, ${Math.round((new Date(f.ret) - new Date(f.depart)) / 864e5)} nights</span><span>${esc(f.carrier.slice(0, 2).map(airlineName).join(" + ") || "")}</span>
      <span><b class="${f.sale ? "salecolor" : ""}">${money(f.price)}</b> ${f.typical > f.price ? `<s class="muted small">${money(f.typical)}</s>` : ""}</span>
      <span class="muted">${f.rangeLow ? `${money(f.rangeLow)} to ${money(f.rangeHigh)}` : ""}</span>
      <span style="text-align:right"><span class="badge${f.sale ? " sale" : ""}">${f.pct != null ? `-${f.pct}%` : ""}</span></span></a>`).join("")}</div>`;
  const show = (list, own = false) => view === "list" ? table(list, own) : `<div class="fares">${list.map((f) => fareCard(f, own ? only(f) : "")).join("")}</div>`;
  const section = ({ title, sub, list, empty, own = false, first = false }) => `
    <h2${first ? "" : ` style="margin-top:34px"`}>${title} <span class="muted" style="font-weight:500">${list.length}</span></h2>
    <p class="muted small" style="margin-top:-4px">${sub}</p>
    ${list.length ? show(list, own) : `<div class="card empty muted">${empty}</div>`}`;

  const SALE_RULE = "below the usual range and at least 30% under the typical price";
  let sections;
  if (airlines.length) {
    const label = esc(airlineLabel(airlines));
    const { yours, others } = splitByAirline(here, { best });
    sections = section({ first: true, own: true, title: `On ${label}`, list: yours,
      sub: best ? `Real sales priced on ${label}: ${SALE_RULE}.` : `Priced on ${label}. Sales first, then fares 15% or more under the typical price.`,
      empty: `No ${label} ${best ? "sales" : "deals"} here right now. Sales come and go fast, so check back.` })
      + section({ title: "Other airlines", list: others,
      sub: best ? `Real sales on any airline, for routes without a ${label} sale.` : `The cheapest fare on any airline, for routes without a ${label} deal. Sales first.`,
      empty: best ? "No other sales here right now." : "None right now." });
  } else {
    sections = section({ first: true, title: "On sale", list: s,
      sub: `${SALE_RULE[0].toUpperCase()}${SALE_RULE.slice(1)}.`,
      empty: "Nothing on sale here right now. Sales come and go fast, so check back." })
      + (best ? "" : section({ title: "Getting close", list: here.filter((f) => f.good),
      sub: "15% or more under the typical price, but not a full sale.", empty: "None right now." }));
  }

  const hidden = (name, value) => value ? `<input type="hidden" name="${name}" value="${esc(value)}">` : "";
  const filters = `<form method="get" class="filters">
      ${hidden("region", region !== "all" ? region : "")}${hidden("view", view === "list" ? "list" : "")}${hidden("best", best ? "1" : "")}
      ${origins.length > 1 ? `<select name="from" onchange="this.form.submit()" aria-label="From"><option value="any">From anywhere</option>
      ${origins.map((o) => `<option value="${o}"${o === from ? " selected" : ""}>From ${esc(CITY[o] || o)}</option>`).join("")}</select>` : hidden("from", state.from)}
      <select name="airline" onchange="this.form.submit()" aria-label="Airline to show first">
        ${myAirlines.length ? `<option value="">${esc(airlineLabel(myAirlines))} first (yours)</option>` : ""}
        <option value="any"${!airlines.length ? " selected" : ""}>Any airline</option>
        ${AIRLINES.map(([code, n]) => `<option value="${code}"${code === state.airline ? " selected" : ""}>${esc(n)} first</option>`).join("")}
      </select><noscript><button class="small">Go</button></noscript></form>`;

  const body = `
    <section class="glass panel" style="border-radius:26px;padding:18px 24px;margin-bottom:16px">
      <div class="row between"><div><div class="small muted">Deals &middot; ${from ? `from ${esc(CITY[from] || from)}` : "from every airport"}${airlines.length ? ` &middot; ${esc(airlineLabel(airlines))} first` : ""} &middot; updated ${ago(checkedAt)}</div>
        <h1 style="font-size:24px;margin:4px 0 0">${s.length} routes on sale${s[0] ? `. ${esc(CITY[s[0].destination] || s[0].destination)} has the biggest drop at ${s[0].pct}% under normal.` : " right now."}</h1></div>
        <div class="row" style="gap:6px"><a class="pill${best ? " on" : ""}" href="${link({ best: !best })}" title="Only real sales, nothing that's just close">Best deals only</a><a class="pill${nonstop ? " on" : ""}" href="${link({ nonstop: !nonstop })}" title="Only nonstop flights">Nonstop only</a>
          <span style="width:6px"></span>
          <a class="pill${view === "cards" ? " on" : ""}" href="${link({ view: "cards" })}">Cards</a><a class="pill${view === "list" ? " on" : ""}" href="${link({ view: "list" })}">List</a></div></div>
    </section>
    <div class="pills">${pills}</div>
    ${filters}
    ${sections}
    ${me ? "" : `<div class="card" style="margin-top:28px;text-align:center"><b>Get these in your inbox</b>
      <p class="muted small" style="margin:6px 0 12px">Free. Only big sales on the routes you pick.</p><a class="btn" href="/start">Get free alerts</a></div>`}`;
  return page("Deals: Seatdip", body, { wide: true, me, active: "deals", description: "Flights on sale right now, compared to Google's typical price." });
}

export function signinPage(url, me) {
  const msg = url.searchParams.get("m");
  const body = `
    <div class="signin-wrap">
      ${msg ? `<div class="note">${esc(msg)}</div>` : ""}
      <h1>Sign in</h1>
      ${me ? `<p class="lede">You're signed in on this device as ${esc(me.name)}.</p><a class="btn big" href="/u/${me.token}">Go to your page</a>` : `
      <p class="lede">Seatdip doesn't use passwords. Enter your email and we'll send your sign-in link. After you open it once, this device remembers you.</p>
      <form method="post" action="/link" class="card stack">
        <label>Email <input name="email" type="email" required autocomplete="email" placeholder="you@example.com"></label>
        <input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
        <input type="hidden" name="from" value="signin">
        <button class="big">Email me my sign-in link</button>
      </form>
      <p class="muted small">Tip: every Seatdip email has a "Your page" link that signs you in too.</p>
      <div class="card" style="margin-top:18px"><b>New here?</b> <span class="muted">Alerts are free and take 30 seconds.</span>
        <div style="margin-top:10px"><a class="btn" href="/start">Sign up free</a> <a class="btn ghost" href="/deals">Just browse deals</a></div></div>`}
    </div>`;
  return page("Sign in: Seatdip", body, { me, active: "signin" });
}

export function privacyPage(me) {
  const body = `
    <h1>Privacy</h1>
    <p class="lede">Short version: we keep the least we can, use it only to send you flight sales, and you can delete it anytime.</p>
    <h2>What we collect</h2>
    <ul class="list">
      <li><b>Your first name and email</b>, so we can send your alerts and greet you.</li>
      <li><b>Your settings</b>: home airport, routes, airlines and alert preferences.</li>
      <li><b>A record of sale emails sent to you</b>, so you don't get the same deal twice.</li>
      <li><b>A sign-in cookie</b> on your device after you open your private link, so the site remembers you. It holds your link's code and nothing else.</li>
      <li><b>When you sign up</b>, a one-way scrambled version of your IP address, kept to stop spam sign-ups. We can't turn it back into your address.</li>
    </ul>
    <h2>What we don't do</h2>
    <ul class="list">
      <li>No ads, no tracking pixels, no analytics on you.</li>
      <li>We never sell or share your information.</li>
      <li>No passwords to leak: your private link is your login.</li>
    </ul>
    <h2>Who handles it</h2>
    <p>Your account lives in a Cloudflare database. Emails are sent through Gmail. Price checks run on GitHub. Fare data comes from Google Flights. Each of these companies handles data under its own privacy policy.</p>
    <h2>Seatdip in Claude</h2>
    <p>If you <a href="/claude">connect Seatdip to Claude</a>, you sign in with your email and a code. Claude can then read your Seatdip routes, trips and settings and change them when you ask. We get only the requests Claude sends to look up fares or change your setup, never your conversations. The sign-in is stored with Cloudflare and you can remove it anytime from Claude's settings. Claude itself is run by Anthropic under its own privacy policy.</p>
    <h2>Your choices</h2>
    <ul class="list">
      <li><b>Pause or change alerts</b> anytime from your page.</li>
      <li><b>Delete your account</b> from Settings on your page. That removes your name, email, routes and history right away.</li>
      <li>Lost your link? <a href="/signin">Get it emailed again</a>.</li>
    </ul>
    <p class="muted small">Questions or a deletion request you can't do yourself? Reply to any Seatdip email. Last updated November 30, 2026.</p>`;
  return page("Privacy: Seatdip", body, { me, description: "What Seatdip collects, why, and how to delete it." });
}

export async function aboutPage(env, me) {
  const { fares } = await liveData(env);
  const body = `
    <h1>How Seatdip works</h1>
    <p class="lede">A free, automatic way to catch big flight sales. Built as a side project, open source, no ads.</p>

    <h2>What it watches</h2>
    <p>${fares.length} round-trip routes right now: Europe, Asia, Canada, beaches, U.S. cities and farther away. For each route it checks a departure date about every 10 days across the next 6 months, and rotates between short, medium and long trips so every trip length gets covered.</p>

    <h2>How it decides what's a sale</h2>
    <p>Every Google Flights search comes with Google's own read on that exact trip: a typical price, a usual price range and 60 days of price history. A fare counts as a sale only when it's:</p>
    <ul class="list">
      <li>below the usual price range, and</li>
      <li>at least 30% under the typical price.</li>
    </ul>
    <p>That bar is high on purpose. Most weeks are quiet, so when you get an email it means something.</p>

    <h2>Book now or wait</h2>
    <p>Every route page shows the 60-day price chart for the cheapest dates and a plain call: lowest in 60 days, good time to book, prices rising, dropping lately, or steady. It also shows the average price of every date checked, so you can see how far below normal a sale really is.</p>

    <h2>What you get with a free account</h2>
    <ul class="list">
      <li>An email when one of your routes goes on sale, with when the sale runs and a link for every sale date.</li>
      <li>Pick your routes, airlines (partners count too), nonstop only, trip lengths and how big a drop counts.</li>
      <li>Nearby airports: also watch from airports you'd drive to (like Nashville or Charlotte from Atlanta), and only hear about them when the savings are worth the drive.</li>
      <li>An optional check-in Sunday and Wednesday mornings with the fares that came closest.</li>
      <li>No password. Your private link is your login, and you can have it emailed again anytime.</li>
    </ul>

    <h2>Questions</h2>
    <div class="faq">
      <details><summary>Do I need an account?</summary><p>No. Deals, all fares and every route page are free to browse. An account only adds email alerts.</p></details>
      <details><summary>How is this different from paid deal services?</summary><p>Services like Thrifty Traveler have people hunting deals, including points and mistake fares, for a yearly fee. Seatdip is automatic and free. It watches set routes and uses Google's price data, and it won't catch award (points) deals.</p></details>
      <details><summary>Do I book through Seatdip?</summary><p>No. Links open Google Flights for those exact dates, and you book directly with the airline.</p></details>
      <details><summary>How fresh are the prices?</summary><p>Routes people watch are checked about twice a day, and other popular routes every few days. Sale fares can disappear within hours, so check soon when you see one.</p></details>
      <details><summary>Which home airports work?</summary><p>${SIGNUP_ORIGINS.length === 1 ? `Just ${esc(homeNames())} for now. You pick where you want to go.` : `${SIGNUP_ORIGINS.length} so far: ${esc(homeNames())}. Pick yours when you sign up, and change it anytime in your settings.`}</p></details>
      <details><summary>How do I stop the emails?</summary><p>Every email links to your page, where you can pause alerts or remove routes.</p></details>
    </div>
    ${me ? "" : `<div class="card" style="margin-top:28px;text-align:center"><b>Ready for sale alerts?</b>
      <p class="muted small" style="margin:6px 0 12px">Free, takes 30 seconds, no password.</p><a class="btn" href="/start">Sign up free</a></div>`}`;
  return page("How it works: Seatdip", body, { me, active: "how", description: "How Seatdip finds big flight sales using Google's typical prices and 60-day history." });
}
