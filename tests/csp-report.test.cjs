/* ===========================================================================
   WHAT THE SECURITY POLICY WOULD HAVE BLOCKED -- netlify/functions/csp-report.js
   Browsers post a report here for anything the policy would block. The
   function writes one short line per report to the function log, keeps keys
   and references out of it, drops what a visitor's own extensions cause, and
   tells a caller nothing.
   =========================================================================== */
const path = require('path');
let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

/* A database that is not the shop's, and at first no key for it: the log is
   all there is, as before supabase-limits.sql (build 94, at the end). */
process.env.WEB_SUPABASE_URL = 'https://db.test';
process.env.WEB_SUPABASE_ANON_KEY = 'anon';
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.WEB_SUPABASE_SERVICE_KEY;
let net = [], counter = 'counts', noteAnswer = 204;
const counts = new Map();
global.fetch = async (url, opts) => {
  const c = { url: String(url), body: opts && opts.body ? JSON.parse(opts.body) : null };
  net.push(c);
  const reply = (status, text) => ({ ok: status < 300, status, text: async () => text });
  if (/\/rest\/v1\/rpc\/throttle$/.test(c.url)) {
    if (counter === 'down') return reply(503, 'unavailable');
    const k = c.body.p_bucket + '|' + c.body.p_key;
    const n = counts.get(k) || 0;
    if (n >= c.body.p_max) return reply(400, '{"code":"P0429","message":"Too many tries just now. Please wait a little and try again."}');
    counts.set(k, n + 1);
    return reply(204, '');
  }
  if (/\/rest\/v1\/rpc\/csp_note$/.test(c.url)) {
    return noteAnswer === 204 ? reply(204, '') : reply(noteAnswer, '{"code":"PGRST202","message":"Could not find the function public.csp_note"}');
  }
  return reply(503, 'nothing else is answered here');
};

const F = require(path.resolve(__dirname, '../netlify/functions/csp-report.js'));

/* What the function writes, caught rather than printed. */
async function send(body, opts) {
  opts = opts || {};
  const lines = [];
  const was = console.log;
  console.log = (...a) => lines.push(a.join(' '));
  let res;
  try {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    res = await F.handler({
      httpMethod: opts.method || 'POST',
      headers: { 'content-type': opts.type || 'application/csp-report' },
      body: opts.base64 ? Buffer.from(raw, 'utf8').toString('base64') : raw,
      isBase64Encoded: !!opts.base64,
    });
  } finally {
    console.log = was;
  }
  return { res, lines };
}

const classic = (o) => ({ 'csp-report': Object.assign({
  'document-uri': 'https://vaultiqueboutique.com/shop?preview=PREVIEW-KEY-123#top',
  'violated-directive': 'script-src-elem',
  'effective-directive': 'script-src-elem',
  'blocked-uri': 'https://evil.example/x.js?token=abc',
  'source-file': 'https://vaultiqueboutique.com/assets/app.js?v=0123456789',
  'line-number': 120,
  'disposition': 'report',
}, o || {}) });

