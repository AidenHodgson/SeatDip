// Page shell, styles and small helpers.

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export const money = (n) => `$${Number(n).toLocaleString("en-US")}`;

export function niceDate(iso) {
  const d = new Date(iso + "T12:00:00Z");
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
}

export function ago(utcText) {
  if (!utcText) return "never";
  const mins = Math.round((Date.now() - new Date(utcText.replace(" ", "T") + "Z").getTime()) / 60000);
  if (mins < 60) return `${Math.max(1, mins)} min ago`;
  const h = Math.round(mins / 60);
  if (h < 36) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return `${Math.round(h / 24)} days ago`;
}

export function redirect(to) {
  return new Response(null, { status: 303, headers: { Location: to } });
}

export const FAVICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><linearGradient id="sdbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17305f"/><stop offset=".55" stop-color="#0a1430"/><stop offset="1" stop-color="#050a1a"/></linearGradient><radialGradient id="sdglow" cx=".49" cy=".74" r=".48"><stop offset="0" stop-color="#4da3ff" stop-opacity=".5"/><stop offset="1" stop-color="#4da3ff" stop-opacity="0"/></radialGradient><linearGradient id="sdln" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b5ddff"/><stop offset="1" stop-color="#4da3ff"/></linearGradient></defs><rect width="1024" height="1024" rx="230" fill="url(#sdbg)"/><rect width="1024" height="1024" rx="230" fill="url(#sdglow)"/><g transform="translate(0 40)"><path d="M196 330 C 330 330, 372 742, 500 742 C 600 742, 640 580, 688 488" fill="none" stroke="url(#sdln)" stroke-width="80" stroke-linecap="round"/><circle cx="500" cy="742" r="30" fill="#fff"/><g transform="translate(624 150) scale(5.2)"><path fill="#fff" d="M50.6 14.2c1.6-1.6 1.7-4 .2-5.1-1.3-1-3.4-.7-4.9.8l-8.6 8.6-19.8-6.1c-.8-.2-1.7 0-2.3.6l-2 2c-.7.7-.5 1.9.4 2.4l15.4 9-8.2 8.4-5.9-1.3c-.6-.1-1.2.1-1.6.5l-1.5 1.5c-.6.6-.4 1.6.3 2l7.7 4 4 7.7c.4.7 1.4.9 2 .3l1.5-1.5c.4-.4.6-1 .5-1.6l-1.3-5.9 8.4-8.2 9 15.4c.5.9 1.7 1.1 2.4.4l2-2c.6-.6.8-1.5.6-2.3l-6.1-19.8z"/></g></g></svg>`;

// Side nav icons (24x24 stroke paths)
const IC = {
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  deals: "M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8zM7 7h.01",
  fares: "M4 6h16M4 12h16M4 18h10",
  finder: "M21 21l-4.3-4.3M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15z",
  calendar: "M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  trips: "M2 16l20-8-6 14-3-6zM13 16l-3 3",
  weekends: "M8 2v4M16 2v4M3 9h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 15h6",
  alerts: "M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
};
const icon = (k) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${IC[k]}"/></svg>`;
const MENU = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;

// me: the signed-in person on this device (from the cookie), or null.
// active: which nav item to highlight (deals, fares, finder, calendar, weekends, you-home, you-routes, ...)
let CHAT_ON = false;
export function setChatOn(v) { CHAT_ON = !!v; }
export const chatOn = () => CHAT_ON;

function navItems(me) {
  if (me) {
    const b = `/u/${me.token}`;
    return [["you-home", b, "Home", "home"], ["deals", "/deals", "Deals", "deals"], ["finder", "/finder", "Trip finder", "finder"], ["calendar", "/calendar", "Calendar", "calendar"],
      ["you-trips", `${b}/trips`, "Trips", "trips"], ["weekends", "/weekends", "Weekends", "weekends"], ["you-routes", `${b}/routes`, "Alerts", "alerts"], ["you-settings", `${b}/settings`, "Settings", "settings"]];
  }
  return [["home", "/", "Home", "home"], ["deals", "/deals", "Deals", "deals"], ["fares", "/fares", "All fares", "fares"], ["finder", "/finder", "Trip finder", "finder"],
    ["calendar", "/calendar", "Calendar", "calendar"], ["weekends", "/weekends", "Weekends", "weekends"]];
}

// Logged-out screens (sign in, code, sign up): a pitch panel on the left, the form on the right
export function authSplit(inner) {
  return `<div class="split">
    <section class="glass pitch">
      <a href="/" class="logo"><span class="mark">${FAVICON}</span>Seatdip</a>
      <h1 class="pitch-h">Flight sales from your airport, the hour they happen.</h1>
      <p class="pitch-p">Seatdip checks Google Flights around the clock and emails you when a route you care about drops 30% or more under its normal price. Free, no ads.</p>
      <div class="pitch-list"><div class="li"><span>Prices checked</span><b>A few times a day</b></div><div class="li"><span>Sign in</span><b>Email code, no password</b></div><div class="li"><span>Cost</span><b>Free</b></div></div>
      <a class="small" href="/deals" style="margin-top:auto">See today's deals without an account &rsaquo;</a>
    </section>
    <section class="glass formside">${inner}</section>
  </div>`;
}

// One-time pop-up announcing the Claude connector. Dismissed for good with localStorage.
const CHAT_MARK = `<svg viewBox="0 0 56 56" aria-hidden="true"><rect width="56" height="56" rx="14" fill="rgba(255,255,255,.1)"/><path fill="none" stroke="#e8eefc" stroke-width="3" stroke-linejoin="round" d="M15 17h26a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H27l-7 6v-6h-5a3 3 0 0 1-3-3V20a3 3 0 0 1 3-3z"/><circle cx="21.5" cy="27" r="2.2" fill="#e8eefc"/><circle cx="28" cy="27" r="2.2" fill="#e8eefc"/><circle cx="34.5" cy="27" r="2.2" fill="#e8eefc"/></svg>`;
const ANNOUNCE = `<div class="ann" id="ann" role="dialog" aria-modal="true" aria-labelledby="ann-h"><div class="ann-card">
  <button class="ann-x" type="button" data-ann-close aria-label="Close">&times;</button>
  <div class="ann-icons"><img src="/icon-512.png" alt=""><span class="ann-plus">+</span>${CHAT_MARK}</div>
  <span class="ann-tag">New</span>
  <h2 id="ann-h">Seatdip works in Claude now</h2>
  <p>Add Seatdip to Claude and ask about fares in plain English. It can also add routes and change your alerts when you ask.</p>
  <div class="ann-try">Try: "What's on sale from Atlanta for spring break?"</div>
  <div class="ann-row"><a class="btn ghost" href="#" data-ann-close>Not now</a><a class="btn" href="/claude" data-ann-go>Show me how</a></div>
</div></div>
<script>(function(){var K="sd-claude-ann",a=document.getElementById("ann");if(!a)return;
try{if(localStorage.getItem(K))return}catch(e){return}
function done(){try{localStorage.setItem(K,"1")}catch(e){}a.classList.remove("show")}
a.addEventListener("click",function(e){var t=e.target;if(t===a||t.closest("[data-ann-close]")){e.preventDefault();done()}else if(t.closest("[data-ann-go]"))done()});
document.addEventListener("keydown",function(e){if(e.key==="Escape"&&a.classList.contains("show"))done()});
setTimeout(function(){a.classList.add("show")},1200)})();</script>`;

