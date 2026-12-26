"""End-to-end run with a local SQLite stand-in for D1 and fake prices."""
import sqlite3
from pathlib import Path

from flightwatch import main


class FakeD1:
    def __init__(self):
        self.c = sqlite3.connect(":memory:")
        self.c.row_factory = sqlite3.Row
        self.c.executescript(Path(__file__).parent.parent.joinpath("schema.sql").read_text())

    def query(self, sql, params=None):
        cur = self.c.execute(sql, params or [])
        self.c.commit()
        return [dict(r) for r in cur.fetchall()]

    execute = query


def seed_fare(db, origin, dest, depart, ret, price, typical=None, ago="-0 hours", cabin="ECONOMY"):
    """One saved check holding one fare, as the checker would store it."""
    import json
    db.execute("INSERT INTO checks (origin, destination, cabin, checked_at, low, fares) VALUES (?, ?, ?, datetime('now', ?), ?, ?)",
               [origin, dest, cabin, ago, price, json.dumps([[depart, ret, price, typical, None, None, None, None, None]])])


class FakeChecker:
    def __init__(self, price, typical=None, range_low=None):
        self.price, self.typical, self.range_low = price, typical, range_low

    def check(self, *a):
        return {"price": self.price, "typical": self.typical, "range_low": self.range_low, "range_high": None}


def test_run_sends_deal_once(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'FCO')")
    for i in range(20):
        seed_fare(db, "ATL", "FCO", "2027-01-01", "2027-01-08", 900, ago=f"-{i % 4} days")
    sent = []
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main.mailer, "send", lambda *a: sent.append(a))

    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(880))
    main.run()
    assert sent == []  # normal price, no alert

    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(550))
    main.run()
    assert len(sent) == 1 and "$550" in sent[0][3]

    main.run()
    assert len(sent) == 1  # same deal not re-sent

    main.run(test=True)
    assert len(sent) == 2 and sent[1][1] == "Seatdip is set up" and "$" not in sent[1][3]


def test_basecamp_user_and_manage_link(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email, token, basecamp) VALUES ('Aiden', 'a@x.com', 'tok123', 1)")
    db.execute("INSERT INTO users (name, email, token) VALUES ('Dad', 'dad@x.com', 'dadtok')")
    db.execute("INSERT INTO watches (user_id, origin, destination, max_price) VALUES (1, 'ATL', 'LHR', 700)")
    db.execute("INSERT INTO watches (user_id, origin, destination, max_price) VALUES (2, 'ATL', 'LHR', 700)")
    posted, sent = [], []
    monkeypatch.setenv("SITE_URL", "https://fw.example.com")
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(650))
    monkeypatch.setattr(main.notify, "enabled", lambda: True)
    monkeypatch.setattr(main.notify, "post_basecamp", lambda d, url: posted.append((d, url)))
    monkeypatch.setattr(main.mailer, "send", lambda *a: sent.append(a))
    main.run()
    assert len(posted) == 1 and posted[0][1] == "https://fw.example.com/u/tok123"
    assert len(sent) == 1 and sent[0][0] == "dad@x.com" and "/u/dadtok" in sent[0][3]



def test_no_sale_without_history(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'FCO')")
    sent = []
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main.mailer, "send", lambda *a: sent.append(a))
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(300))
    main.run()  # cheap, but no history yet, so it isn't a "sale"
    assert sent == []



def test_google_typical_price_works_day_one(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'FRA')")
    sent = []
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main.mailer, "send", lambda *a: sent.append(a))
    # typical $768, usual range from $580: $600 is cheaper but not a sale
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(600, 768, 580))
    main.run()
    assert sent == []
    # $520 is under the range and 32% off typical: sale, with no history at all
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(520, 768, 580))
    main.run()
    assert len(sent) == 1 and "$520" in sent[0][3] and "(usually $768)" in sent[0][3]



def test_failed_email_is_retried_next_run(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'FRA')")
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(520, 768, 580))

    def boom(*a):
        raise OSError("gmail down")
    monkeypatch.setattr(main.mailer, "send", boom)
    try:
        main.run()
    except SystemExit:
        pass
    assert db.query("SELECT COUNT(*) n FROM alerts")[0]["n"] == 0

    sent = []
    monkeypatch.setattr(main.mailer, "send", lambda *a: sent.append(a))
    main.run()
    assert len(sent) == 1



