-- Dec 12, 2026: account-wide nonstop-only toggle
ALTER TABLE users ADD COLUMN max_stops INTEGER; -- 0 = nonstop only, NULL = any
