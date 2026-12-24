"""One-off report, second try: the widest net Travelpayouts offers (7-day cache, any trip length, US and default markets)."""
import collections
import os
import time
from datetime import date, datetime, timezone

import httpx

from .db import D1

BASE = "https://api.travelpayouts.com"


def main():
    http = httpx.Client(timeout=30, headers={"X-Access-Token": os.environ["TRAVELPAYOUTS_TOKEN"]})
    routes = D1().query("""SELECT w.origin, w.destination, MIN(w.min_nights) lo, MAX(w.max_nights) hi FROM watches w
        JOIN users u ON u.id = w.user_id WHERE w.active = 1 AND u.active = 1 AND u.confirmed = 1
        GROUP BY w.origin, w.destination ORDER BY w.origin, w.destination""")
    errors, tally = collections.Counter(), collections.Counter()

    def get(path, **params):
        r = http.get(BASE + path, params={"currency": "usd", **params})
        time.sleep(0.25)
        if r.status_code != 200:
            errors[f"{path} {r.status_code} {r.text[:80]}"] += 1
            return []
        data = r.json().get("data") or []
        return data if isinstance(data, list) else list(data.values())

    print("route  latest-us  latest-any  dates-any  usable(right nights)  median-age-hours  size")
    for r in routes:
        o, d = r["origin"], r["destination"]
        year = {"origin": o, "destination": d, "period_type": "year", "beginning_of_period": "2027", "one_way": "false",
                "limit": 1000, "show_to_affiliates": "false"}
        us = get("/aviasales/v3/get_latest_prices", market="us", **year)
        anyone = get("/aviasales/v3/get_latest_prices", **year)
        dates = get("/aviasales/v3/prices_for_dates", origin=o, destination=d, one_way="false", limit=1000, market="us")
        trips, ages = {}, []
        for f in us + anyone + dates:
            dep = str(f.get("depart_date") or f.get("departure_at") or "")[:10]
            ret = str(f.get("return_date") or f.get("return_at") or "")[:10]
            try:
                n = (date.fromisoformat(ret) - date.fromisoformat(dep)).days
            except ValueError:
                continue
            if r["lo"] <= n <= r["hi"]:
                p = f.get("value") or f.get("price")
                trips[(dep, ret)] = min(p, trips.get((dep, ret), p))
            if f.get("found_at"):
                try:
                    t = datetime.fromisoformat(str(f["found_at"]).replace("Z", "+00:00"))
                    ages.append((datetime.now(timezone.utc) - (t if t.tzinfo else t.replace(tzinfo=timezone.utc))).total_seconds() / 3600)
                except ValueError:
                    pass
        months = len({k[0][:7] for k in trips})
        size = "none" if not trips else "good" if len(trips) >= 15 and months >= 3 else "thin"
        tally[size] += 1
        print(f"{o}-{d}  {len(us)}  {len(anyone)}  {len(dates)}  {len(trips)} in {months} months  "
              f"{round(sorted(ages)[len(ages) // 2]) if ages else None}  {size}")
    print("TOTAL", dict(tally), "errors", dict(errors))


if __name__ == "__main__":
    main()
