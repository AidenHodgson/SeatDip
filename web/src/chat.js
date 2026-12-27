// Plain-English helper. Runs on Claude (Haiku by default) through the Anthropic API, and only
// turns on once the ANTHROPIC_API_KEY secret is set. It can look up fares and route history,
// and change your own setup (routes, airlines, budget watches). It never makes up prices:
// every number comes from a tool that reads Seatdip's database.
//
// Spending cap: CHAT_MONTHLY_CAP_USD (default 5) across everyone, plus CHAT_DAILY_PER_USER
// messages (default 40). Prices per million tokens: CHAT_IN_PER_M / CHAT_OUT_PER_M (defaults are
// Haiku 5.5: $0.10 in, $0.50 out for prompts under 100K tokens; ours are far smaller).
import { latestRows, bestPerRoute } from "./board.js";
import { AIRLINE_CODES, CITY, DEFAULT_ORIGIN, MAX_ROUTES, REGIONS, SIGNUP_ORIGINS, airlineName, regionOf, wrongHome } from "./data.js";
import { SCHOOLS, breaksFor } from "./schools.js";
import { esc, page } from "./ui.js";

const MODEL = (env) => env.CHAT_MODEL || "claude-haiku-5-5";
const num = (v, d) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);

export function chatEnabled(env) {
  return !!env.ANTHROPIC_API_KEY;
}

export function chatPage(env, me) {
  if (!chatEnabled(env)) {
    return page("Ask Seatdip", `<h1>Ask Seatdip</h1><p class="lede">A plain-English helper for finding trips and setting up alerts is coming soon.</p>`, { me, active: "chat" });
  }
  if (!me) {
    return page("Ask Seatdip", `<h1>Ask Seatdip</h1><p class="lede">Ask things like "somewhere warm in March under $400" or "watch Lisbon and Porto for me, Delta only."</p>
      <div class="card"><b>Sign in to use it</b><p class="muted small" style="margin:6px 0 12px">It's free. Signing in lets it change your routes when you ask.</p>
      <a class="btn" href="/signin">Sign in</a> <a class="btn ghost" href="/start">Sign up free</a></div>`, { me, active: "chat" });
  }
  // Full-screen chat. The home page's Ask bar sends people here with ?q=, which is asked right away.
  // The conversation lasts for the browser tab (sessionStorage) until "New chat".
  const body = `
  <div class="chatpage">
    <section class="glass chatpanel">
      <div class="row between nowrap"><div class="row nowrap" style="gap:10px"><span class="orb"></span><h1 style="margin:0">Ask Seatdip</h1></div>
        <a id="clear" class="btn ghost small" href="/chat" style="display:none">New chat</a></div>
      <div class="small muted">Ask in plain English. It only quotes prices Seatdip has checked, and it can add routes for you.</div>
      <div id="log" class="chatlog">
        <div class="msg bot">Hi ${esc(me.name)}. Where are you thinking of going?</div>
        <div id="starters" class="row" style="gap:8px">${STARTERS.map((s) => `<a class="pill" href="/chat?q=${encodeURIComponent(s)}" data-q="${esc(s)}">${esc(s)}</a>`).join("")}</div>
      </div>
      <form id="ask" class="askrow" action="/chat" method="get"><input id="q" name="q" autocomplete="off" placeholder="Try: somewhere warm in March under $500" maxlength="500" required><button>Ask</button></form>
      <div class="small muted" style="text-align:center">Runs on Claude. It can make mistakes, so check fares on Google Flights before you book.</div>
    </section>
  </div>
  <script>(function(){
    var K="sd-chat",log=document.getElementById("log"),f=document.getElementById("ask"),q=document.getElementById("q"),st=document.getElementById("starters"),clr=document.getElementById("clear"),hist=[],busy=false;
    function save(){try{sessionStorage.setItem(K,JSON.stringify(hist))}catch(e){}}
    function add(t,c){var d=document.createElement("div");d.className="msg "+c;d.textContent=t;log.appendChild(d);return d}
    function started(){if(st){st.remove();st=null}clr.style.display=""}
    function ask(t){t=(t||"").trim();if(!t||busy)return;busy=true;started();
      var m=add(t,"me");hist.push({role:"user",content:t});save();var w=add("Looking...","bot wait");w.scrollIntoView({block:"nearest"});
      fetch("/api/chat",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({messages:hist.slice(-12)})})
      .then(function(r){return r.json()}).then(function(j){return j.reply||j.error||"Something went wrong."},function(){return "Couldn't reach Seatdip. Try again."})
      .then(function(a){w.remove();add(a,"bot");hist.push({role:"assistant",content:a});save();busy=false;m.scrollIntoView({block:"start",behavior:"smooth"})})}
    try{hist=JSON.parse(sessionStorage.getItem(K)||"[]")||[]}catch(e){hist=[]}
    while(hist.length&&hist[hist.length-1].role!=="assistant")hist.pop();
    if(hist.length){started();hist.forEach(function(m){add(m.content,m.role==="user"?"me":"bot")})}
    clr.onclick=function(){try{sessionStorage.removeItem(K)}catch(e){}};
    f.onsubmit=function(e){e.preventDefault();var t=q.value;q.value="";ask(t);q.focus()};
    log.addEventListener("click",function(e){var a=e.target.closest("a[data-q]");if(a){e.preventDefault();ask(a.getAttribute("data-q"))}});
    var p=new URLSearchParams(location.search).get("q");
    if(p){history.replaceState(null,"",location.pathname);ask(p)}else if(hist.length){log.lastChild.scrollIntoView({block:"end"})}
    if(matchMedia("(min-width:901px)").matches)q.focus();
  })();</script>`;
  return page("Ask Seatdip", body, { me, active: "chat", wide: true, fit: true });
}

