-- Dec 12, 2026: when people can travel, how often they hear about sales, and other airlines' bar
ALTER TABLE users ADD COLUMN windows TEXT;                         -- 'summer,winter,spring,weekends' or 'any'; empty = any
ALTER TABLE users ADD COLUMN alert_mode TEXT NOT NULL DEFAULT 'all'; -- 'all' right away, 'big' only 40%+, 'weekly' Sunday roundup
ALTER TABLE users ADD COLUMN other_airlines_pct INTEGER;           -- with airline_mode 'only': other airlines alert at this % off; NULL = never
