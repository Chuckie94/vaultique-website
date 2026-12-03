/* ===========================================================================
   WHERE A VISIT CAME FROM -- netlify/functions/visit-where.js

   The function is run as Netlify runs it, with the database answered here.
   It must write Netlify's own reading of the place and nothing else, only
   for a visit the website really recorded, and never the internet address.
   Since build 94 the address is counted in the database's counter, as at
   every open door (_limits.js): that call, and only that one, carries it.
   =========================================================================== */
const path = require('path');
process.env.WEB_SUPABASE_URL = 'https://db.test';
process.env.WEB_SUPABASE_ANON_KEY = 'anon';
process.env.WEB_SUPABASE_SERVICE_KEY = 'service-key';

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

const fn = require(path.resolve(__dirname, '../netlify/functions/visit-where.js'));
const geo = o => Buffer.from(JSON.stringify(o)).toString('base64');
const LUSAKA = geo({ city: 'Lusaka', country: { code: 'ZM', name: 'Zambia' },
  subdivision: { code: '09', name: 'Lusaka Province' }, latitude: -15.4167, longitude: 28.2833, timezone: 'Africa/Lusaka' });

let calls = [], recorded = true, written = [], noHowColumn = false;
let counter = 'counts', counted = [];   // 'counts' | 'refuses' | 'down'
global.fetch = async (url, opts) => {
  calls.push({ url, opts });
  if (/rpc\/throttle$/.test(url)) {
    counted.push(JSON.parse(opts.body));
    if (counter === 'refuses') return { ok: false, status: 400, text: async () => '{"code":"P0429","message":"Too many tries just now. Please wait a little and try again."}' };
    if (counter === 'down') return { ok: false, status: 503, text: async () => 'down' };
    return { ok: true, status: 204, text: async () => '' };
  }
  if (/site_events\?/.test(url)) return { ok: true, json: async () => (recorded ? [{ id: 1 }] : []) };
  if (/site_places/.test(url)) {
    const rows = JSON.parse(opts.body);
    /* A database from before build 69 refuses the column it does not have. */
    if (noHowColumn && rows.some((r) => 'how' in r)) {
      return { ok: false, status: 400, text: async () => '{"code":"PGRST204","message":"Could not find the \'how\' column of \'site_places\' in the schema cache"}' };
    }
    written.push(rows); return { ok: true, status: 201, text: async () => '' };
  }
  return { ok: false, text: async () => '' };
};
/* Every call but the counter's must be free of the address; the counter's
   carries it as the key and nothing else. */
const ADDR = '41.216.99.12';
const addressOnlyCounted = () => calls.every((c) => {
  if (!JSON.stringify(c).includes(ADDR)) return true;
  if (!/rpc\/throttle$/.test(c.url)) return false;
  const b = JSON.parse(c.opts.body);
  return b.p_key === ADDR && b.p_bucket === 'visit_where' && !JSON.stringify(Object.assign({}, b, { p_key: '' })).includes(ADDR);
});
const run = (body, headers) => fn.handler({ httpMethod: 'POST', body: JSON.stringify(body),
  headers: Object.assign({ 'x-nf-client-connection-ip': '41.216.99.12' }, headers || {}) });

