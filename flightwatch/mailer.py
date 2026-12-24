"""Send alert emails with Gmail/any SMTP, or Resend. Prints if neither is set."""
from datetime import date, timedelta
import os
import re
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr, parseaddr

import httpx


def _env(name, default=""):
    v = (os.environ.get(name) or default).strip()
    if name == "SMTP_PASSWORD":
        # Gmail app passwords are 16 letters shown in groups. Pasting on a phone can
        # add normal or invisible spaces, and anything that isn't plain ASCII makes
        # Gmail hang up mid-login, so keep only letters and digits.
        v = re.sub(r"[^A-Za-z0-9]", "", v)
    return v


def send(to, subject, html, text):
    if _env("SMTP_HOST"):
        return _smtp(to, subject, html, text)
    if _env("RESEND_API_KEY"):
        return _resend(to, subject, html, text)
    print(f"--- email to {to}: {subject}\n{text}\n")


# Replies land at the seatdip.com address (Cloudflare Email Routing forwards it to Aiden's
# Gmail), while the mail itself still goes out through the Gmail account.
REPLY_TO = "Seatdip <alerts@seatdip.com>"


def _sender():
    """From header. Gmail only lets you send as the account you log in with, so
    keep FROM_EMAIL's display name but use the SMTP_USER address when they differ."""
    name, addr = parseaddr(_env("FROM_EMAIL"))
    user = _env("SMTP_USER")
    if _env("SMTP_HOST") and user and addr.lower() != user.lower():
        addr = user
    return formataddr((name or "Seatdip", addr or user))


class EmailLoginError(Exception):
    """Gmail (or another server) rejected the username or password."""


def _smtp(to, subject, html, text):
    msg = MIMEMultipart("alternative")
    msg["Subject"], msg["From"], msg["To"] = subject, _sender(), to
    msg["Reply-To"] = _env("REPLY_TO", REPLY_TO)
    msg.attach(MIMEText(text, "plain"))
    msg.attach(MIMEText(html, "html"))
    host, user, pw = _env("SMTP_HOST"), _env("SMTP_USER"), _env("SMTP_PASSWORD")
    if not pw:
        raise EmailLoginError("SMTP_PASSWORD is empty. Add it as a GitHub secret.")
    port = int(_env("SMTP_PORT", "587") or "587")

    last = None
    # Try the configured port first, then the other one. Gmail supports both.
    for p in [port] + [x for x in (587, 465) if x != port]:
        try:
            if p == 465:
                s = smtplib.SMTP_SSL(host, 465, timeout=30)
                s.ehlo()
            else:
                s = smtplib.SMTP(host, p, timeout=30)
                s.ehlo()
                s.starttls()
                s.ehlo()
            with s:
                # One login method on purpose. smtplib.login() tries several, and
                # Gmail hangs up after the first failure, which hides the real error.
                s.user, s.password = user, pw
                try:
                    s.auth("PLAIN", s.auth_plain)
                except smtplib.SMTPAuthenticationError as e:
                    raise EmailLoginError(
                        f"The mail server rejected the login for the SMTP_USER account "
                        f"({e.smtp_code}). For Gmail this means the app password is wrong "
                        "for that account: make a new app password while signed in to that "
                        "exact Gmail account (2-Step Verification must be on), then update "
                        "the SMTP_PASSWORD secret."
                    ) from None
                s.send_message(msg)
                return
        except EmailLoginError:
            raise  # a wrong password won't fix itself on another port
        except (smtplib.SMTPException, OSError) as e:
            last = e
            print(f"SMTP on port {p} failed ({e!r}), trying the other port")
    raise last


def _resend(to, subject, html, text):
    r = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {_env('RESEND_API_KEY')}"},
        json={"from": _sender(), "to": [to], "reply_to": _env("REPLY_TO", REPLY_TO), "subject": subject, "html": html, "text": text},
        timeout=30,
    )
    r.raise_for_status()


