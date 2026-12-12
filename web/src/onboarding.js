// Step-by-step sign-up at /start. One form; with JavaScript it shows one question at a time,
// without it everything shows at once and still works. Posts to /signup.
//   1 home airport (and nearby airports)   2 places you'd go   3 when you can travel (and school)
//   4 airlines (strict, with an optional bar for other airlines)   5 how often   6 name and email
import PLACES_DATA from "../../data/places.json";
import { AIRLINES, ALERT_MODES, CITY, NEARBY, OTHER_PCTS, PICK_GROUPS, SIGNUP_ORIGINS, WINDOWS, regionOf } from "./data.js";
import { SCHOOLS, SCHOOL_KEYS } from "./schools.js";
import { esc, page, authSplit } from "./ui.js";

const VIBES = PLACES_DATA.vibes;
export const NIGHTS = { us: [3, 5], canada: [3, 6], caribbean: [4, 7], latam: [4, 8], europe: [5, 10], asia: [7, 14], other: [7, 14] };

// Routes for the vibes someone picked: places matching more of their vibes first, up to `max`
export function vibeRoutes(origin, vibes, max = 30) {
  const scored = Object.entries(PLACES_DATA.places)
    .filter(([c]) => c !== origin)
    .map(([c, p], i) => [c, p.vibes.filter((v) => vibes.includes(v)).length, i])
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[2] - b[2]);
  return scored.slice(0, max).map(([c]) => [c, ...(NIGHTS[regionOf(c)] || NIGHTS.other)]);
}

