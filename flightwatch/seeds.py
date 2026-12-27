"""Seeded routes: popular routes from the biggest US airports, checked about every 3 days even when nobody
watches them, so their route pages have real prices for Google and for people browsing (Aiden, Dec 12, 2026).

Rules:
- Watched routes come first, but each run keeps SEEDS_RESERVED (3) slots for seeds, and never checks
  more than SEEDS_PER_RUN (3) of them. About 70 seed checks a day. Adding
  routes here doesn't add Google searches, it only makes each one come around less often.
- A seed is re-checked at most every 3 days (SEED_HOURS), with one trip length.
- Seeds never send alerts. Once someone watches the same route, it's a normal watched route.
- Turn them off with SEEDS=0 in the environment.
"""
import os

# The 10 busiest US airports by passengers (FAA, 2024).
# Atlanta only since Dec 27, 2026 (Aiden), so Google searches go to routes people picked. The other airports were
# "DFW", "DEN", "ORD", "LAX", "JFK", "CLT", "LAS", "MCO", "MIA", "SFO".
SEED_ORIGINS = ["ATL"]

# Destination, nights. Mostly US cities (Aiden wants more US routes), plus the most popular trips abroad.
SEED_DESTS = [
    ("LAX", 4), ("LAS", 4), ("JFK", 4), ("MIA", 4), ("MCO", 4), ("DEN", 4), ("ORD", 4), ("SFO", 4),
    ("BOS", 4), ("SEA", 4), ("MSY", 4), ("HNL", 7),
    ("CUN", 5), ("SJU", 5), ("LHR", 7), ("CDG", 7), ("FCO", 7),
]

# Latin America, only from the airports with the most flights there (Dec 24, 2026)
LATIN_ORIGINS = ["ATL"]  # also "MIA", "JFK", "DFW", "LAX" until Dec 27, 2026
LATIN_DESTS = [("GUA", 5), ("BOG", 5), ("MDE", 5), ("CTG", 5), ("LIM", 7), ("UIO", 7), ("GIG", 7)]

SEED_HOURS = 72
SEEDS_PER_RUN = 3  # default; SEEDS_PER_RUN in the environment overrides it
SEED_MONTHS = 6


def per_run():
    return int(os.environ.get("SEEDS_PER_RUN") or SEEDS_PER_RUN)


RESERVED = 3  # slots kept for seeds in every run; SEEDS_RESERVED in the environment overrides it


def reserved():
    return int(os.environ.get("SEEDS_RESERVED") or RESERVED)


def enabled():
    return os.environ.get("SEEDS", "1") != "0"


def routes(cabin="ECONOMY"):
    """Every seeded route as a pseudo-watch (no person behind it, so no alerts)."""
    out = []
    for origin in SEED_ORIGINS:
        for dest, nights in SEED_DESTS + (LATIN_DESTS if origin in LATIN_ORIGINS else []):
            if dest == origin:
                continue
            out.append({"id": None, "user_id": None, "seed": True, "origin": origin, "destination": dest,
                        "cabin": cabin, "min_nights": nights, "max_nights": nights,
                        "months_ahead": SEED_MONTHS, "max_price": None, "drop_pct": 30, "max_stops": None})
    return out


def pick(watched_routes, last_full, hours_since, limit=None):
    """Seeds due this run: not already watched, not checked in SEED_HOURS, oldest first.

    watched_routes: set of (origin, destination, cabin) people watch.
    last_full: {(origin, destination, cabin): last full check time or None}.
    hours_since: function turning a last_full value into hours since it.
    """
    limit = per_run() if limit is None else limit
    due = []
    for w in routes():
        key = (w["origin"], w["destination"], w["cabin"])
        if key in watched_routes:
            continue
        last = last_full.get(key)
        hours = 10000 if not last else hours_since(last)
        if hours >= SEED_HOURS:
            due.append((hours, w))
    due.sort(key=lambda x: -x[0])
    return [w for _, w in due[:limit]]