CITY = {
    "ATL": "Atlanta", "LHR": "London", "CDG": "Paris", "FCO": "Rome", "AMS": "Amsterdam",
    "BCN": "Barcelona", "MAD": "Madrid", "FRA": "Frankfurt", "DUB": "Dublin", "HND": "Tokyo",
    "NRT": "Tokyo", "ICN": "Seoul", "HKG": "Hong Kong", "SIN": "Singapore", "BKK": "Bangkok",
    "TPE": "Taipei", "LIS": "Lisbon", "ATH": "Athens", "MUC": "Munich", "ZRH": "Zurich",
    "IST": "Istanbul", "KEF": "Reykjavik", "EDI": "Edinburgh", "CPH": "Copenhagen",
    "PRG": "Prague", "VIE": "Vienna", "MXP": "Milan", "VCE": "Venice", "DXB": "Dubai",
    "SYD": "Sydney", "AKL": "Auckland", "CUN": "Cancun", "MEX": "Mexico City", "SJU": "San Juan",
    "HNL": "Honolulu", "OGG": "Maui", "LAX": "Los Angeles", "SFO": "San Francisco",
    "JFK": "New York", "BOS": "Boston", "ORD": "Chicago", "DEN": "Denver", "SEA": "Seattle",
    "MIA": "Miami", "MCO": "Orlando", "LAS": "Las Vegas", "BER": "Berlin", "YYZ": "Toronto",
    "YUL": "Montreal", "YVR": "Vancouver", "YYC": "Calgary", "KIX": "Osaka", "MNL": "Manila",
    "SGN": "Ho Chi Minh City", "HAN": "Hanoi", "DEL": "Delhi", "BOM": "Mumbai", "KUL": "Kuala Lumpur",
    "PVG": "Shanghai", "DPS": "Bali", "BRU": "Brussels", "NCE": "Nice",
    "CLT": "Charlotte", "TPA": "Tampa", "BNA": "Nashville", "RDU": "Raleigh-Durham", "IAD": "Washington",
    "DCA": "Washington", "EWR": "Newark", "PHL": "Philadelphia", "DTW": "Detroit", "MSP": "Minneapolis",
    "DFW": "Dallas", "IAH": "Houston", "AUS": "Austin", "PHX": "Phoenix", "SAV": "Savannah",
    "CHS": "Charleston", "CHA": "Chattanooga", "BHM": "Birmingham", "JAX": "Jacksonville", "MYR": "Myrtle Beach",
    "GSP": "Greenville-Spartanburg", "ORF": "Norfolk", "MEM": "Memphis", "SDF": "Louisville", "FLL": "Fort Lauderdale",
    "SRQ": "Sarasota", "RSW": "Fort Myers", "PBI": "West Palm Beach", "BWI": "Baltimore", "RIC": "Richmond",
    "LGA": "New York LaGuardia", "PVD": "Providence", "MHT": "Manchester", "MDW": "Chicago Midway", "MKE": "Milwaukee",
    "CLE": "Cleveland", "CMH": "Columbus", "DAL": "Dallas Love", "HOU": "Houston Hobby", "SAT": "San Antonio",
    "MSY": "New Orleans", "COS": "Colorado Springs", "TUS": "Tucson", "SNA": "Orange County", "BUR": "Burbank",
    "LGB": "Long Beach", "ONT": "Ontario", "OAK": "Oakland", "SJC": "San Jose", "SMF": "Sacramento", "PDX": "Portland", "OPO": "Porto", "SVQ": "Seville", "NAP": "Naples", "DBV": "Dubrovnik",
    "SPU": "Split", "VCE": "Venice", "PUJ": "Punta Cana", "MBJ": "Montego Bay", "NAS": "Nassau",
    "AUA": "Aruba", "SJO": "San Jose, Costa Rica", "LIR": "Liberia, Costa Rica", "DXB": "Dubai",
    "CPT": "Cape Town", "LIM": "Lima", "GRU": "Sao Paulo", "EZE": "Buenos Aires", "BOG": "Bogota",
    "GUA": "Guatemala City", "SAL": "San Salvador", "PTY": "Panama City", "BZE": "Belize City", "MDE": "Medellin", "CTG": "Cartagena", "UIO": "Quito",
    "CUZ": "Cusco", "SCL": "Santiago", "GIG": "Rio de Janeiro", "MVD": "Montevideo", "LPB": "La Paz", "ASU": "Asuncion",
    "STL": "St. Louis", "MCI": "Kansas City", "IND": "Indianapolis", "PIT": "Pittsburgh", "CVG": "Cincinnati", "SLC": "Salt Lake City",
    "TLV": "Tel Aviv", "SAN": "San Diego", "CUN": "Cancun",
}


