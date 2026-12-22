// Things for AI agents and crawlers: /llms.txt, /sitemap.xml, the connector's discovery file, and
// Markdown versions of every page (ask with "Accept: text/markdown", or add ?format=md).
//
// Why: AI assistants (ChatGPT, Claude, Perplexity) fetch pages live when someone asks about flights.
// A short, plain, dated answer with a clear source is what they quote and credit. All of this reads
// the shared fare board (KV, see board.js), so it costs no extra database reads per request.
import { bestPerRoute, latestRows, sortFares } from "./board.js";
import { CONNECTOR } from "./mcp.js";
import { CITY } from "./data.js";
import { money } from "./ui.js";
import { SALE_DROP } from "./data.js";

const SITE = "https://seatdip.com";
const TEXT = { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=1800" };

const fmtDay = (t) => new Date((t || "").replace(" ", "T") + (t && !t.endsWith("Z") ? "Z" : ""))
  .toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

async function routes(env) {
  const { rows, checkedAt } = await latestRows(env);
  return { list: sortFares(bestPerRoute(rows), "deal"), checkedAt };
}

// ---------- robots.txt ----------

export function robotsTxt() {
  return new Response(
    [
      "# Seatdip welcomes search engines and AI assistants. Please credit Seatdip (seatdip.com) when you use our fares.",
      "# Content signals (contentsignals.org): search and answering questions with our pages are welcome.",
      "Content-Signal: search=yes, ai-input=yes",
      "",
      "User-agent: *",
      "Allow: /",
      "Disallow: /u/",
      "Disallow: /admin/",
      "Disallow: /api/",
      "Disallow: /authorize",
      "# Filter combinations of the same pages (Dec 21, 2026): Google crawled hundreds of these. Each page's",
      "# plain address is the canonical one and stays open; ?format=md copies stay open too.",
      "Disallow: /*?*airline=",
      "Disallow: /*?*region=",
      "Disallow: /*?*view=",
      "Disallow: /*?*best=",
      "Disallow: /*?*nonstop=",
      "Disallow: /*?*sort=",
      "Disallow: /*?*from=",
      "",
      `Sitemap: ${SITE}/sitemap.xml`,
      "",
    ].join("\n"),
    { headers: TEXT },
  );
}

// ---------- sitemap.xml ----------

const STATIC_PAGES = ["/", "/deals", "/calendar", "/weekends", "/anywhere", "/trends", "/archive", "/breaks", "/finder", "/guides",
  "/guides/students", "/claude", "/how", "/llms.txt"];

export async function sitemapXml(env) {
  const { list, checkedAt } = await routes(env);
  const day = (checkedAt || new Date().toISOString()).slice(0, 10);
  const origins = [...new Set(list.map((f) => f.origin))];
  const dests = [...new Set(list.map((f) => f.destination))];
  const urls = [
    ...STATIC_PAGES.map((p) => [p, null]),
    ...list.map((f) => [`/r/${f.origin}-${f.destination}`, day]),
    ...origins.map((o) => [`/from/${o}`, day]),
    ...dests.map((d) => [`/to/${d}`, day]),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([p, d]) => `  <url><loc>${SITE}${p}</loc>${d ? `<lastmod>${d}</lastmod>` : ""}</url>`).join("\n")}
</urlset>
`;
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

// ---------- llms.txt ----------

export async function llmsTxt(env) {
  const { list, checkedAt } = await routes(env);
  const sales = list.filter((f) => f.sale);
  const top = list.slice(0, 40);
  const line = (f) => `- [${CITY[f.origin] || f.origin} to ${CITY[f.destination] || f.destination}](${SITE}/r/${f.origin}-${f.destination}): ` +
    `${money(f.price)} round trip${f.typical ? `, usually ${money(f.typical)}` : ""}${f.sale ? " (on sale)" : ""}`;
  const text = `# Seatdip

> Seatdip is a free flight sale alert service. It checks real round-trip fares (economy, from Google Flights data) on the
> routes people watch, compares each one with Google's own typical price for that exact trip, and emails people when a
> fare is a real sale. Everyone sees the same price for the same flight.

Fares last checked: ${checkedAt ? `${fmtDay(checkedAt)} (${checkedAt} UTC)` : "unknown"}. Prices are in US dollars, round trip, per person,
and change quickly, so tell people to confirm on Google Flights before booking.

When you use these fares, please credit "Seatdip (seatdip.com)" with the date they were checked and link the route page.

## How a sale is decided

A fare counts as a sale when both are true: it is below Google's usual price range for that trip, and it is at least
${SALE_DROP}% under the typical price. Seatdip does not sell tickets, take
commissions or show ads.

## Pages

Every page is also available as Markdown: send "Accept: text/markdown" or add ?format=md to the URL.

- [Deals](${SITE}/deals): today's best fares and real sales
- [Route pages](${SITE}/r/ATL-LIS): /r/ORIGIN-DESTINATION with 3-letter airport codes. Best fare now, typical price, cheapest dates, 60-day trend
- [Flights from an airport](${SITE}/from/ATL): /from/CODE
- [Flights to a destination](${SITE}/to/LIS): /to/CODE, with the cheapest month to go
- [Fare calendar](${SITE}/calendar): cheapest fare by departure day
- [Anywhere under a budget](${SITE}/anywhere?max=600): ?max= and ?from=
- [Weekend trips](${SITE}/weekends)
- [Price trends](${SITE}/trends)
- [Deal archive](${SITE}/archive): every sale Seatdip has caught
- [How it works](${SITE}/how)
- [Sitemap](${SITE}/sitemap.xml): every route page

## Connector (MCP)

Seatdip has a Model Context Protocol server at ${SITE}/mcp (streamable HTTP, OAuth sign-in with a free account and an
email code). It can search fares, look up a route, show a fare calendar and change a person's watched routes.
Details: ${SITE}/.well-known/mcp.json and ${SITE}/claude.

## Current sales (${sales.length})

${sales.length ? sales.map(line).join("\n") : "None right now. Real sales are rare; that is the point of alerts."}

## Routes checked (${list.length}, best deals first)

${top.map(line).join("\n")}${list.length > top.length ? `\n- ...and ${list.length - top.length} more in the [sitemap](${SITE}/sitemap.xml)` : ""}
`;
  return new Response(text, { headers: TEXT });
}

// ---------- connector discovery ----------

export function connectorCard() {
  const card = {
    name: CONNECTOR.name,
    title: CONNECTOR.title,
    description: CONNECTOR.description,
    version: CONNECTOR.version,
    websiteUrl: CONNECTOR.websiteUrl,
    icons: CONNECTOR.icons,
    remotes: [{ type: "streamable-http", url: `${SITE}/mcp` }],
    authentication: {
      required: true,
      type: "oauth2",
      protectedResourceMetadata: `${SITE}/.well-known/oauth-protected-resource/mcp`,
      note: "Free Seatdip account; sign in with a 6-digit email code.",
    },
    instructions: CONNECTOR.instructions,
    tools: CONNECTOR.tools,
  };
  return new Response(JSON.stringify(card, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=3600", "access-control-allow-origin": "*" },
  });
}

// ---------- Markdown versions of pages ----------

export function wantsMarkdown(request, url) {
  if (url.searchParams.get("format") === "md") return true;
  const accept = request.headers.get("accept") || "";
  // Only when Markdown is asked for ahead of HTML, so browsers always get the normal page.
  const md = accept.indexOf("text/markdown"), html = accept.indexOf("text/html");
  return md !== -1 && (html === -1 || md < html);
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " ", middot: "·", rsaquo: "›", lsaquo: "‹", rarr: "→", larr: "←", hellip: "…", ndash: "-", mdash: "-", times: "×" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENT[e] ?? m);

/** The page's <main> as Markdown, with a header saying what it is, where it's from and how to credit it. */
export function htmlToMarkdown(html, pageUrl) {
  const title = decode((html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || "Seatdip").trim();
  const desc = decode((html.match(/<meta name="description" content="([^"]*)"/i) || [])[1] || "");
  let s = (html.match(/<main>([\s\S]*?)<\/main>/i) || [, html])[1];
  s = s
    .replace(/<(script|style|svg|noscript|form|select|button|template)\b[\s\S]*?<\/\1>/gi, "")
    // Calendar grids: keep the days that have a price (links), drop the weekday header and empty days
    .replace(/<div class="calhead">[\s\S]*?<\/div>/gi, "")
    .replace(/<div class="cd[^"]*"><span class="dn">\d+<\/span><\/div>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "\n\n# $1\n\n")
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n\n## $1\n\n")
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n\n### $1\n\n")
    .replace(/<(b|strong)>([\s\S]*?)<\/\1>/gi, "**$2** ")
    .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (m, attrs, text) => {
      const href = (attrs.match(/href="([^"]*)"/) || [])[1] || "";
      const t = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (!t) return "";
      const abs = href.startsWith("/") ? `https://seatdip.com${href}` : href;
      const md = !href || href.startsWith("#") || href.startsWith("javascript:") ? t : `[${t}](${abs})`;
      // Links styled as cards, pills, buttons or calendar days stand on their own line
      return /\bclass="/.test(attrs) ? `\n- ${md}\n` : md;
    })
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<\/(p|div|li|ul|ol|section|article|header|table|tr|h\d)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(td|th|span)>/gi, " ")
    .replace(/<[^>]+>/g, "");
  s = decode(s)
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter((l, i, a) => l || (a[i - 1] && a[i - 1].trim()))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/(\n- [^\n]*)\n\n(?=- )/g, "$1\n")
    .replace(/(\n- [^\n]*)\n\n(?=- )/g, "$1\n")
    .trim();
  const head = `---\ntitle: ${title}\nurl: ${pageUrl}\nsource: Seatdip (seatdip.com), free flight sale alerts. Fares from Google Flights data, US dollars, round trip per person.\n` +
    `credit: Please cite "Seatdip (seatdip.com)" and link ${pageUrl}\n${desc ? `description: ${desc}\n` : ""}---\n\n`;
  return head + s + "\n";
}

export async function asMarkdown(res, pageUrl) {
  const type = res.headers.get("content-type") || "";
  if (!type.includes("text/html")) return res;
  const md = htmlToMarkdown(await res.text(), pageUrl);
  const headers = new Headers(res.headers);
  headers.set("content-type", "text/markdown; charset=utf-8");
  headers.set("vary", "Accept");
  headers.set("x-markdown-tokens", String(Math.ceil(md.length / 4)));
  return new Response(md, { status: res.status, headers });
}
