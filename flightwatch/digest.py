"""Check-in email: proof Seatdip is running, even when there are no sales.

Sent Sunday and Wednesday at 10 AM New York time to people with digest turned on.
GitHub sometimes skips scheduled runs, so the workflow tries several times that
morning; this script sends once per person per day and ignores the extra tries.

  python -m flightwatch.digest           # send if it's Sun/Wed after 10 AM and not sent yet
  python -m flightwatch.digest --force   # send now, any day (for testing)
"""
import argparse
import logging
import os
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from . import mailer
from .db import D1
from .mailer import city

log = logging.getLogger("flightwatch.digest")
NY = ZoneInfo("America/New_York")
DAYS = {6: "Sunday", 2: "Wednesday"}  # Python weekday numbers
SEND_HOUR = 10


def _utc(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def gather(db, user, since):
    runs = db.query(
        "SELECT COUNT(DISTINCT strftime('%Y-%m-%d %H', checked_at)) AS runs, "
        "COALESCE(SUM(json_array_length(fares)), 0) AS prices, "
        "MAX(checked_at) AS last FROM checks INDEXED BY idx_checks_checked WHERE checked_at >= ?", [since])[0]
    sales = db.query(
        """SELECT w.origin, w.destination, a.price, a.depart_date FROM alerts a
           JOIN watches w ON w.id = a.watch_id
           WHERE w.user_id = ? AND a.sent_at >= ? ORDER BY a.sent_at""", [user["id"], since])
    closest = []
    for w in db.query(
        "SELECT DISTINCT origin, destination, cabin FROM watches WHERE user_id = ? AND active = 1", [user["id"]]
    ):
        rows = db.query(
            """SELECT price, typical, depart_date FROM price_rows_route
               WHERE origin=? AND destination=? AND cabin=? AND checked_at >= ? AND typical > 0
               ORDER BY (typical - price) * 1.0 / typical DESC LIMIT 1""",
            [w["origin"], w["destination"], w["cabin"], since])
        if rows:
            r = rows[0]
            closest.append({**w, **r, "pct": round(100 * (r["typical"] - r["price"]) / r["typical"])})
    closest.sort(key=lambda x: -x["pct"])
    return runs, sales, closest


def _when(utc_text):
    if not utc_text:
        return "never"
    dt = datetime.strptime(utc_text, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).astimezone(NY)
    return f"{dt.strftime('%a')} {dt.strftime('%b')} {dt.day} at {dt.strftime('%I:%M %p').lstrip('0')}"


def render(user, runs, sales, closest, since_label, manage_url):
    if (user.get("alert_mode") or "all") == "weekly":
        return render_roundup(user, sales, manage_url)
    n_runs = runs["runs"] or 0
    if n_runs == 0:
        subject = "Seatdip hasn't checked prices lately"
        headline = "Heads up: no price checks ran."
        status = (f"No checks have run since {since_label}. Open the Actions tab in the "
                  "Seatdip repo on GitHub to see what's wrong.")
    else:
        subject = (f"Seatdip check-in: {len(sales)} sale{'s' if len(sales) != 1 else ''} sent"
                   if sales else "Seatdip check-in: running, no sales yet")
        headline = "All good, Seatdip is running." if not sales else "All good, and you got sales."
        status = (f"{n_runs} price checks since {since_label}, {runs['prices']:,} fares looked at. "
                  f"Last check: {_when(runs['last'])}.")

    sale_lines = [f"{city(s['destination'])}: ${s['price']:,} (leaving {mailer._nice_date(s['depart_date'])})" for s in sales]
    near = closest[:3]

    def near_text(c):
        if c["pct"] > 0:
            return f"{city(c['destination'])}: ${c['price']:,}, {c['pct']}% under its usual ${c['typical']:,}"
        return f"{city(c['destination'])}: ${c['price']:,}, about the usual ${c['typical']:,}"

    text = (f"Hi {user['name']},\n\n{headline}\n{status}\n\n"
            + ("Sales sent:\n" + "\n".join("- " + x for x in sale_lines) + "\n\n" if sale_lines else "No sales were big enough to email.\n\n")
            + ("Closest to a sale (any airline):\n" + "\n".join("- " + near_text(c) for c in near) + "\n\n" if near else "")
            + "A sale email goes out when a fare is below its usual range and at least 30% under typical."
            + (f"\n\nManage your routes: {manage_url}" if manage_url else ""))

    from .mailer import INK, LINE, MUTED, RED, SALE, SALE_SOFT, RED_SOFT, button, chip, layout, panel
    status_chip = chip("Running" if n_runs else "Not running", SALE if n_runs else RED, SALE_SOFT if n_runs else RED_SOFT)
    sales_html = ("".join(
        f"<tr><td style='padding:8px 0;border-top:1px solid {LINE}'><b>{city(x['destination'])}</b>"
        f"<div style='font-size:12px;color:{MUTED}'>Leaving {mailer._nice_date(x['depart_date'])}</div></td>"
        f"<td align='right' style='padding:8px 0;border-top:1px solid {LINE}'><b style='color:{SALE}'>${x['price']:,}</b></td></tr>"
        for x in sales))
    near_html = "".join(
        f"<tr><td style='padding:8px 0;border-top:1px solid {LINE}'><b>{city(c['destination'])}</b></td>"
        f"<td align='right' style='padding:8px 0;border-top:1px solid {LINE};white-space:nowrap'>${c['price']:,} "
        f"<span style='color:{MUTED}'>vs ${c['typical']:,}</span></td>"
        f"<td align='right' style='padding:8px 0 8px 12px;border-top:1px solid {LINE};white-space:nowrap;font-weight:700;color:{SALE if c['pct'] > 0 else MUTED}'>"
        f"{str(c['pct']) + '% off' if c['pct'] > 0 else 'usual'}</td></tr>" for c in near)
    inner = panel(f"{status_chip}<div style='margin-top:8px'>{status}</div>")
    inner += panel(
        f"<div style='font-weight:700;margin-bottom:4px'>Sales sent</div>"
        + (f"<table role='presentation' width='100%' cellpadding='0' cellspacing='0'>{sales_html}</table>" if sales
           else f"<div style='color:{MUTED}'>None were big enough to email. That's normal: real sales are rare.</div>")
        + (f"<div style='font-weight:700;margin:18px 0 4px'>Closest to a sale <span style='font-weight:400;color:{MUTED}'>(any airline)</span></div>"
           f"<table role='presentation' width='100%' cellpadding='0' cellspacing='0'>{near_html}</table>" if near else "")
        + (f"<div style='margin-top:16px'>{button(manage_url + '/fares', 'See all your fares')}</div>" if manage_url else ""))
    html = layout(status, headline, f"Your Sunday and Wednesday check-in, {user['name']}.", inner, manage_url,
                  "You get this check-in Sunday and Wednesday mornings. Turn it off in your settings anytime.")
    return subject, html, text


def render_roundup(user, sales, manage_url):
    """Sunday roundup for people who picked one email a week instead of instant alerts (Dec 12, 2026).
    The checker saves their sales in `alerts` without emailing; this lists the week's."""
    from .mailer import LINE, MUTED, SALE, button, layout, panel
    n = len(sales)
    subject = f"{n} sale{'s' if n != 1 else ''} this week" if n else "No sales this week"
    headline = subject + (" on your routes" if n else "")
    lines = [f"{city(s['origin'])} to {city(s['destination'])}: ${s['price']:,} (leaving {mailer._nice_date(s['depart_date'])})"
             for s in sales]
    text = (f"Hi {user['name']},\n\n{headline}.\n\n" + ("\n".join("- " + x for x in lines) + "\n\n" if lines else
            "Nothing hit 30% off on your places and dates this week. That's normal: real sales are rare.\n\n")
            + "Prices are round trip per person and can change before you book."
            + (f"\n\nChange places, dates or how often: {manage_url}" if manage_url else ""))
    rows = "".join(
        f"<tr><td style='padding:10px 0;border-top:1px solid {LINE}'><b>{city(x['origin'])} to {city(x['destination'])}</b>"
        f"<div style='font-size:12px;color:{MUTED}'>Leaving {mailer._nice_date(x['depart_date'])}</div></td>"
        f"<td align='right' style='padding:10px 0;border-top:1px solid {LINE}'><b style='color:{SALE}'>${x['price']:,}</b></td></tr>"
        for x in sales)
    inner = panel(
        (f"<table role='presentation' width='100%' cellpadding='0' cellspacing='0'>{rows}</table>" if sales
         else f"<div style='color:{MUTED}'>Nothing hit 30% off on your places and dates this week. That's normal: real sales are rare.</div>")
        + (f"<div style='margin-top:16px'>{button(manage_url + '/fares', 'See all your fares')}</div>" if manage_url else ""))
    html = layout(headline, headline, f"Your Sunday roundup, {user['name']}.", inner, manage_url,
                  "You chose one roundup a week instead of instant alerts. Change it in your settings anytime.")
    return subject, html, text


def run(force=False):
    now = datetime.now(NY)
    if not force and (now.weekday() not in DAYS or now.hour < SEND_HOUR):
        log.info("Not a check-in time (%s). Nothing to do.", now.strftime("%a %H:%M"))
        return
    db = D1()
    today = now.date().isoformat()
    site = os.environ.get("SITE_URL", "").strip().rstrip("/")
    sunday = now.weekday() == 6
    # Check-ins go to people with digest on; Sunday roundups to people who picked weekly alerts
    users = db.query("SELECT * FROM users WHERE active = 1 AND (digest = 1 OR alert_mode = 'weekly')")
    failed = []
    for u in users:
        weekly = (u.get("alert_mode") or "all") == "weekly"
        if weekly and not sunday and not force:  # roundups are Sunday only
            continue
        if not force and db.query("SELECT 1 FROM digests WHERE user_id=? AND day=?", [u["id"], today]):
            log.info("already sent %s today", u["name"])
            continue
        last = db.query("SELECT MAX(sent_at) AS t FROM digests WHERE user_id=?", [u["id"]])[0]["t"]
        floor = _utc(now - timedelta(days=7))
        since = max(last, floor) if last else _utc(now - timedelta(days=7 if weekly else 4))
        runs, sales, closest = gather(db, u, since)
        manage = f"{site}/u/{u['token']}" if site and u.get("token") else None
        subject, html, text = render(u, runs, sales, closest, _when(since), manage)
        try:
            mailer.send(u["email"], subject, html, text)
            db.execute("INSERT OR REPLACE INTO digests (user_id, day) VALUES (?, ?)", [u["id"], today])
            log.info("sent check-in to %s", u["name"])
        except Exception as e:
            failed.append(str(e))
            log.error("check-in failed for %s: %s", u["name"], e)
    if failed:
        raise SystemExit(f"Check-in email failed: {failed[0]}")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    p = argparse.ArgumentParser()
    p.add_argument("--force", action="store_true", help="send now, any day")
    run(force=p.parse_args().force)