(async () => {
  console.log('\nA visit from Lusaka');
  let r = await run({ session: 'abcdef0123456789' }, { 'x-nf-geo': LUSAKA });
  is(r.statusCode === 204, 'answers 204 and says nothing about what it wrote');
  const row = (written[0] || [])[0] || {};
  is(row.country === 'ZM' && row.country_name === 'Zambia' && row.region === 'Lusaka Province' && row.city === 'Lusaka',
     'writes Zambia, Lusaka Province, Lusaka', JSON.stringify(row));
  is(row.lat === -15.42 && row.lon === 28.28, 'at the town, to about a kilometre, never a house', row.lat + ',' + row.lon);
  is(addressOnlyCounted() && !JSON.stringify(written).includes(ADDR), 'and the internet address goes nowhere but the counter: never with the visit or its place');
  is(Object.keys(row).sort().join(',') === 'city,country,country_name,lat,lon,region,session', 'those fields and no others');
  const put = calls.find(c => /site_places/.test(c.url)) || { opts: { headers: {} } };
  is(/ignore-duplicates/.test(put.opts.headers.Prefer), 'the first place written for a visit stands');

  console.log('\nWhat it will not do');
  calls = []; written = []; recorded = false;
  await run({ session: 'abcdef0123456789' }, { 'x-nf-geo': LUSAKA });
  is(written.length === 0, 'write a place for a visit the website never recorded');
  recorded = true; calls = []; written = [];
  await run({ session: 'abcdef0123456789', country: 'US', city: 'New York' }, { 'x-nf-geo': LUSAKA });
  is(((written[0] || [])[0] || {}).city === 'Lusaka', 'take the browser\'s word for where it is');
  calls = []; written = [];
  await run({ session: 'x' }, { 'x-nf-geo': LUSAKA });
  is(calls.length === 0, 'act on a token that is not a visit token');
  calls = []; written = [];
  await run({ session: 'abcdef0123456789' }, {});
  is(calls.length === 0, 'guess when Netlify does not say where');
  const get = await fn.handler({ httpMethod: 'GET', headers: {} });
  is(get.statusCode === 405, 'answer anything but a POST');

  console.log('\nWith only the country known');
  calls = []; written = [];
  await run({ session: 'abcdef0123456789' }, { 'x-country': 'za' });
  const c = (written[0] || [])[0] || {};
  is(c.country === 'ZA' && c.city === null && c.lat === null, 'the country is written and the town left empty', JSON.stringify(c));

  console.log('\nWhen the visitor says where they are (build 69)');
  calls = []; written = [];
  r = await run({ session: 'abcdef0123456789', place: '910111' }, { 'x-nf-geo': LUSAKA });
  const told = (written[0] || [])[0] || {};
  is(told.city === 'Livingstone' && told.region === 'Southern Province' && told.country === 'ZM' && told.how === 'told',
     'a visitor in Livingstone on Lusaka\'s network is written in Livingstone, marked told', JSON.stringify(told));
  is(told.lat === -17.84 && told.lon === 25.85, 'at Livingstone, from the shop\'s own list', told.lat + ',' + told.lon);
  const putTold = calls.find(c => /site_places/.test(c.url)) || { opts: { headers: {} } };
  is(/merge-duplicates/.test(putTold.opts.headers.Prefer), 'and it replaces the network\'s guess for that visit');
  is(r.statusCode === 204 && addressOnlyCounted() && !JSON.stringify(written).includes(ADDR), 'still answers nothing, and the internet address still goes nowhere but the counter');
  calls = []; written = [];
  await run({ session: 'abcdef0123456789', place: 'p-ZM-07' }, { 'x-nf-geo': LUSAKA });
  const prov = (written[0] || [])[0] || {};
  is(prov.city === null && prov.region === 'Southern Province' && prov.how === 'told' && prov.lat === -16.7,
     '"somewhere else in Southern Province" is written as the province', JSON.stringify(prov));
  calls = []; written = [];
  await run({ session: 'abcdef0123456789', place: 'Paris, really' }, { 'x-nf-geo': LUSAKA });
  const junk = (written[0] || [])[0] || {};
  is(junk.city === 'Lusaka' && !('how' in junk), 'a place that is not on the shop\'s list is ignored: the network\'s guess stands', JSON.stringify(junk));
  calls = []; written = [];
  await run({ session: 'abcdef0123456789', place: '910111' }, {});
  is(((written[0] || [])[0] || {}).city === 'Livingstone', 'a named town is written even when Netlify cannot say where');
  calls = []; written = []; recorded = false;
  await run({ session: 'abcdef0123456789', place: '910111' }, { 'x-nf-geo': LUSAKA });
  is(written.length === 0, 'but never for a visit the website did not record');
  recorded = true;
  calls = []; written = []; noHowColumn = true;
  await run({ session: 'abcdef0123456789', place: '910111' }, { 'x-nf-geo': LUSAKA });
  const old = (written[0] || [])[0] || {};
  is(old.city === 'Livingstone' && !('how' in old), 'before supabase-browsing-towns.sql: the town is still written, without the mark', JSON.stringify(old));
  noHowColumn = false;

  console.log('\nThe limit on this door (build 94)');
  calls = []; written = []; counted = []; counter = 'counts';
  await run({ session: 'abcdef0123456789' }, { 'x-nf-geo': LUSAKA });
  is(counted.length === 1 && counted[0].p_bucket === 'visit_where' && counted[0].p_key === ADDR
     && counted[0].p_max === 30 && counted[0].p_window === '10 minutes',
     'each visit is counted once, 30 in ten minutes from one connection', JSON.stringify(counted));
  is(/rpc\/throttle$/.test((calls[0] || {}).url || ''), 'and counted before the database is read');
  calls = []; written = []; counted = []; counter = 'refuses';
  r = await run({ session: 'abcdef0123456789' }, { 'x-nf-geo': LUSAKA });
  is(r.statusCode === 204 && written.length === 0 && !calls.some((c) => /site_events|site_places/.test(c.url)),
     'one too many: still 204, and nothing is read or written', JSON.stringify(calls.map((c) => c.url)));
  calls = []; written = []; counted = []; counter = 'down';
  r = await run({ session: 'abcdef0123456789' }, { 'x-nf-geo': LUSAKA });
  is(r.statusCode === 204 && ((written[0] || [])[0] || {}).city === 'Lusaka',
     'a counter that cannot be asked leaves the door open: the place is written');
  calls = []; written = []; counted = []; counter = 'counts';
  await run({ session: 'x' }, { 'x-nf-geo': LUSAKA });
  await run({ session: 'abcdef0123456789' }, {});
  is(counted.length === 0, 'nothing is counted for a request that never reaches the database');
  const headerless = await fn.handler({ httpMethod: 'POST', body: JSON.stringify({ session: 'abcdef0123456789' }), headers: { 'x-nf-geo': LUSAKA } });
  is(headerless.statusCode === 204 && counted.length === 0, 'and a request with no address is not counted (the door stays open)');

  console.log('\nWithout a service key');
  delete process.env.WEB_SUPABASE_SERVICE_KEY; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  calls = [];
  r = await run({ session: 'abcdef0123456789' }, { 'x-nf-geo': LUSAKA });
  is(r.statusCode === 204 && calls.length === 0, 'does nothing, quietly');

  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED'
                       : '\n  where a visit came from: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
