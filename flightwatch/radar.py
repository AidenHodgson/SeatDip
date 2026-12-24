"""Radar: a cheap first pass using Google Flights Explore.

One Explore request returns rough prices from an airport to dozens of destinations
in a region. Explore's prices aren't the real round-trip fare (they ran 30 to 45%
low in testing), so they are never shown or emailed. They're only compared with
Explore's own earlier prices for the same route: when a destination drops well below
its usual Explore price, that route gets a full check right away.
"""
import logging
import random
import time
from datetime import date, timedelta
from statistics import median

from fli.models import Airport, MaxStops, SeatType, TripType
from fli.models.google_flights.explore import ExploreRegion, ExploreSearchFilters
from fli.search import SearchExplore

log = logging.getLogger("flightwatch.radar")

# Destination airport -> the Explore region that contains it
_REGIONS = {
    ExploreRegion.EUROPE: "LHR CDG FCO AMS BCN MAD FRA DUB LIS ATH MUC ZRH VIE PRG CPH EDI MXP IST KEF BER "
                          "OPO SVQ NAP NCE DBV SPU BRU VCE MRS",
    ExploreRegion.ASIA: "HND NRT KIX ICN HKG SIN BKK TPE MNL SGN HAN DEL BOM KUL PVG DPS DXB DOH TLV",
    ExploreRegion.NORTH_AMERICA: "YYZ YUL YVR YYC CUN MEX SJO LIR SJU PUJ MBJ NAS AUA HNL OGG LAX SFO SEA LAS "
                                 "DEN BOS JFK MIA SAN ORD DFW GUA SAL PTY BZE",
    ExploreRegion.SOUTH_AMERICA: "LIM GRU EZE BOG MDE CTG UIO CUZ SCL GIG MVD LPB ASU",
    ExploreRegion.AFRICA: "CPT",
    ExploreRegion.OCEANIA: "SYD AKL",
}
REGION_OF = {code: region for region, codes in _REGIONS.items() for code in codes.split()}
NIGHTS = {ExploreRegion.EUROPE: 7, ExploreRegion.ASIA: 10, ExploreRegion.NORTH_AMERICA: 4,
          ExploreRegion.SOUTH_AMERICA: 7, ExploreRegion.AFRICA: 10, ExploreRegion.OCEANIA: 12}

DATES_PER_RUN = 3          # departure dates scanned per origin and region each run (they rotate)
DATE_SPACING_DAYS = 14
DROP = 0.80                # flag when 20%+ below the route's usual Explore price
MIN_POINTS = 4             # Explore prices needed before comparing


def scan_dates(slot, months=6):
    """The departure dates this run scans, rotating through ~6 months over several runs."""
    all_dates = []
    d = date.today() + timedelta(days=14)
    while d <= date.today() + timedelta(days=30 * months):
        all_dates.append(d)
        d += timedelta(days=DATE_SPACING_DAYS)
    start = (slot * DATES_PER_RUN) % len(all_dates)
    return [all_dates[(start + i) % len(all_dates)] for i in range(DATES_PER_RUN)]


class Radar:
    def __init__(self, delay=(1.0, 2.0)):
        self.client = SearchExplore()
        self.delay = delay
        self.requests = 0
        self.failures = 0

    def scan(self, origin, region, depart):
        """{destination_airport: rough price} or {} if Explore said no."""
        if origin not in Airport.__members__:
            return {}
        f = ExploreSearchFilters(
            trip_type=TripType.ROUND_TRIP, origin=Airport[origin], destination=region,
            departure_date=depart.isoformat(), stops=MaxStops.ONE_STOP_OR_FEWER,
            seat_type=SeatType.ECONOMY, trip_length_window=[4, 23, NIGHTS[region], NIGHTS[region]],
        )
        time.sleep(random.uniform(*self.delay))  # be polite: spread requests out
        self.requests += 1
        try:
            res = self.client.search(f)
        except Exception as e:  # Explore refuses some requests; that's expected
            self.failures += 1
            log.info("radar %s %s %s: %s", origin, region.name, depart, str(e)[:120])
            return {}
        return {x.destination_airport: int(x.price) for x in res.destinations
                if x.price and x.destination_airport}


def run_scan(db, routes, slot, radar=None, extra_origins=()):
    """Scan Explore for the watched routes; return routes that look unusually cheap.

    routes: set of (origin, destination) pairs people watch.
    extra_origins: home airports to scan in every region (budget watches, the anywhere page).
    Every destination Explore returns is also kept in the explore table for 14 days.
    Returns {(origin, destination): reason}.
    """
    radar = radar or Radar()
    wanted = {}
    for o, d in routes:
        region = REGION_OF.get(d)
        if region:
            wanted.setdefault((o, region), set()).add(d)
    for o in extra_origins:
        for region in NIGHTS:
            wanted.setdefault((o, region), set())
    dates = scan_dates(slot)
    rows, everything = [], []
    for (origin, region), dests in sorted(wanted.items(), key=lambda x: (x[0][0], x[0][1].name)):
        for dep in dates:
            for dest, price in radar.scan(origin, region, dep).items():
                everything.append([origin, dest, dep.isoformat(), NIGHTS[region], price])
                if dest in dests:
                    rows.append([origin, dest, dep.isoformat(), NIGHTS[region], price])
    # Keep only the cheapest date per destination, to keep database calls low
    cheapest = {}
    for row in everything:
        k = (row[0], row[1])
        if k not in cheapest or row[4] < cheapest[k][4]:
            cheapest[k] = row
    everything = list(cheapest.values())
    for i in range(0, len(everything), 20):
        chunk = everything[i:i + 20]
        db.execute("INSERT INTO explore (origin, destination, depart_date, nights, price) VALUES "
                   + ", ".join(["(?, ?, ?, ?, ?)"] * len(chunk)), [v for r in chunk for v in r])
    if everything:
        db.execute("DELETE FROM explore WHERE checked_at < datetime('now', '-14 days')")
    for i in range(0, len(rows), 20):  # 5 values per row, D1 allows 100 per statement
        chunk = rows[i:i + 20]
        db.execute("INSERT INTO radar (origin, destination, depart_date, nights, price) VALUES "
                   + ", ".join(["(?, ?, ?, ?, ?)"] * len(chunk)), [v for r in chunk for v in r])

    # Compare each new price with that route's usual Explore price over the last week
    flagged = {}
    if rows:
        hist = {}
        for r in db.query("""SELECT origin, destination, price FROM radar
                             WHERE checked_at >= datetime('now', '-7 days')"""):
            hist.setdefault((r["origin"], r["destination"]), []).append(r["price"])
        for origin, dest, dep, _, price in rows:
            past = hist.get((origin, dest), [])
            if len(past) < MIN_POINTS:
                continue
            usual = median(past)
            if price <= usual * DROP and (origin, dest) not in flagged:
                flagged[(origin, dest)] = f"radar: ${price} on {dep} vs usual ${int(usual)}"
    db.execute("DELETE FROM radar WHERE checked_at < datetime('now', '-14 days')")
    log.info("radar: %d requests (%d refused), %d prices saved, %d routes flagged",
             radar.requests, radar.failures, len(rows), len(flagged))
    return flagged
