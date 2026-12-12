// Seatdip web: a Cloudflare Worker that reads and writes the D1 database.
//   /                   landing page with live deals and sign-up
//   /fares              public board of the best current fare on every route
//   /r/ATL-DUB          one route: 60-day price chart, book-or-wait, every date
//   /u/<token>          a person's page: best fares on their routes plus settings
//   /u/<token>/fares    every route they watch, best fare first
//   /admin/<ADMIN_KEY>  add people and copy their links
//   /calendar /breaks /weekends    everything with a date, on one calendar (calendar.js)
//   /from/ATL /to/LIS              airport and destination pages (places.js)
//   /archive /anywhere /trends /guides   past sales, budget trips, trends, guides (archive.js)
//   /signin/code /signin/verify    6-digit email code sign-in (auth.js)
//   /chat /api/chat                plain-English helper, off until ANTHROPIC_API_KEY is set (chat.js)
//   /api/v1/...                    JSON for the phone app (api.js)
//   /mcp /authorize /oauth/*       the Seatdip connector for Claude (mcp.js, oauth.js; setup in docs/CONNECTOR.md)

import { asMarkdown, connectorCard, llmsTxt, robotsTxt, sitemapXml, wantsMarkdown } from "./agents.js";
import { bestPerRoute, fareCard, latestRows, sortFares } from "./board.js";
import {
  AIRLINES, AIRLINE_CODES, AIRPORTS, CABINS, CABIN_NAMES, CITY, DEFAULT_ORIGIN, DEFAULT_ROUTES,
  MAX_ROUTES, MAX_USERS, NEARBY, PACKS, REGIONS, SIGNUPS_PER_DAY, SIGNUPS_PER_IP_PER_DAY, SIGNUP_ORIGINS,
  ALERT_MODE_KEYS, OTHER_PCTS, PICK_CODES, PICK_DEFAULT, airlineName, cleanWindows, regionOf,
} from "./data.js";
import {
  accountFares, accountHome, accountRoutes, accountSettings, accountTrips, packInserts, starterInserts, userAction,
} from "./account.js";
import { api } from "./api.js";
import { linkEmail, sendMail, welcomeEmail } from "./mail.js";
import { fillClimate, finderCheck, finderPage } from "./finder.js";
import { NIGHTS, startPage, vibeRoutes } from "./onboarding.js";
import { anywherePage, archivePage, guidesIndex, studentGuide, trendsPage } from "./archive.js";
import { codePage, handleCodeStart, handleCodeVerify, signinPage } from "./auth.js";
import { breakPage, breaksIndex, calendarPage, weekendsPage } from "./calendar.js";
import { chatApi, chatEnabled, chatPage } from "./chat.js";
import { airportPage, destinationPage } from "./places.js";
import { SCHOOLS } from "./schools.js";
import { dispatch, recentRuns } from "./github.js";
import { aboutPage, dealsPage, landingPage, privacyPage } from "./landing.js";
import { routePage } from "./route.js";
import { claudePage } from "./claude.js";
import { providerFor } from "./oauth.js";
import { FAVICON, ago, esc, money, page, redirect, setChatOn } from "./ui.js";

export default {
  // Cloudflare cron (wrangler.toml): start the price check on time, then the watchdog
  async scheduled(event, env, ctx) {
    ctx.waitUntil(fillClimate(env, 10).catch((e) => console.log("climate", String(e))));
    const r = await dispatch(env, "check.yml", { source: "cloudflare" });
    await setSetting(env, "cf_dispatch", r.ok ? "ok" : `error: ${r.error}`);
    try {
      await watchdog(env);
    } catch (e) {
      console.log("watchdog failed", e);
    }
  },

  // The OAuth provider (oauth.js) answers the connector's sign-in endpoints and /mcp itself,
  // and passes everything else to site() unchanged.
  async fetch(request, env, ctx) {
    const u = new URL(request.url);
    if (u.hostname === "www.seatdip.com") { u.hostname = "seatdip.com"; return Response.redirect(u.toString(), 301); }
    // Pages on the old workers.dev address move to seatdip.com. The API, the Claude connector and
    // its sign-in stay put, so older app builds and anyone already connected keep working.
    if (u.hostname.endsWith(".workers.dev") && (request.method === "GET" || request.method === "HEAD") &&
        !/^\/(api|mcp|oauth|authorize|\.well-known)(\/|$)/.test(u.pathname)) {
      u.hostname = "seatdip.com"; u.port = "";
      return Response.redirect(u.toString(), 301);
    }
    // wrangler dev serves as http://seatdip.com; the OAuth library only accepts https off localhost
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    return providerFor(u.protocol === "http:" && !local ? `https://${u.host}` : u.origin, site).fetch(request, env, ctx);
  },
};

