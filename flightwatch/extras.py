"""The extra jobs each price check runs after the regular routes:

- deal_log:   remember every sale for the public archive, and flag possible mistake fares
- weekends:   a few Friday to Sunday searches per run, kept in their own table
- bookings:   re-price trips people already booked and say when the fare drops
- budgets:    "anywhere under $X" watches, confirmed with a real search before alerting

Each one is small and wrapped so a failure never stops the main run.
"""
import json
import logging
from datetime import date, timedelta

from . import airlines, checks

log = logging.getLogger("flightwatch.extras")

SALE_DROP = 30
MIN_SAVINGS = 0  # no dollar minimum since Dec 12, 2026
MISTAKE_DROP = 55          # this far under typical, and well under Google's low range, looks like a mistake fare
WEEKEND_PER_RUN = 6
BOOKINGS_PER_RUN = 8
BOOKING_EVERY_HOURS = 6
BUDGET_CONFIRMS_PER_RUN = 4
BUDGET_REALERT_DAYS = 7

# Short-trip destinations for weekend searches (each home airport skips itself)
WEEKEND_DESTS = ["JFK", "BOS", "MIA", "MSY", "CHS", "AUS", "DEN", "LAX", "NAS", "CUN",
                 "ORD", "DCA", "SAV", "TPA", "LAS", "SJU", "NAS", "SAN", "SEA", "BNA"]


def is_sale(price, typical, range_low):
    return bool(typical and range_low and price < range_low
                and 100 * (typical - price) / typical >= SALE_DROP and typical - price >= MIN_SAVINGS)


def is_mistake(price, typical, range_low):
    """Much lower than Google has ever called normal for this trip."""
    return bool(typical and range_low and 100 * (typical - price) / typical >= MISTAKE_DROP
                and price <= 0.75 * range_low)


# ---------- archive ----------

