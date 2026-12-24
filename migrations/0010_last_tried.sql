-- Dec 24, 2026: remember every try, not only full checks, so each route is asked about at most twice a day
ALTER TABLE route_state ADD COLUMN last_tried TEXT;