// ---------- page cache ----------
// Signed-out visitors (and crawlers like Googlebot) get a saved copy of public pages for 30 minutes, so
// crawling doesn't spend D1's free daily reads. Copies are kept up to 6 hours: if the database is out
// (like the Dec 8 read limit) an older copy is served instead of an error. Signed-in pages are never cached.
const FRESH_SECONDS = 30 * 60;
const KEEP_SECONDS = 6 * 60 * 60;
const NO_CACHE = /^\/(u|admin|api|mcp|authorize|oauth|signin|signout|chat|start|settings|account|\.well-known)(\/|$)/;

function cacheable(request, url) {
  if (request.method !== "GET") return false;
  if (NO_CACHE.test(url.pathname)) return false;
  if (/(?:^|;\s*)fw=/.test(request.headers.get("cookie") || "")) return false;
  return true;
}

async function site(request, env, ctx) {
  const url = new URL(request.url);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (local || !cacheable(request, url) || typeof caches === "undefined") return render(request, env, ctx);
  const keyUrl = new URL(`https://seatdip.com${url.pathname}${url.search}`);
  if (wantsMarkdown(request, url)) keyUrl.searchParams.set("__md", "1");
  const key = new Request(keyUrl.toString());
  const cache = caches.default;
  const saved = await cache.match(key).catch(() => null);
  const age = saved ? (Date.now() - Number(saved.headers.get("x-saved-at") || 0)) / 1000 : Infinity;
  if (saved && age < FRESH_SECONDS) return withAge(saved, "HIT");
  const res = await render(request, env, ctx);
  if (res.status === 503 && saved) return withAge(saved, "STALE");
  if (res.status === 200 && !res.headers.has("set-cookie")) {
    const copy = new Response(res.clone().body, res);
    copy.headers.set("cache-control", `public, s-maxage=${KEEP_SECONDS}`);
    copy.headers.set("x-saved-at", String(Date.now()));
    ctx.waitUntil(cache.put(key, copy).catch(() => {}));
  }
  return withAge(res, "MISS");
}

function withAge(res, state) {
  const r = new Response(res.body, res);
  r.headers.set("x-seatdip-cache", state);
  r.headers.set("cache-control", "private, no-cache"); // browsers re-ask, so signing in shows your own page at once
  r.headers.delete("x-saved-at");
  return r;
}

async function render(request, env, ctx) {
  try {
    const url = new URL(request.url);
    const get = request.method === "GET" || request.method === "HEAD";
    if (get && wantsMarkdown(request, url)) {
      url.searchParams.delete("format");
      return await asMarkdown(await route(request, env, ctx), `https://seatdip.com${url.pathname}${url.search}`);
    }
    const res = await route(request, env, ctx);
    // Point agents at the Markdown copy of each page (see agents.js).
    if (get && (res.headers.get("content-type") || "").includes("text/html") && !url.pathname.startsWith("/u/")) {
      const md = new URL(url); md.searchParams.set("format", "md");
      try { res.headers.append("link", `<${md.pathname}${md.search}>; rel="alternate"; type="text/markdown"`); } catch {}
      if (res.status === 200) return withCanonical(res, `https://seatdip.com${url.pathname}`);
    }
    return res;
  } catch (e) {
    console.error(e);
    // Database trouble (like D1's daily read limit) is temporary: answer 503 with Retry-After, which tells
    // Google to come back later instead of treating pages as broken and dropping them from search.
    if (/D1_|SQLITE|row read limit|exceeded/i.test(String(e?.message || e))) {
      return page("Back soon: Seatdip", `<h1>Seatdip is catching its breath</h1><p class="lede">Fares can't load for a little while. Try again later today.</p>`,
        { status: 503, headers: { "retry-after": "3600" } });
    }
    return page("Something went wrong", `<h1>Something went wrong</h1><p class="lede">Try again in a minute.</p>`, { status: 500 });
  }
}

