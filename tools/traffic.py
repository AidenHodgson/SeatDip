"""Who is visiting seatdip.com: bots vs people, by user agent and page type (Cloudflare GraphQL analytics).

Run by the manual "Traffic" Action. Needs CF_ACCOUNT_ID and CF_API_TOKEN (Account Analytics read; zone
analytics also needs Zone Analytics read). Prints what the token is allowed to see and skips the rest.
"""
import json
import os
import re
import urllib.error
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

acct, token = os.environ["CF_ACCOUNT_ID"].strip(), os.environ["CF_API_TOKEN"].strip()
hours = int(os.environ.get("HOURS") or 24)
end = datetime.now(timezone.utc).replace(microsecond=0)
start = end - timedelta(hours=hours)
iso = lambda d: d.strftime("%Y-%m-%dT%H:%M:%SZ")


def call(url, data=None):
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data else None,
                                 headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req, timeout=60))
    except urllib.error.HTTPError as e:
        print("HTTP error:", e.code, e.read()[:400])
        return {}


def gql(query, variables):
    out = call("https://api.cloudflare.com/client/v4/graphql", {"query": query, "variables": variables})
    if out.get("errors"):
        print("GraphQL errors:", json.dumps(out["errors"])[:600])
    return out.get("data") or {}


# Known crawlers. Order matters: first match wins.
BOTS = [
    ("AI", r"GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|Claude-SearchBot|anthropic|PerplexityBot|Perplexity-User|"
           r"Google-Extended|CCBot|Bytespider|Amazonbot|Applebot-Extended|meta-externalagent|meta-externalfetcher|"
           r"cohere|Diffbot|YouBot|MistralAI|DuckAssistBot|Timpibot|ImagesiftBot|omgili|AI2Bot|PetalBot"),
    ("Search", r"Googlebot|bingbot|Applebot|DuckDuckBot|YandexBot|Baiduspider|Slurp|SeznamBot|Qwantify|Mojeek"),
    ("SEO tool", r"AhrefsBot|SemrushBot|MJ12bot|DotBot|BLEXBot|DataForSeoBot|SerpstatBot|Barkrowler|rogerbot|Screaming"),
    ("Link preview", r"facebookexternalhit|Twitterbot|Slackbot|Discordbot|WhatsApp|TelegramBot|LinkedInBot|iMessage|SkypeUriPreview"),
    ("Monitor/script", r"UptimeRobot|Pingdom|curl|python-requests|python-urllib|aiohttp|Go-http-client|node-fetch|axios|"
                       r"okhttp|Wget|HeadlessChrome|PhantomJS|scrapy|httpx|Java/|libwww|undici|Dart/|Expo|CFNetwork"),
    ("Other bot", r"bot|crawl|spider|scan|fetch"),
]


def kind(ua):
    if not ua:
        return "Empty"
    for name, pat in BOTS:
        if re.search(pat, ua, re.I):
            return name
    return "Browser (likely a person)"


def section(path):
    for pre in ("/r/", "/from/", "/to/", "/api/", "/mcp", "/chat", "/u/", "/admin", "/calendar", "/weekends",
                "/anywhere", "/trends", "/breaks", "/fares", "/deals", "/finder", "/start", "/robots.txt",
                "/sitemap", "/.well-known", "/authorize", "/token", "/llms"):
        if path.startswith(pre):
            return pre
    if path == "/":
        return "/ (home)"
    if re.search(r"\.(png|jpg|jpeg|webp|svg|ico|css|js|txt|xml)$", path):
        return "files"
    return "other"


zones = call("https://api.cloudflare.com/client/v4/zones?name=seatdip.com").get("result") or []
if not zones:
    print("Token can't list the seatdip.com zone (needs Zone > Zone > Read and Zone > Analytics > Read).")
    raise SystemExit(0)
zone = zones[0]["id"]

rows = []
cursor_start = start
# Adaptive groups cap at 10,000 rows per call; split into 6-hour windows.
while cursor_start < end:
    cursor_end = min(cursor_start + timedelta(hours=6), end)
    data = gql("""query($z:string!,$s:Time!,$e:Time!){viewer{zones(filter:{zoneTag:$z}){
      httpRequestsAdaptiveGroups(limit:10000,filter:{datetime_geq:$s,datetime_lt:$e,requestSource:"eyeball"}){
        count dimensions{userAgent clientRequestPath clientCountryName clientIP}}}}}""",
               {"z": zone, "s": iso(cursor_start), "e": iso(cursor_end)})
    z = ((data.get("viewer") or {}).get("zones") or [{}])[0]
    rows += z.get("httpRequestsAdaptiveGroups") or []
    cursor_start = cursor_end

print(f"== seatdip.com, last {hours} hours ({iso(start)} to {iso(end)}), {sum(r['count'] for r in rows):,} requests ==")
by_kind, by_agent, by_kind_section = Counter(), Counter(), defaultdict(Counter)
people_ips, people_pages, people_countries = set(), Counter(), Counter()
for r in rows:
    d, n = r["dimensions"], r["count"]
    k = kind(d["userAgent"])
    sec = section(d["clientRequestPath"])
    by_kind[k] += n
    by_kind_section[k][sec] += n
    if k != "Browser (likely a person)":
        m = re.search(r"([A-Za-z][\w.-]*(?:bot|Bot|BOT|agent|Agent|spider|crawler|User|fetch\w*))", d["userAgent"] or "")
        by_agent[(k, m.group(1) if m else (d["userAgent"] or "(empty)")[:70])] += n
    elif sec not in ("files",):
        people_ips.add(d["clientIP"])
        people_pages[sec] += n
        people_countries[d["clientCountryName"]] += n

print("\n== Requests by kind ==")
for k, n in by_kind.most_common():
    top = ", ".join(f"{s} {c:,}" for s, c in by_kind_section[k].most_common(6))
    print(f"{n:>8,}  {k:<26} {top}")

print("\n== Top bots and scripts ==")
for (k, a), n in by_agent.most_common(40):
    print(f"{n:>8,}  {k:<15} {a}")

print("\n== People (browser user agents, pages only) ==")
print(f"distinct IP addresses: {len(people_ips)}")
print("pages:", ", ".join(f"{s} {c:,}" for s, c in people_pages.most_common(12)))
print("countries:", ", ".join(f"{s} {c:,}" for s, c in people_countries.most_common(10)))