export function page(title, body, { status = 200, wide = false, me = null, active = "", headers = {}, description = "", bare = false, fit = false, head = "" } = {}) {
  const items = navItems(me);
  const on = active === "you" ? "you-home" : active === "you-fares" ? "deals" : active;
  const more = [["fares", "/fares", "All fares"], ["anywhere", "/anywhere", "Anywhere on a budget"], ["breaks", "/breaks", "School breaks"], ["archive", "/archive", "Deal archive"],
    ["trends", "/trends", "Price trends"], ["guides", "/guides", "Guides"], ...(CHAT_ON ? [["chat", "/chat", "Ask Seatdip"]] : []), ["claude", "/claude", "Use in Claude"], ["how", "/how", "How it works"]]
    .filter(([k]) => !(k === "fares" && !me));
  const link = ([k, h, n, ic]) => `<a href="${h}"${on === k ? ' class="on" aria-current="page"' : ""}>${icon(ic)}<span>${n}</span></a>`;
  const plain = ([k, h, n]) => `<a href="${h}"${on === k ? ' class="on" aria-current="page"' : ""}>${n}</a>`;
  const foot = me
    ? `<div class="me"><span class="av">${esc((me.name || "?")[0].toUpperCase())}</span><span style="flex:1;min-width:0"><b>${esc(me.name || "You")}</b><br><a class="out" href="/logout">Sign out</a></span></div>`
    : `<a class="btn" href="/start">Sign up free</a><a class="btn ghost" href="/signin">Sign in</a>`;
  // Each copy of the logo needs its own gradient ids: a hidden copy (the side nav on phones) would break the shared ones
  const logoAt = (k) => `<a href="${me ? `/u/${me.token}` : "/"}" class="logo"><span class="mark">${FAVICON.replace(/sd(bg|glow|ln)/g, `sd$1${k}`)}</span>Seatdip</a>`;
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#0b1218">
${description ? `<meta name="description" content="${esc(description)}"><meta property="og:description" content="${esc(description)}">` : ""}
<meta property="og:title" content="${esc(title)}"><meta property="og:site_name" content="Seatdip"><meta property="og:type" content="website">
<meta property="og:image" content="https://seatdip.com/icon-512.png"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="${esc(title)}">${description ? `<meta name="twitter:description" content="${esc(description)}">` : ""}
<link rel="alternate" type="text/plain" href="/llms.txt" title="Seatdip for AI assistants"><link rel="alternate" type="application/json" href="/.well-known/mcp.json" title="Seatdip MCP server">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@500;600&display=swap" rel="stylesheet">
<title>${esc(title)}</title><style>${CSS}</style>${head}</head>
<body><div class="app${bare ? " bare" : ""}${fit ? " fit" : ""}">
${bare ? "" : `<nav class="side glass" aria-label="Main">${logoAt("s")}
  <div class="navscroll"><div class="navlist">${items.map(link).join("")}</div>
  <div class="navmore"><div class="navlabel">More</div>${more.map(plain).join("")}</div></div>
  <div class="sidefoot">${foot}</div>
</nav>`}
<div class="content${wide ? " wide" : ""}">
${bare ? "" : `<header class="mtop glass">${logoAt("m")}
  <details class="menu"><summary class="icon" aria-label="Menu">${MENU}</summary>
    <div class="menu-panel">${items.map(link).join("")}<hr>${more.map(plain).join("")}<hr>${me ? `<a href="/logout">Sign out</a>` : `<a href="/signin">Sign in</a><a href="/start">Sign up free</a>`}</div>
  </details>
</header>`}
<main>${body}</main>
<footer class="muted small">
  Prices from Google Flights. Fares change fast, so check before you book. Free and
  open source on <a href="https://github.com/AidenHodgson/Seatdip">GitHub</a>. <a href="/privacy">Privacy</a> &middot; <a href="/how">How it works</a></footer>
</div></div>
<div id="toast" class="toast" role="status" aria-live="polite"></div>
${bare || active === "claude" ? "" : ANNOUNCE}
<script>(function(){document.documentElement.classList.add("js");
var T=document.getElementById("toast"),tt;
window.sdToast=function(m,bad){T.textContent=m;T.className="toast show"+(bad?" bad":"");clearTimeout(tt);tt=setTimeout(function(){T.className="toast"},3600)};
function msgOf(u){try{return new URL(u).searchParams.get("m")}catch(e){return null}}
window.sdPost=function(form,sub){var url=(sub&&sub.getAttribute("formaction"))||form.getAttribute("action");
  return fetch(url,{method:"POST",body:sub?new FormData(form,sub):new FormData(form),credentials:"same-origin"}).then(function(r){if(!r.ok)throw new Error(r.status);return msgOf(r.url)||"Saved"})};
window.sdRefresh=function(){return fetch(location.pathname+location.search,{credentials:"same-origin"}).then(function(r){return r.text()}).then(function(h){
  var d=new DOMParser().parseFromString(h,"text/html");document.querySelectorAll("[data-live]").forEach(function(el){var n=d.querySelector('[data-live="'+el.dataset.live+'"]');if(n)el.innerHTML=n.innerHTML});
  document.dispatchEvent(new CustomEvent("sd:refreshed",{detail:h}))})};
document.addEventListener("submit",function(e){var f=e.target;if(!f.matches("form[data-ajax]"))return;e.preventDefault();var b=e.submitter,sent=sdPost(f,b);if(b)b.disabled=true; // read the form first: a disabled button's value isn't sent
  sent.then(function(m){sdToast(m);if(f.hasAttribute("data-reset"))f.reset();return sdRefresh()}).catch(function(){sdToast("Couldn't save. Try again.",1)}).then(function(){if(b)b.disabled=false})});
var u=new URL(location.href),m=u.searchParams.get("m");if(m){sdToast(m);u.searchParams.delete("m");history.replaceState(null,"",u.pathname+(u.search||""))}})();
document.addEventListener("click",function(e){document.querySelectorAll("details.menu,details.more").forEach(function(m){if(m.open&&!m.contains(e.target))m.open=false})});</script>
</body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "referrer-policy": "no-referrer", ...headers } });
}

