import pytest


@pytest.fixture(autouse=True)
def _allow_back_to_back_runs(monkeypatch):
    # The real checker skips a run if another started in the last 100 minutes
    monkeypatch.setenv("FORCE_CHECK", "1")
    monkeypatch.setenv("RADAR", "0")  # no live Explore calls in tests
    monkeypatch.setenv("EXTRAS", "0")  # weekend, booking and budget searches have their own tests
    monkeypatch.setenv("SEEDS", "0")  # seeded routes have their own test
    from flightwatch import main
    monkeypatch.setattr(main, "RADAR_EVERY_HOURS", 1)
    monkeypatch.setattr(main, "MIN_HOURS_BETWEEN", 0)  # tests run checks back to back
