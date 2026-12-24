-- Seatdip schema for Cloudflare D1 (SQLite)
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  token TEXT,                      -- secret for their settings page link
  basecamp INTEGER NOT NULL DEFAULT 0, -- 1 = also ping a Basecamp app (optional)
  airlines TEXT,                   -- e.g. 'DL' or 'DL,AF'; empty = any airline
  airline_mode TEXT NOT NULL DEFAULT 'prefer', -- 'prefer' (fall back if they don't fly it) or 'only'
  digest INTEGER NOT NULL DEFAULT 0, -- 1 = check-in email Sunday and Wednesday mornings
  confirmed INTEGER NOT NULL DEFAULT 1, -- 0 until a self sign-up opens their link
  source TEXT NOT NULL DEFAULT 'admin', -- 'admin' or 'signup'
  nearby TEXT,                      -- nearby airports to also fly from, e.g. 'BNA,CLT'
  nearby_savings INTEGER NOT NULL DEFAULT 150, -- a nearby sale must beat home by this much
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_token ON users(token);

-- One row per route a person wants to watch
CREATE TABLE IF NOT EXISTS watches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL,            -- IATA code, e.g. ATL
  destination TEXT NOT NULL,       -- IATA code, e.g. FCO
  cabin TEXT NOT NULL DEFAULT 'ECONOMY',
  min_nights INTEGER NOT NULL DEFAULT 5,
  max_nights INTEGER NOT NULL DEFAULT 10,
  months_ahead INTEGER NOT NULL DEFAULT 6,
  max_price INTEGER,               -- always alert under this price (optional)
  drop_pct INTEGER NOT NULL DEFAULT 30, -- alert when this % below normal
  max_stops INTEGER,               -- NULL any, 0 nonstop only, 1 one stop max
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Every price we see, shared across users
-- Legacy: one row per fare, no longer written since Dec 2026 (see `checks` below). Kept for
-- now so old code and tests keep working; safe to drop once nothing reads it.
CREATE TABLE IF NOT EXISTS prices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  cabin TEXT NOT NULL,
  depart_date TEXT NOT NULL,
  return_date TEXT NOT NULL,
  price INTEGER NOT NULL,
  typical INTEGER,                 -- Google's typical price for this search
  range_low INTEGER,               -- Google's usual price range
  range_high INTEGER,
  airline TEXT,                    -- airlines on the cheapest itinerary, e.g. 'DL,KE'
  stops INTEGER,
  airline_prices TEXT,             -- JSON: cheapest price per airline, e.g. {"DL": 980, "AA": 812}
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_prices_route ON prices(origin, destination, cabin, checked_at);
-- Airport-only and destination-only lookups (migrations/0004_read_indexes.sql)
CREATE INDEX IF NOT EXISTS idx_prices_origin ON prices(origin, checked_at);
CREATE INDEX IF NOT EXISTS idx_prices_dest ON prices(destination, checked_at);

-- Alerts already sent, so nobody gets the same deal twice
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  watch_id INTEGER NOT NULL REFERENCES watches(id) ON DELETE CASCADE,
  depart_date TEXT NOT NULL,
  return_date TEXT NOT NULL,
  price INTEGER NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_alerts_watch ON alerts(watch_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_prices_checked ON prices(checked_at);

-- Check-in emails already sent (one per person per day)
CREATE TABLE IF NOT EXISTS digests (
  user_id INTEGER NOT NULL,
  day TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS route_trends (
  origin TEXT NOT NULL, destination TEXT NOT NULL, cabin TEXT NOT NULL,
  depart_date TEXT, return_date TEXT,
  series TEXT NOT NULL,            -- JSON [[YYYY-MM-DD, price], ...]: Google's 60-day history for the best date
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (origin, destination, cabin)
);
-- Emails the website asks the checker to send (welcome, lost link)
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), sent_at TEXT, error TEXT
);
CREATE TABLE IF NOT EXISTS signups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT, email TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cheap Explore scan results (rough prices, only for destinations someone watches)
CREATE TABLE IF NOT EXISTS radar (
  origin TEXT NOT NULL, destination TEXT NOT NULL, depart_date TEXT NOT NULL,
  nights INTEGER NOT NULL, price INTEGER NOT NULL,
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_radar_route ON radar(origin, destination, checked_at);
CREATE INDEX IF NOT EXISTS idx_radar_checked ON radar(checked_at);

-- When each route last got a full check, and why
CREATE TABLE IF NOT EXISTS route_state (
  origin TEXT NOT NULL, destination TEXT NOT NULL, cabin TEXT NOT NULL,
  last_full TEXT, last_reason TEXT,
  last_tried TEXT,                 -- last time we asked Google, even if it refused (a route is asked at most twice a day)
  PRIMARY KEY (origin, destination, cabin)
);
-- Seatdip: calendars, new alerts, sign-in codes, chat, app
ALTER TABLE users ADD COLUMN school TEXT;                 -- key in data/schools.json, e.g. 'uga'
ALTER TABLE users ADD COLUMN breaks_only INTEGER NOT NULL DEFAULT 0; -- 1 = only alert for trips inside school breaks
ALTER TABLE users ADD COLUMN windows TEXT;                         -- 'summer,winter,spring,weekends' or 'any'; empty = any
ALTER TABLE users ADD COLUMN alert_mode TEXT NOT NULL DEFAULT 'all'; -- 'all' right away, 'big' only 40%+, 'weekly' Sunday roundup
ALTER TABLE users ADD COLUMN other_airlines_pct INTEGER;           -- with airline_mode 'only': other airlines alert at this % off; NULL = never
ALTER TABLE users ADD COLUMN max_stops INTEGER;                    -- 0 = nonstop only, NULL = any (a watch's own max_stops wins)

-- Trips someone already booked; Seatdip re-prices them and says if the fare drops
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL, destination TEXT NOT NULL, cabin TEXT NOT NULL DEFAULT 'ECONOMY',
  depart_date TEXT NOT NULL, return_date TEXT NOT NULL,
  airline TEXT,                    -- code, e.g. 'DL'; NULL = any airline
  price_paid INTEGER NOT NULL,
  min_drop INTEGER NOT NULL DEFAULT 40,   -- only tell them about drops this big
  last_price INTEGER, last_checked TEXT, alerted_price INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);

-- "Anywhere under $X from my airport"
CREATE TABLE IF NOT EXISTS budget_watches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  origin TEXT NOT NULL, max_price INTEGER NOT NULL,
  region TEXT NOT NULL DEFAULT 'any', months_ahead INTEGER NOT NULL DEFAULT 6,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS budget_alerts (
  budget_id INTEGER NOT NULL, destination TEXT NOT NULL, depart_date TEXT NOT NULL,
  price INTEGER NOT NULL, sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_budget_alerts ON budget_alerts(budget_id, sent_at);

-- Every rough Explore price (all destinations, not just watched ones), 14 days
CREATE TABLE IF NOT EXISTS explore (
  origin TEXT NOT NULL, destination TEXT NOT NULL, depart_date TEXT NOT NULL,
  nights INTEGER NOT NULL, price INTEGER NOT NULL,
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_explore ON explore(origin, checked_at);
CREATE INDEX IF NOT EXISTS idx_explore_checked ON explore(checked_at);

-- Friday to Sunday trips, kept apart from the regular route history
CREATE TABLE IF NOT EXISTS weekend_prices (
  origin TEXT NOT NULL, destination TEXT NOT NULL, depart_date TEXT NOT NULL, return_date TEXT NOT NULL,
  price INTEGER NOT NULL, typical INTEGER, airline TEXT, stops INTEGER,
  checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_weekend ON weekend_prices(origin, checked_at);
CREATE INDEX IF NOT EXISTS idx_weekend_checked ON weekend_prices(checked_at);

-- Every sale Seatdip has seen (for the archive), one row per route and departure month
CREATE TABLE IF NOT EXISTS deal_log (
  origin TEXT NOT NULL, destination TEXT NOT NULL, cabin TEXT NOT NULL, month TEXT NOT NULL,
  best_price INTEGER NOT NULL, typical INTEGER, pct INTEGER, depart_date TEXT, return_date TEXT,
  airline TEXT, mistake INTEGER NOT NULL DEFAULT 0,
  first_seen TEXT NOT NULL DEFAULT (datetime('now')), last_seen TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (origin, destination, cabin, month, first_seen)
);
CREATE INDEX IF NOT EXISTS idx_deal_log_seen ON deal_log(last_seen);

-- 6-digit sign-in codes (only a hash is kept)
CREATE TABLE IF NOT EXISTS login_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, code_hash TEXT NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_login_codes ON login_codes(user_id, created_at);

-- Phones that get push alerts (Expo push tokens from the app)
CREATE TABLE IF NOT EXISTS devices (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, platform TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), last_error TEXT
);

-- Chat usage, for the spending cap
CREATE TABLE IF NOT EXISTS chat_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, input_tokens INTEGER, output_tokens INTEGER,
  cost_micro INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_chat_usage ON chat_usage(created_at);
-- Trip finder and onboarding
ALTER TABLE users ADD COLUMN vibes TEXT;   -- comma list from data/places.json, picked in onboarding

-- Monthly climate per destination (Open-Meteo, last 3 years), filled by the Worker
CREATE TABLE IF NOT EXISTS climate (
  destination TEXT NOT NULL, month INTEGER NOT NULL, high REAL NOT NULL, rain REAL NOT NULL,
  PRIMARY KEY (destination, month)
);

-- A trip finder search someone asked to have priced
CREATE TABLE IF NOT EXISTS finder_searches (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, email TEXT, name TEXT,
  params TEXT NOT NULL,            -- JSON: from, vibes, start, end, nights, budget, label
  created_at TEXT NOT NULL DEFAULT (datetime('now')), notified_at TEXT
);
CREATE TABLE IF NOT EXISTS finder_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, search_id INTEGER NOT NULL,
  origin TEXT NOT NULL, destination TEXT NOT NULL, depart_date TEXT NOT NULL, nights INTEGER NOT NULL,
  price INTEGER, typical INTEGER, airline TEXT, done INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_finder_jobs ON finder_jobs(done, search_id);

-- One row per route check (Dec 2026).
--
-- D1's free plan allows 100,000 rows written a day for the whole account, and every row
-- in `prices` cost 5 (the row plus its 4 indexes), so one route check with ~17 dates cost
-- about 85. A check is now one row in `checks` with all its fares in a JSON list: about
-- 5 rows written per check, whatever the number of dates.
--
-- The price_rows views turn checks back into one row per fare with the old `prices`
-- columns, so queries read almost the same as before. Each view is pinned to one index
-- (a view can't take INDEXED BY from outside), so pick the view whose index fits:
--   price_rows_route   origin + destination + cabin + checked_at window
--   price_rows_origin  origin + checked_at window
--   price_rows_dest    destination + checked_at window
--   price_rows_recent  checked_at window only
--   price_rows_latest  origin + checked_at window, newest full check per route and trip length only
--                      (use this for "today's prices"; it reads about a tenth of the rows)
--   price_rows         let SQLite choose
-- `id` is check id * 1000 + position in the list, so a later check always has a higher id.

CREATE TABLE IF NOT EXISTS checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL,
  cabin TEXT NOT NULL,
  checked_at TEXT NOT NULL DEFAULT (datetime('now')),
  low INTEGER,                     -- cheapest fare in this check
  fares TEXT NOT NULL,             -- JSON: [[depart_date, return_date, price, typical, range_low, range_high, airline, stops, {"DL": 980}], ...]
  nights INTEGER,                  -- trip length of this check
  latest INTEGER NOT NULL DEFAULT 0 -- 1 on the newest full check of each route + cabin + nights (migrations/0006)
);
CREATE INDEX IF NOT EXISTS idx_checks_route ON checks(origin, destination, cabin, checked_at);
CREATE INDEX IF NOT EXISTS idx_checks_origin ON checks(origin, checked_at);
CREATE INDEX IF NOT EXISTS idx_checks_dest ON checks(destination, checked_at);
CREATE INDEX IF NOT EXISTS idx_checks_checked ON checks(checked_at);

DROP VIEW IF EXISTS price_rows;
CREATE VIEW price_rows AS
SELECT c.id * 1000 + f.key AS id, c.id AS check_id, c.origin, c.destination, c.cabin, c.checked_at,
       f.value ->> 0 AS depart_date, f.value ->> 1 AS return_date, f.value ->> 2 AS price,
       f.value ->> 3 AS typical, f.value ->> 4 AS range_low, f.value ->> 5 AS range_high,
       f.value ->> 6 AS airline, f.value ->> 7 AS stops, f.value ->> 8 AS airline_prices
FROM checks c, json_each(c.fares) f;

DROP VIEW IF EXISTS price_rows_route;
CREATE VIEW price_rows_route AS
SELECT c.id * 1000 + f.key AS id, c.id AS check_id, c.origin, c.destination, c.cabin, c.checked_at,
       f.value ->> 0 AS depart_date, f.value ->> 1 AS return_date, f.value ->> 2 AS price,
       f.value ->> 3 AS typical, f.value ->> 4 AS range_low, f.value ->> 5 AS range_high,
       f.value ->> 6 AS airline, f.value ->> 7 AS stops, f.value ->> 8 AS airline_prices
FROM checks c INDEXED BY idx_checks_route, json_each(c.fares) f;

DROP VIEW IF EXISTS price_rows_origin;
CREATE VIEW price_rows_origin AS
SELECT c.id * 1000 + f.key AS id, c.id AS check_id, c.origin, c.destination, c.cabin, c.checked_at,
       f.value ->> 0 AS depart_date, f.value ->> 1 AS return_date, f.value ->> 2 AS price,
       f.value ->> 3 AS typical, f.value ->> 4 AS range_low, f.value ->> 5 AS range_high,
       f.value ->> 6 AS airline, f.value ->> 7 AS stops, f.value ->> 8 AS airline_prices
FROM checks c INDEXED BY idx_checks_origin, json_each(c.fares) f;

DROP VIEW IF EXISTS price_rows_dest;
CREATE VIEW price_rows_dest AS
SELECT c.id * 1000 + f.key AS id, c.id AS check_id, c.origin, c.destination, c.cabin, c.checked_at,
       f.value ->> 0 AS depart_date, f.value ->> 1 AS return_date, f.value ->> 2 AS price,
       f.value ->> 3 AS typical, f.value ->> 4 AS range_low, f.value ->> 5 AS range_high,
       f.value ->> 6 AS airline, f.value ->> 7 AS stops, f.value ->> 8 AS airline_prices
FROM checks c INDEXED BY idx_checks_dest, json_each(c.fares) f;

DROP VIEW IF EXISTS price_rows_recent;
CREATE VIEW price_rows_recent AS
SELECT c.id * 1000 + f.key AS id, c.id AS check_id, c.origin, c.destination, c.cabin, c.checked_at,
       f.value ->> 0 AS depart_date, f.value ->> 1 AS return_date, f.value ->> 2 AS price,
       f.value ->> 3 AS typical, f.value ->> 4 AS range_low, f.value ->> 5 AS range_high,
       f.value ->> 6 AS airline, f.value ->> 7 AS stops, f.value ->> 8 AS airline_prices
FROM checks c INDEXED BY idx_checks_checked, json_each(c.fares) f;

CREATE INDEX IF NOT EXISTS idx_checks_latest ON checks(origin, checked_at) WHERE latest = 1;

DROP VIEW IF EXISTS price_rows_latest;
CREATE VIEW price_rows_latest AS
SELECT c.id * 1000 + f.key AS id, c.id AS check_id, c.origin, c.destination, c.cabin, c.checked_at,
       f.value ->> 0 AS depart_date, f.value ->> 1 AS return_date, f.value ->> 2 AS price,
       f.value ->> 3 AS typical, f.value ->> 4 AS range_low, f.value ->> 5 AS range_high,
       f.value ->> 6 AS airline, f.value ->> 7 AS stops, f.value ->> 8 AS airline_prices
FROM checks c INDEXED BY idx_checks_latest, json_each(c.fares) f
WHERE c.latest = 1;
CREATE TABLE IF NOT EXISTS snapshots (
  key TEXT PRIMARY KEY,
  ver TEXT NOT NULL,
  data TEXT NOT NULL,
  saved_at TEXT NOT NULL
) WITHOUT ROWID;