def test_login_error_opens_backup_issue_and_keeps_deals(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    db.execute("INSERT INTO users (name, email) VALUES ('Mom', 'mom@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'FRA')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (2, 'ATL', 'FRA')")
    calls, reported = [], []
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(520, 768, 580))

    def bad_login(*a):
        calls.append(a)
        raise main.mailer.EmailLoginError("rejected the login")
    monkeypatch.setattr(main.mailer, "send", bad_login)
    monkeypatch.setattr(main.github_alert, "report_failure", lambda err, pending: reported.append(pending))
    try:
        main.run(test=True)
    except SystemExit as e:
        assert "Prices saved" in str(e)
    assert len(calls) == 1                       # stopped after the first bad login
    assert [n for n, _ in reported[0]] == ["Dad", "Mom"]  # both kept waiting
    assert db.query("SELECT COUNT(*) n FROM alerts")[0]["n"] == 0


class OptionsChecker:
    """Each date offers a cheap American fare and a pricier Delta one."""
    def __init__(self, aa, dl, typical=1600, range_low=1300):
        self.aa, self.dl, self.typical, self.range_low = aa, dl, typical, range_low

    def check(self, *a):
        opts = [{"price": self.aa, "airlines": ["AA"], "stops": 1}]
        if self.dl:
            opts.append({"price": self.dl, "airlines": ["DL", "KE"], "stops": 1})
        opts.sort(key=lambda o: o["price"])
        return {"price": opts[0]["price"], "options": opts, "typical": self.typical,
                "range_low": self.range_low, "range_high": 2400}


def _setup(db, airlines=None, mode="prefer"):
    db.execute("INSERT INTO users (name, email, airlines, airline_mode) VALUES ('Aiden', 'a@x.com', ?, ?)", [airlines, mode])
    db.execute("INSERT INTO watches (user_id, origin, destination, months_ahead) VALUES (1, 'ATL', 'ICN', 2)")


def _run(monkeypatch, db, checker):
    sent = []
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main, "PriceChecker", lambda: checker)
    monkeypatch.setattr(main.mailer, "send", lambda *a: sent.append(a))
    main.run()
    return sent


def test_delta_only_ignores_cheaper_other_airline_sale(monkeypatch):
    db = FakeD1(); _setup(db, "DL")
    # American is on sale ($900), Delta isn't ($1,500): no email for a Delta flyer
    assert _run(monkeypatch, db, OptionsChecker(aa=900, dl=1500)) == []


def test_delta_sale_is_sent_with_details(monkeypatch):
    db = FakeD1(); _setup(db, "DL")
    sent = _run(monkeypatch, db, OptionsChecker(aa=900, dl=1000))
    assert len(sent) == 1
    body = sent[0][3]
    assert "Delta and Korean Air, 1 stop" in body and "$1,000" in body and "38% off" in body
    assert "departure dates we checked" in body


def test_prefer_falls_back_when_airline_doesnt_fly_route(monkeypatch):
    db = FakeD1(); _setup(db, "DL", "prefer")
    sent = _run(monkeypatch, db, OptionsChecker(aa=900, dl=None))
    assert len(sent) == 1 and "American" in sent[0][3]


def test_only_mode_never_falls_back(monkeypatch):
    db = FakeD1(); _setup(db, "DL", "only")
    assert _run(monkeypatch, db, OptionsChecker(aa=900, dl=None)) == []


def test_cheap_fares_count_with_no_dollar_minimum():
    # Since Dec 12, 2026 a sale is 30% off with no dollar minimum, so a $140 domestic fare usually $210 counts
    from flightwatch import deals
    assert deals.is_sale(140, 210, 170, 30)       # 33% off, $70 saved
    assert not deals.is_sale(160, 210, 170, 30)   # only 24% off
    assert not deals.is_sale(140, 210, 130, 30)   # not below the usual range


def test_second_check_soon_after_is_skipped(monkeypatch):
    monkeypatch.delenv("FORCE_CHECK")
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'FRA')")
    calls = []

    class Counting(FakeChecker):
        def check(self, *a):
            calls.append(a)
            return super().check(*a)
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main, "PriceChecker", lambda: Counting(900, 768, 580))
    main.run()
    first = len(calls)
    main.run()  # e.g. GitHub's backup schedule firing right after Cloudflare's
    assert first > 0 and len(calls) == first


