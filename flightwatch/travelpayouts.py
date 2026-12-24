"""Cached fares from Travelpayouts (the Aviasales Data API): prices other people's searches found in about the
last 2 days. Free with a token (TRAVELPAYOUTS_TOKEN), and asking it sends nothing to Google.

These fares can be stale or gone, so they point at possible sales; they don't confirm one.
"""
import logging
import os
import time
from datetime import date

import httpx

log = logging.getLogger(__name__)
URL = "https://api.travelpayouts.com/aviasales/v3/grouped_prices"
GAP = 0.2  # seconds between requests: 300 a minute, half of the 600 a minute they allow


def configured():
    return bool(os.environ.get("TRAVELPAYOUTS_TOKEN"))


class Client:
    def __init__(self, token=None, http=None):
        # The token goes in a header, never the URL, so it can't end up in a log line
        self.http = http or httpx.Client(timeout=30, headers={
            "X-Access-Token": token or os.environ["TRAVELPAYOUTS_TOKEN"], "Accept-Encoding": "gzip, deflate"})

    def month(self, origin, destination, month, min_nights, max_nights, direct=False):
        """Cheapest cached round trip for each departure date in a month ("2027-03"), as a list of dicts."""
        r = self.http.get(URL, params={
            "origin": origin, "destination": destination, "departure_at": month, "group_by": "departure_at",
            "min_trip_duration": min_nights, "max_trip_duration": max_nights, "currency": "usd", "market": "us",
            "direct": str(direct).lower()})
        time.sleep(GAP)
        r.raise_for_status()
        body = r.json()
        if not body.get("success", True):
            raise RuntimeError(f"Travelpayouts said no: {body.get('error')}")
        out = []
        for f in (body.get("data") or {}).values():
            dep, ret = str(f.get("departure_at") or "")[:10], str(f.get("return_at") or "")[:10]
            try:
                nights = (date.fromisoformat(ret) - date.fromisoformat(dep)).days
            except ValueError:
                continue  # no return date: a one-way
            out.append({"depart": dep, "return": ret, "nights": nights, "price": f.get("price"),
                        "airline": f.get("airline"), "stops": max(f.get("transfers") or 0, f.get("return_transfers") or 0),
                        "from": f.get("origin_airport"), "to": f.get("destination_airport")})
        return out


def months_ahead(n, today=None):
    d = today or date.today()
    return [f"{d.year + (d.month - 1 + i) // 12}-{(d.month - 1 + i) % 12 + 1:02d}" for i in range(n + 1)]
