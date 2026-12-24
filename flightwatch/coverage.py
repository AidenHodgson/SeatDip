"""One-off report: how many watched routes does Travelpayouts have usable prices for, and how close are they to the
Google prices we already saved? Reads only, saves nothing, emails nobody. Run by the "Price source test" Action."""
import collections
import statistics

from . import checks, travelpayouts
from .db import D1


def main():
    db, tp = D1(), travelpayouts.Client()
    routes = db.query("""SELECT w.origin, w.destination, MIN(w.min_nights) lo, MAX(w.max_nights) hi FROM watches w
        JOIN users u ON u.id = w.user_id WHERE w.active = 1 AND u.active = 1 AND u.confirmed = 1
        GROUP BY w.origin, w.destination ORDER BY w.origin, w.destination""")
    google = collections.defaultdict(dict)
    for f in checks.unpack(db.query("""SELECT origin, destination, cabin, checked_at, fares FROM checks
            WHERE latest = 1 AND cabin = 'ECONOMY' AND checked_at > datetime('now', '-21 days')""")):
        google[(f["origin"], f["destination"])][(f["depart_date"], f["return_date"])] = (f["price"], f["typical"])
    months, tally, gaps, errors = travelpayouts.months_ahead(6), collections.Counter(), [], 0
    print(f"{len(routes)} routes, months {months[0]} to {months[-1]}")
    print("route    nights  dates  months  cheapest  wrong-airport  google-typical  same-trip-matches")
    for r in routes:
        o, d, fares, covered = r["origin"], r["destination"], [], 0
        for m in months:
            try:
                got = tp.month(o, d, m, r["lo"], r["hi"])
            except Exception as e:
                errors += 1
                if errors <= 5:
                    print(f"  error {o}-{d} {m}: {type(e).__name__} {str(e)[:120]}")
                continue
            covered += bool(got)
            fares += got
        known = google[(o, d)]
        typical = [t for _, t in known.values() if t]
        same = [(f["price"], known[(f["depart"], f["return"])][0]) for f in fares if (f["depart"], f["return"]) in known]
        gaps += [a / b - 1 for a, b in same if a and b]
        wrong = sum(1 for f in fares if (f["from"], f["to"]) != (o, d))
        size = "none" if not fares else "thin" if len(fares) < 15 or covered < 3 else "good"
        tally[size] += 1
        low = min((f["price"] for f in fares), default=None)
        print(f"{o}-{d}  {r['lo']}-{r['hi']}  {len(fares)}  {covered}/{len(months)}  {low}  {wrong}  "
              f"{round(statistics.median(typical)) if typical else None}  {len(same)}  {size}")
    print("TOTAL", dict(tally), "errors", errors)
    if gaps:
        print(f"same trip vs saved Google price: {len(gaps)} matches, median {statistics.median(gaps):+.0%}, "
              f"within 10%: {sum(abs(g) <= .1 for g in gaps)}")


if __name__ == "__main__":
    main()