def test_nonstop_only_filters_out_one_stop_sales(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('A', 'a@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination, max_stops) VALUES (1, 'ATL', 'ICN', 0)")
    sent = _run(monkeypatch, db, OptionsChecker(aa=900, dl=1000))  # both 1 stop
    assert sent == []


def test_trip_length_rotates():
    w = {"min_nights": 5, "max_nights": 10}
    assert [main.trip_length(w, s) for s in range(3)] == [8, 5, 10]


def test_outbox_sends_welcome_and_link(monkeypatch):
    from flightwatch import outbox
    db = FakeD1()
    db.execute("INSERT INTO users (name, email, token, confirmed, source) VALUES ('Sam', 's@x.com', 'tk', 0, 'signup')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'LHR')")
    db.execute("INSERT INTO outbox (kind, user_id) VALUES ('welcome', 1)")
    db.execute("INSERT INTO outbox (kind, user_id) VALUES ('link', 1)")
    sent = []
    monkeypatch.setenv("SITE_URL", "https://fw.example.com")
    monkeypatch.setattr(outbox.mailer, "send", lambda *a: sent.append(a))
    assert outbox.run(db) == 2
    assert sent[0][1] == "Confirm your Seatdip account" and "https://fw.example.com/u/tk" in sent[0][3]
    assert sent[1][1] == "Your Seatdip link"
    assert outbox.run(db) == 0  # not sent twice


def test_routes_rotate_by_priority(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('A', 'a@x.com')")
    for d in ("FRA", "LHR", "CDG", "DUB"):
        db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', ?)", [d])
    seen = []

    class Spy(FakeChecker):
        def check(self, origin, dest, *a):
            seen.append(dest)
            return super().check(origin, dest, *a)
    monkeypatch.setattr(main, "ROUTES_PER_RUN", 2)
    monkeypatch.setattr(main, "MIN_HOURS_BETWEEN", 2)
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main, "PriceChecker", lambda: Spy(900, 768, 580))
    monkeypatch.setattr(main.mailer, "send", lambda *a: None)
    main.run()
    first = set(seen); seen.clear()
    main.run()  # the two just checked are fresh, so the other two go next
    assert len(first) == 2 and set(seen) == {"FRA", "LHR", "CDG", "DUB"} - first


def test_radar_flag_jumps_the_queue(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('A', 'a@x.com')")
    for d in ("FRA", "LHR", "CDG", "DUB"):
        db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', ?)", [d])
        db.execute("INSERT INTO route_state (origin, destination, cabin, last_full) VALUES ('ATL', ?, 'ECONOMY', datetime('now', '-1 hour'))", [d])
    seen = []

    class Spy(FakeChecker):
        def check(self, origin, dest, *a):
            seen.append(dest)
            return super().check(origin, dest, *a)
    monkeypatch.setenv("RADAR", "1")
    monkeypatch.setattr(main, "MIN_HOURS_BETWEEN", 2)
    monkeypatch.setattr(main.radar, "run_scan", lambda db, routes, slot, **k: {("ATL", "DUB"): "radar: cheap"})
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main, "PriceChecker", lambda: Spy(900, 768, 580))
    monkeypatch.setattr(main.mailer, "send", lambda *a: None)
    main.run()
    # everything was checked an hour ago, so only the flagged route gets a full check
    assert set(seen) == {"DUB"}
    assert db.query("SELECT last_reason FROM route_state WHERE destination = 'DUB'")[0]["last_reason"] == "radar: cheap"


class ByOrigin:
    """Different fares from each airport."""
    def __init__(self, prices, typical=1600, range_low=1300):
        self.prices, self.typical, self.range_low = prices, typical, range_low

    def check(self, origin, *a):
        p = self.prices[origin]
        return {"price": p, "options": [{"price": p, "airlines": ["DL"], "stops": 1}],
                "typical": self.typical, "range_low": self.range_low, "range_high": 2400}


def _nearby_setup(db, savings=150):
    db.execute("INSERT INTO users (name, email, nearby, nearby_savings) VALUES ('A', 'a@x.com', 'BNA', ?)", [savings])
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'ICN')")


def test_nearby_sale_sent_when_it_beats_home(monkeypatch):
    db = FakeD1(); _nearby_setup(db)
    sent = _run(monkeypatch, db, ByOrigin({"ATL": 1500, "BNA": 950}))
    assert len(sent) == 1
    body = sent[0][3]
    assert "Nashville to Seoul: $950" in body and "$550 less than from Atlanta" in body


def test_nearby_not_sent_when_home_is_almost_as_cheap(monkeypatch):
    db = FakeD1(); _nearby_setup(db)
    # both on sale, Nashville only $50 cheaper: you get the Atlanta one, not both
    sent = _run(monkeypatch, db, ByOrigin({"ATL": 1000, "BNA": 950}))
    assert len(sent) == 1 and "Atlanta to Seoul: $1,000" in sent[0][3] and "Nashville" not in sent[0][3]


def test_each_route_check_is_one_row(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'FCO')")
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main.mailer, "send", lambda *a: None)
    monkeypatch.setenv("RADAR", "0")
    monkeypatch.setenv("EXTRAS", "0")
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(880, typical=900))
    main.run()
    rows = db.query("SELECT origin, destination, low, fares FROM checks")
    assert len(rows) == 1  # one row for the whole check, not one per date
    import json
    fares = json.loads(rows[0]["fares"])
    assert len(fares) > 1 and rows[0]["low"] == 880
    assert all(f[2] == 880 and f[3] == 900 for f in fares)
    # the views still show one row per fare with the old column names
    view = db.query("SELECT depart_date, return_date, price, typical FROM price_rows WHERE destination = 'FCO'")
    assert len(view) == len(fares) and view[0]["price"] == 880


