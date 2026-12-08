// Caching for busy reads, so page views don't re-read thousands of D1 rows each time.
// The free D1 plan allows 5 million rows read a day across the whole Cloudflare account
// (Basecamp shares it), and a single uncached board build reads every price from the last day.
//
// Two layers:
//   1. This Worker instance's memory. Free and instant, but each instance has its own copy
//      and it's gone when the instance shuts down.
//   2. Cloudflare's edge cache (caches.default). Shared by every visitor to the same data center,
//      no limits. Only works on seatdip.com; on the workers.dev address it quietly does nothing.
// The fare board itself also goes in KV (CACHE_KV) so every data center shares one copy; see board.js.

const MEM = new Map();
const MEM_MAX = 300;

function memGet(key) {
  const hit = MEM.get(key);
  if (!hit) return undefined;
  if (hit.exp < Date.now()) { MEM.delete(key); return undefined; }
  return hit.value;
}

function memSet(key, value, ttlSec) {
  if (MEM.size >= MEM_MAX) MEM.delete(MEM.keys().next().value); // drop the oldest
  MEM.set(key, { value, exp: Date.now() + ttlSec * 1000 });
}

const edgeKey = (key) => new Request(`https://seatdip.com/__cache/${encodeURIComponent(key)}`);

/**
 * cached(key, ttlSec, fn): fn's result for up to ttlSec seconds. fn must return something JSON-safe.
 * Errors from fn are not cached. Cache trouble never breaks the page; it just falls through to fn.
 */
export async function cached(key, ttlSec, fn) {
  const m = memGet(key);
  if (m !== undefined) return m;
  const edge = typeof caches !== "undefined" ? caches.default : null;
  if (edge) {
    try {
      const res = await edge.match(edgeKey(key));
      if (res) {
        const value = await res.json();
        memSet(key, value, Math.min(ttlSec, 60));
        return value;
      }
    } catch {}
  }
  const value = await fn();
  memSet(key, value, ttlSec);
  if (edge) {
    try {
      await edge.put(edgeKey(key), new Response(JSON.stringify(value), {
        headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${ttlSec}` },
      }));
    } catch {}
  }
  return value;
}

// A prepared D1 statement's rows, cached. Keys should include every bound value.
export async function cachedAll(key, ttlSec, stmt) {
  return { results: await cached(key, ttlSec, async () => (await stmt.all()).results) };
}

// Today in UTC, for cache keys of queries that use date('now').
export const utcDay = () => new Date().toISOString().slice(0, 10);

// ---------- saved results (D1 snapshots) ----------
// Page data is worked out once and saved as one row in `snapshots`, then reused until the data under it
// changes. A page view then reads 1 or 2 rows instead of thousands (Dec 8, 2026: route pages and the
// history stats read about 3.3 million rows a day by re-running the same queries on every view).
//
// A snapshot is reused while its version matches. Versions:
//   "day"     the UTC day. For history stats (month lows, price moves): rebuilt once a day.
//   "prices"  the newest check id plus the UTC day. For today's prices: rebuilt only after new checks
//             land, and at most every PRICES_MIN_AGE seconds while a check run is saving.
//   any other string: the caller's own version (the route page uses its route's newest check time).
// The memory and edge layers in front (cached() above) skip even the snapshot row for repeat views.

const PRICES_MIN_AGE = 900;

async function latestCheckId(env) {
  const m = memGet("ver:checks");
  if (m !== undefined) return m;
  const row = await env.DB.prepare("SELECT MAX(id) AS id FROM checks").first();
  const id = String(row?.id ?? 0);
  memSet("ver:checks", id, 60);
  return id;
}

async function versionOf(env, ver) {
  if (ver === "day") return utcDay();
  if (ver === "prices") return `${utcDay()}:${await latestCheckId(env)}`;
  return String(ver);
}

/**
 * saved(env, key, ver, fn): fn's result, saved in D1 and reused while `ver` (see above) still matches.
 * fn must return something JSON-safe. If the snapshot table can't be read or written, it just runs fn.
 */
export async function saved(env, key, ver, fn) {
  const v = await versionOf(env, ver);
  return cached(`${key}@${v}`, 600, async () => {
    let row = null;
    try {
      row = await env.DB.prepare("SELECT ver, data, saved_at FROM snapshots WHERE key = ?").bind(key).first();
    } catch {}
    if (row) {
      const age = (Date.now() - Date.parse(row.saved_at + "Z")) / 1000;
      const sameDay = String(row.ver).slice(0, 10) === v.slice(0, 10);
      if (row.ver === v || (ver === "prices" && sameDay && age < PRICES_MIN_AGE)) return JSON.parse(row.data);
    }
    const value = await fn();
    // Nothing to save for an empty answer (an airport with no fares, a made-up code): keeps junk
    // URLs from filling the table.
    if (Array.isArray(value) && !value.length) return value;
    try {
      await env.DB.prepare(
        `INSERT INTO snapshots (key, ver, data, saved_at) VALUES (?, ?, ?, strftime('%Y-%m-%d %H:%M:%S', 'now'))
         ON CONFLICT (key) DO UPDATE SET ver = excluded.ver, data = excluded.data, saved_at = excluded.saved_at`
      ).bind(key, v, JSON.stringify(value)).run();
    } catch (e) {
      console.log("snapshot save", key, String(e));
    }
    return value;
  });
}

// A prepared statement's rows through saved().
export async function savedAll(env, key, ver, stmt) {
  return { results: await saved(env, key, ver, async () => (await stmt.all()).results) };
}