(async () => {
  console.log('\nA report from report-uri, the form every browser sends');
  let r = await send(classic());
  is(r.res.statusCode === 204 && r.res.body === '', 'answered 204, with nothing in the answer');
  is(r.lines.length === 1, 'one line in the log', r.lines.join(' | '));
  const line = r.lines[0] || '';
  is(/^csp script-src-elem blocked https:\/\/evil\.example\/x\.js on vaultiqueboutique\.com\/shop \(from vaultiqueboutique\.com\/assets\/app\.js:120\)$/.test(line),
     'saying what, where from, and on which page', line);
  is(!/PREVIEW-KEY|token=|\?v=|#top/.test(line), 'and no ?query or #fragment: a preview key or a token never reaches the log');

  console.log('\nThe newer Reporting API form');
  r = await send([
    { type: 'csp-violation', url: 'https://vaultiqueboutique.com/admin.html',
      body: { documentURL: 'https://vaultiqueboutique.com/admin.html', effectiveDirective: 'connect-src',
              blockedURL: 'wss://other.supabase.co/realtime/v1/websocket?apikey=SECRET-KEY', disposition: 'report' } },
    { type: 'csp-violation', url: 'https://vaultiqueboutique.com/',
      body: { documentURL: 'https://vaultiqueboutique.com/', effectiveDirective: 'script-src-elem',
              blockedURL: 'inline', sample: 'console.log("hi")', sourceFile: 'https://vaultiqueboutique.com/', lineNumber: 7 } },
    { type: 'deprecation', body: { id: 'x' } },
  ], { type: 'application/reports+json' });
  is(r.lines.length === 2, 'two violations, two lines; the deprecation notice beside them is not one', r.lines.join(' | '));
  is(/^csp connect-src blocked wss:\/\/other\.supabase\.co\/realtime\/v1\/websocket on vaultiqueboutique\.com\/admin\.html$/.test(r.lines[0] || ''),
     'a blocked connection, with its key taken off', r.lines[0]);
  is(/blocked inline on vaultiqueboutique\.com\/ \(from vaultiqueboutique\.com\/:7\) sample "console\.log\("hi"\)"$/.test(r.lines[1] || ''),
     'an inline script, with the browser\'s short sample of it', r.lines[1]);

  console.log('\nThe way Netlify may hand the body over');
  r = await send(classic(), { base64: true });
  is(r.lines.length === 1 && /blocked https:\/\/evil\.example\/x\.js/.test(r.lines[0]), 'base64: read the same');

  console.log('\nReports that are about the visitor\'s browser, not the site');
  for (const [what, o] of [
    ['a Chrome extension', { 'blocked-uri': 'chrome-extension://abcdef/inject.js' }],
    ['a Firefox extension', { 'source-file': 'moz-extension://1234/content.js', 'blocked-uri': 'inline' }],
    ['a Safari extension', { 'blocked-uri': 'safari-web-extension://abc/x.js' }],
    ['Safari\'s hidden extension address', { 'source-file': 'webkit-masked-url://hidden/', 'blocked-uri': 'eval' }],
  ]) {
    r = await send(classic(o));
    is(r.res.statusCode === 204 && r.lines.length === 0, what + ': dropped');
  }

  console.log('\nWhatever else is sent');
  r = await send('{"csp-report": {"blocked-uri": "x"');
  is(r.res.statusCode === 204 && r.lines.length === 0, 'not JSON: 204, nothing written');
  r = await send(classic({ 'script-sample': 'x'.repeat(9000) }));
  is(r.res.statusCode === 204 && r.lines.length === 0, 'more than 8 KB: not read at all');
  r = await send([].concat(...Array.from({ length: 50 }, () => [{ type: 'csp-violation', body: { effectiveDirective: 'img-src', blockedURL: 'https://a.example/p.png', documentURL: 'https://s/' } }])));
  is(r.lines.length === 20, 'fifty reports in one post: twenty lines at most', r.lines.length + ' lines');
  r = await send(classic({ 'blocked-uri': 'https://evil.example/a.js\ncsp fake line', 'effective-directive': 'script-src\r\nX' }));
  is(r.lines.length === 1 && !/[\r\n]/.test(r.lines[0]), 'line breaks inside a report cannot add a line of their own', JSON.stringify(r.lines));
  r = await send(classic({ 'blocked-uri': 'data:image/png;base64,' + 'A'.repeat(500) }));
  is(r.lines.length === 1 && / blocked data: on /.test(r.lines[0]), 'a data: address is written as data:, not copied out', r.lines[0]);
  r = await send(classic({ 'script-sample': 'y'.repeat(300) }));
  is(r.lines.length === 1 && /sample "y{40}"$/.test(r.lines[0]), 'a sample is cut to forty characters');
  r = await send(null);
  is(r.res.statusCode === 204 && r.lines.length === 0, 'an empty post: 204, nothing written');

  r = await send(classic(), { method: 'GET' });
  is(r.res.statusCode === 405 && r.res.headers.Allow === 'POST' && r.lines.length === 0, 'anything but POST: 405');
  is(net.length === 0, 'without the server\'s key, nothing is sent anywhere: the log is all there is', JSON.stringify(net.map((c) => c.url)));

  console.log('\nKept seven days and counted (build 94)');
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
  const notes = () => net.filter((c) => /rpc\/csp_note$/.test(c.url));
  const counted = () => net.filter((c) => /rpc\/throttle$/.test(c.url)).map((c) => c.body);
  const send94 = async (body) => {
    const lines = [];
    const was = console.log;
    console.log = (...a) => lines.push(a.join(' '));
    let res;
    try {
      res = await F.handler({ httpMethod: 'POST', headers: { 'content-type': 'application/csp-report', 'x-nf-client-connection-ip': '41.60.1.2' },
                              body: JSON.stringify(body) });
    } finally { console.log = was; }
    return { res, lines };
  };
  net = []; counts.clear();
  r = await send94(classic());
  const kept = ((notes()[0] || {}).body || {}).p_reports || [];
  is(r.res.statusCode === 204 && notes().length === 1 && kept.length === 1, 'one report: logged and sent to the database once, through csp_note', JSON.stringify(notes()));
  const k0 = kept[0] || {};
  is(k0.directive === 'script-src-elem' && k0.blocked === 'https://evil.example/x.js' && k0.page === 'vaultiqueboutique.com/shop'
     && k0.source === 'vaultiqueboutique.com/assets/app.js:120' && k0.enforced === false,
     'what, where from, on which page, and that it was only reported, not blocked', JSON.stringify(k0));
  is(!/PREVIEW-KEY|token=|\?v=|#top|41\.60\.1\.2/.test(JSON.stringify(notes())), 'and what is kept has no ?query, no #fragment and no internet address');
  is(Object.keys(k0).sort().join(',') === 'blocked,directive,enforced,page,sample,source', 'those six things and nothing else', Object.keys(k0).join(','));
  const c94 = counted();
  is(c94.length === 2 && c94[0].p_bucket === 'csp_report' && c94[0].p_key === '41.60.1.2' && c94[0].p_max === 30 && c94[0].p_window === '10 minutes'
     && c94[1].p_key === 'shop' && c94[1].p_max === 1000 && c94[1].p_window === '1 hour',
     'counted, 30 in ten minutes from one connection and 1,000 an hour for the shop', JSON.stringify(c94));

  net = [];
  r = await send94(classic({ disposition: 'enforce' }));
  is(/ \[blocked\]$/.test(r.lines[0] || '') && (((notes()[0] || {}).body || {}).p_reports || [{}])[0].enforced === true,
     'once the policy is enforced (CSP_ENFORCE), a report says the browser blocked it, in the log and the database', r.lines[0]);

  net = [];
  r = await send94(classic({ 'blocked-uri': 'chrome-extension://abcdef/inject.js' }));
  is(r.lines.length === 0 && notes().length === 0 && counted().length === 0, 'a visitor\'s own extension: not logged, not kept, not counted');

  net = []; counts.clear(); counts.set('csp_report|41.60.1.2', 30);
  r = await send94(classic());
  is(r.res.statusCode === 204 && r.lines.length === 0 && notes().length === 0,
     'the 31st in ten minutes from one connection: still 204, and neither logged nor kept', r.lines.join(' | '));
  net = []; counts.clear(); counts.set('csp_report|shop', 1000);
  r = await send94(classic());
  is(r.res.statusCode === 204 && r.lines.length === 0 && notes().length === 0, 'and past 1,000 in the hour from the whole shop, the same');

  net = []; counts.clear(); counter = 'down';
  r = await send94(classic());
  is(r.lines.length === 1 && notes().length === 1, 'when the counter cannot be asked, the report is still logged and kept');
  counter = 'counts';

  net = []; counts.clear(); noteAnswer = 404;
  r = await send94(classic());
  is(r.res.statusCode === 204 && r.lines.length === 1, 'before supabase-limits.sql (no csp_note): still 204, and the line is in the log', r.lines.join(' | '));
  noteAnswer = 204;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  policy reports: all ' + checks + ' checks passed');
  process.exit(failures ? 1 : 0);
})();
