"""Price lookups through the open-source fli Google Flights scraper."""
import json
import logging
import random
import time
from datetime import date, timedelta

from fli.core.builders import build_date_search_segments
from fli.core.links import google_flights_url
from fli.models import Airport, DateSearchFilters, MaxStops, PassengerInfo, SeatType
from fli.search import SearchDates
from fli.search._tfs import build_tfs, fetch_payload, page_url
from fli.search.dates import _flights_in

log = logging.getLogger(__name__)

CABINS = {
    "ECONOMY": SeatType.ECONOMY,
    "PREMIUM_ECONOMY": SeatType.PREMIUM_ECONOMY,
    "BUSINESS": SeatType.BUSINESS,
    "FIRST": SeatType.FIRST,
}


def sample_departures(months_ahead, every_days=10, start_days=14, today=None):
    """Departure dates to check: every N days from 2 weeks out to months_ahead."""
    today = today or date.today()
    end = today + timedelta(days=30 * months_ahead)
    d = today + timedelta(days=start_days)
    out = []
    while d <= end:
        out.append(d)
        d += timedelta(days=every_days)
    return out


class PriceChecker:
    def __init__(self, pause=(0.4, 1.0)):
        self.client = SearchDates()  # only used for its HTTP client and rate limits
        self.pause = pause           # randomized gap between searches, to keep a gentle pace
        self.throttled = 0           # dates in a row that Google refused with "too many requests" (429)
        self.refused = 0             # dates refused in total this run; a few in between successes still means slow down
        self.refuse_limit = 8
        # Google's quieter refusal is a normal page with the fares left out. A route nobody flies looks the same, so
        # judge the whole run: after 36 dates (about 3 routes), more than half without a price means we're being refused.
        self.asked = self.priced = 0
        self.min_asked = 36
        self.probing = False         # main.py sets this while it tries a couple of dates on many routes
        self.stop_after = 4          # once this many in a row are refused, stop searching for the rest of the run

    def blocked(self):
        return (self.throttled >= self.stop_after or self.refused >= self.refuse_limit
                or (not self.probing and self.asked >= self.min_asked and self.priced < self.asked / 2))

    def check(self, origin, destination, cabin, depart, nights):
        """Cheapest round trip for one departure date, plus Google's price insights.

        Returns {"price", "options", "typical", "range_low", "range_high"} or None.
        options lists each itinerary as {"price", "airlines": ["DL", "KE"], "stops"}.
        typical and the range come from the same box Google Flights shows as
        "prices are currently low/typical/high"; they're None if Google didn't
        include them.
        """
        if self.blocked():
            return None  # Google is refusing us; asking again only adds a minute of waiting per date
        if origin not in Airport.__members__ or destination not in Airport.__members__:
            log.warning("unknown airport code in %s-%s, skipping", origin, destination)
            return None
        ret = depart + timedelta(days=nights)
        segments, trip_type = build_date_search_segments(
            origin=Airport[origin],
            destination=Airport[destination],
            start_date=depart.isoformat(),
            trip_duration=nights,
            is_round_trip=True,
        )
        filters = DateSearchFilters(
            trip_type=trip_type,
            passenger_info=PassengerInfo(adults=1),
            flight_segments=segments,
            stops=MaxStops.ONE_STOP_OR_FEWER,
            seat_type=CABINS.get(cabin, SeatType.ECONOMY),
            from_date=depart.isoformat(),
            to_date=depart.isoformat(),
            duration=nights,
        )
        if self.pause:
            time.sleep(random.uniform(*self.pause))
        url = page_url(build_tfs(filters, travel_dates=[depart.isoformat(), ret.isoformat()]), "USD")
        self.asked += 1
        payload = None
        for attempt in range(3):
            try:
                payload = fetch_payload(self.client.client, url)
                break
            except Exception as e:  # Google changes things, keep the run going
                if "429" in str(e) and attempt < 2:
                    wait = 20 * (attempt + 1)
                    log.warning("Google asked us to slow down, waiting %ss", wait)
                    time.sleep(wait)
                    continue
                if "429" in str(e):
                    self.throttled += 1
                    self.refused += 1
                log.warning("search failed %s-%s %s: %s", origin, destination, depart, e)
                return None
        if not payload or "ErrorResponse" in json.dumps(payload):
            # Google answered with its "Verifying..." bot check, or an empty or ErrorResponse answer ("slow down"),
            # instead of fares (seen since Dec 16, 2026). That's a no, the same as a 429, so count it and let the run stop.
            # Don't try to get past it.
            self.throttled += 1
            self.refused += 1
            log.warning("no fares in Google's answer for %s-%s %s (%s)", origin, destination, depart,
                        "bot check page" if payload is None else "slow down answer")
            return None
        self.throttled = 0
        insights = parse_insights(payload)
        options = []
        try:
            for f in _flights_in(payload):
                if not getattr(f, "price", None):
                    continue
                options.append({
                    "price": int(round(f.price)),
                    "airlines": [leg.airline.name for leg in f.legs],
                    "stops": max(0, len(f.legs) - 1),
                })
        except Exception as e:
            log.warning("could not read flights %s-%s %s: %s", origin, destination, depart, e)
        options.sort(key=lambda o: o["price"])
        price = options[0]["price"] if options else insights.get("current")
        if not price:
            return None
        self.priced += 1
        return {
            "price": int(price),
            "options": options,  # every itinerary Google showed, cheapest first
            "typical": insights.get("typical"),
            "range_low": insights.get("range_low"),
            "range_high": insights.get("range_high"),
            "history": insights.get("history") or [],
        }

    def cheapest_round_trip(self, origin, destination, cabin, depart, nights):
        r = self.check(origin, destination, cabin, depart, nights)
        return r["price"] if r else None


def parse_insights(payload):
    """Read Google's price insights block from a search page payload.

    Shape seen Nov 2026, payload[5]:
      [level, [_, current], [_, typical], [_, typical - current], [_, range_low], [_, range_high], ...]
    Anything unexpected returns {} so a Google change never breaks a run.
    """
    try:
        block = payload[5]
        val = lambda i: int(block[i][1]) if block[i] and block[i][1] is not None else None
        out = {"level": block[0], "current": val(1), "typical": val(2),
               "range_low": val(4), "range_high": val(5)}
        try:
            out["history"] = block[10][0] if block[10] else []  # [[ms, price], ...] for these dates
        except (IndexError, TypeError):
            out["history"] = []
        if out["typical"] and out["range_low"] and out["range_high"] and out["range_low"] <= out["range_high"]:
            return out
    except (IndexError, TypeError, ValueError):
        pass
    return {}


def booking_link(origin, destination, depart, ret):
    return google_flights_url(origin, destination, depart, ret)
