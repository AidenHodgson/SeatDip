"""Daily run: check every watched route once, save prices, email deals.

Usage:
  python -m flightwatch.main            # normal run
  python -m flightwatch.main --test     # also email the admin a short "email
                                        # is working" note
"""
import argparse
import atexit
import json
import logging
import os
import time
from datetime import date, datetime, timedelta, timezone

from . import airlines, checks, deals, extras, github_alert, mailer, nearby, notify, outbox, radar, schools, seeds, travel, trend, window
from .db import D1
from .search import PriceChecker, booking_link, sample_departures

log = logging.getLogger("flightwatch")
HISTORY_DAYS = 60
# Full checks per run (runs are about hourly), seeded routes included. Was 25 until Dec 24, 2026: about 460 checks
# (8,000 Google searches) a day got us refused from Dec 16 on. 11 a run is about 5,000 searches a day.
# Back to 25 on Dec 25, 2026 (Aiden), but a route that prices none of its first PROBE_DATES dates is dropped there, so a
# refused run asks about 50 dates across 25 routes. Google tends to answer a few routes fully and the rest not at all.
# Each route is still asked at most twice a day, so the daily total stays the same when Google answers.
ROUTES_PER_RUN = 25
PROBE_DATES = 2
RADAR_EVERY_HOURS = 3     # the Explore scan is about 18 requests, so it doesn't run every hour
MAX_RADAR_PER_RUN = 15    # extra full checks for routes the radar flagged
BIG_SALE_PCT = 40         # "only the biggest sales" alert mode
# Ask Google about a route at most twice a day (Aiden, Dec 24, 2026), counting tries Google refused and routes the
# radar flagged. Just under 12 so an hourly run doesn't push it to 13.
MIN_HOURS_BETWEEN = 11.5
# D1's free plan allows 100,000 rows written a day for the whole Cloudflare account (Basecamp shares it).
# The checker stops for the day once it has written this many, leaving the rest for the site and Basecamp.
WRITE_BUDGET = int(os.environ.get("WRITE_BUDGET") or 60000)
# Google sometimes answers "too many requests" (HTTP 429) for an hour or two. Each refused date costs about a
# minute of waiting, so a throttled run used to grind on for 2 to 3 hours, return 1 to 8 fares per route instead
# of about 18, and block the next hourly runs (Dec 4 to 6, 2026). Now the run stops once this many dates in a row
# are refused; the next hourly run tries again.
THROTTLE_STOP = 4
# A full check that came back with fewer than this share of its planned dates is saved for history but doesn't
# become the route's `latest` check (today's prices), and the route stays due so the next run re-checks it.
COMPLETE_SHARE = 0.6
SEARCH_PAUSE = (0.4, 1.0) # seconds between Google searches, randomized, to keep a gentle pace


def is_blocked(checker):
    """True once Google has refused enough searches that this run should stop."""
    if hasattr(checker, "blocked"):
        return checker.blocked()
    return getattr(checker, "throttled", 0) >= THROTTLE_STOP


# When Google refuses a run, later runs sit out for a while instead of asking again every hour: 2 hours, then 4,
# then 6. A run that finishes without being refused clears it. Kept in settings as "until|times in a row".
PAUSE_HOURS = (2, 4, 6)


def google_pause(db):
    rows = db.query("SELECT value FROM settings WHERE key = 'google_pause'")
    until, _, times = ((rows[0]["value"] if rows else "") or "").partition("|")
    return until, int(times or 0)


def save_google_pause(db, blocked):
    _, times = google_pause(db)
    if not blocked and not times:
        return
    value = ""
    if blocked:
        hours = PAUSE_HOURS[min(times, len(PAUSE_HOURS) - 1)]
        until = datetime.now(timezone.utc) + timedelta(hours=hours)
        value = f"{until:%Y-%m-%d %H:%M:%S}|{times + 1}"
        log.warning("Google is refusing searches. Next check in about %d hours.", hours)
    db.execute("INSERT INTO settings (key, value, updated_at) VALUES ('google_pause', ?, datetime('now')) "
               "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", [value])


