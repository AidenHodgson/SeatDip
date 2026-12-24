from datetime import date

import httpx

from flightwatch import travelpayouts as tp


def test_month_reads_round_trips_and_keeps_the_token_out_of_the_url(monkeypatch):
    monkeypatch.setattr(tp, "GAP", 0)
    seen = []

    def answer(req):
        seen.append(req)
        return httpx.Response(200, json={"success": True, "data": {
            "2027-03-02": {"price": 512, "airline": "DL", "departure_at": "2027-03-02T10:00:00Z", "return_at": "2027-03-09T10:00:00Z",
                           "transfers": 0, "return_transfers": 1, "origin_airport": "ATL", "destination_airport": "LIS"},
            "2027-03-03": {"price": 300, "departure_at": "2027-03-03T10:00:00Z"}}})

    client = tp.Client(token="secret", http=httpx.Client(transport=httpx.MockTransport(answer)))
    fares = client.month("ATL", "LIS", "2027-03", 5, 10)
    assert [(f["price"], f["nights"], f["stops"]) for f in fares] == [(512, 7, 1)]  # the one-way is dropped
    assert "secret" not in str(seen[0].url)


def test_months_ahead_crosses_the_year():
    assert tp.months_ahead(3, date(2026, 11, 30)) == ["2026-11", "2026-12", "2027-01", "2027-02"]