def city(code):
    return CITY.get(code, code)


def _nice_date(iso):
    from datetime import date
    d = date.fromisoformat(iso)
    return f"{d.strftime('%a')}, {d.strftime('%b')} {d.day}"


def _money(n):
    return f"${n:,}"


# ---------- shared look ----------
# Matches the website: warm neutral grays, near-black buttons, green only for sales.
INK, MUTED, LINE, SOFT, BG, CARD = "#1c1c1e", "#6b6b70", "#e4e4e0", "#f2f2ef", "#f6f6f4", "#ffffff"
SALE, SALE_SOFT, WARN, WARN_SOFT, RED, RED_SOFT = "#2e7d5b", "#e7f1ec", "#9c6a12", "#f5eee0", "#b4432f", "#f7e8e4"
FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"


def site():
    return os.environ.get("SITE_URL", "").strip().rstrip("/")


def button(link, label, primary=True):
    bg, fg, border = (INK, "#ffffff", INK) if primary else (CARD, INK, LINE)
    return (f'<a href="{link}" style="display:inline-block;background:{bg};color:{fg};border:1px solid {border};'
            f'text-decoration:none;font-weight:600;font-size:15px;padding:11px 18px;border-radius:10px;'
            f'margin:0 6px 6px 0">{label}</a>')


def layout(preheader, heading, sub, inner, manage_url=None, why=""):
    """Every Seatdip email: logo bar, heading, content, footer with links."""
    s = site()
    links = []
    if manage_url:
        links.append(f'<a href="{manage_url}" style="color:{MUTED}">Your page</a>')
        links.append(f'<a href="{manage_url}/settings" style="color:{MUTED}">Pause or change alerts</a>')
    if s:
        links.append(f'<a href="{s}/deals" style="color:{MUTED}">All deals</a>')
    return f"""<!doctype html><html><head><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background:{BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">{preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:{BG}"><tr><td align="center" style="padding:20px 12px 32px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;font-family:{FONT};color:{INK}">
  <tr><td style="padding:4px 4px 20px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="font-size:16px;font-weight:800;color:{INK}">
        <span style="display:inline-block;width:26px;height:26px;line-height:26px;text-align:center;background:{INK};color:#fff;border-radius:7px;font-size:14px;margin-right:6px">&#9992;</span>Seatdip</td>
      {f'<td align="right" style="font-size:13px"><a href="{s}" style="color:{MUTED};text-decoration:none">{s.replace("https://", "")}</a></td>' if s else ''}
    </tr></table>
  </td></tr>
  <tr><td style="padding:0 4px 18px">
    <div style="font-size:26px;line-height:1.2;font-weight:800;letter-spacing:-.02em">{heading}</div>
    {f'<div style="font-size:16px;line-height:1.5;color:{MUTED};margin-top:6px">{sub}</div>' if sub else ''}
  </td></tr>
  {inner}
  <tr><td style="padding:18px 4px 0;font-size:13px;line-height:1.6;color:{MUTED};border-top:1px solid {LINE}">
    {why}{'<br>' if why and links else ''}{' &nbsp;&middot;&nbsp; '.join(links)}
  </td></tr>
</table></td></tr></table></body></html>"""


def panel(content, pad="20px"):
    return (f'<tr><td style="padding:0 0 14px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
            f'style="background:{CARD};border:1px solid {LINE};border-radius:16px"><tr><td style="padding:{pad};'
            f'font-size:15px;line-height:1.55">{content}</td></tr></table></td></tr>')


