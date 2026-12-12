"""Saved fares: one database row per route check.

D1's free plan allows 100,000 rows written a day for the whole account. When every fare
was its own row (5 writes each with indexes), one check of ~17 dates cost about 85. Now a
check is one row in `checks` with its fares in a JSON list, about 5 writes in all.

Each fare in the list is [depart_date, return_date, price, typical, range_low, range_high,
airline, stops, airline_prices], the same fields the old `prices` table had. SQL can still
see one row per fare through the price_rows views (see migrations/0005_checks.sql), but the
checker reads check rows and unpacks them here: one row read per check, not per fare.
"""
import json
from datetime import date

FIELDS = ("depart_date", "return_date", "price", "typical", "range_low", "range_high",
          "airline", "stops", "airline_prices")


def fare(depart, ret, price, typical=None, range_low=None, range_high=None,
         airline=None, stops=None, airline_prices=None, nonstop_prices=None):
    """One fare as stored in a check. airline_prices is a dict like {"DL": 980} or None.
    nonstop_prices (since Dec 12, 2026): the cheapest nonstop fare per airline, like {"DL": 1050}, or None."""
    return [str(depart), str(ret), price, typical, range_low, range_high, airline, stops,
            airline_prices or None, nonstop_prices or None]


def _nights(f):
    try:
        return (date.fromisoformat(f[1]) - date.fromisoformat(f[0])).days
    except (TypeError, ValueError):
        return None


def save(db, origin, destination, cabin, fares, full=False):
    """Save one route check. Does nothing when the check found no fares.

    full=True marks a regular full check of the route (all its sampled dates). It becomes the
    route's `latest` check for its trip length, and the one it replaces stops being latest.
    Pages that want today's prices read only latest checks (price_rows_latest), about a
    tenth of the rows that reading every check from the last few days took (D1's free plan
    allows 5 million rows read a day for the account). One-off single fares stay latest = 0."""
    fares = [f for f in fares if f and f[2] is not None]
    if not fares:
        return
    nights = _nights(fares[0])
    if full:
        db.execute(
            """UPDATE checks SET latest = 0 WHERE origin = ? AND destination = ? AND cabin = ?
               AND nights IS ? AND latest = 1""", [origin, destination, cabin, nights])
    db.execute(
        "INSERT INTO checks (origin, destination, cabin, low, fares, nights, latest) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [origin, destination, cabin, min(f[2] for f in fares), json.dumps(fares, separators=(",", ":")),
         nights, 1 if full else 0],
    )


def unpack(rows):
    """Check rows (with origin, destination, cabin, checked_at, fares and optionally id) into
    one dict per fare with the old prices column names. airline_prices comes back as JSON text,
    as the old column held it."""
    out = []
    for r in rows:
        try:
            fares = json.loads(r["fares"] or "[]")
        except (TypeError, ValueError):
            continue
        for i, f in enumerate(fares):
            item = dict(zip(FIELDS, list(f) + [None] * (len(FIELDS) - len(f))))
            if isinstance(item["airline_prices"], dict):
                item["airline_prices"] = json.dumps(item["airline_prices"], separators=(",", ":"))
            item.update(origin=r.get("origin"), destination=r.get("destination"), cabin=r.get("cabin"),
                        checked_at=r.get("checked_at"))
            if r.get("id") is not None:
                item["id"] = r["id"] * 1000 + i
            out.append(item)
    return out


def route_fares(db, origin, destination, cabin, since_sql):
    """Every fare saved for one route since a datetime() offset like '-60 days'."""
    return unpack(db.query(
        """SELECT id, origin, destination, cabin, checked_at, fares FROM checks INDEXED BY idx_checks_route
           WHERE origin = ? AND destination = ? AND cabin = ? AND checked_at >= datetime('now', ?)
           ORDER BY id""",
        [origin, destination, cabin, since_sql]))


def origin_fares(db, origins, cabin, since_sql):
    """Every fare saved from these airports in one cabin since a datetime() offset."""
    if not origins:
        return []
    marks = ",".join("?" * len(origins))
    return unpack(db.query(
        f"""SELECT id, origin, destination, cabin, checked_at, fares FROM checks INDEXED BY idx_checks_origin
            WHERE origin IN ({marks}) AND cabin = ? AND checked_at >= datetime('now', ?) ORDER BY id""",
        list(origins) + [cabin, since_sql]))