const STARTERS = ["Somewhere warm in March under $500?", "Is $640 to Rome a good price?", "Cheapest weekend trip next month?"];

const TOOLS = [
  { name: "search_fares", description: "Cheapest real round-trip fares Seatdip checked in the last 2 days. Filter by origin airport, destination, region, max price and departure month. Returns up to 15, cheapest first.",
    input_schema: { type: "object", properties: {
      origin: { type: "string", description: "3-letter airport code, e.g. ATL" }, destination: { type: "string" },
      region: { type: "string", enum: ["europe", "asia", "canada", "latam", "caribbean", "us", "other"] },
      max_price: { type: "number" }, month: { type: "string", description: "YYYY-MM departure month" } } } },
  { name: "route_info", description: "One route: today's best fare, Google's typical price and usual range, the cheapest dates, and whether prices are rising or falling over 60 days.",
    input_schema: { type: "object", properties: { origin: { type: "string" }, destination: { type: "string" } }, required: ["origin", "destination"] } },
  { name: "my_setup", description: "The signed-in person's routes, home airport, airlines, school and budget watches.", input_schema: { type: "object", properties: {} } },
  { name: "add_routes", description: "Add routes to the person's watch list. Only call when they clearly ask to add or watch places.",
    input_schema: { type: "object", properties: { destinations: { type: "array", items: { type: "string" } }, origin: { type: "string" },
      min_nights: { type: "number" }, max_nights: { type: "number" } }, required: ["destinations"] } },
  { name: "remove_route", description: "Stop watching one destination. Only when they ask.", input_schema: { type: "object", properties: { destination: { type: "string" } }, required: ["destination"] } },
  { name: "set_airlines", description: "Set preferred airlines (codes like DL, AA). mode 'prefer' falls back to others where they don't fly; 'only' never does. Empty list means any airline.",
    input_schema: { type: "object", properties: { airlines: { type: "array", items: { type: "string" } }, mode: { type: "string", enum: ["prefer", "only"] } }, required: ["airlines"] } },
  { name: "add_budget_watch", description: "Email them when anywhere drops under a price from their home airport. Only when they ask.",
    input_schema: { type: "object", properties: { max_price: { type: "number" }, region: { type: "string" }, origin: { type: "string" } }, required: ["max_price"] } },
  { name: "school_breaks", description: "Upcoming break dates for a school: uga, georgia-southern, ksu, samford, vt.", input_schema: { type: "object", properties: { school: { type: "string" } } } },
];