const CSS = `
:root{--bg:rgba(255,255,255,.06);--card:rgba(18,26,34,.55);--ink:#eef3f5;--muted:#a6b6bf;--line:rgba(255,255,255,.12);--soft:rgba(255,255,255,.08);--btn:#eef3f5;--btn-ink:#0f171d;--link:#eef3f5;--sale:#9fe3c4;--sale-soft:rgba(159,227,196,.15);--warn:#f6c26b;--warn-soft:rgba(246,194,107,.15);--danger:#f29b9b;--danger-soft:rgba(242,155,155,.15);--band:rgba(255,255,255,.07);--accent:#f6a46b;--glass:rgba(18,26,34,.55);--blur:blur(26px) saturate(150%);color-scheme:dark}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;background:#0b1218}
body{margin:0;color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,Segoe UI,sans-serif;font-variant-numeric:tabular-nums;min-height:100vh;position:relative}
body::before{content:"";position:fixed;inset:-40px;z-index:-1;background:linear-gradient(180deg,rgba(9,15,21,.62),rgba(9,15,21,.85)),url(/bg.jpg) center/cover;filter:blur(10px)}
a{color:var(--link);text-underline-offset:2px}
.glass,.card,.fare,.region,.routes,.menu-panel,.morelist,.verdict,.signup{background:var(--glass);border:1px solid rgba(255,255,255,.13);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),0 22px 50px rgba(0,0,0,.3);-webkit-backdrop-filter:var(--blur);backdrop-filter:var(--blur)}
.app{display:flex;gap:18px;align-items:flex-start;padding:22px;min-height:100vh}
.app.bare{justify-content:center}
.side{position:sticky;top:22px;flex:0 0 196px;border-radius:26px;padding:14px 10px;display:flex;flex-direction:column;gap:4px;height:calc(100vh - 44px);z-index:40}.navscroll{flex:1 1 0;min-height:0;overflow-y:auto;scrollbar-width:none;display:flex;flex-direction:column;gap:6px}.navscroll::-webkit-scrollbar{display:none}
.navmore{display:flex;flex-direction:column;padding-top:8px;margin-top:4px;border-top:1px solid rgba(255,255,255,.08)}.navlabel{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:var(--muted);padding:4px 12px 2px;font-weight:700}
.side .navmore a{padding:6px 12px;font-size:13px;font-weight:500;color:#a6b6bf;white-space:nowrap}.side .navmore a.on{background:rgba(255,255,255,.12);color:#fff}
.logo{display:flex;align-items:center;gap:10px;font-weight:800;color:var(--ink);text-decoration:none;font-size:17px;padding:4px 8px 14px;white-space:nowrap}
.mark svg{width:30px;height:30px;display:block;border-radius:8px}
.navlist{display:flex;flex-direction:column;gap:2px}
.side a,.side summary{display:flex;align-items:center;gap:11px;padding:9px 12px;border-radius:14px;color:#c7d3d9;text-decoration:none;font-weight:600;font-size:14px;cursor:pointer;list-style:none}
.side summary::-webkit-details-marker{display:none}
.side a:hover,.side summary:hover{background:rgba(255,255,255,.07);color:#fff}
.side a.on{background:#eef3f5;color:#0f171d}
.more{position:relative}.morelist{position:absolute;left:calc(100% + 18px);bottom:0;background:rgba(14,21,28,.97)!important;z-index:30;min-width:220px;border-radius:16px;padding:6px;display:flex;flex-direction:column}
.morelist a{padding:9px 12px;font-size:14px}
.sidefoot{margin-top:auto;display:flex;flex-direction:column;gap:6px;padding-top:12px}.sidefoot .more summary{color:var(--muted);font-size:13px;padding:8px 12px}
.sidefoot .me{display:flex;align-items:center;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);gap:10px;padding:8px;border-radius:14px;font-size:14px}
.sidefoot .me .out{display:inline;padding:0;font-size:12px;color:var(--muted);font-weight:500;background:none}.sidefoot .me .out:hover{color:#fff;background:none}
.av{width:32px;height:32px;flex:none;border-radius:99px;background:linear-gradient(135deg,#f06a8a,#f6a46b);display:flex;align-items:center;justify-content:center;font-weight:800;color:#fff}
.sidefoot .btn{width:100%;display:block;color:var(--btn-ink);padding:10px 14px}.sidefoot .btn.ghost{color:var(--ink)}.sidefoot .btn:hover{color:var(--btn-ink);background:#fff}.sidefoot .btn.ghost:hover{color:#fff;background:rgba(255,255,255,.08)}
.content{flex:1 1 0;min-width:0;max-width:820px;margin:0 auto}.content.wide{max-width:1240px}
.mtop{display:none}
main{display:block}
@media (max-width:900px){.app{display:block;padding:12px}.side{display:none}.mtop{display:flex;align-items:center;justify-content:space-between;border-radius:20px;padding:8px 10px 8px 6px;margin-bottom:14px;position:sticky;top:8px;z-index:20}.mtop .logo{padding:4px 8px}.mtop .menu-panel a{display:flex;align-items:center;gap:10px}}
.icon{background:transparent;border:1px solid var(--line);color:var(--ink);width:38px;height:38px;padding:0;border-radius:999px;display:flex;align-items:center;justify-content:center;cursor:pointer;list-style:none}
.icon::-webkit-details-marker{display:none}
.menu{position:relative;display:block}.menu[open] summary{background:var(--soft)}
.menu-panel{position:absolute;right:0;top:46px;z-index:30;min-width:240px;border-radius:16px;padding:6px;display:flex;flex-direction:column;background:rgba(14,21,28,.92)}
.menu-panel a{display:block;padding:11px 12px;border-radius:10px;color:var(--ink);text-decoration:none;font-weight:600;font-size:15px}
.menu-panel a:hover,.menu-panel a.on{background:var(--soft)}.menu-panel hr{border:0;border-top:1px solid var(--line);margin:4px 0}
h1{font-family:"Space Grotesk",Inter,sans-serif;font-weight:600;font-size:30px;line-height:1.2;margin:4px 0 8px;letter-spacing:-.01em}h2{font-size:17px;margin:28px 0 10px}
.lede{color:var(--muted);margin:0 0 16px}
.card{border-radius:22px;padding:16px 18px;margin:10px 0}
.muted{color:var(--muted)}.small{font-size:13px}.stack{display:flex;flex-direction:column;gap:12px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.between{justify-content:space-between}.nowrap{flex-wrap:nowrap}
label{display:flex;flex-direction:column;gap:5px;font-size:13px;font-weight:600;color:var(--muted)}
label.inline{flex-direction:row;align-items:center;gap:8px;font-weight:500;color:var(--ink)}
.row>label{flex:1;min-width:130px}
input,select,textarea{font:inherit;padding:10px 12px;border:1px solid rgba(255,255,255,.14);border-radius:12px;background:rgba(255,255,255,.07);color:var(--ink);width:100%;min-width:0}
select option{background:#0f171d;color:#eef3f5}
input::placeholder{color:#7f8f98}
input[type=checkbox],input[type=radio]{width:auto;margin:0;accent-color:#9fe3c4}
.code{text-transform:uppercase}
button,.btn{font:inherit;font-weight:700;padding:10px 18px;border-radius:999px;border:1px solid var(--btn);background:var(--btn);color:var(--btn-ink);cursor:pointer;text-decoration:none;display:inline-block;text-align:center}
button.ghost,.btn.ghost{background:transparent;color:var(--ink);border-color:rgba(255,255,255,.2)}button.danger{border-color:var(--danger);color:var(--danger);background:transparent}
button.small,.btn.small{padding:6px 12px;font-size:13px}
.note{background:var(--sale-soft);color:var(--ink);padding:10px 14px;border-radius:14px;margin:0 0 14px;font-weight:500;border:1px solid rgba(159,227,196,.25)}
footer{margin-top:40px;line-height:1.6;padding:14px 4px}
.li{display:flex;justify-content:space-between;gap:10px;padding:8px 0;border-top:1px solid rgba(255,255,255,.08);font-size:14px}
.panel{border-radius:22px;padding:16px 18px}.panel h2{margin:0 0 6px;font-size:16px}
.dash{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}.dmain{flex:999 1 520px;min-width:0;display:flex;flex-direction:column;gap:16px}
.daside{flex:1 1 300px;max-width:380px;display:flex;flex-direction:column;gap:16px}
@media (max-width:900px){.daside{max-width:none}}
.hero-card{border-radius:26px;padding:24px 28px}.say{font-size:28px;line-height:1.25;margin:8px 0 0;max-width:44ch}@media (max-width:600px){.say{font-size:21px}.hero-card{padding:18px 20px}}
.grid3{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}
.sale3{border-radius:22px;padding:14px 16px;text-decoration:none;color:var(--ink);display:flex;flex-direction:column;gap:4px}
.sale3 .c{font-size:20px;font-weight:700}.sale3 .p{font-size:28px;font-weight:800}.sale3:hover{border-color:rgba(255,255,255,.3)}
.chatbar{border-radius:26px;padding:18px 20px;margin-top:16px;display:flex;flex-direction:column;gap:10px}
.chatbar .chatlog{margin:0;max-height:320px;overflow-y:auto}.chatbar .chatlog:empty{display:none}
.askrow{display:flex;gap:8px;padding:6px 6px 6px 16px;border-radius:999px;background:rgba(255,255,255,.09);border:1px solid rgba(255,255,255,.14)}
.askrow input{border:0;background:transparent;padding:6px 0}.askrow input:focus{outline:none}
.orb{width:20px;height:20px;border-radius:99px;background:conic-gradient(#9fe3c4,#7aa2ff,#f6a46b,#9fe3c4)}
.salecolor{color:var(--sale)}
.homegrid{display:grid;grid-template-columns:minmax(0,1fr) clamp(270px,24vw,340px);grid-template-rows:auto auto minmax(0,1fr);gap:14px}
.homegrid.withchat{grid-template-rows:auto auto minmax(0,1fr) auto}
@media (min-width:901px){.homegrid .grid3{grid-template-columns:repeat(3,minmax(0,1fr))}}.hg-hero{grid-column:1;grid-row:1}.hg-sales{grid-column:1;grid-row:2}.hg-panels{grid-column:1;grid-row:3;align-items:stretch}.hg-chat{grid-column:1;grid-row:4;margin:0}
.hg-aside{grid-column:2;grid-row:1 / -1;max-width:none;display:flex;flex-direction:column;gap:14px;min-height:0}
.hg-panels .panel,.hg-aside .panel{overflow:hidden;min-height:0}
.hg-aside .grow{flex:1 1 0}
.homegrid .say{font-size:clamp(19px,min(1.9vw,3.4vh),27px)}@media (max-height:700px){.homegrid .hero-card{padding:14px 20px}.homegrid .say{margin-top:4px}.homegrid .panel{padding:12px 16px}.homegrid .sale3 .p{font-size:21px}.homegrid .sale3 .c{font-size:17px}.homegrid .li{padding:5px 0;font-size:13px}.app{padding:16px;gap:14px}.side{top:16px;height:calc(100vh - 32px)}.app.fit .content{height:calc(100vh - 32px)!important}.side a,.side summary{padding:7px 12px}}
.homegrid .hero-card{padding:18px 24px}.homegrid .li>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cut{display:none!important}.homegrid .sale3{padding:12px 16px}.homegrid .sale3 .p{font-size:24px}.homegrid .li{padding:7px 0}
@media (min-width:901px) and (min-height:560px){.app.fit{height:100vh;overflow:hidden}.app.fit .content{display:flex;flex-direction:column;height:calc(100vh - 44px)}
  .app.fit main{flex:1 1 0;min-height:0;display:flex;flex-direction:column}.app.fit .homegrid{flex:1 1 0;min-height:0}.app.fit footer{display:none}.app.fit .note{flex:none}}
@media (max-width:1100px){.homegrid{grid-template-columns:minmax(0,1fr);grid-template-rows:none!important}.app.fit main,.app.fit .homegrid{flex:none!important}.app.fit footer{display:block!important}.hg-aside .grow{flex:none}.hg-aside{grid-column:1;grid-row:auto}.hg-hero,.hg-sales,.hg-panels,.hg-chat{grid-column:1;grid-row:auto}.app.fit{height:auto!important;overflow:visible!important}.app.fit .content{height:auto!important}}
.bare .content{max-width:1200px}
.maplegend{position:absolute;left:20px;top:20px;display:flex;gap:12px;font-size:12px;padding:7px 12px;border-radius:99px;background:rgba(11,18,24,.8);border:1px solid rgba(255,255,255,.14)}
.maplegend i{display:inline-block;width:8px;height:8px;border-radius:99px;margin-right:6px}
.homepin{width:14px;height:14px;border-radius:99px;background:#f6a46b;box-shadow:0 0 0 0 rgba(246,164,107,.7);animation:pin 2s infinite}
@keyframes pin{0%{box-shadow:0 0 0 0 rgba(246,164,107,.7)}100%{box-shadow:0 0 0 18px rgba(246,164,107,0)}}
.maplibregl-popup-content{background:rgba(11,18,24,.94)!important;color:#eef3f5;border:1px solid rgba(255,255,255,.14);border-radius:16px!important;padding:12px 14px!important}
.maplibregl-popup-tip{border-top-color:rgba(11,18,24,.94)!important;border-bottom-color:rgba(11,18,24,.94)!important}
.maplibregl-popup-close-button{color:#a6b6bf}
.daside .routes,.dmain .routes{margin:0}
.calcard .cd{min-height:84px;padding:6px 8px}.calcard .cd .cp{font-size:15px}.cd .cto{font-size:11px;color:#c7d3d9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.calcard .calhead span{padding-bottom:4px}
.chip:has(span){border:0;padding:0;background:none}
.setgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;align-items:stretch}
.setcol{display:flex;flex-direction:column;gap:16px;min-width:0}.setcol .grow{flex:1 1 auto}
.setcol h2{margin:0 0 8px;font-size:16px}
@media (max-width:1000px){.setgrid{grid-template-columns:minmax(0,1fr)}}
.setrow{align-items:center}
.switch{position:relative;flex:none;width:44px;height:26px;padding:0;border-radius:99px;border:0;background:rgba(255,255,255,.16)}
.switch i{position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:99px;background:#c7d3d9;transition:left .15s}
.switch.on{background:var(--sale)}.switch.on i{left:21px;background:#0f171d}
.ticks{display:flex;flex-wrap:wrap;gap:6px}
.tick{display:inline-flex;flex-direction:row;cursor:pointer;color:var(--ink);font-weight:600}.tick input{position:absolute;opacity:0;pointer-events:none}
.tick span{padding:7px 13px;border-radius:99px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);font-size:13px;user-select:none}
.tick span small{color:var(--muted);font-weight:500;margin-left:2px}
.tick input:checked+span{background:#eef3f5;color:#0f171d;border-color:#eef3f5}.tick input:checked+span small{color:#4a5a63}
.tick input:focus-visible+span{outline:2px solid #fff}
.seg{display:flex;padding:4px;border-radius:99px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1)}
.seg label{flex:1;flex-direction:row;color:var(--ink);font-size:13px}.seg input{position:absolute;opacity:0}
.seg span{flex:1;text-align:center;padding:7px 10px;border-radius:99px;cursor:pointer}.seg input:checked+span{background:#eef3f5;color:#0f171d}
.danger-zone{margin-top:12px}
.js .note.flash{display:none}
.js form[data-dirty] .savebtn{display:none}
.mine{color:#9fd4ff}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px}.two .card{margin:0}
.claude-hero{display:flex;gap:18px;align-items:center}
.addsteps{margin:0;padding-left:20px}.addsteps li{margin:0 0 10px}
.copyrow{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}
.copyrow code{flex:1;min-width:0;overflow-wrap:anywhere;padding:9px 12px;border-radius:10px;background:rgba(255,255,255,.07);font-size:13px}
.asks li{color:#dbe7ff}
.ann{position:fixed;inset:0;z-index:120;display:none;place-items:center;padding:20px;background:rgba(3,6,14,.55);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.ann.show{display:grid;animation:annin .28s ease-out}
@keyframes annin{from{opacity:0}to{opacity:1}}
.ann-card{position:relative;width:min(420px,100%);padding:26px 24px 22px;border-radius:24px;text-align:center;
  background:linear-gradient(160deg,rgba(30,48,92,.92),rgba(10,16,34,.94));border:1px solid rgba(255,255,255,.12);box-shadow:0 30px 80px rgba(0,0,0,.5)}
.ann-card .ann-icons{display:flex;justify-content:center;align-items:center;gap:12px;margin-bottom:14px}
.ann-card .ann-icons img,.ann-card .ann-icons svg{width:56px;height:56px;border-radius:14px;display:block}
.ann-card .ann-plus{color:rgba(255,255,255,.45);font-size:22px}
.ann-card .ann-tag{display:inline-block;font-size:12px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#7cc4ff;margin-bottom:6px}
.ann-card h2{margin:0 0 8px;font-size:23px;letter-spacing:-.02em}
.ann-card p{margin:0 0 16px;color:rgba(230,238,255,.75);font-size:15px;line-height:1.5}
.ann-card .ann-try{margin:0 0 18px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,.06);font-size:14px;color:#dbe7ff;text-align:left}
.ann-card .ann-row{display:flex;gap:10px}.ann-card .ann-row .btn{flex:1;justify-content:center}
.ann-x{position:absolute;top:10px;right:12px;background:none;border:0;color:rgba(255,255,255,.5);font-size:24px;line-height:1;cursor:pointer;padding:6px}
.toast{position:fixed;left:50%;bottom:24px;transform:translate(-50%,20px);opacity:0;pointer-events:none;z-index:100;padding:11px 18px;border-radius:99px;background:rgba(14,21,28,.96);border:1px solid rgba(159,227,196,.4);color:#eef3f5;font-weight:600;font-size:14px;box-shadow:0 14px 40px rgba(0,0,0,.45);transition:opacity .2s,transform .2s;max-width:min(560px,90vw);text-align:center}
.toast.show{opacity:1;transform:translate(-50%,0)}.toast.bad{border-color:rgba(242,155,155,.5)}
.savebar{position:fixed;left:50%;bottom:24px;transform:translate(-50%,30px);opacity:0;pointer-events:none;z-index:90;display:flex;align-items:center;gap:10px;padding:8px 8px 8px 18px;border-radius:99px;background:rgba(14,21,28,.96);border:1px solid rgba(255,255,255,.18);box-shadow:0 14px 40px rgba(0,0,0,.45);transition:opacity .2s,transform .2s;font-weight:600;font-size:14px}
.savebar.show{opacity:1;transform:translate(-50%,0);pointer-events:auto}.savebar.show~.toast,.savebar.show+.toast{bottom:84px}
@media (max-height:700px) and (min-width:1001px){.setgrid{gap:12px}.setcol{gap:12px}.setcol .panel{padding:12px 16px}.setcol .li{padding:5px 0;font-size:13px}.setcol h2{margin-bottom:4px;font-size:15px}
  .setcol .tick span{padding:5px 10px;font-size:12px}.setcol .ticks{gap:5px}.setpage-head{padding:12px 20px!important;margin-bottom:12px!important}.setpage-head h1{font-size:19px!important}}.danger-zone summary{cursor:pointer}
.setcol select{min-width:0}
.cols{columns:3 300px;column-gap:16px}.cols.c2{columns:2 380px}
.colitem{break-inside:avoid;margin:0 0 16px;display:block}.colitem h2{margin:0 0 6px;font-size:16px}
.panel .card,.panel .routes{background:transparent;border:0;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;padding:0;margin:10px 0 0;border-radius:0}
.split{display:flex;gap:20px;min-height:calc(100vh - 120px);align-items:stretch}
.pitch{flex:1 1 0;border-radius:28px;padding:36px;display:flex;flex-direction:column;gap:16px}.pitch .logo{padding:0}
.pitch-h{font-size:40px;line-height:1.15;max-width:16ch;margin:18px 0 0}.pitch-p{font-size:16px;color:#c7d3d9;max-width:44ch;margin:0}
.pitch-list{max-width:420px}
.formside{flex:0 1 480px;border-radius:28px;padding:40px;display:flex;flex-direction:column;justify-content:center}
.formside .card{background:transparent;border:0;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;padding:0}
.formside .onboard{max-width:none}
@media (max-width:860px){.split{flex-direction:column}.pitch{display:none}.formside{padding:26px 20px;flex:1 1 auto}}
.dealtable{padding:6px 18px}.dt{display:grid;grid-template-columns:1.7fr 1fr 1.1fr .9fr 1.1fr .6fr;gap:10px;align-items:center;padding:9px 0;border-top:1px solid rgba(255,255,255,.08);text-decoration:none;color:var(--ink);font-size:14px}
.dt.head{border-top:0;font-size:12px;color:var(--muted)}a.dt:hover{background:rgba(255,255,255,.03)}
@media (max-width:760px){.dt{grid-template-columns:1.6fr 1fr .8fr}.dt>span:nth-child(3),.dt>span:nth-child(5),.dt>span:nth-child(2){display:none}}
.subnav{display:flex;gap:4px;border-bottom:1px solid var(--line);margin:-6px 0 18px;overflow-x:auto}
.subnav a{padding:10px 12px;font-weight:600;font-size:15px;color:var(--muted);text-decoration:none;border-bottom:2px solid transparent;margin-bottom:-1px;white-space:nowrap}
.subnav a.on{color:var(--ink);border-bottom-color:var(--ink)}
.pill-status{font-weight:700;padding:2px 10px;border-radius:999px;font-size:13px}
.pill-status.on{background:var(--sale-soft);color:var(--sale)}.pill-status.off{background:var(--warn-soft);color:var(--warn)}
.looking dl{display:grid;grid-template-columns:110px 1fr;gap:10px 14px;margin:12px 0 0}.looking dt{color:var(--muted);font-size:14px}
.looking dd{margin:0;font-size:15px}.tags{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.tag{font-size:12px;font-weight:600;padding:3px 9px;border-radius:999px;background:var(--soft);color:var(--ink)}
@media (max-width:520px){.looking dl{grid-template-columns:1fr;gap:2px}.looking dd{margin-bottom:10px}}
.quick{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-top:26px}
.quick .card{margin:0;display:flex;flex-direction:column;gap:2px;text-decoration:none;color:var(--ink)}
.regions{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:12px}
.region{border-radius:22px;padding:14px;text-decoration:none;color:var(--ink);display:flex;flex-direction:column;gap:2px}
.region b{font-size:17px}.region .from{font-size:22px;font-weight:800;letter-spacing:-.02em}.region:hover{border-color:var(--muted)}
.feature-deal{margin-top:22px}
.hero-grid{display:grid;grid-template-columns:1.2fr 1fr;gap:28px;align-items:center}
@media (max-width:820px){.hero-grid{grid-template-columns:1fr}}
.signin-wrap{max-width:460px;margin:10px auto 0}
.list{padding-left:20px;line-height:1.7}.list li{margin:2px 0}
.nobadge{font-size:13px;color:var(--muted);margin-top:12px}
/* filters */
.pills{display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;scrollbar-width:none;margin:0 -16px;padding-left:16px;padding-right:16px}
.pills::-webkit-scrollbar{display:none}
.pill{white-space:nowrap;font-size:14px;font-weight:600;padding:7px 13px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:var(--ink);text-decoration:none}
.pill.on{background:var(--ink);border-color:var(--ink);color:#0f171d}
.filters{display:flex;gap:8px;margin:10px 0 4px;align-items:center}.filters select{width:auto;flex:1;min-width:0;padding:8px 10px;font-size:14px}
.stat{display:flex;gap:14px;flex-wrap:wrap;font-size:13px;color:var(--muted);margin:2px 0 12px}
/* fare cards */
.fares{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px;margin-top:12px}
.fare{border-radius:22px;padding:14px 16px;display:flex;flex-direction:column;gap:8px;text-decoration:none;color:var(--ink)}
.fare:hover{border-color:var(--muted)}
.fare .head{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}
.fare .to{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
.fare .city{font-size:20px;font-weight:750;line-height:1.15}
.fare .price{font-size:24px;font-weight:800;text-align:right;line-height:1}
.fare .was{font-size:13px;color:var(--muted);text-decoration:line-through;text-align:right}
.fare .meta{font-size:13px;color:var(--muted);line-height:1.45}
.fare .go{font-size:14px;font-weight:600;color:var(--muted)}
.avgline{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--muted);border-top:1px solid var(--line);padding-top:8px}
.avgline b{color:var(--ink);font-size:14px}.avgline .save{margin-left:auto;font-weight:600;color:var(--sale)}
.avgline.big{margin-top:12px;font-size:14px}.avgline.big b{font-size:16px}
.badge{display:inline-block;white-space:nowrap;font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px;background:var(--soft);color:var(--muted)}
.badge.sale{background:var(--sale-soft);color:var(--sale)}.badge.good{background:var(--warn-soft);color:var(--warn)}
.fare.sale{border-color:var(--sale)}.fare.sale .price{color:var(--sale)}
.empty{text-align:center;padding:28px 16px}
/* settings */
.chips{display:flex;flex-wrap:wrap;gap:8px}
.chip{flex-direction:row;align-items:center;gap:6px;font-weight:500;border:1px solid var(--line);border-radius:999px;padding:6px 12px;background:var(--bg);font-size:14px}
.chip:has(input:checked){border-color:var(--ink);background:var(--soft)}
.routes{border-radius:22px;overflow:hidden;margin:10px 0}
.routes details{border-top:1px solid var(--line)}.routes details:first-child{border-top:0}
.routes summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 16px}
.routes summary::-webkit-details-marker{display:none}
.routes summary .chev{color:var(--muted);transition:transform .15s}.routes details[open] .chev{transform:rotate(90deg)}
.routes form{padding:0 16px 16px}.routes .paused{opacity:.55}
.group{font-size:12px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted);font-weight:700;padding:10px 16px 6px;background:var(--soft);border-top:1px solid var(--line)}
.group:first-child{border-top:0}
.rpacks{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin-top:12px}.pack{display:flex;flex-direction:column;gap:6px;margin:0;padding:14px;border-radius:16px;background:var(--soft);border:1px solid var(--line)}.pack button{align-self:flex-start}
@media (max-width:700px){.rpacks{display:flex;overflow-x:auto;scroll-snap-type:x proximity;margin:12px -18px 0;padding:0 18px 4px}.pack{flex:0 0 210px;scroll-snap-align:center}}
.fold>summary,.others>summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px}.fold>summary::-webkit-details-marker,.others>summary::-webkit-details-marker{display:none}.fold>summary h2{margin:0}
.fold>summary .chev,.others>summary .chev{color:var(--muted);transition:transform .15s}.fold[open]>summary .chev,.others[open]>summary .chev{transform:rotate(90deg)}
.others{border-top:1px solid var(--line)}.others>summary{padding:12px 0}.others form{padding-bottom:8px}.oa{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:4px 0}.plus{width:40px;height:40px;padding:0;border-radius:99px;font-size:20px;line-height:1;flex:none}[hidden]{display:none!important}
@media (max-width:900px){.rdash .daside{order:-1}}
/* landing */
.hero{padding:18px 0 4px}.eyebrow{font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--muted)}
.display{font-family:"Space Grotesk",Inter,sans-serif;font-weight:600;font-size:clamp(32px,6vw,52px);line-height:1.04;letter-spacing:-.03em;margin:10px 0 14px;max-width:16ch}
.lede.big{font-size:18px;max-width:60ch}
.btn.big,button.big{padding:14px 22px;font-size:16px;border-radius:12px}
.stats{display:flex;gap:28px;flex-wrap:wrap;margin-top:26px}.stats div{display:flex;flex-direction:column}
.stats b{font-size:28px;letter-spacing:-.02em}.stats span{font-size:13px;color:var(--muted)}
.steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.steps .card{margin:0}.steps p{margin:6px 0 0;font-size:15px}
.num{width:30px;height:30px;border-radius:999px;background:var(--btn);color:var(--btn-ink);display:flex;align-items:center;justify-content:center;font-weight:800;margin-bottom:10px}
.features{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px 24px}
.features div{display:flex;flex-direction:column;gap:2px}.features span{font-size:15px}
.signup{margin-top:42px;padding:22px}.packs{border:0;padding:0;margin:0;display:flex;flex-direction:column;gap:8px}
.packs legend{font-weight:600;font-size:14px;margin-bottom:6px;padding:0}
.hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
.lost{margin-top:14px}.lost summary{cursor:pointer;color:var(--muted)}
.faq details{border-top:1px solid var(--line);padding:12px 0}.faq summary{cursor:pointer;font-weight:600}.faq p{color:var(--muted);margin:8px 0 0}
/* route page */
.bigprice{font-size:40px;font-weight:850;letter-spacing:-.02em;line-height:1.05}.bigprice.sale,.salecolor{color:var(--sale)}
.homegrid{display:grid;grid-template-columns:minmax(0,1fr) clamp(270px,24vw,340px);grid-template-rows:auto auto minmax(0,1fr);gap:14px}
.homegrid.withchat{grid-template-rows:auto auto minmax(0,1fr) auto}
@media (min-width:901px){.homegrid .grid3{grid-template-columns:repeat(3,minmax(0,1fr))}}.hg-hero{grid-column:1;grid-row:1}.hg-sales{grid-column:1;grid-row:2}.hg-panels{grid-column:1;grid-row:3;align-items:stretch}.hg-chat{grid-column:1;grid-row:4;margin:0}
.hg-aside{grid-column:2;grid-row:1 / -1;max-width:none;display:flex;flex-direction:column;gap:14px;min-height:0}
.hg-panels .panel,.hg-aside .panel{overflow:hidden;min-height:0}
.hg-aside .grow{flex:1 1 0}
.homegrid .say{font-size:clamp(19px,min(1.9vw,3.4vh),27px)}@media (max-height:700px){.homegrid .hero-card{padding:14px 20px}.homegrid .say{margin-top:4px}.homegrid .panel{padding:12px 16px}.homegrid .sale3 .p{font-size:21px}.homegrid .sale3 .c{font-size:17px}.homegrid .li{padding:5px 0;font-size:13px}.app{padding:16px;gap:14px}.side{top:16px;height:calc(100vh - 32px)}.app.fit .content{height:calc(100vh - 32px)!important}.side a,.side summary{padding:7px 12px}}
.homegrid .hero-card{padding:18px 24px}.homegrid .sale3{padding:12px 16px}.homegrid .sale3 .p{font-size:24px}.homegrid .li{padding:7px 0}
@media (min-width:901px) and (min-height:560px){.app.fit{height:100vh;overflow:hidden}.app.fit .content{display:flex;flex-direction:column;height:calc(100vh - 44px)}
  .app.fit main{flex:1 1 0;min-height:0;display:flex;flex-direction:column}.app.fit .homegrid{flex:1 1 0;min-height:0}.app.fit footer{display:none}.app.fit .note{flex:none}}
@media (max-width:1100px){.homegrid{grid-template-columns:minmax(0,1fr);grid-template-rows:none!important}.app.fit main,.app.fit .homegrid{flex:none!important}.app.fit footer{display:block!important}.hg-aside .grow{flex:none}.hg-aside{grid-column:1;grid-row:auto}.hg-hero,.hg-sales,.hg-panels,.hg-chat{grid-column:1;grid-row:auto}.app.fit{height:auto!important;overflow:visible!important}.app.fit .content{height:auto!important}}
.bare .content{max-width:1200px}
.maplegend{position:absolute;left:20px;top:20px;display:flex;gap:12px;font-size:12px;padding:7px 12px;border-radius:99px;background:rgba(11,18,24,.8);border:1px solid rgba(255,255,255,.14)}
.maplegend i{display:inline-block;width:8px;height:8px;border-radius:99px;margin-right:6px}
.homepin{width:14px;height:14px;border-radius:99px;background:#f6a46b;box-shadow:0 0 0 0 rgba(246,164,107,.7);animation:pin 2s infinite}
@keyframes pin{0%{box-shadow:0 0 0 0 rgba(246,164,107,.7)}100%{box-shadow:0 0 0 18px rgba(246,164,107,0)}}
.maplibregl-popup-content{background:rgba(11,18,24,.94)!important;color:#eef3f5;border:1px solid rgba(255,255,255,.14);border-radius:16px!important;padding:12px 14px!important}
.maplibregl-popup-tip{border-top-color:rgba(11,18,24,.94)!important;border-bottom-color:rgba(11,18,24,.94)!important}
.maplibregl-popup-close-button{color:#a6b6bf}
.daside .routes,.dmain .routes{margin:0}
.calcard .cd{min-height:84px;padding:6px 8px}.calcard .cd .cp{font-size:15px}.cd .cto{font-size:11px;color:#c7d3d9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.calcard .calhead span{padding-bottom:4px}
.cols{columns:3 300px;column-gap:16px}.cols.c2{columns:2 380px}
.colitem{break-inside:avoid;margin:0 0 16px;display:block}.colitem h2{margin:0 0 6px;font-size:16px}
.panel .card,.panel .routes{background:transparent;border:0;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;padding:0;margin:10px 0 0;border-radius:0}
.split{display:flex;gap:20px;min-height:calc(100vh - 120px);align-items:stretch}
.pitch{flex:1 1 0;border-radius:28px;padding:36px;display:flex;flex-direction:column;gap:16px}.pitch .logo{padding:0}
.pitch-h{font-size:40px;line-height:1.15;max-width:16ch;margin:18px 0 0}.pitch-p{font-size:16px;color:#c7d3d9;max-width:44ch;margin:0}
.pitch-list{max-width:420px}
.formside{flex:0 1 480px;border-radius:28px;padding:40px;display:flex;flex-direction:column;justify-content:center}
.formside .card{background:transparent;border:0;box-shadow:none;-webkit-backdrop-filter:none;backdrop-filter:none;padding:0}
.formside .onboard{max-width:none}
@media (max-width:860px){.split{flex-direction:column}.pitch{display:none}.formside{padding:26px 20px;flex:1 1 auto}}
.dealtable{padding:6px 18px}.dt{display:grid;grid-template-columns:1.7fr 1fr 1.1fr .9fr 1.1fr .6fr;gap:10px;align-items:center;padding:9px 0;border-top:1px solid rgba(255,255,255,.08);text-decoration:none;color:var(--ink);font-size:14px}
.dt.head{border-top:0;font-size:12px;color:var(--muted)}a.dt:hover{background:rgba(255,255,255,.03)}
@media (max-width:760px){.dt{grid-template-columns:1.6fr 1fr .8fr}.dt>span:nth-child(3),.dt>span:nth-child(5),.dt>span:nth-child(2){display:none}}
.verdict{border-radius:18px;padding:12px 16px;margin:12px 0;font-size:15px}
.verdict.good{background:var(--sale-soft)}.verdict.good b{color:var(--sale)}
.verdict.wait{background:var(--warn-soft)}.verdict.wait b{color:var(--warn)}
.verdict.rising{background:var(--danger-soft)}.verdict.rising b{color:var(--danger)}
.chart{width:100%;height:auto;display:block}.chart .line{fill:none;stroke:var(--ink);stroke-width:2.5;stroke-linejoin:round}
.chart .area{fill:var(--soft);opacity:.8}.chart .dot{fill:var(--ink)}.chart .band{fill:var(--band)}
.chart .typ{stroke:var(--muted);stroke-dasharray:5 4}.chart .grid{stroke:var(--line)}.chart .lbl{font-size:12px;fill:var(--muted)}
.dates{padding:4px 16px}.daterow{display:flex;justify-content:space-between;gap:12px;padding:11px 0;border-top:1px solid var(--line);color:var(--ink);text-decoration:none}
.daterow:first-child{border-top:0}
.toggle{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--line)}
.toggle:first-child{border-top:0;padding-top:0}.toggle:last-child{padding-bottom:0}

/* calendar */
.cal{margin:6px 0}.calhead,.calgrid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px}
.calhead span{font-size:12px;color:var(--muted);text-align:center;font-weight:600}
.cd{min-height:58px;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);padding:4px 5px;display:flex;flex-direction:column;gap:1px;text-decoration:none;color:var(--ink);overflow:hidden}
.cd.empty{background:transparent;border:0}.cd.past{opacity:.4}.cd .dn{font-size:12px;font-weight:700}
.cd .cp{font-size:12px;font-weight:700}.cd .ch,.cd .cb,.cd .cw{font-size:10px;line-height:1.2;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cd .cb{color:var(--ink);font-weight:700}.cd.t1{background:var(--sale-soft)}.cd.t1 .cp{color:var(--sale)}.cd.t3 .cp{color:var(--muted)}
.cd.brk{box-shadow:inset 0 -4px 0 var(--warn)}.cd.onsale{border-color:var(--sale)}.cd.sel{outline:2px solid var(--ink);outline-offset:1px}
a.cd:hover{border-color:var(--muted)}
.calmonths{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px}.calmonth b{display:block;margin-bottom:4px}
.calmonths .cd{min-height:44px}.calnav{margin:12px 0 6px}
.legend{display:flex;gap:14px;flex-wrap:wrap;margin:8px 0 14px}.legend span{display:flex;align-items:center;gap:6px}
.lg{display:inline-block;width:14px;height:14px;border-radius:4px;border:1px solid var(--line)}.lg.t1{background:var(--sale-soft)}
.lg.brk{box-shadow:inset 0 -4px 0 var(--warn)}.lg.sale{border-color:var(--sale);border-width:2px}
/* bars and weather */
.bars{display:flex;gap:6px;align-items:flex-end;height:170px}.bar{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;gap:4px}
.bar i{display:block;width:100%;background:var(--soft);border-radius:6px 6px 2px 2px}.bar.low i{background:var(--sale)}.bv{font-size:11px;color:var(--muted)}.bl{font-size:12px;color:var(--muted)}
.wx{display:grid;grid-template-columns:repeat(6,1fr);gap:10px}.wx div{display:flex;flex-direction:column;align-items:center}.wx b{font-size:18px}
@media (max-width:520px){.wx{grid-template-columns:repeat(4,1fr)}.cd{min-height:50px;padding:3px}.cd .cp{font-size:11px}}
/* chat */
.chatlog{display:flex;flex-direction:column;gap:8px;margin:10px 0}.msg{max-width:85%;padding:10px 14px;border-radius:16px;white-space:pre-wrap;font-size:15px}
.msg.me{align-self:flex-end;background:var(--btn);color:var(--btn-ink)}.msg.bot{align-self:flex-start;background:rgba(255,255,255,.08);border:1px solid var(--line)}.msg.wait{opacity:.6}
.chatbox{display:flex;gap:8px;position:sticky;bottom:8px}.chatbox input{flex:1}
.chatpanel{border-radius:26px;padding:22px 24px;display:flex;flex-direction:column;gap:10px;min-height:calc(100vh - 140px)}
.chatpanel .chatlog{flex:1 0 auto;margin:8px 0;padding-right:4px}.chatpanel .msg{max-width:min(85%,760px);font-size:16px;line-height:1.5}
.chatpanel .askrow{position:sticky;bottom:12px;background:rgba(18,26,34,.88);-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px)}
@media (min-width:1101px) and (min-height:560px){.app.fit .chatpage{flex:1 1 0;min-height:0;display:flex;flex-direction:column}
  .app.fit .chatpanel{flex:1 1 0;min-height:0}.app.fit .chatpanel .chatlog{flex:1 1 0;min-height:0;overflow-y:auto}}
@media (max-width:1100px){.chatpanel .msg{scroll-margin-top:84px}}
.codebox{font-size:28px;letter-spacing:.3em;text-align:center}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.chip{display:inline-flex;cursor:pointer}.chip input{position:absolute;opacity:0;pointer-events:none}
.chip span{padding:9px 14px;border:1px solid rgba(255,255,255,.14);border-radius:999px;background:rgba(255,255,255,.05);font-weight:600;font-size:15px;user-select:none}
.chip input:checked+span{background:var(--btn);color:var(--btn-ink);border-color:var(--btn)}.chip input:focus-visible+span{outline:2px solid var(--ink)}
.chips.big .chip span{padding:13px 18px;font-size:16px}
.onboard{max-width:560px;margin:0 auto}.onboard h1{margin:4px 0 14px}.onboard .step{margin-bottom:16px}
.progress{height:6px;border-radius:99px;background:var(--soft);overflow:hidden;margin:6px 0 22px}.progress i{display:block;height:100%;background:var(--sale);transition:width .25s}
.obnav{margin-top:10px}html:not(.js) .obnav{display:none}
`;