def load_watches(db):
    return db.query(
        """SELECT w.*, u.name AS user_name, u.email AS user_email,
                  u.token AS user_token, u.basecamp AS user_basecamp,
                  u.airlines AS user_airlines, u.airline_mode AS user_airline_mode,
                  u.nearby AS user_nearby, u.nearby_savings AS user_nearby_savings,
                  u.school AS user_school, u.breaks_only AS user_breaks_only,
                  u.windows AS user_windows, u.alert_mode AS user_alert_mode,
                  u.other_airlines_pct AS user_other_pct, u.max_stops AS user_max_stops
           FROM watches w JOIN users u ON u.id = w.user_id
           WHERE w.active = 1 AND u.active = 1 AND u.confirmed = 1"""
    )


def trip_length(w, slot=None):
    """Rotate through middle, shortest and longest trip length, one per run, so every
    length gets checked over a day without tripling the searches in a single run."""
    lo, hi = w["min_nights"], w["max_nights"]
    choices = [round((lo + hi) / 2), lo, hi]
    if slot is None:
        slot = int(time.time() // (3 * 3600))
    return choices[slot % 3]


def route_key(w, slot=None):
    return (w["origin"], w["destination"], w["cabin"], trip_length(w, slot))


def route_history(db, origin, destination, cabin):
    rows = checks.route_fares(db, origin, destination, cabin, f"-{HISTORY_DAYS} days")
    return [r["price"] for r in rows], len({(r["checked_at"] or "")[:10] for r in rows})


def save_trend(db, origin, dest, cabin, results):
    """Keep Google's 60-day history for the cheapest date, for the route page and emails."""
    with_hist = [(dep, ret, r) for dep, ret, r in results if len(r.get("history") or []) >= 10]
    if not with_hist:
        return
    dep, ret, r = min(with_hist, key=lambda x: x[2]["price"])
    series = trend.series_from_history(r["history"])
    db.execute(
        """INSERT INTO route_trends (origin, destination, cabin, depart_date, return_date, series, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(origin, destination, cabin) DO UPDATE SET depart_date=excluded.depart_date,
             return_date=excluded.return_date, series=excluded.series, updated_at=excluded.updated_at""",
        [origin, dest, cabin, dep.isoformat(), ret.isoformat(), json.dumps(series, separators=(",", ":"))],
    )


def pick_options(w, results, everyone=False):
    """Each date's itineraries, narrowed to the person's airlines.

    'only' mode: just those airlines (other airlines can still alert through other_airlines_pct, see
    evaluate_watch). 'prefer' mode (older accounts): those airlines if they fly this route on any date
    we checked, otherwise any airline. everyone=True skips the airline filter."""
    wanted = airlines.parse(w.get("user_airlines"))
    max_stops = w.get("max_stops")
    if max_stops is None:
        max_stops = w.get("user_max_stops")  # account-wide "nonstop only" (Dec 12, 2026)
    per_date = []
    for dep, ret, r in results:
        opts = r.get("options") or [{"price": r["price"], "airlines": [], "stops": None}]
        if max_stops is not None:  # nonstop only / one stop max
            opts = [o for o in opts if o.get("stops") is not None and o["stops"] <= max_stops]
        per_date.append((dep, ret, r, opts))
    if not wanted or everyone:
        return per_date, bool(wanted)
    narrowed = [(dep, ret, r, [o for o in opts if airlines.matches(o, wanted)]) for dep, ret, r, opts in per_date]
    if (w.get("user_airline_mode") or "prefer") == "only" or any(opts for *_, opts in narrowed):
        return narrowed, False
    return per_date, True  # nothing on their airlines here, so fall back to any


def evaluate_watch(w, results, normal):
    """Find this person's sale on this route, or None. Looks at every date so the
    email can say when the sale runs (one week, a month, a whole season)."""
    last_day = date.today() + timedelta(days=30 * w["months_ahead"])
    results = [x for x in results if x[0] <= last_day]
    if w.get("user_breaks_only") and w.get("user_school"):  # only trips that fit their school breaks
        results = [x for x in results if schools.fits(w["user_school"], x[0], x[1])]
    if w.get("user_windows"):  # only trips in the times they can travel (summer, winter break...)
        results = [x for x in results if travel.fits(w["user_windows"], x[0], x[1], w.get("user_school"), schools.fits)]
    drop = w["drop_pct"]
    if (w.get("user_alert_mode") or "all") == "big":  # only the biggest sales
        drop = max(drop, BIG_SALE_PCT)
    deal = _evaluate(w, results, normal, drop)
    other_pct = w.get("user_other_pct")
    if (deal is None and other_pct and airlines.parse(w.get("user_airlines"))
            and (w.get("user_airline_mode") or "prefer") == "only"):
        # Strict airline pick, but they asked to hear about other airlines' sales past their own bar
        deal = _evaluate(w, results, normal, max(drop, other_pct), everyone=True)
    return deal


def _evaluate(w, results, normal, drop, everyone=False):
    dated, fell_back = pick_options(w, results, everyone=everyone)
    checked, sales = 0, []
    for dep, ret, r, opts in dated:
        if not opts:
            continue
        checked += 1
        best = opts[0]
        price, typical, range_low = best["price"], r.get("typical"), r.get("range_low")
        if typical and range_low:
            sale = deals.is_sale(price, typical, range_low, drop)  # Google's numbers
            usual = typical
        else:
            sale = deals.is_deal(price, normal, drop)  # our own history
            usual = normal
        cheap_enough = w["max_price"] is not None and price <= w["max_price"]
        if sale or cheap_enough:
            sales.append({"dep": dep, "ret": ret, "price": price, "usual": usual, "option": best,
                          "range": (r.get("range_low"), r.get("range_high"))})
    if not sales:
        return None
    day_bests = [opts[0]["price"] for _, _, _, opts in dated if opts]
    avg = round(sum(day_bests) / len(day_bests)) if day_bests else None
    top = min(sales, key=lambda x: x["price"])
    top_r = next((r for d, _, r in results if d == top["dep"]), {})
    verdict = trend.verdict(trend.series_from_history(top_r.get("history")), top["price"])
    usual = int(top["usual"]) if top["usual"] else None
    return {
        "origin": w["origin"], "destination": w["destination"],
        "price": top["price"], "normal": usual,
        "pct_off": round(100 * (1 - top["price"] / usual)) if usual else None,
        "mistake": extras.is_mistake(top["price"], usual, top["range"][0]),
        "range_low": top["range"][0], "range_high": top["range"][1],
        "depart": top["dep"].isoformat(), "return": top["ret"].isoformat(),
        "nights": (top["ret"] - top["dep"]).days,
        "flight": airlines.describe(top["option"]),
        "other_airline": fell_back,
        "trend": verdict,
        "avg": avg, "avg_n": len(day_bests),
        "window": window.describe([x["dep"] for x in sales]),
        "window_share": window.share(len(sales), checked),
        "sale_dates": len(sales),
        "price_span": (min(x["price"] for x in sales), max(x["price"] for x in sales)),
        "dates": [  # every sale date, cheapest first, each with its own link
            {"depart": x["dep"].isoformat(), "return": x["ret"].isoformat(), "price": x["price"],
             "flight": airlines.describe(x["option"]),
             "link": booking_link(w["origin"], w["destination"], x["dep"].isoformat(), x["ret"].isoformat())}
            for x in sorted(sales, key=lambda x: x["price"])[:8]
        ],
        "link": booking_link(w["origin"], w["destination"], top["dep"].isoformat(), top["ret"].isoformat()),
    }


class DryRunDB:
    """Reads from the real database, skips every write."""
    def __init__(self, db):
        self.db = db

    def query(self, sql, params=None):
        if sql.lstrip().upper().startswith("SELECT"):
            return self.db.query(sql, params)
        return []

    def execute(self, sql, params=None):
        self.query(sql, params)


def _ts(text):
    from datetime import datetime, timezone
    return datetime.strptime(text, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp()


def home_low(db, route_low, origin, dest, cabin):
    """Cheapest fare from home to this destination: this run if checked, else the latest saved."""
    if (origin, dest, cabin) in route_low:
        return route_low[(origin, dest, cabin)]
    rows = db.query(
        """SELECT MIN(low) AS low FROM checks INDEXED BY idx_checks_route WHERE origin=? AND destination=? AND cabin=?
           AND checked_at >= datetime('now', '-12 hours')""", [origin, dest, cabin])
    route_low[(origin, dest, cabin)] = rows[0]["low"] if rows else None
    return route_low[(origin, dest, cabin)]


def sort_out(db, candidates, route_low):
    """Group deals by person. A nearby-airport sale only counts if it beats the best fare
    from home by the person's threshold, and each destination appears once (cheapest wins)."""
    per_user = {}
    for w, deal in candidates:
        home = w.get("home_origin")
        if home:
            low = home_low(db, route_low, home, w["destination"], w["cabin"])
            saves = (low - deal["price"]) if low else None
            if low and saves < (w.get("user_nearby_savings") or 150):
                continue
            deal["nearby"] = {"home": home, "hours": nearby.drive_hours(home, w["origin"]), "saves": saves}
        entry = per_user.setdefault(w["user_email"], {
            "name": w["user_name"], "deals": [], "token": w.get("user_token"), "user_id": w["user_id"],
            "basecamp": w.get("user_basecamp"), "sent": [], "_by_dest": {},
            "weekly": (w.get("user_alert_mode") or "all") == "weekly",
        })
        prev = entry["_by_dest"].get(w["destination"])
        if prev and prev[1]["price"] <= deal["price"]:
            continue
        entry["_by_dest"][w["destination"]] = (w, deal)
    for entry in per_user.values():
        for w, deal in entry.pop("_by_dest").values():
            entry["deals"].append(deal)
            entry["sent"].append((w["id"], deal["depart"], deal["return"], deal["price"]))
    return per_user


def _writes_key():
    return "writes:" + datetime.now(timezone.utc).strftime("%Y-%m-%d")


def writes_today(db):
    """Rows the checker has written today (UTC, the day D1's limit uses)."""
    rows = db.query("SELECT value FROM settings WHERE key = ?", [_writes_key()])
    return int(float(rows[0]["value"] or 0)) if rows else 0  # D1 can hand numbers back as "2820.0"


def record_writes(db):
    """Add this run's written rows to today's total. Safe to call more than once."""
    new = getattr(db, "rows_written", 0) - getattr(db, "_recorded", 0)
    if new <= 0:
        return
    db._recorded = getattr(db, "_recorded", 0) + new
    try:
        db.execute("""INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
                      ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS REAL) + CAST(excluded.value AS REAL) AS INTEGER),
                      updated_at = excluded.updated_at""", [_writes_key(), str(int(new))])
        db.execute("DELETE FROM settings WHERE key LIKE 'writes:%' AND updated_at < datetime('now', '-7 days')")
    except Exception as e:
        log.warning("could not record rows written: %s", e)


def run(test=False, dry_run=False):
    db = DryRunDB(D1()) if dry_run else D1()
    if dry_run:
        mailer.send = lambda to, subject, html, text: print(f"\n[dry run] would email {to}: {subject}\n{text}\n")
        github_alert.report_failure = github_alert.clear_failure = lambda *a, **k: None
    # Send any queued welcome or lost-link emails first, so they aren't stuck behind the check
    if not dry_run:
        try:
            outbox.run(db)
        except Exception as e:
            log.warning("outbox failed: %s", e)

    # Cloudflare starts checks on time and GitHub's own schedule is a backup.
    # Skip if another check started recently so the two don't double up.
    if not test and not dry_run and not os.environ.get("FORCE_CHECK"):
        last = db.query("SELECT value FROM settings WHERE key = 'check_started' AND "
                        "value >= datetime('now', '-40 minutes')")
        if last:
            log.info("A check already started at %s UTC. Skipping this one.", last[0]["value"])
            return
        until, _ = google_pause(db)
        if until > datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"):
            log.info("Google refused recent searches, so checks are paused until %s UTC.", until)
            return
    used = 0 if dry_run else writes_today(db)
    if used >= WRITE_BUDGET and not test:
        log.warning("Write budget used up today (%d of %d rows). Skipping until midnight UTC.", used, WRITE_BUDGET)
        return
    if not dry_run:
        atexit.register(record_writes, db)
        db.execute("INSERT INTO settings (key, value, updated_at) VALUES ('check_started', datetime('now'), datetime('now')) "
                   "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")

    checker = PriceChecker()
    checker.stop_after = THROTTLE_STOP
    every = int(os.environ.get("SAMPLE_EVERY_DAYS") or 10)
    watches = load_watches(db)
    if not watches:
        log.info("No active watches. Add some with: python -m flightwatch.manage")
        return

    # Nearby airports: watch each route from them too. These copies keep the real watch
    # id (so alerts dedupe together) and remember the home airport to compare against.
    expanded = []
    for w in watches:
        expanded.append(w)
        for code in nearby.parse(w.get("user_nearby")):
            if code not in (w["origin"], w["destination"]):
                expanded.append({**w, "origin": code, "home_origin": w["origin"]})

    # Group watches so each unique route is only searched once
    groups = {}
    for w in expanded:
        groups.setdefault(route_key(w), []).append(w)
    # Pick this run's routes. Runs are small and frequent (about hourly):
    #  1. the radar (cheap Explore scan) flags routes that suddenly look cheap; those go first
    #  2. then routes by priority: how long since their last full check, times how many watch it
    total = len(groups)
    if not os.environ.get("SAMPLE_EVERY_DAYS"):
        every = 10 if total <= 60 else 14
    slot = int(time.time() // 3600)
    flagged = {}
    if os.environ.get("RADAR", "1") != "0" and not dry_run and slot % RADAR_EVERY_HOURS == 0 and not google_pause(db)[1]:
        try:
            homes = {w["origin"] for w in watches}
            homes |= {r["origin"] for r in db.query("SELECT DISTINCT origin FROM budget_watches WHERE active = 1")}
            flagged = radar.run_scan(db, {(k[0], k[1]) for k in groups}, slot, extra_origins=sorted(homes))
        except Exception as e:
            log.warning("radar failed, carrying on with the regular checks: %s", e)
    state = db.query("SELECT origin, destination, cabin, last_full, last_tried FROM route_state")
    last_tried = {(r["origin"], r["destination"], r["cabin"]): r["last_tried"] for r in state if r["last_tried"]}
    last_seen = {(r["origin"], r["destination"], r["cabin"]): r["last_tried"] or r["last_full"] for r in state}

    def hours_since(last):
        return 1000 if not last else max(0.5, (time.time() - _ts(last)) / 3600)

    def due(key):
        return hours_since(last_seen.get(key[:3])) >= MIN_HOURS_BETWEEN

    def priority(key):
        return hours_since(last_seen.get(key[:3])) * (1 + 0.5 * (len({w["user_id"] for w in groups[key]}) - 1))

    urgent = [k for k in groups if (k[0], k[1]) in flagged
              and hours_since(last_tried.get(k[:3])) >= MIN_HOURS_BETWEEN][:MAX_RADAR_PER_RUN]
    rest = sorted((k for k in groups if k not in urgent), key=priority, reverse=True)
    budget = int(os.environ.get("ROUTES_PER_RUN", ROUTES_PER_RUN))
    # Keep a few slots for seeded routes so they get checked even when watched routes are all due (Dec 12, 2026)
    reserve = seeds.reserved() if seeds.enabled() else 0
    chosen = urgent + [k for k in rest if due(k)][:max(1, budget - reserve)]
    reasons = {k: flagged[(k[0], k[1])] for k in urgent}
    groups = {k: groups[k] for k in chosen}
    # Seeded routes (popular routes from the biggest US airports, see seeds.py) use the room left in this run,
    # every few days each. Nobody watches them, so they never alert; they keep route pages priced.
    seeded = []
    if seeds.enabled():
        room = max(0, budget - (len(chosen) - len(urgent)))
        watched = {k[:3] for k in groups} | {route_key(w)[:3] for w in expanded}
        for w in seeds.pick(watched, last_seen, hours_since, limit=min(room, seeds.per_run())):
            k = route_key(w)
            groups[k] = [w]
            reasons[k] = "seed"
            seeded.append(k)
    log.info("%d people watching %d unique routes; checking %d this run (%d flagged by radar, %d seeded), a date every %d days",
             len({w['user_id'] for w in watches}), total, len(groups), len(urgent), len(seeded), every)

    # Recent alerts for everyone in one call, to avoid a database call per route per person
    recent_alerts = {}
    for a in db.query("SELECT watch_id, price FROM alerts WHERE sent_at >= datetime('now', ?)",
                      [f"-{deals.REALERT_DAYS} days"]):
        recent_alerts.setdefault(a["watch_id"], []).append(a["price"])

    checker.probing = True  # each route gets its try; the whole run is judged after the loop
    candidates = []  # (watch, deal) pairs, sorted out per person after every route is checked
    route_low = {}   # (origin, dest, cabin) -> cheapest fare this run
    for (origin, dest, cabin, nights), ws in groups.items():
        if used + getattr(db, "rows_written", 0) >= WRITE_BUDGET:
            log.warning("Write budget reached (%d rows today). Stopping checks until midnight UTC.",
                        used + db.rows_written)
            break
        if is_blocked(checker):
            log.warning("Google is refusing searches (HTTP 429). Stopping this run; the next one will try again.")
            break
        if not dry_run:  # counts even if Google refuses, so a failing route isn't asked about again every hour
            db.execute("""INSERT INTO route_state (origin, destination, cabin, last_tried) VALUES (?, ?, ?, datetime('now'))
                          ON CONFLICT(origin, destination, cabin) DO UPDATE SET last_tried = excluded.last_tried""",
                       [origin, dest, cabin])
        months = max(w["months_ahead"] for w in ws)
        history, days_seen = route_history(db, origin, dest, cabin)
        normal = deals.baseline(history, days_seen)

        # One search per departure date, shared by everyone watching this route,
        # plus the first day of each school break for people who set a school
        results, fares = [], []
        plan = [(d, nights) for d in sample_departures(months, every_days=every)]
        school_keys = {w.get("user_school") for w in ws if w.get("user_school")}
        plan += [x for x in schools.break_departures(school_keys, months, nights) if x not in plan]
        for i, (depart, n) in enumerate(plan):
            if is_blocked(checker) or (i >= PROBE_DATES and not results):
                break
            r = checker.check(origin, dest, cabin, depart, n)
            if r is None:
                continue
            ret = depart + timedelta(days=n)
            results.append((depart, ret, r))
            opts = r.get("options") or []
            per_airline, nonstop = {}, {}
            for o in opts:  # cheapest fare that includes each airline, and the cheapest nonstop per airline
                for a in set(o["airlines"]):
                    per_airline[a] = min(per_airline.get(a, o["price"]), o["price"])
                    if o.get("stops") == 0:
                        nonstop[a] = min(nonstop.get(a, o["price"]), o["price"])
            fares.append(checks.fare(depart.isoformat(), ret.isoformat(), r["price"],
                                     r.get("typical"), r.get("range_low"), r.get("range_high"),
                                     ",".join(dict.fromkeys(opts[0]["airlines"])) if opts else None,
                                     opts[0]["stops"] if opts else None, per_airline, nonstop))
        # The whole check is one row (about 5 rows written with its indexes, whatever the number of
        # dates). D1's free plan allows 100,000 rows written a day for the account; see checks.py.
        complete = len(fares) >= COMPLETE_SHARE * len(plan)
        checks.save(db, origin, dest, cabin, fares, full=complete)
        save_trend(db, origin, dest, cabin, results)
        try:
            extras.log_deals(db, origin, dest, cabin, results)
        except Exception as e:
            log.warning("deal log failed for %s-%s: %s", origin, dest, e)
        if complete:
            db.execute(
                """INSERT INTO route_state (origin, destination, cabin, last_full, last_reason) VALUES (?, ?, ?, datetime('now'), ?)
                   ON CONFLICT(origin, destination, cabin) DO UPDATE SET last_full = excluded.last_full, last_reason = excluded.last_reason""",
                [origin, dest, cabin, reasons.get((origin, dest, cabin, nights), "scheduled")],
            )
        else:
            log.warning("%s-%s %s %sn: only %d of %d dates priced, keeping the previous full check as today's prices",
                        origin, dest, cabin, nights, len(fares), len(plan))
        log.info("%s-%s %s %sn: %d prices, own normal=%s", origin, dest, cabin, nights, len(results), normal)
        if not results:
            continue

        route_low[(origin, dest, cabin)] = min(min(r["price"], route_low.get((origin, dest, cabin), r["price"])) for _, _, r in results)
        for w in ws:
            if w.get("seed"):  # seeded route: prices only, nobody to alert
                continue
            deal = evaluate_watch(w, results, normal)
            if deal is None:
                continue
            if not deals.should_alert(deal["price"], recent_alerts.get(w["id"], [])):
                continue
            candidates.append((w, deal))

    checker.probing = False
    if not dry_run:
        save_google_pause(db, is_blocked(checker))

    per_user = sort_out(db, candidates, route_low)

    site = os.environ.get("SITE_URL", "").strip().rstrip("/")
    failed, pending, errors = [], [], []

    def record(info):
        # Only remember a deal as sent once it actually went out,
        # so a failed email gets retried on the next run
        for watch_id, dep, ret, price in info["sent"]:
            db.execute(
                "INSERT INTO alerts (watch_id, depart_date, return_date, price) VALUES (?, ?, ?, ?)",
                [watch_id, dep, ret, price],
            )

    login_broken = False
    for email, info in per_user.items():
        if login_broken:
            failed.append(email)
            pending.append((info["name"], info["deals"]))
            continue
        manage_url = f"{site}/u/{info['token']}" if site and info.get("token") else None
        if info.get("weekly"):  # they picked one Sunday roundup: save the sales for it, send nothing now
            record(info)
            log.info("held %d for %s's Sunday roundup", len(info["deals"]), info["name"])
            continue
        if info.get("basecamp") and notify.enabled():
            try:
                notify.post_basecamp(info["deals"], manage_url)
                record(info)
                log.info("posted %d to Basecamp for %s", len(info["deals"]), info["name"])
                continue
            except Exception as e:  # fall back to email
                log.warning("Basecamp post failed, emailing instead: %s", e)
        subject, html, text = mailer.render(info["name"], info["deals"], manage_url)
        try:
            mailer.send(email, subject, html, text)
            record(info)
            notify.push_users(db, [info["user_id"]], subject, "Tap to see the dates.", manage_url)
            log.info("emailed %s (%d)", email, len(info["deals"]))
        except Exception as e:  # one bad email shouldn't stop the others
            failed.append(email)
            pending.append((info["name"], info["deals"]))
            errors.append(str(e))
            log.error("could not email %s: %s", email, e)
            if isinstance(e, mailer.EmailLoginError):
                # Same login for everyone: stop trying, keep the rest of the deals waiting
                login_broken = True

    if not dry_run and not login_broken and os.environ.get("EXTRAS", "1") != "0":
        e3 = run_extras(db, checker, watches, slot, site)
        if e3:
            failed.append("extras")
            errors += e3

    if test and not login_broken:
        f2, e2 = send_setup_emails(watches, site)
        failed += f2
        errors += e2

    # Backup channel: a GitHub issue that says what broke and holds the waiting deals
    try:
        if errors:
            github_alert.report_failure(errors[0], pending)
        elif per_user or test:
            github_alert.clear_failure()
    except Exception as e:
        log.warning("could not update the GitHub issue: %s", e)

    # Keep the database small: old checks aren't used for "normal" anymore
    db.execute("DELETE FROM checks WHERE checked_at < datetime('now', '-120 days')")
    if not dry_run:
        record_writes(db)
    if failed:
        # Prices are saved and unsent deals retry next run. Exit non-zero so the
        # run shows red in GitHub, with the reason as the last line of the log.
        raise SystemExit(f"Prices saved. Email failed for {len(failed)} person(s): {errors[0]}")


def run_extras(db, checker, watches, slot, site):
    """Weekend searches, booked-trip re-pricing and budget watches. Returns email errors."""
    from .data import region_of
    errors = []
    homes = {w["origin"] for w in watches}
    from . import finder
    for name, job in [("weekends", lambda: extras.run_weekends(db, checker, homes, slot)),
                      ("finder", lambda: finder.run(db, checker, limit=10))]:
        try:
            job()
        except Exception as e:
            log.warning("%s failed: %s", name, e)
    try:
        drops = extras.check_bookings(db, checker)
    except Exception as e:
        log.warning("bookings failed: %s", e)
        drops = []
    by_user = {}
    for b, now in drops:
        by_user.setdefault(b["user_id"], []).append((b, now))
    for uid, items in by_user.items():
        b0 = items[0][0]
        url = f"{site}/u/{b0['user_token']}" if site else None
        subject, html, text = mailer.render_booking_drop(b0["user_name"], items, url)
        try:
            mailer.send(b0["user_email"], subject, html, text)
            for b, now in items:
                extras.mark_booking_alerted(db, b["id"], now)
            notify.push_users(db, [uid], subject, "You might be able to get money back.", url)
        except Exception as e:
            errors.append(str(e))
    try:
        matches = extras.budget_matches(db, checker, region_of)
    except Exception as e:
        log.warning("budget watches failed: %s", e)
        matches = {}
    for uid, info in matches.items():
        url = f"{site}/u/{info['token']}" if site else None
        subject, html, text = mailer.render_budget(info["name"], info["deals"], url)
        try:
            mailer.send(info["email"], subject, html, text)
            extras.record_budget(db, info["sent"])
            notify.push_users(db, [uid], subject, "Under your budget right now.", url)
        except Exception as e:
            errors.append(str(e))
    return errors


def send_setup_emails(watches, site):
    """Test mode: one short "email is working" note, to the admin only (ADMIN_EMAIL, or
    the first account). Nobody else gets test emails."""
    admin_email = os.environ.get("ADMIN_EMAIL", "").strip().lower()
    mine = [w for w in watches if (w["user_email"] == admin_email if admin_email else w["user_id"] == min(x["user_id"] for x in watches))]
    if not mine:
        return [], []
    w = mine[0]
    manage_url = f"{site}/u/{w['user_token']}" if site and w.get("user_token") else None
    subject, html, text = mailer.render_setup(w["user_name"], len(mine), manage_url)
    try:
        mailer.send(w["user_email"], subject, html, text)
        log.info("sent setup email to the admin")
        return [], []
    except Exception as e:
        log.error("could not send the test email: %s", e)
        return [w["user_email"]], [str(e)]

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    p = argparse.ArgumentParser()
    p.add_argument("--test", "--report", dest="test", action="store_true",
                   help="also email the admin a short test note (no fares)")
    p.add_argument("--dry-run", action="store_true",
                   help="check prices and print what would be sent, without saving or emailing")
    a = p.parse_args()
    run(test=a.test, dry_run=a.dry_run)