def test_write_budget_stops_checks(monkeypatch):
    class MeteredD1(FakeD1):
        rows_written = 0

        def query(self, sql, params=None):
            out = FakeD1.query(self, sql, params)
            if "INSERT INTO checks" in sql:  # count only saved checks, so setup writes don't matter
                self.rows_written += 40
            return out
        execute = query

    db = MeteredD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    for d in ("FCO", "LHR", "CDG", "LIS"):
        db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', ?)", [d])
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main.mailer, "send", lambda *a: None)
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(880, typical=900))
    monkeypatch.setattr(main, "WRITE_BUDGET", 100)
    monkeypatch.setenv("RADAR", "0")
    monkeypatch.setenv("EXTRAS", "0")
    routes = lambda: db.query("SELECT COUNT(DISTINCT destination) AS n FROM checks")[0]["n"]

    main.run()
    assert 0 < routes() < 4  # stopped partway once the budget was used
    assert main.writes_today(db) >= 100

    before = db.query("SELECT COUNT(*) AS n FROM checks")[0]["n"]
    monkeypatch.setenv("FORCE_CHECK", "1")
    main.run()
    assert db.query("SELECT COUNT(*) AS n FROM checks")[0]["n"] == before  # budget spent: skipped


def test_writes_today_reads_float_text():
    db = FakeD1()
    db.execute("INSERT INTO settings (key, value) VALUES (?, '2820.0')", [main._writes_key()])
    assert main.writes_today(db) == 2820
    db.rows_written = 30
    main.record_writes(db)
    assert main.writes_today(db) == 2850


def test_latest_check_per_route_and_trip_length():
    from flightwatch import checks
    db = FakeD1()
    f = lambda dep, ret, p: checks.fare(dep, ret, p)
    checks.save(db, "ATL", "LIS", "ECONOMY", [f("2027-01-05", "2027-01-13", 600), f("2027-01-15", "2027-01-23", 650)], full=True)
    checks.save(db, "ATL", "LIS", "ECONOMY", [f("2027-01-05", "2027-01-15", 610)], full=True)   # 10 nights
    checks.save(db, "ATL", "LIS", "ECONOMY", [f("2027-01-05", "2027-01-13", 590), f("2027-01-15", "2027-01-23", 640)], full=True)
    checks.save(db, "ATL", "LIS", "ECONOMY", [f("2027-02-01", "2027-02-09", 500)])               # one-off confirm
    rows = db.query("SELECT nights, latest, low FROM checks ORDER BY id")
    assert [(r["nights"], r["latest"]) for r in rows] == [(8, 0), (10, 1), (8, 1), (8, 0)]
    cur = db.query("SELECT depart_date, return_date, price FROM price_rows_latest WHERE origin = 'ATL' "
                   "AND checked_at >= datetime('now', '-3 days') ORDER BY price")
    assert [r["price"] for r in cur] == [590, 610, 640]