function system(me) {
  return `You are Seatdip's helper. Seatdip is a free flight sale alert site for students and friends. Today is ${new Date().toISOString().slice(0, 10)}.
The person is ${me.name}. Keep answers short: 1 to 4 sentences or a short list. Sound human and plain. Never use em dashes. Write plain text only: no markdown, no asterisks or bold, no headings. For a list, start each line with "- ".
Only state prices, dates and airlines that a tool returned. If the tools have nothing, say Seatdip hasn't checked that yet, and suggest adding the route so it gets checked.
A "sale" on Seatdip means below Google's usual range, and at least 30% under the typical price.
Use airport codes in tool calls (ATL, LIS). City names are fine in answers. Their home airport is usually where their routes start.
Only change their setup (add_routes, remove_route, set_airlines, add_budget_watch) when they clearly ask. Say what you changed.
Links: a route page is /r/ATL-LIS, the calendar is /calendar, budget trips are /anywhere.`;
}

async function runTool(env, me, name, input) {
  const up = (s) => String(s || "").toUpperCase().slice(0, 3);
  const home = (await env.DB.prepare("SELECT origin, COUNT(*) n FROM watches WHERE user_id = ? GROUP BY origin ORDER BY n DESC LIMIT 1").bind(me.id).first())?.origin || DEFAULT_ORIGIN;
  if (name === "search_fares") {
    const o = up(input.origin) || home;
    const args = [o];
    let where = "origin = ? AND cabin = 'ECONOMY' AND checked_at >= datetime('now', '-2 days') AND depart_date >= date('now')";
    if (input.destination) { where += " AND destination = ?"; args.push(up(input.destination)); }
    if (input.max_price) { where += " AND price <= ?"; args.push(Math.round(input.max_price)); }
    if (input.month && /^\d{4}-\d{2}$/.test(input.month)) { where += " AND substr(depart_date, 1, 7) = ?"; args.push(input.month); }
    const { results } = await env.DB.prepare(`SELECT destination, depart_date, return_date, MIN(price) AS price, typical, airline FROM price_rows_latest WHERE ${where} GROUP BY destination ORDER BY price LIMIT 40`).bind(...args).all();
    return results.filter((r) => !input.region || regionOf(r.destination) === input.region).slice(0, 15)
      .map((r) => ({ to: `${CITY[r.destination] || r.destination} (${r.destination})`, price: r.price, usually: r.typical, leave: r.depart_date, back: r.return_date,
        airline: r.airline ? r.airline.split(",").map(airlineName).join(" + ") : null, page: `/r/${o}-${r.destination}` }));
  }
  if (name === "route_info") {
    const o = up(input.origin), d = up(input.destination);
    const { rows } = await latestRows(env);
    const best = bestPerRoute(rows.filter((r) => r.origin === o && r.destination === d))[0];
    if (!best) return { note: `Seatdip isn't checking ${o} to ${d} yet.` };
    const t = await env.DB.prepare("SELECT series FROM route_trends WHERE origin = ? AND destination = ? AND cabin = 'ECONOMY'").bind(o, d).first();
    const s = t ? JSON.parse(t.series || "[]").map((p) => p[1]) : [];
    const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
    const dates = rows.filter((r) => r.origin === o && r.destination === d).sort((a, b) => a.price - b.price).slice(0, 5)
      .map((r) => ({ leave: r.depart_date, back: r.return_date, price: r.price }));
    return { best: best.price, leave: best.depart, back: best.ret, typical: best.typical, usual_range: best.rangeLow ? [best.rangeLow, best.rangeHigh] : null,
      on_sale: best.sale, pct_under_typical: best.pct, average_of_dates_checked: best.avg, cheapest_dates: dates,
      last_week_avg: avg(s.slice(-7)), earlier_avg: avg(s.slice(-30, -7)), low_60_days: s.length ? Math.min(...s) : null, page: `/r/${o}-${d}` };
  }
  if (name === "my_setup") {
    const [{ results: w }, { results: b }, u] = await Promise.all([
      env.DB.prepare("SELECT origin, destination, min_nights, max_nights, active FROM watches WHERE user_id = ?").bind(me.id).all(),
      env.DB.prepare("SELECT origin, max_price, region FROM budget_watches WHERE user_id = ?").bind(me.id).all(),
      env.DB.prepare("SELECT airlines, airline_mode, school, breaks_only, nearby FROM users WHERE id = ?").bind(me.id).first(),
    ]);
    return { home, routes: w.map((x) => `${x.origin}-${x.destination} ${x.min_nights}-${x.max_nights} nights${x.active ? "" : " (paused)"}`),
      airlines: u.airlines || "any", airline_mode: u.airline_mode, school: u.school ? SCHOOLS[u.school]?.name : null, breaks_only: !!u.breaks_only,
      nearby_airports: u.nearby, budget_watches: b };
  }
  if (name === "add_routes") {
    const o = up(input.origin) || home;
    if (!SIGNUP_ORIGINS.includes(o)) return { added: [], note: wrongHome() };
    const lo = Math.max(1, Math.min(30, Math.round(num(input.min_nights, 5)))), hi = Math.max(lo, Math.min(30, Math.round(num(input.max_nights, 10))));
    const { results: mine } = await env.DB.prepare("SELECT origin, destination FROM watches WHERE user_id = ?").bind(me.id).all();
    const have = new Set(mine.map((x) => `${x.origin}-${x.destination}`));
    const add = [...new Set((input.destinations || []).map(up))].filter((d) => /^[A-Z]{3}$/.test(d) && d !== o && !have.has(`${o}-${d}`))
      .slice(0, Math.max(0, MAX_ROUTES - mine.length));
    if (add.length) await env.DB.batch(add.map((d) => env.DB.prepare("INSERT INTO watches (user_id, origin, destination, min_nights, max_nights) VALUES (?, ?, ?, ?, ?)").bind(me.id, o, d, lo, hi)));
    return { added: add, skipped: (input.destinations || []).length - add.length, note: add.length ? "Prices show up after the next check, within about an hour." : "Nothing new to add." };
  }
  if (name === "remove_route") {
    const d = up(input.destination);
    const ws = await env.DB.prepare("SELECT id FROM watches WHERE user_id = ? AND destination = ?").bind(me.id, d).all();
    for (const w of ws.results) await env.DB.batch([env.DB.prepare("DELETE FROM alerts WHERE watch_id = ?").bind(w.id), env.DB.prepare("DELETE FROM watches WHERE id = ?").bind(w.id)]);
    return { removed: ws.results.length };
  }
  if (name === "set_airlines") {
    const picked = (input.airlines || []).map((a) => String(a).toUpperCase()).filter((a) => AIRLINE_CODES.has(a));
    await env.DB.prepare("UPDATE users SET airlines = ?, airline_mode = ? WHERE id = ?").bind(picked.length ? picked.join(",") : null, input.mode === "only" ? "only" : "prefer", me.id).run();
    return { airlines: picked.map(airlineName), mode: input.mode === "only" ? "only" : "prefer" };
  }
  if (name === "add_budget_watch") {
    if (!SIGNUP_ORIGINS.includes(up(input.origin) || home)) return { ok: false, note: wrongHome() };
    const max = Math.round(num(input.max_price, 0));
    if (max < 50 || max > 5000) return { error: "Budget must be between $50 and $5,000" };
    const region = REGIONS.some(([r]) => r === input.region) && input.region !== "all" ? input.region : "any";
    await env.DB.prepare("INSERT INTO budget_watches (user_id, origin, max_price, region) VALUES (?, ?, ?, ?)").bind(me.id, up(input.origin) || home, max, region).run();
    return { ok: true, origin: up(input.origin) || home, max_price: max, region };
  }
  if (name === "school_breaks") {
    const k = SCHOOLS[input.school] ? input.school : me.school;
    if (!k) return { schools: Object.keys(SCHOOLS) };
    return { school: SCHOOLS[k].full, breaks: breaksFor(k), note: "Summer dates are estimates." };
  }
  return { error: "unknown tool" };
}