export function startPage(url, signupsOpen) {
  const msg = url.searchParams.get("m");
  if (!signupsOpen) return page("Get started: Seatdip", `<h1>Sign-ups are closed for the moment</h1><p class="lede">Everything is still free to browse. <a href="/deals">See today's deals</a>.</p>`);
  const origins = [...SIGNUP_ORIGINS].sort((a, b) => (CITY[a] || a).localeCompare(CITY[b] || b));
  const body = `
    <div class="onboard">
      ${msg ? `<div class="note">${esc(msg)}</div>` : ""}
      <div class="progress" aria-hidden="true"><i style="width:17%"></i></div>
      <form method="post" action="/signup" id="ob">
        <input type="hidden" name="flow" value="start">
        <section class="step" data-step="1">
          <p class="eyebrow">Step 1 of 6</p>
          <h1>Where do you fly from?</h1>
          <label>Home airport <select name="origin" id="origin">${origins.map((c) => `<option value="${c}"${c === "ATL" ? " selected" : ""}>${esc(CITY[c] || c)} (${c})</option>`).join("")}</select></label>
          <label class="inline" style="margin-top:12px"><input type="checkbox" name="nearby_on" value="1" checked>
            <span>Also check airports within about 4 hours' drive <span class="muted small" id="nearbyList"></span></span></label>
          <p class="muted small">Seatdip only tells you about a nearby airport when it's at least $150 cheaper than flying from home.</p>
        </section>
        <section class="step" data-step="2">
          <p class="eyebrow">Step 2 of 6</p>
          <h1>Where would you actually go?</h1>
          <p class="muted">Pick the places you'd book. We only email you about these. You can add more later.</p>
          ${PICK_GROUPS.map(([g, xs]) => `<p class="eyebrow" style="margin:14px 0 0">${esc(g)}</p>
          <div class="chips">${xs.map(([c, n]) => `<label class="chip"><input type="checkbox" name="dest" value="${c}"><span>${esc(n)}</span></label>`).join("")}</div>`).join("")}
          <p class="muted small" style="margin-top:12px">Skip this and you get a starter mix: New York, Los Angeles, Las Vegas, Miami, Cancún and London.</p>
        </section>
        <section class="step" data-step="3">
          <p class="eyebrow">Step 3 of 6</p>
          <h1>When can you travel?</h1>
          <p class="muted">We only email about trips in these windows. Everything else still shows on the site.</p>
          <div class="chips">${WINDOWS.map(([k, n, sub]) => `<label class="chip" title="${esc(sub)}"><input type="checkbox" name="window" value="${k}"${k === "any" ? " checked" : ""}><span>${esc(n)}</span></label>`).join("")}</div>
          <p class="muted small">Summer is May to mid-August, winter break mid-December to early January, spring break a week in March, long weekends Thursday or Friday out and back within 4 nights.</p>
          <label style="margin-top:12px">In school? Use your exact break dates (optional) <select name="school" id="school"><option value="">Not in school, or skip</option>${SCHOOL_KEYS.map((k) => `<option value="${k}">${esc(SCHOOLS[k].full)}</option>`).join("")}</select></label>
        </section>
        <section class="step" data-step="4">
          <p class="eyebrow">Step 4 of 6</p>
          <h1>Which airlines do you fly?</h1>
          <p class="muted">Pick yours and Seatdip only shows and sends sales on them. Skip for any airline.</p>
          <div class="chips">${AIRLINES.slice(0, 12).map(([c, n]) => `<label class="chip"><input type="checkbox" name="airline" value="${c}"><span>${esc(n)}</span></label>`).join("")}</div>
          <label class="inline" style="margin-top:14px"><input type="checkbox" name="others_on" value="1">
            <span>Also tell me about other airlines' sales when they're at least
            <select name="others_pct" style="display:inline-block;width:auto;margin:0 4px">${OTHER_PCTS.map((n) => `<option value="${n}"${n === 40 ? " selected" : ""}>${n}%</option>`).join("")}</select> off</span></label>
          <label class="inline" style="margin-top:10px"><input type="checkbox" name="nonstop" value="1"> <span>Nonstop flights only</span></label>
        </section>
        <section class="step" data-step="5">
          <p class="eyebrow">Step 5 of 6</p>
          <h1>How often should we email you?</h1>
          ${ALERT_MODES.map(([k, n, sub]) => `<label class="inline card" style="margin:10px 0 0;padding:14px"><input type="radio" name="alert_mode" value="${k}"${k === "all" ? " checked" : ""}>
            <span><b>${esc(n)}</b>${k === "all" ? ' <span class="muted small">(recommended)</span>' : ""}<br><span class="muted small">${esc(sub)}</span></span></label>`).join("")}
          <p class="muted small" style="margin-top:12px">Got the iPhone app? Sales come as notifications too.</p>
        </section>
        <section class="step" data-step="6">
          <p class="eyebrow">Step 6 of 6</p>
          <h1>Where should alerts go?</h1>
          <label>First name <input name="name" required maxlength="40" autocomplete="given-name"></label>
          <label style="margin-top:10px">Email <input name="email" type="email" required maxlength="120" autocomplete="email"></label>
          <input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
          <p class="muted small">No password. We email you a link to confirm, and it works as your login. <a href="/privacy">Privacy</a></p>
          <button class="big" type="submit">Start my alerts</button>
        </section>
        <div class="row between nowrap obnav">
          <button type="button" class="ghost" id="back">Back</button>
          <button type="button" id="next">Next</button>
        </div>
      </form>
      <p class="muted small" style="text-align:center;margin-top:18px">Already signed up? <a href="/signin">Sign in</a></p>
    </div>
    <script>
    (function(){var f=document.getElementById("ob"),steps=[].slice.call(f.querySelectorAll(".step")),i=0,bar=document.querySelector(".progress i"),
      back=document.getElementById("back"),next=document.getElementById("next"),near=${JSON.stringify(Object.fromEntries(Object.entries(NEARBY).map(([k, v]) => [k, v.filter(([, h]) => h <= 4).map(([c]) => CITY[c] || c)])))};
      function show(){steps.forEach(function(s,j){s.style.display=j===i?"block":"none"});bar.style.width=Math.round((i+1)*100/steps.length)+"%";
        back.style.visibility=i?"visible":"hidden";next.style.display=i===steps.length-1?"none":"inline-block";window.scrollTo(0,0)}
      function nl(){var l=near[document.getElementById("origin").value]||[];document.getElementById("nearbyList").textContent=l.length?"("+l.join(", ")+")":"(none close by)"}
      document.getElementById("origin").onchange=nl;nl();
      var wins=[].slice.call(f.querySelectorAll("input[name=window]"));wins.forEach(function(w){w.onchange=function(){if(w.value==="any"&&w.checked)wins.forEach(function(o){if(o!==w)o.checked=false});else if(w.checked)wins.forEach(function(o){if(o.value==="any")o.checked=false})}});
      next.onclick=function(){if(i<steps.length-1){i++;show()}};back.onclick=function(){if(i){i--;show()}};
      document.documentElement.classList.add("js");show()})();
    </script>`;
  return page("Get started: Seatdip", authSplit(body), { active: "signup", bare: true, description: "Set up free flight sale alerts in a minute." });
}