def test_migration_0006_on_old_schema():
    # The schema as it was before 0006: today's schema minus the two columns, the index and the view it added.
    # (It used to come from `git show HEAD:schema.sql`, which stopped working once 0006 itself was committed.)
    old = Path(__file__).parent.parent.joinpath("schema.sql").read_text()
    old = old.replace("  fares TEXT NOT NULL,", "  fares TEXT NOT NULL", 1)
    old = old.replace("  nights INTEGER,                  -- trip length of this check\n", "", 1)
    old = old.split("  latest INTEGER NOT NULL DEFAULT 0 -- 1 on the newest", 1)
    old = old[0] + old[1].split("\n", 1)[1]
    old = old.split("CREATE INDEX IF NOT EXISTS idx_checks_latest", 1)[0]
    c = sqlite3.connect(":memory:")
    c.executescript(old)
    for i, (dest, ret, n) in enumerate([("LIS", "2027-01-13", 3), ("LIS", "2027-01-13", 3), ("LIS", "2027-01-15", 3), ("FCO", "2027-01-13", 1)]):
        fares = ",".join(f'["2027-01-05","{ret}",{600 + i * 10 + k},null,null,null,null,null,null]' for k in range(n))
        c.execute("INSERT INTO checks (origin, destination, cabin, low, fares) VALUES ('ATL', ?, 'ECONOMY', 600, ?)", [dest, f"[{fares}]"])
    c.executescript(Path(__file__).parent.parent.joinpath("migrations/0006_latest_checks.sql").read_text())
    assert c.execute("SELECT group_concat(id || ':' || nights || ':' || latest) FROM checks").fetchone()[0] == "1:8:0,2:8:1,3:10:1,4:8:0"
    assert c.execute("SELECT COUNT(*) FROM price_rows_latest WHERE origin = 'ATL' AND checked_at >= datetime('now', '-1 day')").fetchone()[0] == 6


def test_thin_check_keeps_previous_latest_and_route_stays_due(monkeypatch):
    """Dec 4 to 6, 2026: Google throttling left checks with 1 to 8 fares that replaced full ones as today's prices."""
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', 'FCO')")
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main.mailer, "send", lambda *a: None)
    monkeypatch.setenv("RADAR", "0")
    monkeypatch.setenv("EXTRAS", "0")
    monkeypatch.setenv("FORCE_CHECK", "1")
    monkeypatch.setattr(main, "PriceChecker", lambda: FakeChecker(880, typical=900))
    main.run()
    full = db.query("SELECT id, latest, json_array_length(fares) AS n FROM checks")
    assert len(full) == 1 and full[0]["latest"] == 1 and full[0]["n"] > 3
    db.execute("DELETE FROM route_state")  # make the route due again

    class Spotty(FakeChecker):
        calls = 0

        def check(self, *a):
            self.calls += 1
            return FakeChecker.check(self) if self.calls == 1 else None  # only the first date priced

    monkeypatch.setattr(main, "PriceChecker", lambda: Spotty(700, typical=900))
    main.run()
    rows = db.query("SELECT latest, json_array_length(fares) AS n FROM checks ORDER BY id")
    assert [(r["latest"], r["n"]) for r in rows] == [(1, full[0]["n"]), (0, 1)]  # saved, but not today's price
    assert db.query("SELECT COUNT(*) AS n FROM route_state WHERE last_full IS NOT NULL")[0]["n"] == 0  # still due for a re-check


def test_throttled_run_stops_early(monkeypatch):
    db = FakeD1()
    db.execute("INSERT INTO users (name, email) VALUES ('Dad', 'dad@x.com')")
    for d in ("FCO", "LHR", "CDG", "LIS"):
        db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', ?)", [d])
    monkeypatch.setattr(main, "D1", lambda: db)
    monkeypatch.setattr(main.mailer, "send", lambda *a: None)
    monkeypatch.setenv("RADAR", "0")
    monkeypatch.setenv("EXTRAS", "0")

    class Refused:
        throttled = 0
        calls = 0

        def check(self, *a):  # every search refused with HTTP 429, as PriceChecker counts it
            self.calls += 1
            self.throttled += 1

    checker = Refused()
    monkeypatch.setattr(main, "PriceChecker", lambda: checker)
    main.run()
    assert checker.calls == main.THROTTLE_STOP  # gave up instead of trying every date of every route
    assert db.query("SELECT COUNT(*) AS n FROM checks")[0]["n"] == 0


