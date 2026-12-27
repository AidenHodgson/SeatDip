# Seatdip: notes for Claude

Seatdip is Aiden's free flight sale alert service: a website, an iPhone app and a Claude connector.
It started as Flightwatch, became FareFall, then Seatdip (both older names were taken). Users are Aiden,
his dad and friends, but it should work for anyone. School breaks are optional, never required.

## Working rules

- **Do as much as you can yourself.** Test, commit, push to `main` and deploy without asking. Ask first only
  before deleting data, emailing real users, or anything that costs money.
- When something has to run on Aiden's Windows PC (EAS builds, `wrangler login`, setting a secret), give a
  PowerShell code block he can paste. His clone is at `C:\Users\aiden\Projects\SeatDip`.
  Mention the Cloudflare or GitHub dashboard alternative when there is one.
- Write for a non-expert reader in replies: plain words, no em dashes, explain new terms once.
- Never commit secrets. They live as Worker secrets or GitHub Actions secrets (list below).
- Keep Basecamp current (project `personal`): add next steps as tasks, check them off when done.

## Layout

| Path | What it is |
|---|---|
| `flightwatch/` | Python price checker (runs in GitHub Actions). `main.py` is the entry; `search.py` uses the `fli` Google Flights scraper; `deals.py` decides sales; `radar.py` is the Explore scan; `mailer.py`/`outbox.py` send email |
| `tests/` | pytest suite for the checker |
| `web/` | Cloudflare Worker `seatdip`: website, admin page, `/api/v1` for the app, `/chat`, MCP connector (`mcp.js`, `oauth.js`) |
| `ground/` | Europe ground planner prototype (Node). `src/adapters/` has one file per operator (rail: `db`, `trenitalia`, `italo`, `sbb`, `oebb`, `renfe`, `mav`, `regiojet`, `leoexpress`, `europeansleeper`, `snalltaget`; bus: `flixbus`), all returning the same offer shape; `pricer.js` asks each in turn; `run-route.js` prices route files from `routes/` (the 8 classic trips, `ROUTE=classic` for all). Tests: `cd ground && npm test` |
| `web/redirect/` | Tiny Worker that forwards the old flightwatch and farefall workers.dev addresses |
| `app/` | Expo SDK 58 iPhone app (Expo Router, routes in `app/src/app/`). Read `app/AGENTS.md` before touching it |
| `schema.sql`, `migrations/` | D1 schema. Changes are applied by hand (see below) |
| `data/` | `places.json`, `schools.json` (school break dates) |
| `docs/` | `CONNECTOR.md` (how the connector works), `DIRECTORY-LISTING.md` (answers for the Claude directory form) |
| `.github/workflows/` | `check.yml` price check, `send-emails.yml`, `digest.yml` (Sun/Wed check-in), `finder.yml`, `deploy-web.yml`, `preview-emails.yml`, `ground-check.yml` (manual ground price check) |

## Live pieces

- Site: https://seatdip.com (custom domain on the Worker). `seatdip.aidentjhodgson.workers.dev` stays on on
  purpose: the connector, older app builds and old links use it.
- Database: Cloudflare D1 `flight-watch`, id `7fd78c7f-f1f6-4cf9-b942-0403e3873dc8`, binding `DB`.
- KV `OAUTH_KV` holds connector sign-ins.
- App bundle id `com.aidenhodgson.seatdip`, EAS profiles and update channels (development, preview,
  production) in `app/eas.json`, installed via TestFlight. `expo-updates` is in the app so JavaScript
  changes can ship over the air (see "Ship a change").
- Connector: `https://seatdip.com/mcp` (the workers.dev `/mcp` keeps working for old connections), email-code sign-in.
- Email goes out through Aiden's Gmail over SMTP (Worker for sign-in codes, Actions for alerts), with
  `Reply-To: alerts@seatdip.com`. Cloudflare Email Routing forwards alerts@seatdip.com to aidentjhodgson@gmail.com.
  Sending as @seatdip.com would need Cloudflare Email Sending (Workers Paid, $5/mo) or Resend (free tier).

## How a sale is decided

Google's own typical price and usual range for each exact trip: the fare is below the usual range, at
least 30% under typical. No dollar minimum since Dec 12, 2026 (was $150), so cheap US fares can count. A person's airline pick (Aiden's is Delta) decides which
itineraries can trigger their sale alerts.