def chip(text, fg=INK, bg=SOFT):
    return (f'<span style="display:inline-block;background:{bg};color:{fg};font-weight:700;font-size:12px;'
            f'padding:4px 10px;border-radius:999px;margin:0 4px 4px 0;white-space:nowrap">{text}</span>')


# ---------- sale email ----------

def subject_for(deals):
    if any(d.get("mistake") for d in deals):
        d = next(d for d in deals if d.get("mistake"))
        return f"Possible mistake fare: {city(d['origin'])} to {city(d['destination'])} {_money(d['price'])}"
    if len(deals) == 1:
        d = deals[0]
        off = f" ({d['pct_off']}% off)" if d.get("pct_off") else ""
        return f"Flight sale: {city(d['origin'])} to {city(d['destination'])} {_money(d['price'])}{off}"
    names = ", ".join(city(d["destination"]) for d in deals[:3])
    more = f" and {len(deals) - 3} more" if len(deals) > 3 else ""
    return f"{len(deals)} flight sales: {names}{more}"


def _card(d, i):
    s = site()
    usual, off = d.get("normal"), d.get("pct_off")
    tr = d.get("trend") or {}
    tone = {"good": (SALE, SALE_SOFT), "rising": (RED, RED_SOFT), "wait": (WARN, WARN_SOFT)}.get(tr.get("tone"), (INK, SOFT))
    chips = (chip("Possible mistake fare", RED, RED_SOFT) if d.get("mistake") else "") + \
            (chip("Nearby airport", WARN, WARN_SOFT) if d.get("nearby") else "") + \
            (chip(f"{off}% off usual", SALE, SALE_SOFT) if off else "") + \
            (chip(f"Save {_money(usual - d['price'])}") if usual and usual > d["price"] else "") + \
            (chip(tr["label"], tone[0], tone[1]) if tr else "")
    lo, hi = d.get("price_span") or (d["price"], d["price"])
    facts = [
        f"<b>{d.get('flight') or 'Round trip'}</b>, {d.get('nights', '')} nights",
        f"<b>On sale:</b> {d.get('window') or 'this date'}",
    ]
    if d.get("window_share"):
        facts.append(f"<span style='color:{MUTED}'>Sale fares on {d['window_share']}" + (f" ({_money(lo)} to {_money(hi)})" if hi > lo else "") + "</span>")
    if d.get("avg") and d.get("avg_n", 0) > 1:
        facts.append(f"<span style='color:{MUTED}'>Average of all {d['avg_n']} dates checked: <b style='color:{INK}'>{_money(d['avg'])}</b>"
                     + (f", so this is {_money(d['avg'] - d['price'])} less" if d['avg'] > d['price'] else "") + "</span>")
    if d.get("range_low") and d.get("range_high"):
        facts.append(f"<span style='color:{MUTED}'>Usually {_money(d['range_low'])} to {_money(d['range_high'])} for this trip</span>")
    nb = d.get("nearby")
    if nb:
        drive = f"about {nb['hours']:g} hours' drive from {city(nb['home'])}" if nb.get("hours") else f"near {city(nb['home'])}"
        facts.insert(0, f"<b>Leaves from {city(d['origin'])}</b>, {drive}"
                     + (f". <b style='color:{SALE}'>{_money(nb['saves'])} less</b> than the best from {city(nb['home'])}" if nb.get("saves") else ""))
    if d.get("other_airline"):
        facts.append(f"<span style='color:{WARN}'>Your airlines don't fly this route on these dates, so this is the best other option.</span>")
    trend = (f"<div style='margin-top:12px;padding:10px 12px;border-radius:10px;background:{tone[1]};font-size:14px'>"
             f"<b style='color:{tone[0]}'>{tr['label']}.</b> {tr['detail']}</div>") if tr else ""
    dates = d.get("dates") or []
    rows = "".join(
        f"""<tr><td style="padding:9px 0;border-top:1px solid {LINE};font-size:14px">
              <a href="{x['link']}" style="color:{INK};text-decoration:none"><b>{_nice_date(x['depart'])}</b> to {_nice_date(x['return'])}</a>
              <div style="font-size:12px;color:{MUTED}">{x.get('flight') or ''}</div></td>
            <td align="right" style="padding:9px 0;border-top:1px solid {LINE};white-space:nowrap">
              <a href="{x['link']}" style="color:{SALE};font-weight:800;text-decoration:none;font-size:15px">{_money(x['price'])} &rsaquo;</a></td></tr>"""
        for x in dates)
    dates_html = (f"""<div style="margin-top:16px;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:{MUTED}">
        {'All sale dates' if len(dates) > 1 else 'Sale date'}, tap one to open it</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">{rows}</table>""" if dates else "")
    route = f"{s}/r/{d['origin']}-{d['destination']}" if s else None
    content = f"""<a name="deal{i}"></a>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td valign="top"><div style="font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:{MUTED}">{city(d['origin'])} to</div>
          <div style="font-size:24px;font-weight:800;line-height:1.15">{city(d['destination'])}</div></td>
        <td valign="top" align="right" style="white-space:nowrap"><div style="font-size:30px;font-weight:850;color:{SALE};line-height:1">{_money(d['price'])}</div>
          {f'<div style="font-size:14px;color:{MUTED};text-decoration:line-through;margin-top:2px">{_money(usual)}</div>' if usual else ''}</td>
      </tr></table>
      <div style="margin-top:10px">{chips}</div>
      <div style="margin-top:8px">{'<br>'.join(facts)}</div>
      {trend}{dates_html}
      <div style="margin-top:16px">{button(d['link'], 'Open the cheapest on Google Flights')}{button(route, 'Price history', False) if route else ''}</div>"""
    return panel(content)


