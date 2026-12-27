# Seatdip

(Formerly Flightwatch, then FareFall. The old flightwatch and farefall workers.dev addresses forward here; `web/redirect/` is that tiny forwarder.)

Free flight deal alerts for you and a few friends. Seatdip checks Google Flights every 3 hours for the routes you care about, learns what each route normally costs, and emails you when a fare drops well below normal.

It's a small, open-source take on paid deal services like Thrifty Traveler or Going. It won't catch everything a human deal team does (see [Limits](#limits)), but it costs nothing to run.

## How it works

1. **You add people, they pick routes.** You add someone from the admin page and send them their private link. On their settings page they add routes (like ATL to Rome for 5 to 10 nights, any time in the next 6 months), pick a cabin, set how big a drop counts as a deal, set a max price, or pause alerts.
2. **A check runs every 3 hours on GitHub Actions.** Every unique route is searched once, even if several people watch it. Departure dates are sampled every 10 days across the window.
3. **Prices are saved** to a free Cloudflare D1 database, so Seatdip builds a price history for each route.
4. **Only sales get emailed**, each with a "Manage your routes" button that opens that person's settings page. A fare counts as a sale when it's **below the usual price range Google shows for that trip and at least 30% under its typical price** (the same numbers behind Google Flights' "prices are currently low" note). Because Google supplies those numbers on every search, sales can be spotted from the very first run. If Google ever leaves them out, Seatdip falls back to its own price history, and only calls something a sale once a route has 3 days of history. Each person gets one email with all their sales, and the same deal isn't sent twice in a week unless the price drops another 10%. (You can also set a max price per route if you want an alert whenever it's under a number, sale or not. It's off by default.)

Prices come from [fli](https://github.com/punitarani/fli), an open-source library that reads Google Flights the way a browser does. There's no official Google Flights API, so if Google changes its site, a run may fail until fli is updated.

## Setup

You need a GitHub account, a free Cloudflare account, and an email account to send from.

### 1. Copy the repo

Fork this repo (or use it as a template). The code is public, but your friends' emails and routes live in your own database, never in the repo.

### 2. Create the database

In Cloudflare, go to **Storage & Databases > D1**, create a database named `flight-watch`, open its **Console**, and paste in everything from [`schema.sql`](schema.sql).

Then create an API token at **My Profile > API Tokens > Create Token > Custom token** with two permissions: **Account > D1 > Edit** and **Account > Workers Scripts > Edit** (the second one lets GitHub deploy the settings page).

### 3. Set up email

Pick one:

- **Gmail (easiest, free, no extra service):** make a dedicated Gmail account (like `yourname.seatdip@gmail.com`), turn on 2-step verification, then create an [app password](https://myaccount.google.com/apppasswords). Use `smtp.gmail.com`, port `587`, that Gmail address as the user, and the app password. Gmail allows about 500 emails a day.
- **Resend:** create an API key at [resend.com](https://resend.com). To email anyone besides yourself you'll need to verify a domain you own.

### 4. Add GitHub secrets

The settings that aren't secret (database ID, email server, sender address, site URL) sit at the top of the `env:` block in `.github/workflows/check.yml`. Change those to yours. Anything you also add as a secret or variable with the same name wins over the file.


In your repo, go to **Settings > Secrets and variables > Actions** and add:

| Secret | What it is |
|---|---|
| `CF_ACCOUNT_ID` | Your Cloudflare account ID (on the right side of the Cloudflare dashboard) |
| `CF_API_TOKEN` | The D1 API token from step 2 |
| `D1_DATABASE_ID` | The database ID shown on the D1 database page |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` | Gmail or other SMTP settings, **or** |
| `RESEND_API_KEY` | If using Resend instead |
| `FROM_EMAIL` | The address alerts come from (optional with Gmail) |
| `BASECAMP_URL`, `BASECAMP_POST_TOKEN` | Optional. Sends alerts for users marked "Basecamp" to a [Basecamp](#basecamp-pings-optional) app instead of email |

Also add a repo **variable** (same page, Variables tab) named `SITE_URL` once the settings page is live (step 5), like `https://seatdip.yourname.workers.dev`. It's used for the links in emails.

Optional: add a repo **variable** `SAMPLE_EVERY_DAYS` (default `10`). Lower means more dates checked and a slower run.

### 5. Put the settings page online

Go to **Actions > Deploy settings page > Run workflow**. It deploys the page to Cloudflare Workers, a free hosting service, and the run log shows its address (something like `https://seatdip.yourname.workers.dev`). Save that as the `SITE_URL` variable from step 4.

Then give the admin page a password. Make a long random one (`python -c "import secrets; print(secrets.token_urlsafe(24))"`) and add it in Cloudflare under **Workers & Pages > seatdip > Settings > Variables and Secrets** as a secret named `ADMIN_KEY` (or run `cd web && npx wrangler secret put ADMIN_KEY`). It stays set across deploys.

It redeploys on its own whenever anything in `web/` changes.

### 6. Add people

Open `https://<your SITE_URL>/admin/<your ADMIN_KEY>`. Bookmark it, since it's your admin page. From there you can:

- Add someone by name, email and home airport. They start with 35 starter routes from Atlanta (20 in Europe for 5 to 10 nights, 3 in Canada for 3 to 7 nights, 12 in Asia for 7 to 14 nights) unless you untick the box
- Copy their private settings link, or tap "Email it to them"
- Make a new link if someone's gets shared around (the old one stops working)

Each person then opens their link and adds their own routes. Anyone with a link can edit that person's routes, so treat it like a password. People can only get in if you add them.

**Or from the command line:**

```bash
pip install -r requirements.txt
export CF_ACCOUNT_ID=... CF_API_TOKEN=... D1_DATABASE_ID=...

python -m flightwatch.manage add-user "Dad" dad@example.com
python -m flightwatch.manage add-watch dad@example.com ATL FCO LHR CDG --nights 5-10 --months 6
python -m flightwatch.manage list
python -m flightwatch.manage pause-watch 3
```

`add-watch` options:

- `--cabin` ECONOMY (default), PREMIUM_ECONOMY, BUSINESS or FIRST
- `--nights` trip length range, default `5-10` (searched at the midpoint)
- `--months` how far ahead to look, default `6`
- `--drop` how far below normal counts as a deal, default `30` (percent)
- `--max-price` always alert under this price, even before there's history

### 7. Test it

Go to **Actions > Check flights > Run workflow** and tick **Also send everyone a short test email**. Everyone gets a short "Seatdip is set up" note (no fares) so you know email works. After that it runs on its own every 3 hours. A deal only gets sent once a week unless the price drops another 10%, so frequent checks won't spam anyone.

Sale alerts can start from the first run, since Google supplies each trip's typical price.

## The website

Everything public is free to browse with no account:

- **`/`** landing page: the biggest sale right now, regions with their lowest fares, more deals, how it works, and optional sign-up.
- **`/deals`** every route on sale right now, then the ones getting close (15%+ off).
- **`/fares`** the best current fare on every route, with region and airline filters.
- **`/r/ATL-DUB`** one route: best deal, book-or-wait call, Google's 60-day price chart, the average of all dates checked, and every date with its own Google Flights link.
- **`/how`** how it works and FAQ.
- **`/signin`** no passwords: enter your email and get your sign-in link. Opening it once remembers you on that device.

With an account (your private link is your login, and the site remembers you on that device):

- **`/u/<token>`** home: what Seatdip is looking for on your behalf, your best fares, and sale emails you've gotten.
- **`/u/<token>/fares`**, **`/routes`** (edit, add, route packs) and **`/settings`** (email, airlines, sign out on this device).

## Sign-up

People can join from the home page with a first name and email. They start with the starter routes plus any route packs they tick (beach, more of Europe, U.S. cities, farther away). The account stays off until they open the link in their welcome email, which also works as their login. Unconfirmed accounts are deleted after a week, and anyone who loses their link can have it emailed again.

The website can't send email itself, so it queues the email and starts the **Send emails** workflow right away through a GitHub token stored as the Worker secret `GITHUB_TOKEN` (a fine-grained token limited to this repo with Actions: read and write). Every price check also empties the queue as a backup.

Home airports: Atlanta only since Dec 27, 2026 (`SIGNUP_ORIGINS` in web/src/data.js; the airports it had before are in `LATER_ORIGINS`). Each home airport in use adds its own routes to every check; past 120 unique routes, a check covers them in turns so runs stay around half an hour.

Limits: 3 sign-ups per IP and 40 total per day, 200 people max, a hidden field that catches bots. You can close sign-ups from the admin page.

## More pages

- **/calendar**: one calendar for everything with a date. The cheapest round trip leaving each day from your airport, your school's breaks, holidays, Friday to Sunday trips and your booked trips. Tap a day for every fare that day.
- **/breaks/&lt;school&gt;/&lt;break&gt;**: trips that fit inside a school break. Schools live in `data/schools.json` (UGA, Georgia Southern, Kennesaw State, Samford, Virginia Tech); the checker and the site both read it. Summer dates are estimates until schools post them.
- **/weekends**: Friday to Sunday trips. Each check searches 6 weekend trips, rotating through the next 8 Fridays.
- **/from/ATL** and **/to/LIS**: airport and destination pages. Destination pages show the cheapest month and the weather by month (Open-Meteo, free, cached).
- **/archive**: every sale Seatdip has caught (table `deal_log`), with possible mistake fares flagged.
- **/anywhere**: the cheapest real fare to anywhere under a budget.
- **/trends** and **/guides**: monthly trends written from the price data, and a student travel guide.
- Route pages add a cheapest-dates grid, a book-or-wait call, a with-a-bag estimate (fees in `web/src/cost.js`, as of May 2026) and a Share button that makes an image for iMessage or Instagram.

## More alerts

- **Booked trips** (Trips tab): add a ticket you bought and Seatdip re-prices it every 6 hours. If it drops by your amount, you get an email.
- **Budget watches** (Trips tab): anywhere under $X from your airport. Google Explore leads get a real search before anything is emailed.
- **School breaks** (Settings): pick a school to get break dates checked, and optionally only hear about trips that fit your breaks.
- **Possible mistake fares**: 55%+ under typical and well under Google's low range get their own subject line.

## Sign-in

Email codes: type your email, get a 6-digit code within seconds. The Worker sends codes and sign-in links straight to Gmail (`web/src/mail.js`, secrets `SMTP_USER` and `SMTP_PASSWORD`), with the Send emails workflow as the backup. Private links still work too.

## Waiting on keys

These are built but stay hidden until their Worker secret is set (`cd web && npx wrangler secret put NAME`):

- `ANTHROPIC_API_KEY`: turns on **Ask Seatdip** (/chat), a plain-English helper on Claude Haiku that can search fares and change your routes. It only quotes prices from the database. Optional: `CHAT_MODEL` (default `claude-haiku-5-5`), `CHAT_MONTHLY_CAP_USD` (default 5), `CHAT_DAILY_PER_USER` (default 40), `CHAT_IN_PER_M` / `CHAT_OUT_PER_M` (price per million tokens, to match the model you pick).
- `TRAVELPAYOUTS_TOKEN`: whole-trip cost with a place to stay on route pages (`web/src/stays.js`).
- Award seats need a separate data source; nothing is wired for them yet.

## App API

`/api/v1` serves JSON for a phone app: deals, route detail, calendar, code sign-in (`auth/code`, `auth/verify` give back a token), `me`, and `devices` to register an Expo push token. Anyone with a registered phone gets a push alongside each email.

## How checks scale

Runs are small and frequent instead of big and rare. Cloudflare starts one at 5 past every hour (GitHub's own schedule every 3 hours is a backup, and a run skips itself if another started in the last 40 minutes). Each run:

1. **Radar scan.** One Google Flights Explore request returns rough prices from an airport to dozens of destinations in a region, so a single request covers every watched route from that airport to, say, Europe. Each run scans 3 departure dates per airport and region, rotating through the next 6 months. Explore's prices aren't real round-trip fares (they run 30 to 45% low), so they're never shown or emailed. They're only compared with that route's own Explore prices from the last week: a drop of 20% or more flags the route.
2. **Full checks.** Flagged routes get a full check right away (up to 15). Then about 25 more routes, picked by how long since their last full check times how many people watch them, so popular routes stay fresh and nobody's route goes stale. A route isn't fully re-checked within 2 hours unless the radar flags it.
3. **Gentle pacing.** Searches are spaced out with a random 0.4 to 1 second pause (1 to 2 seconds for Explore), and Google slow-downs get backed off and retried.

The full check is what decides sales, using Google's typical price and range for the exact trip. `route_state` records when each route was last fully checked and why.

Each run checks one trip length per route and rotates through the middle, shortest and longest length. With more than 60 unique routes it checks every 14th day instead of every 10th.

Tuning (env vars or the constants at the top of `flightwatch/main.py` and `flightwatch/radar.py`): `ROUTES_PER_RUN`, `RADAR=0` to turn the radar off, `SAMPLE_EVERY_DAYS`.

## Airlines

Each person can pick airlines on their settings page. A trip counts for an airline if any flight in it is on that airline, so Delta includes Delta plus a partner leg like KLM or Korean Air. Two modes:

- **Prefer** (default): only those airlines, except on routes they don't fly on any date checked, where the best other airline is shown and labeled as such.
- **Only**: those airlines, always.

Google's typical price is for the whole route (all airlines), so a sale on your airline means it's cheap compared to everyone, not just to itself.

## What a sale email shows

For each route: the sale price next to the usual price, percent off and dollars saved, the airline and stops, the cheapest dates, **when the sale runs** (for example "February only" or "mid-January to late-February (this winter)") and how many of the checked departure dates are on sale, plus Google's usual range for the trip. Sales also need to save at least $150, so small dips never send an email.

## Check-in email

People with it turned on (a toggle on their settings page) get a short email Sunday and Wednesday at 10 AM New York time: how many checks ran, any sales that went out, and the three fares that came closest to a sale. If no checks ran at all, the subject says so, so a broken setup never goes unnoticed. To send one right away: **Actions > Check-in email > Run workflow** with "Send now" ticked, or `python -m flightwatch.digest --force`.

## Test emails

The admin page has **Send me test emails**, which sends one of every email (sale, multi-sale, check-in, welcome, sign-in link, setup) built from today's real prices. They go only to `ADMIN_EMAIL`, or the first account if that isn't set, with subjects starting with [Test]. The **Check flights** workflow's test box also emails only the admin. Locally: `python -m flightwatch.preview`.

## Watchdog

Every hour, on Cloudflare (separate from GitHub), the Worker checks that a price check has finished in the last 6 hours and that the last 3 runs didn't all fail. If something's wrong, it emails the admin (the first account) at most every 12 hours and shows a warning at the top of the admin page.

## Privacy

`/privacy` explains what's stored (first name, email, settings, sent-deal history, a sign-in cookie, a one-way hash of the sign-up IP) and that nothing is sold or shared. Anyone can delete their account from Settings, which removes all of it immediately.

## If email stops working

Prices are always saved, and any sale that couldn't be sent waits and goes out on the next run that can send. Seatdip also opens one GitHub issue called "Seatdip can't send email" with the exact reason and the waiting deals. GitHub notifies you about it, and it closes itself once email works again. The issue never includes anyone's email address.

The usual Gmail problem is "rejected the login" (error 535). That means the app password doesn't belong to the `SMTP_USER` account. App passwords are tied to whichever Google account was signed in when you made it, so on a phone that's signed in to several accounts, switch to the sender account first (tap your profile picture at myaccount.google.com), make sure 2-Step Verification is on, create the app password, and update `SMTP_PASSWORD`.

## Basecamp pings (optional)

[Basecamp](https://github.com/AidenHodgson/basecamp) is a personal message board app. If you mark a person "Basecamp" on the admin page and set `BASECAMP_URL` and `BASECAMP_POST_TOKEN`, their deals post there as alerts (which push to their phone) instead of email. If the post fails, it falls back to email. Ignore this if you don't use Basecamp.

## Running it on your own server

GitHub Actions is the easy default, but you can run the checker anywhere with Python, like a home server:

```bash
pip install -r requirements.txt
# put the same secrets in a .env file or your shell, then add a cron job:
17 */3 * * * cd /path/to/Seatdip && python -m flightwatch.main
```

Turn off the GitHub schedule (delete the `schedule:` lines in `.github/workflows/check.yml`) so both don't run.

## Running locally

```bash
python -m flightwatch.main            # normal run
python -m flightwatch.main --test     # also sends everyone a short setup email
python -m flightwatch.main --dry-run  # check prices, print what would send, save nothing
```

Without email settings, emails are printed to the screen instead of sent.

## Tests

```bash
pip install pytest
python -m pytest
```

To try the settings page locally:

```bash
cd web && npm install
npx wrangler d1 execute flight-watch --local --file ../schema.sql
npx wrangler dev --local --var ADMIN_KEY:test
# then open http://localhost:8787/admin/test
```

## Limits

- **Cash fares only.** No points or miles (award) deals.
- **Not instant.** Checks run every 3 hours, and GitHub sometimes starts them late.
- **Sampled dates.** It checks a date every 10 days, so it can miss a one-day sale in between.
- **Mistake fares** usually vanish within hours. A daily check will catch some, but not most.
- **Round trips, 1 adult, one stop or fewer**, from a single airport per watch.
- **Scraping, not an API.** Keep it to personal use at small volume.

## License

MIT