Person settings (Dec 12, 2026, migrations 0008 and 0009): `windows` (summer, winter, spring, weekends; empty = any,
`flightwatch/travel.py` and `windowFits` in data.js), `alert_mode` (all, big = 40%+, weekly = saved in `alerts` and sent
by the Sunday job as a roundup), `other_airlines_pct` (with `airline_mode` 'only', other airlines alert past this % off)
and `max_stops` (0 = nonstop only). New sign-ups with airlines get 'only'. The home page (`forYou` in account.js) only
shows sales on the person's airlines (or others past their bar) inside their windows. Fare JSON has a 10th element
since Dec 12: cheapest nonstop price per airline (`nonstopRows` in web/src/checks.js powers the Nonstop filters).

Prices shown are one number per flight for everyone: `latestRows` in `web/src/board.js` keeps the latest check of
each route, cabin and date pair from the last 24 hours, and the headline is the cheapest on any airline. A
person's airline pick only adds a second line ("On Delta: $722", `mineNote`).

Airport search (Dec 24, 2026): `findAirport`/`findAirports` in `web/src/data.js` turn a city, country word or code into
airport codes, for the add form, trips and budget watches on the site and app. New airports go in `AIRPORTS` or
`data/places.json`, plus `flightwatch/data.py`, `mailer.py` (names) and `radar.py`; country words go in `SEARCH_WORDS`.

## Workflows

### Ship a change (site, checker or app code)

1. Make the change. Run what applies:
   - Checker: `python -m pytest -q`
   - Worker: `cd web && npm ci && npx wrangler d1 execute flight-watch --local --file ../schema.sql && npx wrangler dev --local --port 8787 --var ADMIN_KEY:test`, then `curl` the routes you touched (POST forms with `-X POST -d`).
   - App: `cd app && npx tsc --noEmit && npx expo lint`, and `npx expo export --platform ios --output-dir /tmp/appexport` to prove it bundles.
2. Commit as Aiden: `git -c user.name="Aiden Hodgson" -c user.email="278244428+AidenHodgson@users.noreply.github.com" commit -m "..."`. Short subject, plain-English body.
3. `git push origin main`. Anything under `web/` deploys itself through `deploy-web.yml`.
4. Verify live: wait about a minute, `curl` the changed pages on https://seatdip.com, screenshot the main ones, and check the deploy run (below). A change isn't done until it's confirmed live.
5. App code reaches phones one of two ways:
   - **EAS Update (over the air)** for JavaScript-only changes (screens, text, logic): run the
     `app-update.yml` Action (`env -u GH_TOKEN gh workflow run app-update.yml -R AidenHodgson/SeatDip -f message="..."`).
     Phones download it in the background and switch to it on the next full app restart. Needs `EXPO_TOKEN`.
   - **A new EAS build** (Aiden runs it on his PC) for anything native: a new native library, a permission,
     the icon, or native settings in `app.json`. Before that build, raise `version` in `app/app.json`
     (runtimeVersion follows the app version), so older builds never receive code they can't run.
   `react-native-maps` is already in the build, so map screens can ship over the air.

### Change the database

No migration tool. Run `ALTER TABLE` / `CREATE TABLE` against the live database with the Cloudflare
connector's D1 query tool (database id above) or `npx wrangler d1 execute flight-watch --remote --command "..."`.
Then update `schema.sql` so it matches, and add a file in `migrations/` for anything big.

### Check that price checks are healthy

- A Worker cron starts `check.yml` at 5 past every hour; GitHub's own every-3-hours schedule is a backup.
  A run skips itself if one started in the last 40 minutes.
- Query D1 for freshness: `MAX(checked_at)` in `checks`, `MAX(last_full)` in `route_state`, and the
  `settings` rows `check_started`, `cf_dispatch`, `watchdog`.
- Action runs and logs: use `env -u GH_TOKEN gh run list -R AidenHodgson/SeatDip ...` (the default
  `GH_TOKEN` conflicts). Logs come as a zip: `curl -sL .../actions/runs/<id>/logs -o logs.zip`.
- The watchdog emails Aiden at most every 12 hours if checks go stale for 6 hours or the last 3 fail.

### Design changes

Mock first on a design canvas, let Aiden pick, then rebuild the site and app to match. Current direction:
dark frosted-glass dashboard, labeled left side nav (top menu on phones), blurred airport photo behind,
fill each page so the photo barely shows. Home is the "Home 1" layout (no scrolling, chat bar along the
bottom). Deals has two layouts: big quick-glance cards (default) and a dense list.

### Users and email

Sign-ups come through the site; Aiden can also add people from `/admin/<ADMIN_KEY>`. Never email real
users (invites, test blasts) without Aiden's OK. Use `preview-emails.yml` or the admin page's test emails.