def render(name, deals, manage_url=None):
    """deals: dicts from main.evaluate_watch."""
    deals = sorted(deals, key=lambda d: -(d.get("pct_off") or 0))
    subject = subject_for(deals)
    top = deals[0]
    pre = f"{city(top['destination'])} for {_money(top['price'])}" + (f", {top['pct_off']}% off" if top.get("pct_off") else "") + \
          (f", plus {len(deals) - 1} more" if len(deals) > 1 else "")
    summary = ""
    if len(deals) > 1:
        items = "".join(
            f"""<tr><td style="padding:8px 0;border-top:1px solid {LINE}"><a href="#deal{i}" style="color:{INK};text-decoration:none"><b>{city(d['destination'])}</b></a></td>
                <td align="right" style="padding:8px 0;border-top:1px solid {LINE};white-space:nowrap"><b style="color:{SALE}">{_money(d['price'])}</b>
                {f'<span style="color:{MUTED};font-size:13px"> &middot; {d["pct_off"]}% off</span>' if d.get('pct_off') else ''}</td></tr>"""
            for i, d in enumerate(deals))
        summary = panel(f'<div style="font-weight:700;margin-bottom:4px">{len(deals)} sales</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0">{items}</table>', "14px 20px")
    inner = summary + "".join(_card(d, i) for i, d in enumerate(deals))
    html = layout(pre, f"Hi {name}, there's a sale." if len(deals) == 1 else f"Hi {name}, {len(deals)} of your routes are on sale.",
                  "Sale prices can disappear within hours, so check soon. You book directly with the airline.",
                  inner, manage_url,
                  "You get these only for big sales: below the usual range and 30%+ under the typical price.")
    lines = []
    for d in deals:
        off = f", {d['pct_off']}% off (usually {_money(d['normal'])})" if d.get("pct_off") else ""
        if d.get("avg") and d.get("avg_n", 0) > 1:
            off += f", average of {d['avg_n']} dates {_money(d['avg'])}"
        lines.append(
            f"{city(d['origin'])} to {city(d['destination'])}: {_money(d['price'])}{off}\n"
            + (f"  Nearby airport: {_money(d['nearby']['saves'])} less than from {city(d['nearby']['home'])}\n" if d.get('nearby') and d['nearby'].get('saves') else "")
            + 
            f"  {d.get('flight') or 'Round trip'}, {d.get('nights', '')} nights\n"
            f"  On sale: {d.get('window') or 'this date'} ({d.get('window_share', '')})\n"
            + (f"  {d['trend']['label']}: {d['trend']['detail']}\n" if d.get('trend') else "")
            + "".join(f"  - {_nice_date(x['depart'])} to {_nice_date(x['return'])}: {_money(x['price'])}  {x['link']}\n"
                      for x in (d.get('dates') or [{'depart': d['depart'], 'return': d['return'], 'price': d['price'], 'link': d['link']}])))
    text = (f"Hi {name},\n\n" + "\n".join(lines)
            + "\nSale prices can disappear within hours, so check soon. Book directly with the airline when you can."
            + (f"\n\nYour page: {manage_url}" if manage_url else ""))
    return subject, html, text