export async function chatApi(request, env, me) {
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
  if (!chatEnabled(env)) return json({ error: "Chat isn't turned on yet." }, 503);
  if (!me) return json({ error: "Sign in first." }, 401);
  const capMicro = num(env.CHAT_MONTHLY_CAP_USD, 5) * 1e6;
  const perDay = num(env.CHAT_DAILY_PER_USER, 40);
  const use = await env.DB.prepare(
    `SELECT (SELECT COALESCE(SUM(cost_micro), 0) FROM chat_usage WHERE created_at >= strftime('%Y-%m-01', 'now')) AS month,
            (SELECT COUNT(*) FROM chat_usage WHERE user_id = ? AND created_at >= date('now')) AS today`).bind(me.id).first();
  if (use.month >= capMicro) return json({ reply: "The helper hit its monthly limit. It'll be back on the 1st. Everything else on Seatdip still works." });
  if (use.today >= perDay) return json({ reply: "That's a lot of questions for one day. Try again tomorrow." });

  let body;
  try { body = await request.json(); } catch { return json({ error: "Bad request" }, 400); }
  const messages = (body.messages || []).slice(-12).filter((m) => ["user", "assistant"].includes(m.role) && typeof m.content === "string")
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  if (!messages.length || messages[messages.length - 1].role !== "user") return json({ error: "Ask something" }, 400);
  while (messages[0]?.role !== "user") messages.shift();

  const inPer = num(env.CHAT_IN_PER_M, 0.1), outPer = num(env.CHAT_OUT_PER_M, 0.5);
  let inTok = 0, outTok = 0, reply = "";
  for (let round = 0; round < 5; round++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL(env), max_tokens: 700, system: system(me), tools: TOOLS, messages }),
    });
    const d = await r.json();
    if (!r.ok) { console.log("anthropic error", r.status, JSON.stringify(d).slice(0, 300)); reply = "The helper is having trouble right now. Try again in a minute."; break; }
    inTok += d.usage?.input_tokens || 0;
    outTok += d.usage?.output_tokens || 0;
    const text = d.content.filter((c) => c.type === "text").map((c) => c.text).join("\n").trim();
    const calls = d.content.filter((c) => c.type === "tool_use");
    if (d.stop_reason !== "tool_use" || !calls.length) { reply = text; break; }
    messages.push({ role: "assistant", content: d.content });
    const results = [];
    for (const c of calls) {
      let out;
      try { out = await runTool(env, me, c.name, c.input || {}); } catch (e) { out = { error: String(e).slice(0, 200) }; }
      results.push({ type: "tool_result", tool_use_id: c.id, content: JSON.stringify(out).slice(0, 8000) });
    }
    messages.push({ role: "user", content: results });
  }
  const cost = Math.round(inTok * inPer + outTok * outPer);  // micro-dollars (per-million price x tokens)
  await env.DB.prepare("INSERT INTO chat_usage (user_id, input_tokens, output_tokens, cost_micro) VALUES (?, ?, ?, ?)").bind(me.id, inTok, outTok, cost).run();
  return json({ reply: (reply || "I couldn't find an answer for that.").replace(/—/g, ", ") });
}