def test_price_checker_counts_429s_and_stops(monkeypatch):
    from datetime import date
    from flightwatch import search
    calls = []

    def refuse(client, url):
        calls.append(url)
        raise RuntimeError("Google Flights returned an error response (HTTP 429).")

    monkeypatch.setattr(search, "fetch_payload", refuse)
    monkeypatch.setattr(search.time, "sleep", lambda s: None)
    pc = search.PriceChecker(pause=None)
    pc.stop_after = 2
    for _ in range(4):
        assert pc.check("ATL", "FCO", "ECONOMY", date(2027, 3, 1), 7) is None
    assert pc.throttled == 2 and len(calls) == 6  # 3 tries for each of 2 dates, then no more requests


def test_scattered_refusals_also_stop_the_run(monkeypatch):
    from datetime import date
    from flightwatch import search
    n = [0]

    def every_other(client, url):
        n[0] += 1
        if n[0] % 4:  # three refusals (one date), then one answer
            raise RuntimeError("HTTP 429")
        return [[None, None, 0, "x"]]

    monkeypatch.setattr(search, "fetch_payload", every_other)
    monkeypatch.setattr(search.time, "sleep", lambda s: None)
    pc = search.PriceChecker(pause=None)
    for _ in range(40):
        pc.check("ATL", "FCO", "ECONOMY", date(2027, 3, 1), 7)
    assert pc.blocked() and pc.refused == pc.refuse_limit and pc.throttled < pc.stop_after


def test_bot_check_page_counts_as_a_refusal(monkeypatch):
    from datetime import date
    from flightwatch import search
    calls = []
    monkeypatch.setattr(search, "fetch_payload", lambda client, url: calls.append(url))  # 200, but no fares inside
    pc = search.PriceChecker(pause=None)
    for _ in range(10):
        assert pc.check("ATL", "GUA", "ECONOMY", date(2027, 3, 1), 5) is None
    assert pc.blocked() and len(calls) == pc.stop_after


def test_error_response_counts_as_a_refusal(monkeypatch):
    from datetime import date
    from flightwatch import search
    for answer in ([], [None, [["type.googleapis.com/x.ErrorResponse", [13]]]]):
        monkeypatch.setattr(search, "fetch_payload", lambda client, url: answer)
        pc = search.PriceChecker(pause=None)
        for _ in range(10):
            assert pc.check("ATL", "GUA", "ECONOMY", date(2027, 3, 1), 5) is None
        assert pc.blocked()


def test_pages_with_the_fares_left_out_stop_the_run(monkeypatch):
    from datetime import date
    from flightwatch import search
    calls = []
    shell = [[None, None, 0, "x"], [[8, None]]]
    monkeypatch.setattr(search, "fetch_payload", lambda client, url: calls.append(url) or shell)
    pc = search.PriceChecker(pause=None)
    for _ in range(12):  # one route with no flights isn't a block
        pc.check("ATL", "LPB", "ECONOMY", date(2027, 3, 1), 5)
    assert not pc.blocked()
    for _ in range(100):
        pc.check("ATL", "GUA", "ECONOMY", date(2027, 3, 1), 5)
    assert pc.blocked() and len(calls) == pc.min_asked


def test_refused_run_tries_many_routes_but_goes_deep_only_where_google_answers(monkeypatch):
    from collections import Counter
    from flightwatch import search
    db = FakeD1(); _setup(db, None)
    dests = "CDG AMS MAD BCN LIS DUB ATH MUC ZRH VIE PRG CPH EDI MXP IST BER BRU NCE OPO VCE".split()
    for d in dests:
        db.execute("INSERT INTO watches (user_id, origin, destination) VALUES (1, 'ATL', ?)", [d])
    monkeypatch.setenv("SEEDS", "0")
    asked = Counter()

    class Lucky(search.PriceChecker):
        def __init__(self):
            super().__init__(pause=None)

        def check(self, o, d, *a):
            if self.blocked():
                return None
            asked[d] += 1; self.asked += 1
            if d != "LIS":
                return None
            self.priced += 1
            return {"price": 900, "typical": 900, "range_low": 800, "range_high": 1000}

    _run(monkeypatch, db, Lucky())
    assert set(dests) <= set(asked)                      # every route got a try
    assert asked["LIS"] > 5 and asked["CDG"] == main.PROBE_DATES
    assert main.google_pause(db)[1] == 1                 # still a mostly refused run, so the next ones wait