# ---------- other emails ----------

def render_setup(name, routes, manage_url=None):
    """Test email: confirms email works, no fares."""
    subject = "Seatdip is set up"
    inner = panel(f"You're watching <b>{routes} route{'s' if routes != 1 else ''}</b>. Seatdip checks them every few hours "
                  "and only emails you when a fare is truly on sale. It's normal for days or weeks to pass between sales."
                  + (f"<div style='margin-top:14px'>{button(manage_url, 'Open your page')}</div>" if manage_url else ""))
    html = layout("Email is working.", "Email is working.", f"Hi {name}, this is a quick test from Seatdip.", inner, manage_url)
    text = f"Hi {name},\n\nEmail is working. You're watching {routes} routes." + (f"\n\nYour page: {manage_url}" if manage_url else "")
    return subject, html, text


def render_welcome(name, link, routes, origin, site_url=""):
    """Sent after someone signs up. Opening the link confirms the account."""
    subject = "Confirm your Seatdip account"
    steps = "".join(
        f"<tr><td valign='top' style='padding:8px 12px 8px 0'><span style='display:inline-block;width:24px;height:24px;line-height:24px;text-align:center;"
        f"border-radius:999px;background:{INK};color:#fff;font-size:13px;font-weight:700'>{n}</span></td>"
        f"<td style='padding:8px 0;font-size:15px'><b>{t}</b><br><span style='color:{MUTED}'>{d}</span></td></tr>"
        for n, t, d in [
            (1, "Confirm", "Tap the button above. Your alerts turn on right away."),
            (2, "Make it yours", f"You start with {routes} routes from {city(origin)}. Remove some, add your own, pick airlines or go nonstop only."),
            (3, "Wait for a real sale", "We only email for big drops: below the usual range and 30%+ off."),
        ])
    inner = panel(f"{button(link, 'Confirm and open my page')}"
                  f"<div style='color:{MUTED};font-size:14px;margin-top:6px'>That link is also your login, so keep this email and don't share it.</div>"
                  f"<table role='presentation' cellpadding='0' cellspacing='0' style='margin-top:14px'>{steps}</table>")
    html = layout("Tap to turn on your flight sale alerts.", f"Welcome, {name}.", "One tap and your free flight sale alerts are on.",
                  inner, None, "Didn't sign up? Just ignore this. Unconfirmed accounts are deleted after a week.")
    text = (f"Hi {name},\n\nThanks for signing up for Seatdip, free alerts for big flight sales.\n\n"
            f"Open this link to turn on your alerts. It's also your login, so keep it and don't share it:\n{link}\n\n"
            f"You start with {routes} routes from {city(origin)}. We only email you for big sales: below the usual range, "
            "30%+ off.\n\nDidn't sign up? Ignore this and the account is deleted in a week.")
    return subject, html, text


def render_link(name, link):
    subject = "Your Seatdip link"
    inner = panel(f"{button(link, 'Open my page')}<div style='color:{MUTED};font-size:14px;margin-top:6px'>"
                  "It's your login, so don't share it. Didn't ask for this? You can ignore it.</div>")
    html = layout("Here's the link to your Seatdip page.", "Here's your link.", f"Hi {name}, tap below to open your Seatdip page.", inner)
    text = f"Hi {name},\n\nHere's your Seatdip page. It's your login, so don't share it:\n{link}\n\nDidn't ask for this? You can ignore it."
    return subject, html, text