### Price a ground route (prototype)

Operator APIs can't be reached from the Claude sandbox, so test through Actions:
`gh api -X POST repos/AidenHodgson/SeatDip/actions/workflows/ground-check.yml/dispatches -f ref=main -f "inputs[route]=classic" -f "inputs[start_date]=YYYY-MM-DD" -f "inputs[only]=trenitalia,italo,sbb,renfe,mav,regiojet,leoexpress,europeansleeper,snalltaget,flixbus"`
(`route` takes one route file, several separated by commas, or `classic`).
The summary is on the run page; `results.json` is in the run's download (artifact). Rules for operators: identify
ourselves in the user agent, stay slow, cache, and if an operator blocks or objects, stop. Don't route around a
block with another of their endpoints, a faked browser, or anyone else's credentials: only use keys issued to us
(a key an operator ships inside its own website, like SJ's, is off limits). Each adapter lists the countries it
sells (`covers`) and is only asked about legs touching them.

Status (Dec 4): live prices with no key from Trenitalia (only `SALEABLE` options count as buyable), Italo (one
anonymous session per search, Italian culture), Renfe (price calendar: the day's cheapest fare, no times, on sale about
a month ahead; only station ids Renfe has answered for), MÁV (offer kind 4 when either end is abroad), RegioJet,
Leo Express, European Sleeper, Snälltåget and FlixBus. SBB works with our two free keys (`OJP_API_KEY` for trips,
`OJP_FARE_API_KEY` for fares; NOVA can't price trips ending outside CH/LI). DB answers HTTP 452 OPS_BLOCKED and ÖBB
a bot wall (403) to GitHub's servers; leave them out with `only` (they stop after one refusal anyway). The 8 classic
routes (27 legs, Jan 12 start): 13 legs with a live train price (Madrid to Seville only inside Renfe's window), 12
bus only, London to Dublin to Edinburgh nothing. Known gap: Italo answers no trains for Rome to Naples (check the
`NAC` code). A full `ROUTE=classic` run takes about 10 minutes.

`ground/survey/survey.js` (manual "Europe operator survey" Action, `ground-survey.yml`, inputs `date` and `only`) is
test tooling: a real price search for operators whose request format is known, and a can-a-server-load-it check for
about 40 more. Dec 4 results are in the planner doc ("Europe price coverage"): live prices from Trenitalia, Italo,
Renfe, RegioJet, Leo Express, MÁV, Snälltåget, European Sleeper and FlixBus; blocked: DB, ÖBB, SNCF, Eurostar's
booking API, PKP Intercity, SNCB, Iryo, Trenord, SŽ, PV, Trainline, BlaBlaCar Bus.

## AI assistants and crawlers (`web/src/agents.js`, Dec 8, 2026)

- `/llms.txt`: plain-text intro for AI assistants (what Seatdip is, how a sale is decided, key pages, current sales,
  routes, the connector, how to credit us). `/sitemap.xml` lists every route, airport and destination page.
  `robots.txt` allows everything public and sends `Content-Signal: search=yes, ai-input=yes` (training left unsaid).
- Every page has a Markdown copy: `Accept: text/markdown` (ahead of text/html) or `?format=md`. HTML pages send a
  `Link: rel="alternate" type="text/markdown"` header. The converter is regex-based: links with a `class` become list
  items, calendar grids keep only priced days.
- Route pages lead with one dated sentence ("As of December 8, 2026, the cheapest Atlanta to Lisbon round trip
  Seatdip found is $533...", `summaryLine`), also the meta description, plus JSON-LD (WebPage, Trip with an
  AggregateOffer, BreadcrumbList) and a canonical link. Not added when an `?airline=` filter is on.
- Connector discovery: `/.well-known/mcp.json` and `/.well-known/mcp/server-card.json` (from `CONNECTOR` in mcp.js).
- SEO (Dec 8, 2026): Google Search Console is verified for the domain (TXT record in Cloudflare DNS, keep it) and
  has the sitemap. Every public HTML page gets a canonical link and og:url without query strings (`withCanonical`
  in index.js, HTMLRewriter); pages that set their own canonical keep it. Titles lead with the search ("Cheap
  Flights Atlanta to Lisbon from $612 | Seatdip"). Database errors answer 503 with Retry-After so Google waits
  instead of dropping pages. Roadmap: https://claude.ai/artifact/3hfVHWaGkforxJM7xKbRNB
- Page cache (Dec 9, 2026): signed-out GETs of public pages are served from the Workers cache (`site()` in
  index.js), fresh for 30 minutes and kept 6 hours as a fallback when D1 is out. Skipped for the `fw` cookie
  and for /u, /admin, /api, /mcp, /oauth, /signin, /chat and similar (`NO_CACHE`). Response header
  `x-seatdip-cache` says HIT, MISS or STALE. Off on localhost. Fares on public pages can be up to 30 minutes old.
- Who visits: Cloudflare dashboard > seatdip.com > AI Crawl Control (AI bots by name) and Analytics > Visitors.
  The `traffic.yml` Action does the same breakdown but needs Zone Analytics Read on `CF_API_TOKEN`.

## Secrets (names only)

- Worker (`npx wrangler secret put NAME` in `web/`, or Cloudflare > Workers & Pages > seatdip > Settings >
  Variables and Secrets, type Secret): `ADMIN_KEY`, `GITHUB_TOKEN`, `SMTP_USER`, `SMTP_PASSWORD`,
  `ANTHROPIC_API_KEY` (turns on Ask Seatdip chat), `TRAVELPAYOUTS_TOKEN` (whole-trip cost; optional).
  `keep_vars = true` keeps dashboard variables across deploys.
- GitHub Actions: `CF_API_TOKEN`, `CF_ACCOUNT_ID`, SMTP settings, optional `BASECAMP_URL`, `BASECAMP_POST_TOKEN`,
  optional `OJP_API_KEY` and `OJP_FARE_API_KEY` (SBB trips and fares for the ground pricer, free from opentransportdata.swiss),
  `EXPO_TOKEN` (lets `app-update.yml` publish over-the-air app updates; a token from the Expo account
  aidenhodgson1, which owns the app. Tokens from Aiden's basecamp1 account can't see it).
- Local deploys need `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment.

## Gotchas

- **Workers Paid since Dec 12, 2026** ($5 a month, Aiden's call): D1 now includes 25 billion rows read and 50 million
  rows written a month for the account (Basecamp shares it), then charges per million, so limits no longer block the
  site but waste still costs money. The habits below stay. Before Dec 12 the free plan's 5 million reads a day
  blocked every read until midnight UTC (Dec 1, 4 and 8, 2026). The board
  (`latestRows`) is cached in KV `CACHE_KV`. Every other heavy page query goes through `saved`/`savedAll` in
  `web/src/cache.js`: the result is saved as one row in `snapshots` (migrations/0007) and reused until its
  version changes (`"day"` for history stats, `"prices"` for today's prices, the route's newest check time for
  route pages). Don't add a page query that reads more than a few rows per view without it. On Dec 8, 2026
  uncached route pages and history stats read about 3.3 million rows a day, mostly for Googlebot. Check a new query's cost with the D1 tool's `meta.rows_read`.
- **Today's prices come from `price_rows_latest`** (only the newest full check of each route and trip length,
  `checks.latest = 1`, migrations/0006). Reading every check from the last 2 or 3 days with `price_rows_origin`
  read about 27,000 rows per query from ATL and used up the 5 million daily reads by 8am ET on Dec 4, 2026.
  Keep `price_rows_origin`/`_dest`/`_route` for history (trends, month lows). Run the `d1-usage.yml` Action to see
  which queries read and write the most.
- **Writes:** the free plan's 100,000 rows written a day blocked writes on Dec 3, 2026. Each index adds a written row. Writes were blocked Dec 3, 2026 at 3:51pm ET, so since Dec 4 fares are saved
  **one row per route check** in `checks` (`fares` is a JSON list of `[depart_date, return_date, price,
  typical, range_low, range_high, airline, stops, {airline: price}]`): about 5 rows written per check
  instead of ~85. `prices` (one row per fare) is legacy and no longer written; drop it once nothing needs it.
  - Reading fares: SQL that wants one row per fare uses a `price_rows_*` view (same columns as old `prices`),
    each pinned to one index: `price_rows_route` (origin+destination+cabin+time), `price_rows_origin`,
    `price_rows_dest`, `price_rows_recent` (time only), `price_rows` (unpinned). Always give a `checked_at`
    window. Busy paths (the board, the route page, the checker's history) read `checks` rows and unpack
    them in code (`web/src/checks.js`, `flightwatch/checks.py`): one row read per check, not per fare.
    `checks.low` holds each check's cheapest fare for cheap daily-low queries.
  - The checker re-checks a route at most twice a day (`MIN_HOURS_BETWEEN`) and counts rows written
    per UTC day (`settings` key `writes:YYYY-MM-DD`), stopping at `WRITE_BUDGET` (60,000, or the env).
  - Think twice before adding an index to a table that gets lots of inserts (`checks`, `radar`, `explore`),
    and check `meta.rows_written`.
- **Google is now the real limit on how many routes we check**, not D1. Each full check is about 18 Google Flights
  searches; `ROUTES_PER_RUN` (25, seeds included; a route with no price on its first `PROBE_DATES` (2) dates is dropped for that run) routes a run at most, and each route at most
  twice a day (`MIN_HOURS_BETWEEN`, `route_state.last_tried` counts refused tries too), roughly 3,000 to 3,500 searches a day. It was 25 until Dec 24, 2026:
  about 8,000 searches a day got the checker refused from midday Dec 16. New routes share this fixed budget, so they make each
  route come around less often instead of adding searches. Raise it in small steps, only after a week with no 429s.
- **Pause after refusals (Dec 24, 2026):** a run stops after 4 clearly refused dates in a row or 8 in total. It counts as refused
  when over half of 36+ dates come back without a price (Google also sends normal-looking pages with the fares left out), then checks pause 2, 4, then
  6 hours (`settings` key `google_pause`, "until|times"). A clean run clears it. A page with
  no fares (Google's "Verifying..." bot check, the real cause of the Dec 16 outage) counts as a refusal. Never work around that
  check; the fix is fewer searches or a licensed price source. The radar scan runs every 3rd hour, and not while Google is refusing. The watchdog
  also emails when fewer than 20 routes got a full check in 24 hours.
- **Travelpayouts was tested Dec 24, 2026 and ruled out** as a price source: over its whole 7-day cache, 38 of the 66 watched
  routes had no usable fare, 27 had a handful, and only ATL-EWR had enough. The test code is in git history (6d31dbd).
- **Deal feeds were checked Dec 24, 2026 and skipped:** The Flight Deal's RSS had 0 Atlanta deals in 400 posts, and Fare Deal
  Alert's Atlanta feed has about one a week, few to watched places. escape.flights has Atlanta deals but no feed.
- **Atlanta is the only home airport since Dec 27, 2026** (Aiden), so Google searches go to routes people picked. All 6 active
  users already flew from ATL. `SIGNUP_ORIGINS` in `web/src/data.js` controls sign-up, settings, adding routes and budget
  watches on the site, app API, chat and connector; the old list is `LATER_ORIGINS`. Seeds are ATL only too. Nearby airports
  are off by default at sign-up because each one adds a full extra set of routes to check.
- **Firecrawl was tested Dec 27, 2026** as a paid price source (free plan: 1,000 credits a month). Its Google Flights lookup is 5
  credits a search and returned a Delta ATL-SFO fare; its deals feed is 20 credits per airport and returned 30 Delta sales from
  ATL, but only 3 went to watched places. Not wired in. Don't spend its credits without asking Aiden.
- **Seeded routes** (`flightwatch/seeds.py`, Dec 12, 2026): 17 popular destinations, mostly US cities, and 7 in Latin
  America (Dec 24), from ATL only since Dec 27, 2026 (before that the 10 busiest US airports plus SFO), checked about every 3 days with one trip length so their route pages have prices. Each run checks 3 of them at most
  (`SEEDS_RESERVED`, `SEEDS_PER_RUN`); they never alert, and `route_state.last_reason = 'seed'`.
  `SEEDS=0` turns them off. Rule Aiden agreed: an airport is fully watched once a real user picks it as home; later,
  route pages with about 20 real human views a week should move up to the faster schedule.
- GitHub's scheduled crons run late or skip, so anything time-sensitive is started by the Worker cron or
  uses several cron times plus once-per-day logic in the script (see `digest.yml`).
- `fli` scrapes Google Flights. If Google changes, checks fail until `fli` updates.
- Google sometimes throttles the checker (HTTP 429, "search failed ... 429" in the run log) for an hour or two,
  mostly overnight ET. The run stops after `THROTTLE_STOP` refused dates in a row, and a check that priced under
  `COMPLETE_SHARE` (60%) of its dates is saved with `latest = 0` and leaves the route due, so a thin check never
  replaces a full one as today's prices (Dec 4 to 6, 2026 it did, and slow throttled runs blocked the next ones).
- Explore radar prices run 30 to 45% low; they only flag routes and are never shown or emailed.
- The app needs `legacy-peer-deps` (`app/.npmrc`) for Expo's react-dom peer mismatch.