def test_a_route_is_asked_at_most_twice_a_day_even_when_refused(monkeypatch):
    db = FakeD1(); _setup(db, None)
    monkeypatch.setattr(main, "MIN_HOURS_BETWEEN", 11.5)
    asked = []

    class Refusing(FakeChecker):
        def check(self, *a, **k):
            asked.append(a[:2])
            return None

    _run(monkeypatch, db, Refusing(900, 900, 700))
    first = len(asked)
    assert first
    _run(monkeypatch, db, Refusing(900, 900, 700))
    assert len(asked) == first  # an hour later: not again
    db.execute("UPDATE route_state SET last_tried = datetime('now', '-12 hours')")
    _run(monkeypatch, db, Refusing(900, 900, 700))
    assert len(asked) == 2 * first


def test_google_pause_grows_skips_runs_and_clears(monkeypatch):
    db = FakeD1(); _setup(db, None)
    main.save_google_pause(db, False)
    assert main.google_pause(db) == ("", 0)
    main.save_google_pause(db, True)
    first = main.google_pause(db)
    main.save_google_pause(db, True)
    second = main.google_pause(db)
    assert (first[1], second[1]) == (1, 2) and second[0] > first[0]
    monkeypatch.delenv("FORCE_CHECK")
    _run(monkeypatch, db, FakeChecker(900, 900, 700))
    assert db.query("SELECT COUNT(*) AS n FROM checks")[0]["n"] == 0  # paused, so nothing was searched
    monkeypatch.setenv("FORCE_CHECK", "1")
    _run(monkeypatch, db, FakeChecker(900, 900, 700))
    assert main.google_pause(db) == ("", 0)  # a clean run clears it


def test_new_places_are_known_everywhere():
    import json
    from pathlib import Path
    from flightwatch import data, mailer, seeds
    places = json.loads((Path(__file__).parent.parent / "data" / "places.json").read_text(encoding="utf-8"))
    for code, name, region in places["extra_airports"]:
        assert data.region_of(code) == region, code
    for r in seeds.routes():
        assert r["destination"] in mailer.CITY and data.region_of(r["destination"]) != "other"


def test_seeded_routes_fill_spare_room_and_never_alert(monkeypatch):
    # Popular routes from big US airports get checked once a day with nobody watching (Dec 12, 2026)
    monkeypatch.setenv("SEEDS", "1")
    monkeypatch.setenv("SEEDS_PER_RUN", "3")
    db = FakeD1(); _setup(db, None)
    sent = _run(monkeypatch, db, FakeChecker(400, 900, 700))  # cheap everywhere: seeds would be "sales"
    seeded = db.query("SELECT origin, destination FROM route_state WHERE last_reason = 'seed'")
    assert len(seeded) == 3
    assert all(r["origin"] in main.seeds.SEED_ORIGINS for r in seeded)
    # Only the real watcher's route can alert, never a seeded one
    assert db.query("SELECT COUNT(*) AS n FROM alerts WHERE watch_id IS NULL OR watch_id != 1")[0]["n"] == 0
    assert all(a[0] == "a@x.com" for a in sent)
    # A second run right away skips the seeds already checked today
    _run(monkeypatch, db, FakeChecker(400, 900, 700))
    again = db.query("SELECT origin, destination FROM route_state WHERE last_reason = 'seed'")
    assert len(again) == 6


def test_seeds_skip_routes_people_already_watch():
    from flightwatch import seeds
    picked = seeds.pick({("ATL", "LAX", "ECONOMY")}, {}, lambda last: 0, limit=1000)
    assert ("ATL", "LAX") not in {(w["origin"], w["destination"]) for w in picked}
    assert len(picked) == len(seeds.routes()) - 1


# ---- Dec 12, 2026: strict airlines with an editable bar for others, alert modes, travel windows ----

def test_strict_airline_ignores_other_airline_below_its_bar(monkeypatch):
    db = FakeD1(); _setup(db, "DL", "only")
    db.execute("UPDATE users SET other_airlines_pct = 50")
    # American $900 vs typical $1,600 is 44% off: a sale, but under the 50% bar for other airlines
    assert _run(monkeypatch, db, OptionsChecker(aa=900, dl=1500)) == []