def render_watchdog(name, reason, site_url=""):
    """To the admin when price checks look stuck."""
    subject = "Seatdip: price checks need a look"
    gh = "https://github.com/AidenHodgson/Seatdip/actions"
    inner = panel(f"{chip('Needs attention', RED, RED_SOFT)}<div style='margin-top:8px'>{reason}</div>"
                  f"<div style='margin-top:14px'>{button(gh, 'Open GitHub Actions')}</div>"
                  f"<div style='color:{MUTED};font-size:14px;margin-top:6px'>The run logs show what went wrong. "
                  "Nothing is lost: sales that couldn't be checked or sent get picked up by the next good run.</div>")
    html = layout(reason, "Price checks need a look.", f"Hi {name}, this is Seatdip's watchdog.", inner, None,
                  "You get this at most twice a day, only while something is wrong.")
    text = f"Hi {name},\n\n{reason}\n\nCheck the run logs: {gh}"
    return subject, html, text


# ---------- sign-in code, booked-fare drops, budget finds ----------

def render_code(name, code):
    subject = f"{code} is your Seatdip code"
    inner = panel(f"<div style='font-size:34px;font-weight:850;letter-spacing:.18em'>{code}</div>"
                  f"<div style='color:{MUTED};font-size:14px;margin-top:8px'>Type it on the sign-in page. It works for 15 minutes. "
                  "Didn't ask for it? Ignore this, nobody can sign in without the code.</div>")
    html = layout(f"Your sign-in code is {code}.", "Your sign-in code", f"Hi {name}, here's your code.", inner)
    text = f"Hi {name},\n\nYour Seatdip sign-in code is {code}. It works for 15 minutes.\n\nDidn't ask for it? Ignore this."
    return subject, html, text


def render_booking_drop(name, drops, manage_url=None):
    """drops: [(booking row, current price)]"""
    def one(b, now):
        saved = b["price_paid"] - now
        who = (", " + b["airline"]) if b.get("airline") else ""
        return panel(
            f"<div style='font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:{MUTED}'>Your trip{who}</div>"
            f"<div style='font-size:22px;font-weight:800'>{city(b['origin'])} to {city(b['destination'])}</div>"
            f"<div style='color:{MUTED}'>{_nice_date(b['depart_date'])} to {_nice_date(b['return_date'])}</div>"
            f"<div style='margin-top:10px'>You paid <b>{_money(b['price_paid'])}</b>. It's <b style='color:{SALE}'>{_money(now)}</b> now, "
            f"<b style='color:{SALE}'>{_money(saved)} less</b>.</div>"
            f"<div style='margin-top:10px;font-size:14px;color:{MUTED}'>Many fares let you change to the same flight at the lower price and keep the "
            "difference as a travel credit (Delta calls it an eCredit). Basic economy usually can't be changed, so check your fare rules first.</div>"
            f"<div style='margin-top:12px'>{button(booking_link_for(b), 'See the fare on Google Flights')}</div>")
    total = sum(b["price_paid"] - now for b, now in drops)
    subject = (f"Your {city(drops[0][0]['destination'])} fare dropped {_money(drops[0][0]['price_paid'] - drops[0][1])}"
               if len(drops) == 1 else f"{len(drops)} of your booked trips got cheaper ({_money(total)} total)")
    html = layout(subject, "A trip you booked got cheaper.", f"Hi {name}, you might be able to get money back.",
                  "".join(one(b, now) for b, now in drops), manage_url,
                  "You get this when a trip you added under Booked trips drops by at least the amount you picked.")
    text = f"Hi {name},\n\n" + "\n".join(
        f"{city(b['origin'])} to {city(b['destination'])} ({b['depart_date']} to {b['return_date']}): you paid {_money(b['price_paid'])}, now {_money(now)}."
        for b, now in drops) + "\n\nMany fares let you rebook at the lower price and keep the difference as a credit. Basic economy usually can't."
    return subject, html, text


def booking_link_for(b):
    from .search import booking_link
    return booking_link(b["origin"], b["destination"], b["depart_date"], b["return_date"])


