// Saved fares are one row per route check (`checks`), with that check's fares in a JSON list:
// [depart_date, return_date, price, typical, range_low, range_high, airline, stops, {airline: price}].
// D1's free plan counts rows read and written, and one row per check costs about 5 writes
// instead of ~85, and one row read instead of one per fare.
//
// SQL that wants a row per fare can use the price_rows views (migrations/0005_checks.sql).
// Hot paths read check rows and unpack them here instead, which reads far fewer rows.

const FIELDS = ["depart_date", "return_date", "price", "typical", "range_low", "range_high", "airline", "stops", "airline_prices", "nonstop_prices"];

// Check rows (origin, destination, cabin, checked_at, fares, optional id) to one object per
// fare with the old prices column names. airline_prices comes back as JSON text, as before.
export function unpackChecks(rows) {
  const out = [];
  for (const r of rows || []) {
    let fares;
    try { fares = JSON.parse(r.fares || "[]"); } catch { continue; }
    if (!Array.isArray(fares)) continue;
    fares.forEach((f, i) => {
      if (!Array.isArray(f)) return;
      const row = { origin: r.origin, destination: r.destination, cabin: r.cabin, checked_at: r.checked_at };
      FIELDS.forEach((k, j) => { row[k] = f[j] ?? null; });
      if (row.airline_prices && typeof row.airline_prices === "object") row.airline_prices = JSON.stringify(row.airline_prices);
      if (row.nonstop_prices && typeof row.nonstop_prices === "object") row.nonstop_prices = JSON.stringify(row.nonstop_prices);
      if (r.id != null) row.id = r.id * 1000 + i;
      out.push(row);
    });
  }
  return out;
}

// The newest copy of each fare (route, cabin, dates) among rows in check order.
export function latestPerFare(fareRows, { after = null } = {}) {
  const latest = new Map();
  for (const f of fareRows) {
    if (after && !(f.depart_date > after)) continue;
    latest.set(`${f.origin}|${f.destination}|${f.cabin}|${f.depart_date}|${f.return_date}`, f);
  }
  return [...latest.values()];
}

// Nonstop-only view of fare rows (Dec 12, 2026): each date's cheapest nonstop fare, with per-airline nonstop
// prices as airline_prices so airline filters still work. Dates with no nonstop (or checked before
// nonstop prices were saved) drop out.
export function nonstopRows(rows) {
  const out = [];
  for (const r of rows || []) {
    let ns = r.nonstop_prices;
    if (typeof ns === "string") { try { ns = JSON.parse(ns); } catch { ns = null; } }
    if (!ns || typeof ns !== "object") continue;
    const list = Object.entries(ns).filter(([, p]) => p != null).sort((a, b) => a[1] - b[1]);
    if (!list.length) continue;
    out.push({ ...r, price: list[0][1], airline: list[0][0], stops: 0, airline_prices: JSON.stringify(ns) });
  }
  return out;
}