// One canonical URL per page, without filters like ?airline= or ?region=, so search engines
// don't count the same page several times. Pages that set their own canonical keep it.
function withCanonical(res, href) {
  let has = false;
  return new HTMLRewriter()
    .on('link[rel="canonical"]', { element() { has = true; } })
    .on("head", { element(el) {
      el.onEndTag((end) => {
        end.before(`${has ? "" : `<link rel="canonical" href="${href}">`}<meta property="og:url" content="${href}">`, { html: true });
      });
    } })
    .transform(res);
}

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const parts = url.pathname.split("/").filter(Boolean);
  const method = request.method;

  if (parts[0] === "favicon.svg" || parts[0] === "favicon.ico") {
    return new Response(FAVICON, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
  }
  if (parts[0] === "robots.txt") return robotsTxt();
  if (parts[0] === "llms.txt" && method === "GET") return llmsTxt(env);
  if (parts[0] === "sitemap.xml" && method === "GET") return sitemapXml(env);
  if (parts[0] === ".well-known" && method === "GET" &&
      (parts[1] === "mcp.json" || (parts[1] === "mcp" && parts[2] === "server-card.json"))) return connectorCard();
  setChatOn(chatEnabled(env));
  if (parts[0] === "api" && parts[1] === "v1") return api(request, env, ctx, parts);

  // Who's signed in on this device (set when they open their private link or sign in with a code)
  const me = method === "GET" || (parts[0] === "api" && parts[1] === "chat") ? await currentUser(request, env) : null;
  if (parts[0] === "api" && parts[1] === "chat" && method === "POST") return chatApi(request, env, me);

  if (method === "GET") {
    const one = (parts[1] || "").toUpperCase();
    if (parts[0] === "calendar") return calendarPage(env, url, me);
    if (parts[0] === "weekends") return weekendsPage(env, url, me);
    if (parts[0] === "breaks" && !parts[1]) return breaksIndex(me);
    if (parts[0] === "breaks" && parts[2]) return breakPage(env, url, me, parts[1], parts[2]);
    if (parts[0] === "from" && /^[A-Z]{3}$/.test(one)) return airportPage(env, url, me, one);
    if (parts[0] === "to" && /^[A-Z]{3}$/.test(one)) return destinationPage(env, url, me, one, ctx);
    if (parts[0] === "archive") return archivePage(env, url, me);
    if (parts[0] === "anywhere") return anywherePage(env, url, me);
    if (parts[0] === "trends") return trendsPage(env, url, me);
    if (parts[0] === "guides" && !parts[1]) return guidesIndex(me);
    if (parts[0] === "guides" && parts[1] === "students") return studentGuide(me);
    if (parts[0] === "chat") return chatPage(env, me);
    if (parts[0] === "finder") return finderPage(env, url, me);
    if (parts[0] === "start") {
      const open = await env.DB.prepare("SELECT value FROM settings WHERE key = 'signups_open'").first();
      return startPage(url, open?.value !== "0");
    }
    if (parts[0] === "signin" && parts[1] === "code") return codePage(url);
  }
  if (parts[0] === "signin" && parts[1] === "code" && method === "POST") return handleCodeStart(request, env, ctx, await readForm(request));
  if (parts[0] === "signin" && parts[1] === "verify" && method === "POST") return handleCodeVerify(env, await readForm(request));
  if (parts[0] === "finder" && parts[1] === "check" && method === "POST") return finderCheck(request, env, ctx, await currentUser(request, env), await readForm(request));

  if (parts.length === 0) return landingPage(env, url, me);
  if (parts[0] === "deals" && method === "GET") return dealsPage(env, url, me);
  if (parts[0] === "how" && method === "GET") return aboutPage(env, me);
  if (parts[0] === "signin" && method === "GET") return signinPage(url, me);
  if (parts[0] === "privacy" && method === "GET") return privacyPage(me);
  if (parts[0] === "claude" && method === "GET") return claudePage(url, me);
  if (parts[0] === "fares" && method === "GET") return faresPage(env, url, me);
  if (parts[0] === "r" && parts[1] && method === "GET") {
    const m = parts[1].toUpperCase().match(/^([A-Z]{3})-([A-Z]{3})$/);
    if (m) return routePage(env, url, m[1], m[2], me, ctx);
  }
  if (parts[0] === "logout") {
    return new Response(null, { status: 303, headers: { Location: "/", "Set-Cookie": "fw=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax" } });
  }
  if (parts[0] === "signup" && method === "POST") return signup(request, env, ctx);
  if (parts[0] === "welcome") return page("Check your email: Seatdip", `<div class="signin-wrap"><h1>Check your email</h1>
    <p class="lede">${esc(url.searchParams.get("m") || "Check your email.")}</p>
    <p class="muted">It should be there within a few seconds. Nothing? Check spam, or <a href="/signin">sign in with a code</a>.</p>
    <div class="row" style="margin-top:14px"><a class="btn" href="/finder">Try the trip finder</a><a class="btn ghost" href="/deals">See today's deals</a></div></div>`);
  if (parts[0] === "link" && method === "POST") return lostLink(request, env, ctx);

  if (parts[0] === "u" && parts[1]) {
    const user = await env.DB.prepare("SELECT * FROM users WHERE token = ?").bind(parts[1]).first();
    if (!user) return page("Link not found", `<h1>Link not found</h1><p class="lede">This link doesn't work anymore. <a href="/signin">Sign in with a code</a>.</p>`, { status: 404 });
    const base = `/u/${parts[1]}`;
    if (method === "GET" && parts.length === 2) {
      let msg = url.searchParams.get("m");
      if (!user.confirmed) {  // first visit from the welcome email confirms the account
        await env.DB.prepare("UPDATE users SET confirmed = 1 WHERE id = ?").bind(user.id).run();
        user.confirmed = 1;
        msg = "You're confirmed. Alerts are on. Bookmark this page, it's your login.";
      }
      return remember(await accountHome(env, user, base, msg), user);
    }
    const msg = url.searchParams.get("m");
    if (method === "GET" && parts[2] === "fares") return remember(await accountFares(env, user, base, url, msg), user);
    if (method === "GET" && parts[2] === "routes") return remember(await accountRoutes(env, user, base, msg, url.searchParams.get("tab") === "map" ? "map" : "list"), user);
    if (method === "GET" && parts[2] === "settings") return remember(await accountSettings(env, user, base, msg), user);
    if (method === "GET" && parts[2] === "trips") return remember(await accountTrips(env, user, base, msg), user);
    if (method === "POST" && parts[2] === "delete") {
      const form = await readForm(request);
      if (form.get("confirm") !== "yes") return redirect(`${base}/settings?m=${encodeURIComponent("Tick the box to confirm deleting your account")}`);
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
      return new Response(null, { status: 303, headers: {
        Location: `/?m=${encodeURIComponent("Your account and everything in it is deleted.")}`,
        "Set-Cookie": "fw=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax" } });
    }
    if (method === "POST") {
      const form = await readForm(request);
      const result = await userAction(env, user, parts.slice(2).join("/"), form);
      const back = { routes: "/routes", map: "/routes?tab=map", settings: "/settings", fares: "/fares", trips: "/trips" }[form.get("back")] || "";
      return redirect(`${base}${back}${back.includes("?") ? "&" : "?"}m=${encodeURIComponent(result)}`);
    }
  }

  if (parts[0] === "admin") {
    if (!env.ADMIN_KEY || parts[1] !== env.ADMIN_KEY) return page("Not found", "<h1>Not found</h1>", { status: 404 });
    const base = `/admin/${parts[1]}`;
    if (parts[2] === "climate") return new Response(JSON.stringify(await fillClimate(env, 40)), { headers: { "content-type": "application/json" } });
    if (method === "GET") return adminPage(env, url, base, url.searchParams.get("m"));
    if (method === "POST" && parts[2] === "user") {
      const form = await readForm(request);
      const name = (form.get("name") || "").toString().trim();
      const email = (form.get("email") || "").toString().trim().toLowerCase();
      if (!name || !email.includes("@")) return redirect(`${base}?m=${encodeURIComponent("Need a name and email")}`);
      let userId;
      try {
        const r = await env.DB.prepare("INSERT INTO users (name, email, token, basecamp) VALUES (?, ?, ?, ?)")
          .bind(name, email, randomToken(), form.get("basecamp") ? 1 : 0).run();
        userId = r.meta.last_row_id;
      } catch {
        return redirect(`${base}?m=${encodeURIComponent("That email is already added")}`);
      }
      const origin = code(form.get("origin")) || DEFAULT_ORIGIN;
      if (form.get("starter")) await env.DB.batch(starterInserts(env, userId, origin, []));
      return redirect(`${base}?m=${encodeURIComponent(`Added ${name}${form.get("starter") ? " with the starter routes" : ""}`)}`);
    }
    if (method === "POST" && parts[2] === "signups") {
      const cur = await env.DB.prepare("SELECT value FROM settings WHERE key = 'signups_open'").first();
      const next = cur?.value === "0" ? "1" : "0";
      await env.DB.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('signups_open', ?, datetime('now'))
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(next).run();
      return redirect(`${base}?m=${encodeURIComponent(next === "1" ? "Sign-ups are open" : "Sign-ups are closed")}`);
    }
    if (method === "POST" && parts[2] === "test-emails") {
      const r = await dispatch(env, "preview-emails.yml");
      return redirect(`${base}?m=${encodeURIComponent(r.ok ? "Sending one of every email to you. Give it about a minute." : `Couldn't start it: ${r.error}`)}`);
    }
    if (method === "POST" && parts[2] === "check") {
      const r = await dispatch(env, "check.yml", { source: "manual" });
      return redirect(`${base}?m=${encodeURIComponent(r.ok ? "Price check started. Takes about 10 minutes." : `Couldn't start it: ${r.error}`)}`);
    }
    if (method === "POST" && parts[2] === "link" && parts[3]) {
      await env.DB.prepare("UPDATE users SET token = ? WHERE id = ?").bind(randomToken(), parts[3]).run();
      return redirect(`${base}?m=${encodeURIComponent("New link made. The old one no longer works.")}`);
    }
  }

  return page("Not found", "<h1>Not found</h1>", { status: 404 });
}

// ---------- public board ----------

async function faresPage(env, url, me) {
  const region = url.searchParams.get("region") || "all";
  const airline = AIRLINE_CODES.has(url.searchParams.get("airline")) ? url.searchParams.get("airline") : "";
  const sort = url.searchParams.get("sort") === "price" ? "price" : "deal";
  const fromParam = (url.searchParams.get("from") || "").toUpperCase();
  const { rows, checkedAt } = await latestRows(env);

  let fares = bestPerRoute(rows, { airlines: airline ? [airline] : [], mode: "only" });
  const origins = [...new Set(fares.map((f) => f.origin))].sort();
  const from = origins.includes(fromParam) ? fromParam : "";
  if (from) fares = fares.filter((f) => f.origin === from);
  const counts = Object.fromEntries(REGIONS.map(([r]) => [r, 0]));
  for (const f of fares) { counts.all++; counts[f.region]++; }
  if (region !== "all") fares = fares.filter((f) => f.region === region);
  fares = sortFares(fares, sort);
  const sales = fares.filter((f) => f.sale).length;

  const q = (o) => {
    const p = new URLSearchParams({ region, airline, sort, from, ...o });
    for (const [k, v] of [...p]) if (!v || (k === "region" && v === "all") || (k === "sort" && v === "deal")) p.delete(k);
    const s = p.toString();
    return s ? `/fares?${s}` : "/fares";
  };
  const pills = REGIONS.filter(([r]) => r === "all" || counts[r])
    .map(([r, n]) => `<a class="pill${r === region ? " on" : ""}" href="${q({ region: r })}">${n} <span class="muted">${counts[r]}</span></a>`).join("");

  const body = `
    <h1>All fares</h1>
    <p class="lede">The best round trip on every route Seatdip watches, compared to Google's typical price for the same trip. Tap a fare for its price history and every date.</p>
    <div class="stat"><span>Checked ${ago(checkedAt)}</span><span>${counts.all} routes</span><span>${sales ? `<b style="color:var(--sale)">${sales} on sale</b>` : "No big sales right now"}</span></div>
    <div class="pills">${pills}</div>
    ${filterForm(url, { region, airline, sort, from, origins })}
    ${fares.length ? `<div class="fares">${fares.map((f) => fareCard(f, airline)).join("")}</div>`
      : `<div class="card empty muted">${airline ? `No ${esc(airlineName(airline))} fares on these routes in the latest check.` : "No fares yet. The first check fills this in."}</div>`}
    <p class="muted small" style="margin-top:16px"><b>Sale</b> means below Google's usual range, and at least 30% under the typical price. Those are the fares Seatdip emails about.</p>
    <div class="card" style="margin-top:18px;text-align:center"><b>Get an email when these go on sale</b>
      <p class="muted small" style="margin:6px 0 12px">Free. Only big sales.</p><a class="btn" href="/start">Get free alerts</a></div>`;
  return page("All fares: Seatdip", body, { wide: true, me, active: "fares", description: "The best current round-trip fare on every route Seatdip watches, compared to Google's typical price." });
}

function filterForm(url, { region, airline, sort, from = "", origins = [] }, action = "/fares") {
  return `<form method="get" action="${action}" class="filters">
    ${region && region !== "all" ? `<input type="hidden" name="region" value="${esc(region)}">` : ""}
    ${origins.length > 1 ? `<select name="from" onchange="this.form.submit()" aria-label="From">
      <option value="">From anywhere</option>
      ${origins.map((o) => `<option value="${o}"${o === from ? " selected" : ""}>From ${esc(CITY[o] || o)}</option>`).join("")}</select>` : ""}
    <select name="airline" onchange="this.form.submit()" aria-label="Airline">
      <option value="">Any airline</option>
      ${AIRLINES.map(([c, n]) => `<option value="${c}"${c === airline ? " selected" : ""}>${n}</option>`).join("")}
    </select>
    <select name="sort" onchange="this.form.submit()" aria-label="Sort">
      <option value="deal"${sort === "deal" ? " selected" : ""}>Biggest discount</option>
      <option value="price"${sort === "price" ? " selected" : ""}>Lowest price</option>
    </select>
    <noscript><button class="small">Go</button></noscript>
  </form>`;
}

// ---------- sign-up ----------

async function signup(request, env, ctx) {
  const form = await readForm(request);
  const flow = form.get("flow") === "start";
  const back = (m) => redirect(flow ? `/start?m=${encodeURIComponent(m)}` : `/?m=${encodeURIComponent(m)}#signup`);
  const done = (m) => redirect(`/welcome?m=${encodeURIComponent(m)}`);
  if (form.get("website")) return done("Thanks! Check your email.");  // bot filled the hidden field
  const open = await env.DB.prepare("SELECT value FROM settings WHERE key = 'signups_open'").first();
  if (open?.value === "0") return back("Sign-ups are closed for the moment.");
  const name = (form.get("name") || "").toString().trim().slice(0, 40);
  const email = (form.get("email") || "").toString().trim().toLowerCase().slice(0, 120);
  const origin = SIGNUP_ORIGINS.includes(form.get("origin")) ? form.get("origin") : SIGNUP_ORIGINS[0];
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back("Please enter your first name and a real email.");

  const ip = request.headers.get("cf-connecting-ip") || "";
  const ipHash = await sha(ip + (env.ADMIN_KEY || ""));
  const counts = await env.DB.prepare(
    `SELECT (SELECT COUNT(*) FROM signups WHERE ip = ? AND created_at >= datetime('now', '-1 day')) AS mine,
            (SELECT COUNT(*) FROM signups WHERE created_at >= datetime('now', '-1 day')) AS today,
            (SELECT COUNT(*) FROM users) AS users`
  ).bind(ipHash).first();
  if (counts.mine >= SIGNUPS_PER_IP_PER_DAY || counts.today >= SIGNUPS_PER_DAY) return back("Too many sign-ups right now. Try again tomorrow.");
  await env.DB.prepare("INSERT INTO signups (ip, email) VALUES (?, ?)").bind(ipHash, email).run();

  const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (existing) {
    // Same answer either way, so nobody can use this form to check who's signed up
    await queueEmail(env, ctx, "link", existing.id);
    return done("Check your email for your link.");
  }
  if (counts.users >= MAX_USERS) return back("Seatdip is full for now. Check back soon.");

  const vibes = [...new Set(form.getAll("vibe").map(String))].filter((v) => ["beach", "mountains", "city", "culture", "nightlife", "snow"].includes(v));
  const school = SCHOOLS[form.get("school")] ? String(form.get("school")) : null;
  const airlines = [...new Set(form.getAll("airline").map(String))].filter((a) => AIRLINE_CODES.has(a));
  const nearby = form.get("nearby_on") ? (NEARBY[origin] || []).filter(([, h]) => h <= 4).map(([c]) => c) : [];
  // Dec 12, 2026: picked places, travel windows, strict airlines with an optional bar for others, alert mode
  const picked = [...new Set(form.getAll("dest").map(String))].filter((c) => PICK_CODES.has(c) && c !== origin);
  const windows = cleanWindows(form.getAll("window"));
  const mode = ALERT_MODE_KEYS.has(String(form.get("alert_mode"))) ? String(form.get("alert_mode")) : "all";
  const otherPct = airlines.length && form.get("others_on") && OTHER_PCTS.includes(parseInt(form.get("others_pct"), 10))
    ? parseInt(form.get("others_pct"), 10) : null;
  const token = randomToken();
  const r = await env.DB.prepare(
    `INSERT INTO users (name, email, token, confirmed, source, digest, vibes, school, breaks_only, airlines, airline_mode, nearby,
                        windows, alert_mode, other_airlines_pct)
     VALUES (?, ?, ?, 0, 'signup', ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
  ).bind(name, email, token, form.get("digest") ? 1 : 0, vibes.join(",") || null, school,
    airlines.join(",") || null, airlines.length ? "only" : "prefer", nearby.join(",") || null, windows, mode, otherPct).run();
  const userId = r.meta.last_row_id;
  const watchInsert = ([d, lo, hi]) => env.DB.prepare("INSERT INTO watches (user_id, origin, destination, min_nights, max_nights) VALUES (?, ?, ?, ?, ?)").bind(userId, origin, d, lo, hi);
  const nightsFor = (c) => [c, ...(NIGHTS[regionOf(c)] || NIGHTS.other)];
  const inserts = picked.length
    ? picked.map(nightsFor).map(watchInsert)
    : vibes.length
      ? vibeRoutes(origin, vibes).map(watchInsert)
      : flow
        ? PICK_DEFAULT.filter((c) => c !== origin).map(nightsFor).map(watchInsert)
        : starterInserts(env, userId, origin, []);
  for (const k of form.getAll("pack").map(String)) if (PACKS[k]) inserts.push(...packInserts(env, userId, origin, k, []));
  await env.DB.batch(inserts.slice(0, MAX_ROUTES));
  // Confirm email straight to Gmail; the fuller welcome email through the outbox if that fails
  const m = welcomeEmail(name, `${new URL(request.url).origin}/u/${token}`, inserts.length, CITY[origin] || origin);
  if (!(await sendMail(env, email, m.subject, m.html, m.text))) await queueEmail(env, ctx, "welcome", userId);
  return done(`Thanks, ${name}! Check your email and tap the link to turn on your alerts.`);
}

async function lostLink(request, env, ctx) {
  const form = await readForm(request);
  const back = (m) => redirect(form.get("from") === "signin" ? `/signin?m=${encodeURIComponent(m)}` : `/?m=${encodeURIComponent(m)}#signup`);
  const email = (form.get("email") || "").toString().trim().toLowerCase();
  const msg = "If that email has an account, your sign-in link is on its way. Check your inbox (and spam) in a minute or two.";
  if (form.get("website") || !email) return back(msg);
  const u = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (u) {
    const recent = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM outbox WHERE user_id = ? AND created_at >= datetime('now', '-1 day')"
    ).bind(u.id).first();
    if (recent.n < 3) await queueEmail(env, ctx, "link", u.id);
  }
  return back(msg);
}

async function queueEmail(env, ctx, kind, userId) {
  if (kind === "link") {  // sign-in links go straight to Gmail; the outbox is the backup
    const u = await env.DB.prepare("SELECT name, email, token FROM users WHERE id = ?").bind(userId).first();
    const site = new URL(env.SITE_URL || "https://seatdip.com").origin;
    const m = linkEmail(u.name, `${site}/u/${u.token}`);
    if (u && await sendMail(env, u.email, m.subject, m.html, m.text)) return;
  }
  await env.DB.prepare("INSERT INTO outbox (kind, user_id) VALUES (?, ?)").bind(kind, userId).run();
  // Send now through GitHub Actions; the next price check sends it anyway if this fails
  ctx.waitUntil(dispatch(env, "send-emails.yml").then((r) => r.ok || console.log("dispatch failed", r.error)));
}

async function sha(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------- admin ----------

async function adminPage(env, url, base, msg) {
  const { results: users } = await env.DB.prepare(
    `SELECT u.*, (SELECT COUNT(*) FROM watches w WHERE w.user_id = u.id) AS routes,
            (SELECT COUNT(*) FROM alerts a JOIN watches w ON w.id = a.watch_id WHERE w.user_id = u.id) AS alerts
     FROM users u ORDER BY u.name`
  ).all();
  const last = await env.DB.prepare("SELECT MAX(checked_at) AS t, COUNT(DISTINCT origin || destination || cabin) AS routes FROM checks INDEXED BY idx_checks_checked WHERE checked_at >= datetime('now', '-1 day')").first();
  const st = await env.DB.prepare(
    `SELECT (SELECT value FROM settings WHERE key = 'signups_open') AS open,
            (SELECT value || ' (' || updated_at || ' UTC)' FROM settings WHERE key = 'cf_dispatch') AS cf,
            (SELECT COUNT(*) FROM users WHERE confirmed = 0) AS pending,
            (SELECT COUNT(*) FROM outbox WHERE sent_at IS NULL) AS queued,
            (SELECT error FROM outbox WHERE error IS NOT NULL ORDER BY id DESC LIMIT 1) AS mailerr,
            (SELECT value FROM settings WHERE key = 'watchdog') AS watchdog`
  ).first();
  const rows = users.map((u) => {
    const link = u.token ? `${url.origin}/u/${u.token}` : "";
    return `<div class="card">
      <div class="row between nowrap"><div><b>${esc(u.name)}</b> <span class="muted small">${esc(u.email)}</span>
        <div class="muted small">${u.confirmed ? "" : "Not confirmed &middot; "}${u.source === "signup" ? "Signed up &middot; " : ""}${u.routes} routes &middot; ${u.alerts} sale emails${u.airlines ? ` &middot; ${esc(u.airlines.split(",").map(airlineName).join(", "))}` : ""}${u.digest ? " &middot; check-ins" : ""}${u.basecamp ? " &middot; Basecamp" : ""}${u.active ? "" : " &middot; paused"}</div></div>
        <form method="post" action="${base}/link/${u.id}"><button class="ghost small">New link</button></form></div>
      ${link ? `<input readonly value="${link}" onclick="this.select()" class="small" style="margin-top:10px">
        <div class="row" style="margin-top:8px"><a class="btn small ghost" href="${link}">Open</a><a class="btn small" href="mailto:${esc(u.email)}?subject=${encodeURIComponent("You're on Seatdip (free flight sale alerts)")}&body=${encodeURIComponent(inviteText(u.name, link))}">Email it to them</a></div>` : ""}
    </div>`;
  }).join("");
  const body = `
    ${msg ? `<div class="note">${esc(msg)}</div>` : ""}
    <h1>Admin</h1>
    <div class="stat"><span>${users.length} people${st.pending ? ` (${st.pending} not confirmed yet)` : ""}</span><span>Last check ${ago(last?.t)}</span><span>${last?.routes || 0} routes checked today</span></div>
    ${st.watchdog && st.watchdog !== "ok" ? `<div class="verdict rising"><b>Watchdog:</b> ${esc(st.watchdog)} <a href="https://github.com/AidenHodgson/Seatdip/actions">Open runs</a></div>` : st.watchdog === "ok" ? `<div class="verdict good"><b>Watchdog:</b> checks are running normally.</div>` : ""}
    <div class="card">
      <div class="toggle"><div><b>Sign-ups ${st.open === "0" ? "closed" : "open"}</b><div class="muted small">Anyone can join from the home page</div></div>
        <form method="post" action="${base}/signups"><button class="ghost small">${st.open === "0" ? "Open" : "Close"}</button></form></div>
      <div class="toggle"><div><b>Send me test emails</b><div class="muted small">One of every email (sale, check-in, welcome, link), built from today's prices. Only goes to you.</div></div>
        <form method="post" action="${base}/test-emails"><button class="ghost small">Send</button></form></div>
      <div class="toggle"><div><b>Run a price check now</b><div class="muted small">On-time trigger: ${esc(st.cf || "not run yet")}</div></div>
        <form method="post" action="${base}/check"><button class="ghost small">Start</button></form></div>
      ${st.queued || st.mailerr ? `<div class="toggle"><div><b>Email queue</b><div class="muted small">${st.queued} waiting${st.mailerr ? `, last error: ${esc(st.mailerr)}` : ""}</div></div></div>` : ""}
    </div>
    <h2>Add someone</h2>
    <form method="post" action="${base}/user" class="card stack">
      <div class="row"><label>Name <input name="name" required></label><label>Email <input name="email" type="email" required></label></div>
      <label style="max-width:140px">Home airport <input name="origin" list="airports" value="${DEFAULT_ORIGIN}" maxlength="3" class="code"></label>
      <label class="inline"><input type="checkbox" name="starter" checked> Start with the ${DEFAULT_ROUTES.length} starter routes (Europe, Canada and Asia)</label>
      <label class="inline"><input type="checkbox" name="basecamp"> Send their alerts to Basecamp instead of email</label>
      <button>Add</button>
    </form>
    <datalist id="airports">${AIRPORTS.map(([c, n]) => `<option value="${c}">${n}</option>`).join("")}</datalist>
    <h2>People</h2>
    ${rows || `<p class="muted">Nobody yet.</p>`}`;
  return page("Seatdip admin", body, {});
}

function inviteText(name, link) {
  return `Hey ${name},

I added you to Seatdip, a free flight sale alert tool I built. It checks Google Flights every few hours for routes you pick and only emails you when a fare is actually on sale.

Your private page (it's your login, so don't share it):
${link}

How it works: every fare is compared to Google's own typical price for that exact trip. You only get an email when a fare is below the usual range, and at least 30% under typical. Each email shows the price vs normal, the airline, how long the sale runs, and a link for every sale date.

Setup:
1. Open your link. You start with ${DEFAULT_ROUTES.length} routes from Atlanta to Europe, Canada and Asia, and the best current fare on your routes is at the top.
2. Remove routes you don't want, or add your own under "Add routes" (several airport codes at once works, like FCO, LIS, ATH).
3. Tap a route to change cabin, trip length, how far ahead to look, or how big a drop counts.
4. Optional: pick your airlines under Airlines.
5. Optional: turn on the check-in email for a Sunday and Wednesday update.

Alerts come from "Seatdip", so add it to your contacts if one lands in spam. Big sales don't happen every day, so quiet is normal.`;
}

// ---------- watchdog ----------
// Runs on Cloudflare every hour, separate from GitHub, so it notices if checks stop.
// Emails the admin (the first account) at most every 12 hours while something is wrong.

async function watchdog(env) {
  const STALE_HOURS = 6;
  const last = await env.DB.prepare("SELECT MAX(last_full) AS t FROM route_state").first();
  const lastPrice = await env.DB.prepare("SELECT MAX(checked_at) AS t FROM checks").first();
  const newest = [last?.t, lastPrice?.t].filter(Boolean).sort().pop();
  const hours = newest ? (Date.now() - Date.parse(newest.replace(" ", "T") + "Z")) / 3600000 : 999;
  const problems = [];
  if (hours > STALE_HOURS) problems.push(`No price check has finished in ${Math.round(hours)} hours.`);
  const runs = await recentRuns(env, "check.yml", 5);
  if (runs) {
    const done = runs.filter((x) => x.status === "completed").slice(0, 3);
    if (done.length === 3 && done.every((x) => x.conclusion === "failure")) problems.push("The last 3 price checks failed.");
  } else if (env.GITHUB_TOKEN) {
    problems.push("Couldn't reach GitHub to check on the runs. The GitHub token may have expired.");
  }
  const status = problems.length ? problems.join(" ") : "ok";
  await setSetting(env, "watchdog", status);
  if (!problems.length) return;
  const alerted = await env.DB.prepare(
    "SELECT 1 FROM settings WHERE key = 'watchdog_alerted' AND updated_at >= datetime('now', '-12 hours')"
  ).first();
  if (alerted) return;
  const admin = await env.DB.prepare("SELECT id FROM users ORDER BY id LIMIT 1").first();
  if (!admin) return;
  await env.DB.prepare("INSERT INTO outbox (kind, user_id) VALUES (?, ?)").bind(`watchdog:${status}`, admin.id).run();
  await dispatch(env, "send-emails.yml");
  await setSetting(env, "watchdog_alerted", status);
}

async function setSetting(env, key, value) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
  ).bind(key, value).run();
}

// ---------- helpers ----------

async function currentUser(request, env) {
  const m = (request.headers.get("cookie") || "").match(/(?:^|;\s*)fw=([A-Za-z0-9_-]{10,})/);
  if (!m) return null;
  return await env.DB.prepare("SELECT id, name, token, school, airlines FROM users WHERE token = ?").bind(m[1]).first();
}

// Remember this person on this device so public pages can link to their page
function remember(response, user) {
  const r = new Response(response.body, response);
  r.headers.append("Set-Cookie", `fw=${user.token}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`);
  return r;
}

async function readForm(request) {
  const type = request.headers.get("content-type") || "";
  return type.includes("form") ? await request.formData() : new FormData();
}

function code(v) {
  const c = (v || "").toString().trim().toUpperCase();
  return /^[A-Z]{3}$/.test(c) ? c : null;
}

function randomToken() {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