def log_deals(db, origin, dest, cabin, results):
    """Record this route's sales by departure month. A sale seen again within 3 days
    extends the same entry (and keeps its lowest price); otherwise it's a new one."""
    by_month = {}
    for dep, ret, r in results:
        price, typ, low = r["price"], r.get("typical"), r.get("range_low")
        if not is_sale(price, typ, low):
            continue
        m = dep.isoformat()[:7]
        cur = by_month.get(m)
        if not cur or price < cur["price"]:
            opts = r.get("options") or []
            by_month[m] = {"price": price, "typical": typ, "dep": dep, "ret": ret,
                           "airline": ",".join(dict.fromkeys(opts[0]["airlines"])) if opts else None,
                           "mistake": is_mistake(price, typ, low)}
    if not by_month:
        return []
    recent = {r["month"]: r for r in db.query(
        """SELECT month, first_seen, best_price FROM deal_log WHERE origin=? AND destination=? AND cabin=?
           AND last_seen >= datetime('now', '-3 days')""", [origin, dest, cabin])}
    for m, d in by_month.items():
        pct = round(100 * (d["typical"] - d["price"]) / d["typical"])
        if m in recent:
            if d["price"] < recent[m]["best_price"]:
                db.execute("""UPDATE deal_log SET best_price=?, typical=?, pct=?, depart_date=?, return_date=?, airline=?,
                              mistake=?, last_seen=datetime('now') WHERE origin=? AND destination=? AND cabin=? AND month=? AND first_seen=?""",
                           [d["price"], d["typical"], pct, d["dep"].isoformat(), d["ret"].isoformat(), d["airline"],
                            int(d["mistake"]), origin, dest, cabin, m, recent[m]["first_seen"]])
            else:
                db.execute("UPDATE deal_log SET last_seen=datetime('now') WHERE origin=? AND destination=? AND cabin=? AND month=? AND first_seen=?",
                           [origin, dest, cabin, m, recent[m]["first_seen"]])
        else:
            db.execute("""INSERT INTO deal_log (origin, destination, cabin, month, best_price, typical, pct, depart_date,
                          return_date, airline, mistake) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                       [origin, dest, cabin, m, d["price"], d["typical"], pct, d["dep"].isoformat(),
                        d["ret"].isoformat(), d["airline"], int(d["mistake"])])
    return [m for m, d in by_month.items() if d["mistake"]]


# ---------- weekends ----------

def fridays(today=None, count=8):
    today = today or date.today()
    d = today + timedelta(days=5)
    d += timedelta(days=(4 - d.weekday()) % 7)
    return [d + timedelta(days=7 * i) for i in range(count)]


def weekend_plan(origins, slot, per_run=WEEKEND_PER_RUN, today=None):
    combos = [(o, d, f) for f in fridays(today) for o in sorted(origins)
              for d in dict.fromkeys(WEEKEND_DESTS) if d != o]
    if not combos:
        return []
    start = (slot * per_run) % len(combos)
    return [combos[(start + i) % len(combos)] for i in range(min(per_run, len(combos)))]


def run_weekends(db, checker, origins, slot):
    rows = []
    for o, d, fri in weekend_plan(origins, slot):
        r = checker.check(o, d, "ECONOMY", fri, 2)
        if not r:
            continue
        opts = r.get("options") or []
        rows.append([o, d, fri.isoformat(), (fri + timedelta(days=2)).isoformat(), r["price"], r.get("typical"),
                     ",".join(dict.fromkeys(opts[0]["airlines"])) if opts else None, opts[0]["stops"] if opts else None])
    if rows:
        db.execute("INSERT INTO weekend_prices (origin, destination, depart_date, return_date, price, typical, airline, stops) VALUES "
                   + ", ".join(["(?, ?, ?, ?, ?, ?, ?, ?)"] * len(rows)), [v for r in rows for v in r])
    db.execute("DELETE FROM weekend_prices WHERE checked_at < datetime('now', '-21 days')")
    log.info("weekends: %d prices", len(rows))
    return len(rows)


# ---------- bookings ----------

def price_for(r, airline):
    """Cheapest price on the booked airline (or overall if none was given)."""
    if not airline:
        return r["price"]
    hits = [o["price"] for o in (r.get("options") or []) if airlines.matches(o, [airline])]
    return min(hits) if hits else None


def check_bookings(db, checker, today=None):
    """Returns [(user row, booking, current price)] for fares that dropped enough."""
    today = today or date.today()
    rows = db.query(
        f"""SELECT b.*, u.name AS user_name, u.email AS user_email, u.token AS user_token
            FROM bookings b JOIN users u ON u.id = b.user_id
            WHERE u.active = 1 AND b.depart_date > ? AND (b.last_checked IS NULL OR b.last_checked < datetime('now', '-{BOOKING_EVERY_HOURS} hours'))
            ORDER BY b.last_checked IS NOT NULL, b.last_checked LIMIT {BOOKINGS_PER_RUN}""",
        [today.isoformat()])
    drops = []
    for b in rows:
        dep, ret = date.fromisoformat(b["depart_date"]), date.fromisoformat(b["return_date"])
        r = checker.check(b["origin"], b["destination"], b["cabin"], dep, (ret - dep).days)
        now = price_for(r, b["airline"]) if r else None
        db.execute("UPDATE bookings SET last_checked = datetime('now'), last_price = COALESCE(?, last_price) WHERE id = ?",
                   [now, b["id"]])
        if now is None:
            continue
        dropped = b["price_paid"] - now
        already = b["alerted_price"]
        if dropped >= b["min_drop"] and (already is None or now <= already - 10):
            drops.append((b, now))
    log.info("bookings: checked %d, %d dropped", len(rows), len(drops))
    return drops


def mark_booking_alerted(db, booking_id, price):
    db.execute("UPDATE bookings SET alerted_price = ? WHERE id = ?", [price, booking_id])


# ---------- budget watches ----------

def budget_matches(db, checker, region_of, today=None):
    """Returns {user_id: {"name","email","token","deals":[...]}} for fares under each
    person's budget. Uses real fares saved in the last 12 hours, plus a few Explore
    leads confirmed with a real search (Explore prices run low, so they're never used alone)."""
    today = today or date.today()
    watches = db.query(
        """SELECT b.*, u.name AS user_name, u.email AS user_email, u.token AS user_token
           FROM budget_watches b JOIN users u ON u.id = b.user_id
           WHERE b.active = 1 AND u.active = 1 AND u.confirmed = 1""")
    if not watches:
        return {}
    origins = sorted({w["origin"] for w in watches})
    marks = ",".join("?" * len(origins))
    # Cheapest saved fare per origin, destination and departure date in the last 12 hours
    cheapest = {}
    for f in checks.origin_fares(db, origins, "ECONOMY", "-12 hours"):
        key = (f["origin"], f["destination"], f["depart_date"])
        if key not in cheapest or f["price"] < cheapest[key]["price"]:
            cheapest[key] = {k: f[k] for k in ("origin", "destination", "depart_date", "return_date", "price", "typical")}
    real = list(cheapest.values())
    # A few Explore leads that look cheap and haven't had a real search lately
    seen = {(r["origin"], r["destination"]) for r in real}
    leads = db.query(
        f"""SELECT origin, destination, depart_date, nights, MIN(price) AS price FROM explore
            WHERE origin IN ({marks}) AND checked_at >= datetime('now', '-1 day') GROUP BY origin, destination
            ORDER BY price LIMIT 40""", origins)
    budget_of = {}
    for w in watches:
        budget_of[w["origin"]] = max(budget_of.get(w["origin"], 0), w["max_price"])
    confirmed = 0
    for lead in leads:
        if confirmed >= BUDGET_CONFIRMS_PER_RUN:
            break
        if (lead["origin"], lead["destination"]) in seen or lead["price"] > budget_of[lead["origin"]] * 0.8:
            continue
        dep = date.fromisoformat(lead["depart_date"])
        r = checker.check(lead["origin"], lead["destination"], "ECONOMY", dep, lead["nights"])
        confirmed += 1
        if not r:
            continue
        ret = dep + timedelta(days=lead["nights"])
        opts = r.get("options") or []
        checks.save(db, lead["origin"], lead["destination"], "ECONOMY", [checks.fare(
            dep.isoformat(), ret.isoformat(), r["price"], r.get("typical"), r.get("range_low"), r.get("range_high"),
            ",".join(dict.fromkeys(opts[0]["airlines"])) if opts else None, opts[0]["stops"] if opts else None)])
        real.append({"origin": lead["origin"], "destination": lead["destination"], "depart_date": dep.isoformat(),
                     "return_date": ret.isoformat(), "price": r["price"], "typical": r.get("typical")})

    sent = {}
    for a in db.query(f"SELECT budget_id, destination, price FROM budget_alerts WHERE sent_at >= datetime('now', '-{BUDGET_REALERT_DAYS} days')"):
        sent.setdefault((a["budget_id"], a["destination"]), []).append(a["price"])
    out = {}
    for w in watches:
        last_day = today + timedelta(days=30 * w["months_ahead"])
        best = {}
        for r in real:
            if r["origin"] != w["origin"] or r["price"] > w["max_price"]:
                continue
            dep = date.fromisoformat(r["depart_date"])
            if dep > last_day or dep < today:
                continue
            if w["region"] != "any" and region_of(r["destination"]) != w["region"]:
                continue
            prev = sent.get((w["id"], r["destination"]))
            if prev and r["price"] > 0.9 * min(prev):
                continue
            if r["destination"] not in best or r["price"] < best[r["destination"]]["price"]:
                best[r["destination"]] = r
        if not best:
            continue
        entry = out.setdefault(w["user_id"], {"name": w["user_name"], "email": w["user_email"],
                                              "token": w["user_token"], "deals": [], "sent": []})
        for d in sorted(best.values(), key=lambda x: x["price"])[:6]:
            entry["deals"].append({**d, "budget": w["max_price"]})
            entry["sent"].append((w["id"], d["destination"], d["depart_date"], d["price"]))
    log.info("budgets: %d watches, %d people with matches (%d leads confirmed)", len(watches), len(out), confirmed)
    return out


def record_budget(db, sent):
    for bid, dest, dep, price in sent:
        db.execute("INSERT INTO budget_alerts (budget_id, destination, depart_date, price) VALUES (?, ?, ?, ?)",
                   [bid, dest, dep, price])


def dumps(x):
    return json.dumps(x, separators=(",", ":"))
