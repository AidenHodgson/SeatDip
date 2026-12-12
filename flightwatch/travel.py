"""When someone can travel (Aiden, Dec 12, 2026). Alerts only go out for trips inside the person's chosen
windows; sales outside them still show on the site. Keep in sync with WINDOWS in web/src/data.js.

users.windows is a comma list of: summer, winter, spring, weekends, any. Empty or 'any' means every date.
"""
from datetime import date

KEYS = ("summer", "winter", "spring", "weekends", "any")


def parse(value):
    return [k for k in (value or "").replace(" ", "").split(",") if k in KEYS]


def _md(d):
    return (d.month, d.day)


def fits_window(key, dep, ret):
    nights = (ret - dep).days
    if key == "any":
        return True
    if key == "summer":   # mid-May to mid-August
        return (5, 1) <= _md(dep) and _md(ret) <= (8, 20) and dep.month <= 8
    if key == "winter":   # mid-December to early January
        return (_md(dep) >= (12, 10) or _md(dep) <= (1, 5)) and (_md(ret) >= (12, 12) or _md(ret) <= (1, 12))
    if key == "spring":   # a week in March
        return dep.month == 3 and ret.month in (3, 4) and _md(ret) <= (4, 5) and nights <= 10
    if key == "weekends":  # Thursday, Friday or Saturday out, back within 4 nights
        return dep.weekday() in (3, 4, 5) and nights <= 4
    return False


def fits(windows, dep, ret, school=None, school_fits=None):
    """True if the trip fits any chosen window. With a school, its real break dates also count
    for winter and spring break (school_fits is schools.fits)."""
    keys = parse(windows)
    if not keys or "any" in keys:
        return True
    if any(fits_window(k, dep, ret) for k in keys):
        return True
    if school and school_fits and ({"winter", "spring"} & set(keys)):
        return bool(school_fits(school, dep, ret))
    return False