def render_budget(name, deals, manage_url=None):
    """deals: dicts with origin, destination, depart_date, return_date, price, typical, budget"""
    from .search import booking_link
    rows = "".join(
        f"""<tr><td style="padding:10px 0;border-top:1px solid {LINE}"><b>{city(d['destination'])}</b>
              <div style="font-size:13px;color:{MUTED}">{_nice_date(d['depart_date'])} to {_nice_date(d['return_date'])}</div></td>
            <td align="right" style="padding:10px 0;border-top:1px solid {LINE};white-space:nowrap">
              <a href="{booking_link(d['origin'], d['destination'], d['depart_date'], d['return_date'])}" style="color:{SALE};font-weight:800;text-decoration:none">{_money(d['price'])} &rsaquo;</a>
              {f'<div style="font-size:12px;color:{MUTED}">usually {_money(d["typical"])}</div>' if d.get('typical') and d['typical'] > d['price'] else ''}</td></tr>"""
        for d in deals)
    budget = deals[0]["budget"]
    subject = f"Under {_money(budget)} from {city(deals[0]['origin'])}: {city(deals[0]['destination'])} {_money(deals[0]['price'])}"
    inner = panel(f"<div style='font-weight:700'>Round trips from {city(deals[0]['origin'])} under {_money(budget)}</div>"
                  f"<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='margin-top:6px'>{rows}</table>")
    html = layout(subject, f"{len(deals)} trip{'s' if len(deals) != 1 else ''} under your budget.",
                  f"Hi {name}, these fit the anywhere-under-{_money(budget)} watch you set.", inner, manage_url,
                  "Each place shows up once a week at most, unless the price drops another 10%.")
    text = f"Hi {name},\n\n" + "\n".join(
        f"{city(d['destination'])}: {_money(d['price'])} ({d['depart_date']} to {d['return_date']})" for d in deals)
    return subject, html, text


def render_finder(name, params, results, site=""):
    """results: finder_jobs rows with a price, cheapest first, one per destination."""
    from .search import booking_link
    budget = params.get("budget")
    label = params.get("label") or "your trip"
    def row(j):
        ret = (date.fromisoformat(j["depart_date"]) + timedelta(days=j["nights"])).isoformat()
        over = budget and j["price"] > budget
        return (f"""<tr><td style="padding:10px 0;border-top:1px solid {LINE}"><b>{city(j['destination'])}</b>
              <div style="font-size:13px;color:{MUTED}">{_nice_date(j['depart_date'])} to {_nice_date(ret)}{' &middot; over budget' if over else ''}</div></td>
            <td align="right" style="padding:10px 0;border-top:1px solid {LINE};white-space:nowrap">
              <a href="{booking_link(j['origin'], j['destination'], j['depart_date'], ret)}" style="color:{MUTED if over else SALE};font-weight:800;text-decoration:none">{_money(j['price'])} &rsaquo;</a>
              {f'<div style="font-size:12px;color:{MUTED}">usually {_money(j["typical"])}</div>' if j.get('typical') and j['typical'] > j['price'] else ''}</td></tr>""")
    if results:
        inner = panel(f"<div style='font-weight:700'>Real round-trip prices for {label}</div>"
                      f"<table role='presentation' width='100%' cellpadding='0' cellspacing='0' style='margin-top:6px'>{''.join(row(j) for j in results)}</table>")
        under = [j for j in results if not budget or j["price"] <= budget]
        subject = (f"Trip finder: {city(under[0]['destination'])} for {_money(under[0]['price'])}" if under
                   else f"Trip finder: your matches are over {_money(budget)}")
    else:
        inner = panel("Google didn't return prices for those places and dates. Try a wider date range or another month.")
        subject = "Trip finder: no prices found"
    more = f"{site}/finder" if site else None
    html = layout(subject, "Your trip finder results are in.", f"Hi {name}, here's what those places cost for {label}.", inner, more,
                  "You get this once per search. Prices change, so open Google Flights before you book.")
    text = f"Hi {name},\n\n" + "\n".join(f"{city(j['destination'])}: {_money(j['price'])} leaving {j['depart_date']}" for j in results)
    return subject, html, text
