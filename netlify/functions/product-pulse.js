// Vaultique Boutique Point — the product pulse
// ---------------------------------------------------------------------------
// WHAT THIS IS FOR
//
// The storefront needs to know WHEN the shop's catalogue has changed, so that a
// browser already open redraws itself instead of waiting for somebody to press
// refresh. The requirement is that it must not sit there asking for the whole
// catalogue over and over.
//
// So nothing polls the catalogue. This runs on a schedule and reads ONE COLUMN
// OF ONE ROW from the platform — `updated_at` — which is a few bytes and says
// nothing about what changed, only that something did. When that stamp moves,
// it writes a new row into THIS WEBSITE'S own Supabase, and every open browser
// hears about it through Realtime at once and fetches the feed then, and only
// then.
//
// WHY THE BROWSER CANNOT LISTEN TO THE PLATFORM DIRECTLY
//
// That would be simpler and it is the first thing to reach for. It cannot be
// done safely. Subscribing to the platform's database from a browser means
// shipping the platform's key to every visitor, and that key can read the whole
// app_state row: every sale, every customer, every staff record. The entire
// reason /api/products exists is to stand between that row and the public and
// hand out six safe fields. Putting the key in the page would walk straight
// around it.
//
// So the signal is relayed through the website's own project, whose key is
// already public and whose tables hold nothing but this site's own content.
// The pulse row carries a timestamp and a counter. Nothing else. Even read by
// a stranger it says only "the shop changed something at 14:32".
//
// COST, PLAINLY
//
// This is a scheduled function, so it costs one invocation per run whether or
// not anything changed. At the default of every five minutes that is about
// 8,600 a month. Raise PULSE_SCHEDULE in netlify.toml to spend less; the
// storefront's own fallback still catches anything missed either way.
//
// IF THIS FUNCTION NEVER RUNS AT ALL — not deployed, not scheduled, no table,
// no key — the website still works and still updates. The storefront falls back
// to a slow refresh on its own. This makes it prompt; it is not what makes it
// correct.
// ---------------------------------------------------------------------------

const { readConfig, keyHeaders } = require('./_seo-data');

const POS_URL =
  process.env.POS_SUPABASE_URL || 'https://xbrchpxdmptwuvivdiqj.supabase.co';

// The same row /api/products reads. See the note there about row 1 and row 100.
const STATE_ROW = String(process.env.POS_STATE_ROW || '100').trim();

// THE DOOR'S BELL (the platform's build 454). Like /api/products, the pulse
// used to need the secret key in POS_SUPABASE_KEY just to read one timestamp,
// because app_state is locked and that key opens the whole business. The
// platform's Supabase now answers "when did the shop window last change"
// through vbp_website_products_stamp, asked with the publishable key. It is
// the time the products' own row was last saved, so it moves when the
// products could have, and not for a payslip or a leave request.
//
// Asked first. Anything but a proper answer and the pulse asks row 100's
// time the old way, below, with the publishable key only. Since build 77 it
// never uses POS_SUPABASE_KEY, the platform's secret key (W-24); app_state is
// locked to that public key, so on this shop the old way finds nothing, and
// the pulse simply waits for the bell (the storefront's slow refresh covers
// it meanwhile).
const DOOR = 'vbp_website_products';
const PUBLIC_KEY =
  String(process.env.POS_PUBLIC_KEY || '').trim() ||
  'sb_publishable_wj1gGEwOnLu_HlBRkbeZvA_tCHEk1vR';

