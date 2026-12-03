/* =====================================================================
   Vaultique Boutique Point — throwing away analytics nobody will read
   ---------------------------------------------------------------------
   WHAT WAS WRONG. site_prune() was written, granted and documented, and
   nothing ever called it. Not a page, not a function, not a schedule. So
   site_events grew for ever: every page view this shop has ever had,
   kept until somebody noticed.

   The rollup has a caller — site_stats() drives it lazily, which is a
   good arrangement and works. The prune had none.

   WHY A SCHEDULE AND NOT A LAZY CALL. Summing a day is work the reader
   wants done: they are asking for that day's figures. Deleting a year of
   old rows is not, and putting it inside a page load means the one
   unlucky person who opens Analytics on the wrong morning waits for it.
   It belongs on a clock, and product-pulse.js already established what a
   scheduled function looks like here.

   WHAT IT KEEPS. Four hundred days, so a shop can always compare this
   month with the same month last year and have a fortnight in hand. The
   day summaries in site_daily are NOT touched by this and never expire —
   they are small, and they are what every figure older than the raw
   window is built from. Nothing the admin shows disappears.

   IF IT NEVER RUNS AT ALL — not deployed, not scheduled, no service key
   — nothing breaks. The table simply keeps growing, which is exactly
   where this shop was before this file existed. It says so in its log
   and does nothing else.
   ===================================================================== */
const { readConfig, serviceKey, keyHeaders } = require('./_seo-data');

/* The website's service key, for the same reason as product-pulse.js:
   this is a role rather than a person, so there is no signed-in
   administrator for the database to check. It must never appear anywhere
   a browser can read — it lives in Netlify's environment variables and
   nowhere else. Until build 77 this read only WEB_SUPABASE_SERVICE_KEY,
   not the SUPABASE_SERVICE_ROLE_KEY that SETUP.md asks for, so on most
   shops it never ran (W-09); either name works now. */
function writeKey() {
  return serviceKey();
}

/* Four hundred days of raw events. Overridable, so a shop that wants a
   shorter memory can set one without a code change. */
function keepDays() {
  const n = parseInt(process.env.ANALYTICS_KEEP_DAYS || '400', 10);
  return Number.isFinite(n) && n >= 30 && n <= 3650 ? n : 400;
}

// BUILD 94 · at most once an hour, however it is reached (_limits.js).
// BUILD 95 · each run recorded: when, how long, worked or not (_monitor.js).
exports.handler = require('./_monitor').recorded('site-prune', async function () {
  const ok = (msg, extra) => ({
    statusCode: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(Object.assign({ ok: true, message: msg }, extra || {}))
  });

  if (await require('./_limits').tooSoon('site-prune')) return ok('Skipped: it ran less than an hour ago.', { skipped: true });

  const cfg = readConfig();
  const url = String(cfg.url || '').replace(/\/+$/, '');
  const key = writeKey();

  /* Every missing piece is a reason to do nothing quietly. A scheduled
     function that throws once a day fills a log with something nobody
     can act on from here, and the only cost of doing nothing is a table
     that goes on growing as it already was. */
  if (!url) return ok('no website Supabase configured; nothing to prune');
  if (!key) return ok('SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) is not set; nothing is being pruned');

  const days = keepDays();
  let res;
  try {
    res = await fetch(url + '/rest/v1/rpc/site_prune', {
      method: 'POST',
      headers: Object.assign(keyHeaders(key), { 'Content-Type': 'application/json' }),   // build 95 (D12)
      body: JSON.stringify({ p_days: days, p_tz: 'UTC' })
    });
  } catch (e) {
    console.error('[site-prune]', e.message);
    return ok('the database could not be reached this time', { fault: 'the database could not be reached' });
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    /* A shop that has not run supabase-analytics.sql has no such
       function, and that is the correct answer rather than a fault:
       there is nothing to prune because nothing is being recorded. */
    console.error('[site-prune] ' + res.status + ' ' + detail.slice(0, 200));
    // BUILD 95 · not run because there is nothing to prune (404) is not a failure; anything else is.
    return ok('site_prune did not run', res.status === 404 ? { status: res.status } : { status: res.status, fault: 'the database answered ' + res.status });
  }

  return ok('pruned', { keptDays: days });
});