def test_strict_airline_alerts_other_airline_past_its_bar(monkeypatch):
    db = FakeD1(); _setup(db, "DL", "only")
    db.execute("UPDATE users SET other_airlines_pct = 40")
    sent = _run(monkeypatch, db, OptionsChecker(aa=900, dl=1500))  # 44% off on American
    assert len(sent) == 1 and "American" in sent[0][3]


def test_strict_airline_without_box_never_alerts_others(monkeypatch):
    db = FakeD1(); _setup(db, "DL", "only")
    assert _run(monkeypatch, db, OptionsChecker(aa=500, dl=None)) == []  # 69% off, still not Delta


def test_big_mode_skips_sales_under_40(monkeypatch):
    db = FakeD1(); _setup(db, None)
    db.execute("UPDATE users SET alert_mode = 'big'")
    assert _run(monkeypatch, db, OptionsChecker(aa=1050, dl=None)) == []  # 34% off
    db2 = FakeD1(); _setup(db2, None)
    db2.execute("UPDATE users SET alert_mode = 'big'")
    assert len(_run(monkeypatch, db2, OptionsChecker(aa=900, dl=None))) == 1  # 44% off


def test_weekly_mode_saves_sales_without_emailing(monkeypatch):
    db = FakeD1(); _setup(db, None)
    db.execute("UPDATE users SET alert_mode = 'weekly'")
    assert _run(monkeypatch, db, OptionsChecker(aa=900, dl=None)) == []
    assert db.query("SELECT COUNT(*) AS n FROM alerts")[0]["n"] == 1  # held for the Sunday roundup


def test_travel_windows_filter_dates():
    from datetime import date
    from flightwatch import travel
    assert travel.fits("summer", date(2027, 6, 5), date(2027, 6, 12))
    assert not travel.fits("summer", date(2027, 2, 5), date(2027, 2, 12))
    assert travel.fits("winter", date(2026, 12, 20), date(2026, 12, 27))
    assert travel.fits("winter", date(2027, 1, 2), date(2027, 1, 8))
    assert travel.fits("spring", date(2027, 3, 7), date(2027, 3, 14))
    assert travel.fits("weekends", date(2027, 2, 4), date(2027, 2, 7))   # Thursday to Sunday
    assert not travel.fits("weekends", date(2027, 2, 1), date(2027, 2, 4))  # Monday out
    assert travel.fits("", date(2027, 2, 5), date(2027, 2, 12)) and travel.fits("any,summer", date(2027, 2, 5), date(2027, 2, 12))


def test_windows_block_alerts_outside_them(monkeypatch):
    db = FakeD1(); _setup(db, None)
    db.execute("UPDATE users SET windows = 'weekends'")
    # the watch's trips are 5 to 10 nights, so none fit a long weekend: no email
    assert _run(monkeypatch, db, OptionsChecker(aa=900, dl=None)) == []


def test_roundup_email_lists_the_weeks_sales():
    from flightwatch import digest
    user = {"name": "Iago", "alert_mode": "weekly"}
    sales = [{"origin": "ATL", "destination": "CUN", "price": 289, "depart_date": "2027-03-07"}]
    subject, html, text = digest.render(user, {"runs": 5, "prices": 10, "last": None}, sales, [], "Sunday", "https://seatdip.com/u/x")
    assert subject == "1 sale this week" and "Cancun" in text.replace("ú", "u") and "$289" in html


def test_account_nonstop_only_skips_connecting_sales(monkeypatch):
    db = FakeD1(); _setup(db, None)
    db.execute("UPDATE users SET max_stops = 0")
    # OptionsChecker's fares all have 1 stop: on sale, but not nonstop
    assert _run(monkeypatch, db, OptionsChecker(aa=900, dl=None)) == []


def test_checks_store_nonstop_prices():
    from flightwatch import checks
    f = checks.fare("2027-01-10", "2027-01-17", 500, airline_prices={"DL": 500}, nonstop_prices={"DL": 620})
    assert f[9] == {"DL": 620}


def test_sale_percent_rounds_like_the_site():
    # Dec 21, 2026: Singapore $1,103 vs $1,827 is 39.6% off, shown as "40% off"; a 40% bar must accept it
    from flightwatch import deals
    assert deals.pct_off(1103, 1827) == 40
    assert deals.is_sale(1103, 1827, 1300, 40)
    assert not deals.is_sale(1115, 1827, 1300, 40)  # 38.97%, shown as 39%