async function doorStamp() {
  try {
    const res = await fetch(`${POS_URL}/rest/v1/rpc/${DOOR}_stamp`, {
      method: 'POST',
      headers: {
        apikey: PUBLIC_KEY,
        Authorization: `Bearer ${PUBLIC_KEY}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: '{}',
    });
    if (!res.ok) return '';
    const body = await res.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return '';
    if (body.door !== DOOR || !body.stamp) return '';
    return String(body.stamp);
  } catch (e) {
    return '';
  }
}

const PULSE_TABLE = 'product_pulse';
const PULSE_ID = 1;

// Writing to this site's own database needs a key that is allowed to write.
// The anon key is not, deliberately: the pulse table lets anyone READ (it is a
// timestamp) and nobody but the service role WRITE, so a visitor cannot invent
// a change and make every browser in the shop refetch.
function writeKey() {
  // SUPABASE_SERVICE_ROLE_KEY or WEB_SUPABASE_SERVICE_KEY (build 77).
  return require('./_seo-data').serviceKey();
}

async function posUpdatedAt() {
  const viaDoor = await doorStamp();
  if (viaDoor) return viaDoor;
  const res = await fetch(
    `${POS_URL}/rest/v1/app_state?id=eq.${STATE_ROW}&select=updated_at`,
    {
      headers: {
        apikey: PUBLIC_KEY,
        Authorization: `Bearer ${PUBLIC_KEY}`,
        Accept: 'application/json',
      },
    }
  );
  if (!res.ok) throw new Error('platform read failed: ' + res.status);
  const rows = await res.json();
  const row = Array.isArray(rows) ? rows[0] : rows;
  return (row && row.updated_at) || '';
}

async function readPulse(url, key) {
  const res = await fetch(
    `${url}/rest/v1/${PULSE_TABLE}?id=eq.${PULSE_ID}&select=*`,
    {
      headers: Object.assign(keyHeaders(key), { Accept: 'application/json' }),   // build 95 (D12): this website's own key
    }
  );
  if (!res.ok) return null;                 // no table yet: treated as "nothing known"
  const rows = await res.json();
  return (Array.isArray(rows) ? rows[0] : rows) || null;
}

async function writePulse(url, key, posStamp, previous) {
  const body = [{
    id: PULSE_ID,
    pos_updated_at: posStamp,
    // A number that only ever goes up, so a browser can tell a genuinely new
    // pulse from the same one delivered twice.
    revision: Number((previous && previous.revision) || 0) + 1,
    changed_at: new Date().toISOString(),
  }];
  const res = await fetch(`${url}/rest/v1/${PULSE_TABLE}?on_conflict=id`, {
    method: 'POST',
    headers: Object.assign(keyHeaders(key), {   // build 95 (D12): this website's own key
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation',
    }),
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error('pulse write failed: ' + res.status + ' ' + detail.slice(0, 200));
  }
}

// BUILD 94 · at most once in 2 minutes, however it is reached (_limits.js).
// BUILD 95 · each run recorded: when, how long, worked or not (_monitor.js).
exports.handler = require('./_monitor').recorded('product-pulse', async function () {
  const ok = (msg, extra) => ({
    statusCode: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(Object.assign({ ok: true, message: msg }, extra || {})),
  });

  if (await require('./_limits').tooSoon('product-pulse')) return ok('Skipped: it ran less than 2 minutes ago.', { skipped: true });

  const cfg = readConfig();
  const url = String(cfg.url || '').replace(/\/+$/, '');
  const key = writeKey();

  // EVERY MISSING PIECE IS A REASON TO DO NOTHING QUIETLY, never to fail loudly.
  // The storefront's fallback covers all of these, and a scheduled function
  // that throws every five minutes fills a log with something nobody can act on
  // from here.
  if (!url) return ok('no website Supabase configured; nothing to signal through');
  if (!key) return ok('WEB_SUPABASE_SERVICE_KEY is not set; the pulse is not being written');

  let posStamp;
  try {
    posStamp = await posUpdatedAt();
  } catch (e) {
    console.error('[product-pulse]', e.message);
    // BUILD 95 · a failed run in its record: three in a row is "the link to the platform is broken"
    return ok('the platform could not be read this time', { fault: 'the platform could not be read: ' + String(e.message || '').slice(0, 120) });
  }
  if (!posStamp) return ok('the platform reported no timestamp');

  const previous = await readPulse(url, key);

  // THE WHOLE POINT: when nothing has moved, nothing is written, so no browser
  // is woken and no catalogue is fetched.
  if (previous && String(previous.pos_updated_at || '') === String(posStamp)) {
    return ok('unchanged', { posUpdatedAt: posStamp });
  }

  try {
    await writePulse(url, key, posStamp, previous);
  } catch (e) {
    console.error('[product-pulse]', e.message);
    return ok('the pulse could not be written this time', { fault: 'the pulse could not be written to this website\'s database' });
  }

  return ok('pulse sent', {
    posUpdatedAt: posStamp,
    revision: Number((previous && previous.revision) || 0) + 1,
  });
});
