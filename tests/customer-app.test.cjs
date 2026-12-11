/* ===========================================================================
   THE CUSTOMER APP'S WORKER, AND WHAT THE APP MAY REACH (build 99)

   THE OWNER: "You can change it to shop desk so that the customer app
   becomes Vaultique. It's reach should only be for admin login or
   authorised logins. The customer app shouldn't link to
   vaultiqueboutique.com/admin.html".

   sw.js is run here as a browser would run it, in a sandbox of its own,
   with a store held in memory and a network answered from a table, so
   every rule it keeps can be tried one at a time:
     - with Settings > Shop app off (as delivered) it keeps nothing and
       answers nothing: every request passes as if it were not there;
     - on, it keeps only the listed kinds (the shop's pages, the offline
       page, fingerprinted scripts and styles, config.js, the public
       product list and product pictures), and never the admin, an
       account, an order's private link, a gift list, a payment's return,
       any other function, a preview of the catalogue, a chat photo, a
       picture that is not a picture, or anything sent with a sign-in;
     - a fingerprinted file is kept only if it is the file its address
       names;
     - offline, a page already seen opens and any other shows the offline
       page;
     - a new upload empties the old stores and carries over only what
       cannot have changed;
     - the switch turned off empties every store;
     - a notification opens only its own side: the admin's types the
       admin page, the customer's the shop's own pages, and an address on
       another site or off the list is refused.
   Then the files themselves: nothing a customer is served links to the
   admin, the offline page is self-contained, and the launch pictures are
   the sizes their names and the page say.

   The same rules in a real browser: tests/customer-app.browser.cjs.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const R = (p) => path.join(ROOT, p);
const ORIGIN = 'https://shop.example';
const SW_TEXT = fs.readFileSync(R('sw.js'), 'utf8');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x !== undefined ? '\n      ' + x : '')); } };
const group = (t) => console.log('\n' + t);
const J = (o) => JSON.stringify(o);

/* ------------------------------------------------------------ the sandbox */
/* A response as a browser's fetch gives it: of type basic (this site) or
   cors (another site that allows it), unless said otherwise. */
function resp(body, ctype, opts) {
  opts = opts || {};
  const headers = Object.assign(ctype ? { 'Content-Type': ctype } : {}, opts.headers || {});
  const make = () => new Response(body, { status: opts.status || 200, headers });
  const wrap = (r) => {
    Object.defineProperty(r, 'type', { value: opts.type || 'basic' });
    Object.defineProperty(r, 'redirected', { value: !!opts.redirected });
    const clone = r.clone.bind(r);
    r.clone = () => wrap(clone());
    return r;
  };
  return wrap(make());
}

/* The browser's store, in memory: named stores of address -> response. */
function makeCaches() {
  const stores = new Map();
  const keyOf = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href;
  function Store() { this.m = new Map(); }
  Store.prototype.match = async function (r) { const x = this.m.get(keyOf(r)); return x ? x.clone() : undefined; };
  Store.prototype.put = async function (r, res) {
    if (api.slow) await new Promise((done) => setTimeout(done, api.slow));   // a slow phone's storage
    const k = keyOf(r); this.m.delete(k); this.m.set(k, res.clone());
    api.log.push('put ' + k.replace(ORIGIN, ''));
  };
  Store.prototype.delete = async function (r) { return this.m.delete(keyOf(r)); };
  Store.prototype.keys = async function () { return Array.from(this.m.keys()).map((url) => ({ url })); };
  const api = {
    stores,
    slow: 0,
    log: [],          // what was written and emptied, in order
    has: async (n) => stores.has(n),
    open: async (n) => { if (!stores.has(n)) stores.set(n, new Store()); return stores.get(n); },
    /* As a browser's: with a store's name, that store only, and nothing
       (not a new store) when it is not there; without, every store. */
    match: async (r, o) => {
      if (o && o.cacheName !== undefined) return stores.has(o.cacheName) ? stores.get(o.cacheName).match(r) : undefined;
      for (const st of stores.values()) { const x = await st.match(r); if (x) return x; }
      return undefined;
    },
    keys: async () => Array.from(stores.keys()),
    delete: async (n) => { api.log.push('empty ' + n); return stores.delete(n); },
    list: () => { const o = {}; for (const [n, s] of stores) o[n] = Array.from(s.m.keys()).map((u) => u.replace(ORIGIN, '')); return o; }
  };
  return api;
}

const HOME_HTML = '<!doctype html><html><head><script src="/assets/app-window.js?v=__AW__"></script>' +
  '<link rel="stylesheet" href="/assets/styles.css?v=__CSS__"><link rel="icon" href="/images/logo-sm.png">' +
  '<link rel="manifest" href="/customer-manifest.webmanifest"></head><body><img src="/images/logo.png">' +
  '<script src="/config.js"></script><script src="/assets/app.js?v=__APP__"></script>' +
  '<script src="assets/admin/shell.js"></script><script src="https://cdn.example/x.js"></script></body></html>';
const OFFLINE_HTML = '<!doctype html><title>You are offline</title><img src="/images/icon-192.png"><script src="/assets/offline.js?v=__OFF__"></script>';
const FILE_BODIES = {
  '/assets/app-window.js': 'var aw = 1;', '/assets/styles.css': 'body{}', '/assets/app.js': 'var app = 2;',
  '/assets/offline.js': 'var off = 3;'
};
const printOf = (body) => crypto.createHash('sha256').update(body).digest('hex').slice(0, 10);
function homeHtml() {
  return HOME_HTML.replace('__AW__', printOf(FILE_BODIES['/assets/app-window.js']))
    .replace('__CSS__', printOf(FILE_BODIES['/assets/styles.css'])).replace('__APP__', printOf(FILE_BODIES['/assets/app.js']));
}
function offlineHtml() { return OFFLINE_HTML.replace('__OFF__', printOf(FILE_BODIES['/assets/offline.js'])); }

/* The site, as Netlify answers it: a file where there is one, and the
   shop's page everywhere else (netlify.toml's last rule). */
function makeNet() {
  const net = { down: false, asked: [], over: {} };
  net.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, ORIGIN);
    net.asked.push({ url: url.href, mode: (init && init.mode) || (input && input.mode) || '' });
    if (net.down) throw new TypeError('Failed to fetch');
    const key = url.pathname + url.search;
    if (net.over[key]) return net.over[key]();
    if (url.origin !== ORIGIN) {
      if (/\.supabase\.co$/.test(url.hostname)) return resp('PNGDATA', 'image/png', { type: (init && init.mode) === 'cors' ? 'cors' : 'opaque' });
      return resp('x', 'text/javascript', { type: 'opaque' });
    }
    const p = url.pathname;
    if (p === '/offline.html') return resp(offlineHtml(), 'text/html; charset=UTF-8');
    if (p === '/config.js') return resp('window.VBP_CONFIG={};', 'application/javascript');
    if (p === '/api/products') return resp('{"products":[]}', 'application/json', { headers: { 'Cache-Control': 'public, max-age=60' } });
    if (p === '/.netlify/images') return resp('WEBP', 'image/webp');
    if (p === '/images/logo.png' || p === '/images/logo-sm.png' || p === '/images/icon-192.png' || p === '/images/BG-1.jpg') return resp('PNG', 'image/png');
    if (FILE_BODIES[p] !== undefined) {
      const v = url.searchParams.get('v');
      /* An old address after an upload: the site answers with what it has now. */
      return resp(FILE_BODIES[p], /\.css$/.test(p) ? 'text/css; charset=UTF-8' : 'application/javascript', { headers: { 'X-Asked': v || '' } });
    }
    if (p.indexOf('/assets/admin/') === 0) return resp('var admin = 1;', 'application/javascript');
    if (p.indexOf('/.netlify/functions/') === 0 || p.indexOf('/api/') === 0) return resp('{}', 'application/json');
    return resp(homeHtml(), 'text/html; charset=UTF-8');      // every other address: the shop's page
  };
  return net;
}

/* One worker: sw.js evaluated in a context of its own, sharing the store
   and the network given. BUILD may be changed, as the deploy does. */
function makeWorker(env, build) {
  const handlers = {};
  const shown = [], opened = [], focused = [], posted = [], navigated = [];
  const ctx = {
    console, URL, Response, Headers, Uint8Array, TextEncoder,
    crypto: globalThis.crypto,
    caches: env.caches,
    fetch: (a, b) => env.net.fetch(a, b),
    location: { origin: ORIGIN, href: ORIGIN + '/sw.js' },
    registration: { showNotification: async (title, options) => { shown.push({ title, options }); } },
    clients: {
      windows: [],
      matchAll: async () => ctx.clients.windows,
      openWindow: async (url) => { opened.push(url); return null; },
      get: async (id) => ctx.clients.windows.find((w) => w.id === id),
      claim: async () => {}
    },
    skipWaiting: () => {},
    addEventListener: (type, fn) => { handlers[type] = fn; }
  };
  ctx.self = ctx;
  vm.createContext(ctx);
  const text = build ? SW_TEXT.replace(/^const BUILD = 'dev';$/m, "const BUILD = '" + build + "';") : SW_TEXT;
  vm.runInContext(text, ctx, { filename: 'sw.js' });
  const w = {
    ctx, handlers, shown, opened, focused, posted, navigated,
    run: (code) => vm.runInContext(code, ctx),
    window(id, url) {
      const c = { id, url: ORIGIN + url,
        focus: async () => { focused.push(id); return c; },
        postMessage: (m) => posted.push([id, m]),
        navigate: async (u) => { navigated.push([id, u]); return c; } };
      ctx.clients.windows.push(c);
      return c;
    },
    async lifecycle() {
      let p = null;
      handlers.install({ waitUntil: (x) => { p = x; } });
      await p;
      handlers.activate({ waitUntil: (x) => { p = x; } });
      await p;
    },
    async say(on, page, bucket, pictures) {
      let reply = null, wait = null;
      handlers.message({ data: { type: 'vbp-app', on, page: page || '/', bucket: bucket || 'product-images',
                                 pictures: pictures === undefined ? 'https://abcd.supabase.co' : pictures },
        ports: [{ postMessage: (m) => { reply = m; } }], waitUntil: (x) => { wait = x; } });
      await wait;
      return reply;
    },
    /* A request as a page makes it. Returns what the worker answered with
       (null: it left the request to the browser) and the keeping it
       carried on with afterwards. */
    async request(url, o) {
      o = o || {};
      const headers = new Headers(o.headers || {});
      const req = { url: new URL(url, ORIGIN).href, method: o.method || 'GET', mode: o.mode || 'no-cors',
        destination: o.destination || '', cache: o.cache || 'default', referrer: o.referrer || '', headers };
      let answered = null;
      const later = [];
      handlers.fetch({ request: req, clientId: o.clientId || '', respondWith: (p) => { answered = p; }, waitUntil: (p) => later.push(p) });
      if (!answered) return { res: null, handled: false };
      let res = null, error = null;
      try { res = await answered; } catch (e) { error = e; }
      await Promise.all(later);
      return { res, error, handled: true };
    }
  };
  return w;
}
const page = (url, extra) => Object.assign({ mode: 'navigate', destination: 'document' }, extra || {});
const sub = (from, extra) => Object.assign({ referrer: ORIGIN + from }, extra || {});

(async () => {
  /* ======================================================= switched off */
  group('Settings > Shop app off, as delivered: the worker keeps nothing and answers nothing');
  let env = { caches: makeCaches(), net: makeNet() };
  let w = makeWorker(env);
  await w.lifecycle();
  is((await env.caches.keys()).length === 0, 'installing and taking over keeps nothing', J(env.caches.list()));
  for (const [u, o] of [['/', page()], ['/product/BG-1', page()], ['/assets/app.js?v=' + printOf(FILE_BODIES['/assets/app.js']), sub('/')],
                        ['/api/products', sub('/')], ['/images/logo.png', sub('/', { destination: 'image' })], ['/config.js', sub('/')]]) {
    const r = await w.request(u, o);
    is(!r.handled, u + ' passes to the browser untouched');
  }
  is((await env.caches.keys()).length === 0, 'and still nothing is kept', J(env.caches.list()));

  /* ======================================================== switched on */
  group('Switched on: the shop\'s home page and the offline page are kept, with what they load');
  let reply = await w.say(true, '/product/BG-1');
  is(reply && reply.type === 'vbp-app' && reply.on === true && reply.build === 'dev', 'the worker answers the page on its port', J(reply));
  let list = env.caches.list();
  is(J(list['vbp-switch']) === J(['/__vbp-switch']), 'the switch is remembered in a store of its own', J(list['vbp-switch']));
  is(J(list['vbp-pages-dev']) === J(['/', '/product/BG-1']), 'the home page and the page the visitor is on', J(list['vbp-pages-dev']));
  const files = list['vbp-files-dev'] || [];
  for (const want of ['/offline.html', '/images/icon-192.png', '/assets/offline.js?v=' + printOf(FILE_BODIES['/assets/offline.js']),
                      '/assets/app-window.js?v=' + printOf(FILE_BODIES['/assets/app-window.js']), '/assets/styles.css?v=' + printOf(FILE_BODIES['/assets/styles.css']),
                      '/images/logo-sm.png', '/images/logo.png', '/config.js', '/assets/app.js?v=' + printOf(FILE_BODIES['/assets/app.js'])]) {
    is(files.indexOf(want) > -1, 'kept: ' + want);
  }
  is(!files.some((f) => /admin/.test(f)), 'the admin\'s script named in a page is not', J(files));
  is(!files.some((f) => /cdn\.example/.test(f)) && !env.net.asked.some((a) => /cdn\.example/.test(a.url)),
     'nor another site\'s script, which is not even fetched');
  is(J(Object.keys(list).sort()) === J(['vbp-files-dev', 'vbp-pages-dev', 'vbp-switch']), 'three stores, each named for what it holds', J(Object.keys(list)));

  group('What is kept while the shop is used, and what never is');
  const kinds = [
    // [address, request, kind expected]
    ['/', page(), 'page'], ['/shop/bags', page(), 'page'], ['/product/BG-1', page(), 'page'], ['/wishlist', page(), 'page'],
    ['/account', page(), 'page'], ['/order/VB-ABC123?t=tok', page(), 'page'], ['/payment-return?ref=1', page(), null],
    ['/admin.html', page(), null], ['/admin.html#/chats', page(), null], ['/admin', page(), null],
    ['/assets/admin/shell.js', sub('/admin.html'), null], ['/assets/admin/shell.js', sub('/'), null],
    ['/assets/formats.js', sub('/admin.html'), null], ['/config.js', sub('/admin.html'), null],
    ['/api/products?since=minute5', sub('/'), 'products'], ['/api/products?preview=k3y', sub('/'), null],
    ['/api/products', page(), null], ['/api/order-status?id=1', sub('/'), null], ['/.netlify/functions/place-order', sub('/'), null],
    ['/.netlify/functions/invoice?t=1', page(), null], ['/api/unsubscribe?t=1', page(), null],
    ['/.netlify/images?url=%2Fimages%2FBG-1.jpg&w=600', sub('/', { destination: 'image' }), 'picture'],
    ['/.netlify/images?url=https%3A%2F%2Fevil.example%2Fa.png&w=600', sub('/', { destination: 'image' }), null],
    ['/assets/app.js?v=0123456789', sub('/'), 'kept'], ['/assets/app.js', sub('/'), 'file'], ['/assets/app.js?v=12', sub('/'), 'file'],
    ['/images/BG-1.jpg', sub('/', { destination: 'image' }), 'picture'], ['/config.js', sub('/'), 'file'],
    ['/customer-manifest.webmanifest', sub('/'), null], ['/sw.js', sub('/'), null], ['/robots.txt', sub('/'), null],
    ['https://abcd.supabase.co/storage/v1/object/public/product-images/a.jpg', sub('/', { destination: 'image' }), 'picture'],
    ['https://abcd.supabase.co/storage/v1/render/image/public/product-images/a.jpg?width=600', sub('/', { destination: 'image' }), 'picture'],
    ['https://abcd.supabase.co/storage/v1/object/public/chat-uploads/c/p.jpg', sub('/', { destination: 'image' }), null],
    ['https://other.supabase.co/storage/v1/object/public/product-images/a.jpg', sub('/', { destination: 'image' }), null],
    ['https://abcd.supabase.co/storage/v1/object/sign/product-images/a.jpg?token=x', sub('/', { destination: 'image' }), null],
    ['https://abcd.supabase.co/rest/v1/orders?select=*', sub('/'), null], ['https://abcd.supabase.co/auth/v1/token', sub('/'), null],
    ['https://evil.example/images/a.png', sub('/', { destination: 'image' }), null],
    ['/assets/app.js?v=0123456789', sub('/', { headers: { Authorization: 'Bearer x' } }), null],
    ['/api/products', sub('/', { headers: { apikey: 'k' } }), null], ['/images/BG-1.jpg', sub('/', { destination: 'image', headers: { Range: 'bytes=0-9' } }), null],
    ['/config.js', sub('/', { cache: 'no-store' }), null], ['/config.js', sub('/', { method: 'POST' }), null]
  ];
  for (const [u, o, want] of kinds) {
    const req = { url: new URL(u, ORIGIN).href, method: o.method || 'GET', mode: o.mode || 'no-cors', destination: o.destination || '',
      cache: o.cache || 'default', referrer: o.referrer || '', headers: new Headers(o.headers || {}) };
    const got = w.ctx.kindOf(req);
    is(got === want, (want ? want + ': ' : 'left alone: ') + u + (o.referrer && /admin/.test(o.referrer) ? ' (asked by the admin)' : '') +
       (o.headers ? ' (with ' + Object.keys(o.headers)[0] + ')' : '') + (o.cache === 'no-store' ? ' (no-store)' : '') + (o.method ? ' (' + o.method + ')' : ''),
       'got ' + got);
  }

  group('Pictures come from the shop\'s own picture store only');
  const pictureReq = (u) => ({ url: u, method: 'GET', mode: 'no-cors', destination: 'image', cache: 'default', referrer: ORIGIN + '/', headers: new Headers() });
  is(w.ctx.kindOf(pictureReq('https://abcd.supabase.co/storage/v1/object/public/product-images/a.jpg')) === 'picture' &&
     w.ctx.kindOf(pictureReq('https://other.supabase.co/storage/v1/object/public/product-images/a.jpg')) === null,
     'the project config.js names, and not another Supabase project, even in a bucket of the same name');
  const older = makeWorker({ caches: makeCaches(), net: makeNet() });
  await older.say(true, '/', 'product-images', '');
  is(older.ctx.kindOf(pictureReq('https://other.supabase.co/storage/v1/object/public/product-images/a.jpg')) === 'picture',
     'a page that names no store (one from before this rule) still has its pictures kept');
  await older.say(true, '/', 'product-images', 'http://abcd.supabase.co');
  is(older.ctx.kindOf(pictureReq('https://abcd.supabase.co/storage/v1/object/public/product-images/a.jpg')) === 'picture' &&
     older.ctx.kindOf(pictureReq('http://abcd.supabase.co/storage/v1/object/public/product-images/a.jpg')) === null,
     'a store named without https is not taken as one, and nothing is ever kept over plain http');
  await older.say(true, '/', 'chat-uploads', 'https://abcd.supabase.co');
  is(older.ctx.kindOf(pictureReq('https://abcd.supabase.co/storage/v1/object/public/chat-uploads/photo.jpg')) === null &&
     older.ctx.kindOf(pictureReq('https://abcd.supabase.co/storage/v1/object/public/product-images/a.jpg')) === 'picture',
     'the chat\'s photos are never kept, even by a page that names the chat\'s bucket as its own');
  is(J(env.caches.list()['vbp-switch']) === J(['/__vbp-switch']) &&
     J(await (await (await env.caches.open('vbp-switch')).match(ORIGIN + '/__vbp-switch')).json()) === J({ on: true, bucket: '', pictures: 'https://abcd.supabase.co' }),
     'the switch\'s record holds that, the bucket and nothing else', '');

  group('Used for real: each request kept or left exactly as above');
  await w.request('/shop/bags', page());
  await w.request('/account', page());
  await w.request('/orders', page());
  await w.request('/order/VB-ABC123?t=tok', page());
  await w.request('/gift/list-1', page());
  await w.request('/payment-return?ref=1', page());
  await w.request('/api/products?since=minute5', sub('/'));
  await w.request('/api/products?preview=k3y', sub('/'));
  await w.request('/images/BG-1.jpg', sub('/', { destination: 'image' }));
  await w.request('/images/missing.jpg', sub('/', { destination: 'image' }));
  await w.request('/assets/missing.js', sub('/'));
  await w.request('https://abcd.supabase.co/storage/v1/object/public/product-images/a.jpg', sub('/', { destination: 'image' }));
  const adminWin = w.window('a1', '/admin.html');
  const r1 = await w.request('/assets/formats.js', { clientId: 'a1' });
  is(r1.handled && r1.res && r1.res.status === 200, 'a file the admin asks for without a referrer is fetched for it, as it would be anyway');
  const r2 = await w.request('https://abcd.supabase.co/storage/v1/object/public/product-images/b.jpg', { destination: 'image', clientId: 'a1' });
  is(r2.handled && r2.res, 'and so is a product picture the admin shows');
  list = env.caches.list();
  const everything = [].concat.apply([], Object.values(list));
  is(list['vbp-pages-dev'].indexOf('/shop/bags') > -1, 'a shop page seen is kept');
  for (const never of ['/account', '/orders', '/order/', 'tok', '/gift/', '/payment-return', 'preview', 'k3y', '/admin', 'chat-uploads', '/rest/v1', '/auth/v1',
                       '/.netlify/functions', 'formats.js', 'b.jpg', 'missing']) {
    is(!everything.some((k) => k.indexOf(never) > -1), 'never kept: ' + never, J(everything.filter((k) => k.indexOf(never) > -1)));
  }
  is(list['vbp-files-dev'].indexOf('/api/products') > -1 && !list['vbp-files-dev'].some((k) => /\/api\/products\?/.test(k)),
     'the product list is kept once, under its plain address, whatever the page added to it');
  is(J(list['vbp-pictures-1']) === J(['/images/BG-1.jpg', 'https://abcd.supabase.co/storage/v1/object/public/product-images/a.jpg']),
     'product pictures in their own store: the shop\'s, and its picture store\'s public ones', J(list['vbp-pictures-1']));
  const pic = await (await env.caches.open('vbp-pictures-1')).match('https://abcd.supabase.co/storage/v1/object/public/product-images/a.jpg');
  is(pic && env.net.asked.some((a) => /product-images\/a\.jpg/.test(a.url) && a.mode === 'cors'),
     'another site\'s picture is asked for openly (cors), so what is kept could be checked');
  adminWin.url = 'gone';
  w.ctx.clients.windows.length = 0;

  group('A fingerprinted file is kept only if it is the file its address names');
  const store = await env.caches.open('vbp-files-dev');
  const good = '/assets/app.js?v=' + printOf(FILE_BODIES['/assets/app.js']);
  await store.delete(ORIGIN + good);
  const rGood = await w.request(good, sub('/'));
  is(rGood.res && (await store.match(ORIGIN + good)), 'the right file under its fingerprint is kept');
  const stale = '/assets/app.js?v=0000000000';
  const rStale = await w.request(stale, sub('/'));
  is(rStale.res && rStale.res.status === 200 && !(await store.match(ORIGIN + stale)),
     'an old address answered with today\'s file is shown but not kept under the old address');
  const third = await w.request(stale, sub('/'));
  is(env.net.asked.filter((a) => a.url === ORIGIN + stale).length === 2 && third.res,
     'so it is asked of the site again next time, never served from a wrong copy');

  group('Offline: a page already seen opens; any other shows the offline page');
  env.net.down = true;
  let r = await w.request('/product/BG-1', page());
  is(r.res && /app\.js/.test(await r.res.text()), 'a product page seen before opens from its copy');
  r = await w.request('/shop/bags', page());
  is(r.res && /app\.js/.test(await r.res.text()), 'so does a shop page seen before');
  for (const u of ['/product/NEVER-SEEN', '/policies', '/account', '/order/VB-ABC123?t=tok', '/gift/list-1']) {
    r = await w.request(u, page());
    const t = r.res ? await r.res.text() : '';
    is(/You are offline/.test(t), u + ': the offline page', t.slice(0, 80));
  }
  r = await w.request(good, sub('/'));
  is(r.res && (await r.res.text()) === FILE_BODIES['/assets/app.js'], 'scripts come from their copies');
  r = await w.request('/api/products?since=minute9', sub('/'));
  is(r.res && /products/.test(await r.res.text()), 'and the product list from its copy, whatever the page added to the address');
  r = await w.request('/images/BG-1.jpg', sub('/', { destination: 'image' }));
  is(r.res && (await r.res.text()) === 'PNG', 'pictures already seen still show');
  r = await w.request('/images/never.jpg', sub('/', { destination: 'image' }));
  is(r.error && !r.res, 'a picture never seen fails as it would without the worker');
  r = await w.request('/api/order-status?id=1', sub('/'));
  is(!r.handled, 'a function is still left to the browser, offline as online');
  env.net.down = false;

  group('A page that is not a page, or a picture that is not a picture, is never kept');
  env.net.over['/shop/odd'] = () => resp('{"x":1}', 'application/json');
  await w.request('/shop/odd', page());
  env.net.over['/images/odd.png'] = () => resp('<html>', 'text/html');
  await w.request('/images/odd.png', sub('/', { destination: 'image' }));
  env.net.over['/assets/odd.css?v=1234567890'] = () => resp('<html>', 'text/html; charset=UTF-8');
  await w.request('/assets/odd.css?v=1234567890', sub('/'));
  env.net.over['/shop/redirected'] = () => resp(homeHtml(), 'text/html', { redirected: true });
  await w.request('/shop/redirected', page());
  env.net.over['/shop/private'] = () => resp(homeHtml(), 'text/html', { headers: { 'Cache-Control': 'private, max-age=0' } });
  await w.request('/shop/private', page());
  env.net.over['/shop/partial'] = () => resp(homeHtml(), 'text/html', { status: 206 });
  await w.request('/shop/partial', page());
  list = env.caches.list();
  const all2 = [].concat.apply([], Object.values(list));
  for (const odd of ['/shop/odd', '/images/odd.png', '/assets/odd.css', '/shop/redirected', '/shop/private', '/shop/partial']) {
    is(all2.indexOf(odd) < 0 && !all2.some((k) => k.indexOf(odd) === 0), 'not kept: ' + odd);
  }
  env.net.over = {};

  group('At most 30 pages and 100 pictures, the oldest dropped first; the home page always kept');
  for (let i = 0; i < 40; i++) await w.request('/product/P-' + i, page());
  const pagesNow = env.caches.list()['vbp-pages-dev'];
  is(pagesNow.length === 31 && pagesNow[0] === '/' && pagesNow.indexOf('/product/P-39') > -1 && pagesNow.indexOf('/product/P-9') < 0,
     'thirty pages and the home page', pagesNow.length + ' ' + pagesNow.slice(0, 3).join(' '));
  env.net.over = {};
  for (let i = 0; i < 105; i++) {
    env.net.over['/images/p' + i + '.jpg'] = () => resp('IMG', 'image/jpeg');
    await w.request('/images/p' + i + '.jpg', sub('/', { destination: 'image' }));
  }
  const picsNow = env.caches.list()['vbp-pictures-1'];
  is(picsNow.length === 100 && picsNow.indexOf('/images/p104.jpg') > -1 && picsNow.indexOf('/images/p4.jpg') < 0,
     'a hundred pictures', String(picsNow.length));
  env.net.over = {};

  /* ============================================================ updates */
  group('A new upload: the old stores are emptied, and only what cannot have changed is carried over');
  await w.request('/shop/bags', page());
  const before = env.caches.list();
  FILE_BODIES['/assets/app.js'] = 'var app = 3; /* changed */';
  const w2 = makeWorker(env, 'b2c3d4e5f6');
  env.net.asked = [];
  await w2.lifecycle();
  list = env.caches.list();
  is(!list['vbp-files-dev'] && !list['vbp-pages-dev'], 'the old version\'s pages and files are gone', J(Object.keys(list)));
  is(list['vbp-files-b2c3d4e5f6'] && list['vbp-pages-b2c3d4e5f6'], 'the new version has its own');
  is(list['vbp-pictures-1'] && list['vbp-pictures-1'].length === before['vbp-pictures-1'].length, 'product pictures stay: they are always fetched afresh online');
  is(list['vbp-pages-b2c3d4e5f6'].indexOf('/shop/bags') > -1 && list['vbp-pages-b2c3d4e5f6'].indexOf('/product/P-39') > -1,
     'pages seen before are kept again, with the new home page\'s copy', J(list['vbp-pages-b2c3d4e5f6'].slice(0, 5)));
  const carried = await (await env.caches.open('vbp-pages-b2c3d4e5f6')).match(ORIGIN + '/shop/bags');
  is(carried && (await carried.text()).indexOf(printOf(FILE_BODIES['/assets/app.js'])) > -1, 'and that copy names the new files');
  const newApp = '/assets/app.js?v=' + printOf(FILE_BODIES['/assets/app.js']);
  is(list['vbp-files-b2c3d4e5f6'].indexOf(newApp) > -1, 'the changed script is fetched under its new fingerprint');
  is(!env.net.asked.some((a) => /app-window\.js|styles\.css|offline\.js/.test(a.url)),
     'the unchanged ones are copied across, not downloaded again', J(env.net.asked.map((a) => a.url.replace(ORIGIN, ''))));
  is(list['vbp-files-b2c3d4e5f6'].indexOf('/assets/app-window.js?v=' + printOf(FILE_BODIES['/assets/app-window.js'])) > -1, 'but they are there');
  is((await w2.say(true, '/')).build === 'b2c3d4e5f6', 'and the new worker says which version it is');

  /* ========================================================= switch off */
  group('The switch turned off: every store is emptied, and nothing is answered again');
  reply = await w2.say(false);
  is(reply && reply.on === false, 'the worker answers that it is off', J(reply));
  is((await env.caches.keys()).length === 0, 'and every one of its stores is gone', J(Object.keys(env.caches.list())));
  r = await w2.request('/product/BG-1', page());
  is(!r.handled, 'pages pass to the browser again');
  env.net.down = true;
  r = await w2.request('/shop/bags', page());
  is(!r.handled, 'offline too: there is nothing left to show, and no offline page is made up');
  env.net.down = false;
  const w3 = makeWorker(env, 'c3d4e5f6a7');
  await w3.lifecycle();
  is((await env.caches.keys()).length === 0, 'a worker that wakes after that, or a new upload, keeps nothing either');

  group('Turned off while something is still being kept: nothing is put back afterwards');
  {
    const tick = (ms) => new Promise((done) => setTimeout(done, ms || 5));
    const ours = async () => (await env.caches.keys()).filter((n) => /^vbp-/.test(n));
    /* A page asked for just before the switch goes off, whose answer
       comes after: it is shown, and not kept. */
    let wr = makeWorker(env, 'd4e5f6a7b8');
    await wr.lifecycle();
    await wr.say(true, '/');
    let release = null;
    env.net.over['/shop/late'] = () => new Promise((done) => { release = () => done(resp(homeHtml(), 'text/html; charset=UTF-8')); });
    let asked = wr.request('/shop/late', page());
    await tick();
    let off = wr.say(false);
    await tick();
    release();
    let late = await asked;
    await off;
    is(late.handled && late.res && late.res.status === 200, 'a page whose answer comes after the switch went off is still shown');
    is((await ours()).length === 0, 'and no store is made again for it', J(env.caches.list()));
    delete env.net.over['/shop/late'];

    /* A picture being written to a slow phone's storage when the switch
       goes off: the write finishes first, then every store is emptied. */
    await wr.say(true, '/');
    env.caches.slow = 40;
    env.caches.log = [];
    asked = wr.request('/images/logo.png', sub('/', { destination: 'image' }));
    await tick(10);
    off = wr.say(false);
    await asked;
    reply = await off;
    env.caches.slow = 0;
    const kept = env.caches.log.indexOf('put /images/logo.png'), emptied = env.caches.log.findIndex((x) => /^empty vbp-/.test(x));
    is(reply && reply.on === false && kept > -1 && emptied > kept && (await ours()).length === 0,
       'a write under way when the switch goes off ends before the stores are emptied, and none is left', J(env.caches.log));

    /* Offline, a page asked for just before the switch goes off: looking
       for a kept copy makes no store. */
    await wr.say(true, '/');
    let fail = null;
    env.net.over['/shop/gone'] = () => new Promise((done, no) => { fail = () => no(new TypeError('Failed to fetch')); });
    asked = wr.request('/shop/gone', page());
    await tick();
    await wr.say(false);
    fail();
    late = await asked;
    is(late.handled && (await ours()).length === 0, 'offline, looking for a copy after the switch went off makes no store', J(env.caches.list()));
    delete env.net.over['/shop/gone'];
    /* Nothing asked for after the switch went off is kept either. */
    late = await wr.request('/assets/app.js?v=' + printOf(FILE_BODIES['/assets/app.js']), sub('/'));
    is(!late.handled && (await ours()).length === 0, 'and nothing asked for after it is touched at all');
  }

  group('Stores that are not the app\'s are left alone');
  await (await env.caches.open('somebody-else')).put(ORIGIN + '/x', resp('x', 'text/plain'));
  await w3.say(true, '/');
  await w3.say(false);
  is(J(await env.caches.keys()) === J(['somebody-else']), 'only vbp- stores are ever emptied', J(await env.caches.keys()));

  /* ===================================================== notifications */
  group('A tap on a notification opens its own side only');
  env = { caches: makeCaches(), net: makeNet() };
  async function tap(data, windows) {
    const x = makeWorker(env);
    for (const [id, url] of windows || []) x.window(id, url);
    let p = null;
    x.handlers.notificationclick({ notification: { data, close: () => {} }, waitUntil: (q) => { p = q; } });
    await p;
    return x;
  }
  let t = await tap({ type: 'chat', url: '/admin.html#/chats/c1' }, [['s', '/'], ['a', '/admin.html']]);
  is(J(t.focused) === J(['a']) && J(t.posted) === J([['a', { type: 'chat-open', url: '/admin.html#/chats/c1' }]]) && !t.opened.length,
     'an admin chat brings the admin window forward and opens the conversation', J([t.focused, t.posted, t.opened]));
  t = await tap({ type: 'chat', url: '/admin.html#/chats/c1' }, [['s', '/product/BG-1']]);
  is(J(t.opened) === J(['/admin.html#/chats/c1']) && !t.navigated.length && !t.posted.length,
     'with only the shop open, the admin opens in a window of its own: the shop\'s is never turned into the admin', J([t.opened, t.navigated]));
  t = await tap({ type: 'mention', url: '/admin.html#/chats/c2' }, [['a', '/admin.html']]);
  is(J(t.posted) === J([['a', { type: 'chat-open', url: '/admin.html#/chats/c2' }]]), 'a mention: the same', J(t.posted));
  t = await tap({ type: 'monitor', url: '/admin.html#/health' }, [['a', '/admin.html']]);
  is(J(t.posted) === J([['a', { type: 'admin-open', url: '/admin.html#/health' }]]), 'the monitor opens Infrastructure Health', J(t.posted));
  t = await tap({ type: 'monitor', url: '/admin.html#/health', tag: 'monitor-test' }, []);
  is(J(t.opened) === J(['/admin.html#/health']), 'and its test alert, with nothing open, opens it', J(t.opened));
  t = await tap({ type: 'monitor', url: '/shop' }, []);
  is(J(t.opened) === J(['/admin.html']), 'a monitor alert is always the admin\'s: one naming a shop page opens the admin', J(t.opened));
  t = await tap({ type: 'chat-reply', url: '/?chat=open' }, [['a', '/admin.html'], ['s', '/shop']]);
  is(J(t.focused) === J(['s']) && J(t.posted) === J([['s', { type: 'chat-open-customer' }]]) && !t.opened.length,
     'the shop\'s reply brings the shop forward with its chat open, passing over the admin', J([t.focused, t.posted]));
  t = await tap({ type: 'chat-reply', url: '/?chat=open' }, [['a', '/admin.html']]);
  is(J(t.opened) === J(['/?chat=open']) && !t.posted.length && !t.focused.length, 'with only the admin open, the shop opens in a new window', J([t.opened, t.posted]));
  t = await tap({ type: 'chat-reply', url: '/admin.html#/chats' }, []);
  is(J(t.opened) === J(['/']), 'a customer\'s notification naming the admin is refused: the shop\'s home page opens', J(t.opened));
  t = await tap({ type: 'shipment-out', url: '/admin.html' }, [['s', '/shop']]);
  is(J(t.navigated) === J([['s', '/']]), 'whatever its customer type', J(t.navigated));
  t = await tap({ type: 'shipment-out', url: '/account/orders' }, [['s', '/shop']]);
  is(J(t.navigated) === J([['s', '/account/orders']]), 'a customer\'s page on the list opens in the shop\'s window', J(t.navigated));
  t = await tap({ type: 'shipment-out', url: '/order/VB-ABC123?t=tok' }, []);
  is(J(t.opened) === J(['/order/VB-ABC123?t=tok']), 'an order\'s own page is on the list', J(t.opened));
  t = await tap({ type: 'shipment-out', url: '/api/order-status' }, []);
  is(J(t.opened) === J(['/']), 'a function is not', J(t.opened));
  t = await tap({ type: 'chat-reply', url: 'https://evil.example/x' }, []);
  is(J(t.opened) === J(['/']), 'another site, from a customer\'s notification: refused', J(t.opened));
  t = await tap({ type: 'chat', url: 'https://evil.example/admin.html' }, []);
  is(J(t.opened) === J(['/admin.html']), 'another site, from an admin\'s: refused, the admin opens', J(t.opened));
  t = await tap({ type: 'chat', url: '/product/BG-1' }, []);
  is(J(t.opened) === J(['/admin.html']), 'an admin notification naming a shop page opens the admin, not the page', J(t.opened));
  t = await tap({ url: 'javascript:alert(1)' }, []);
  is(J(t.opened) === J(['/']), 'an address that is not an address is refused', J(t.opened));
  t = await tap({ url: '/admin.html#/chats/old1' }, [['a', '/admin.html']]);
  is(J(t.posted) === J([['a', { type: 'chat-open', url: '/admin.html#/chats/old1' }]]), 'a notification from before build 99 (no type) is read from its address: the admin\'s', J(t.posted));
  t = await tap({ url: '/?chat=open' }, [['s', '/']]);
  is(J(t.posted) === J([['s', { type: 'chat-open-customer' }]]), 'and the customer\'s', J(t.posted));
  t = await tap({}, []);
  is(J(t.opened) === J(['/admin.html#/chats']), 'one with no address opens the chats screen, as before', J(t.opened));
  t = await tap({ type: 'nonsense', url: 'https://evil.example/' }, []);
  is(J(t.opened) === J(['/']), 'an unknown type is read from its address, and refused off the site', J(t.opened));

  group('What a notification shows');
  async function push(data) {
    const x = makeWorker(env);
    let p = null;
    x.handlers.push({ data: data === undefined ? null : { json: () => { if (typeof data === 'string') throw new Error('bad'); return data; }, text: () => String(data) }, waitUntil: (q) => { p = q; } });
    await p;
    return x.shown[0];
  }
  let n = await push({ type: 'chat-reply', title: 'Vaultique Boutique Point', url: '/?chat=open', tag: 'reply-r1' });
  is(n.options.data.url === '/?chat=open' && n.options.data.type === 'chat-reply' && n.options.body === 'Tap to open the shop.',
     'a customer\'s carries its type, and a customer\'s words when the body is missing', J(n.options));
  n = await push({ type: 'chat-reply' });
  is(n.options.data.url === '/?chat=open', 'a reply without an address opens the chat');
  n = await push({ type: 'chat', title: 'Precious wrote', body: 'Hello', url: '/admin.html#/chats/c1', tag: 'chat-c1' });
  is(n.title === 'Precious wrote' && n.options.body === 'Hello' && n.options.tag === 'chat-c1' && n.options.data.type === 'chat',
     'an admin\'s is shown as sent', J(n));
  n = await push({});
  is(n.options.data.url === '/admin.html#/chats' && n.options.body === 'Someone is waiting in chat.', 'one with nothing in it is the chats screen, as before', J(n.options));
  n = await push('not json');
  is(n && n.options.body === 'not json', 'a malformed one is still shown, never thrown on (a browser stops delivering to a worker that throws)');
  n = await push(undefined);
  is(n && n.title === 'Vaultique Boutique', 'and so is an empty one');
  is(n.options.icon === '/images/icon-192.png' && n.options.badge === '/images/badge-96.png', 'with the app\'s icon and badge');

  /* ============================================================= files */
  group('Nothing a customer is served links to the admin');
  const strip = (s) => s.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
  const shopFiles = ['index.html', 'offline.html', 'customer-manifest.webmanifest']
    .concat(fs.readdirSync(R('assets')).filter((f) => /\.js$/.test(f)).map((f) => 'assets/' + f));
  /* Three files name the admin without linking to it, each for a reason
     checked here: the worker opens the admin for the admin's own
     notifications and passes its files over; the window check sends the
     admin back out of the customer app; robots.txt tells search engines
     to keep away from it. */
  const ALLOWED = {
    'assets/app-window.js': (code) => (code.match(/\/admin/g) || []).length === 1 && /path\.indexOf\('\/admin'\) === 0/.test(code) &&
                                      !/admin\.html/.test(code),
    'assets/seo.js': (code) => (code.match(/admin\.html/g) || []).length === 1 && /'Disallow: \/admin\.html'/.test(code)
  };
  for (const f of shopFiles) {
    const code = strip(fs.readFileSync(R(f), 'utf8'));
    const named = /admin\.html|["'`]\/admin/.test(code);
    if (ALLOWED[f]) is(ALLOWED[f](code), f + ': names the admin only to ' + (f === 'assets/seo.js' ? 'tell search engines to keep away' : 'send it back out of the customer app'));
    else is(!named, f + ': no link to the admin', (code.match(/.{0,60}admin.{0,40}/) || [''])[0]);
  }
  const swCode = strip(SW_TEXT);
  const swAdmin = swCode.match(/.{0,50}admin\.html.{0,30}/g) || [];
  is(swAdmin.length === 5 && swAdmin.every((l) => /new URL\(raw \|\| '\/admin\.html#\/chats'|u\.pathname === '\/admin\.html'|side === 'admin' \? '\/admin\.html'|'\/admin\.html#\/chats'\), type/.test(l)),
     'sw.js names the admin only to open it for the admin\'s own notifications (checked above)', J(swAdmin));
  const idx = fs.readFileSync(R('index.html'), 'utf8');
  is(!/admin\.html|\/admin/i.test(strip(idx)), 'index.html does not even name its address, outside its comments');

  group('The page carries the app\'s scripts in the right places');
  const head = idx.slice(0, idx.indexOf('</head>'));
  is(/<script src="\/assets\/app-window\.js"><\/script>/.test(head) && head.indexOf('app-window.js') < head.indexOf('<link rel="stylesheet"'),
     'app-window.js in the <head>, before the page is drawn, named from the top of the site');
  is(idx.indexOf('<script src="/assets/shop-app.js"></script>') > -1 && idx.indexOf('/assets/shop-app.js') < idx.indexOf('/assets/account.js') &&
     idx.indexOf('/config.js') < idx.indexOf('/assets/shop-app.js'), 'shop-app.js after config.js and before account.js, which draws its line');
  is(!/rel="manifest"/.test(idx) && !/apple-mobile-web-app-capable/.test(idx), 'and no app tags in the markup: they are added only while the switch is on');
  const admin = fs.readFileSync(R('admin.html'), 'utf8');
  is(/<script src="assets\/app-window\.js"><\/script>/.test(admin.slice(0, admin.indexOf('</head>'))), 'admin.html has the window check in its <head> too');
  is(/<meta name="apple-mobile-web-app-title" content="Shop Desk"/.test(admin), 'and calls itself Shop Desk on an iPhone\'s home screen');

  group('The offline page stands on its own');
  const off = fs.readFileSync(R('offline.html'), 'utf8');
  is(/<meta name="robots" content="noindex"/.test(off), 'search engines are told to leave it out');
  is(!/<script(?![^>]*\bsrc=)[^>]*>/.test(off), 'no script written into it (the security policy allows only files)');
  is(/<script src="\/assets\/offline\.js"><\/script>/.test(off), 'its script is a file, named from the top of the site');
  const refs = (off.match(/\b(?:src|href)="([^"]+)"/g) || []).map((m) => m.replace(/^\w+="|"$/g, ''));
  is(refs.length >= 3 && refs.every((u) => u[0] === '/'), 'every address in it starts at the top of the site, since it is shown at any address', J(refs));
  is(/id="offTry"/.test(off) && />Try again</.test(off) && /href="\/"/.test(off), 'Try again, and the way to the home page');
  is(/viewport-fit=cover/.test(off) && /safe-area-inset-top/.test(off), 'and it is laid out around the notch');
  const offJs = fs.readFileSync(R('assets/offline.js'), 'utf8');
  is(/cache: 'no-store'/.test(offJs) && /addEventListener\('online'/.test(offJs) && /15000/.test(offJs),
     'it asks the network (never a copy) when the phone is back online, and every 15 seconds');
  is(/20000/.test(offJs) && /vbp_off_reload/.test(offJs), 'and never reloads itself more than once in 20 seconds');

  group('The iPhone launch pictures are the sizes their names and the page say');
  const aw = fs.readFileSync(R('assets/app-window.js'), 'utf8');
  const sizes = JSON.parse('[' + (aw.match(/var LAUNCH = \[([\s\S]*?)\];/) || ['', ''])[1].replace(/\s+/g, '') + ']');
  const pics = fs.readdirSync(R('images/launch')).filter((f) => /\.png$/.test(f)).sort();
  is(sizes.length === 12 && pics.length === 12, 'twelve sizes and twelve pictures', sizes.length + ' / ' + pics.length);
  for (const [wd, ht, ratio] of sizes) {
    const f = 'launch-' + wd + 'x' + ht + '.png';
    const there = pics.indexOf(f) > -1;
    let dims = '', corner = '', centre = '';
    if (there) {
      const d = fs.readFileSync(R('images/launch/' + f));
      dims = d.readUInt32BE(16) + 'x' + d.readUInt32BE(20);
      /* The first row of pixels: navy, the colour of the app's tile. */
      const chunks = []; let pos = 8;
      while (pos < d.length) {
        const len = d.readUInt32BE(pos), typ = d.toString('latin1', pos + 4, pos + 8);
        if (typ === 'IDAT') chunks.push(d.slice(pos + 8, pos + 8 + len));
        pos += 12 + len;
      }
      const raw = zlib.inflateSync(Buffer.concat(chunks));
      const ch = d[25] === 6 ? 4 : 3;
      corner = raw[0] === 0 ? Array.from(raw.slice(1, 4)).join(',') : 'filtered';
      const row = Math.floor(ht / 2), stride = wd * ch + 1;
      centre = raw[row * stride] === 0 ? Array.from(raw.slice(row * stride + 1 + Math.floor(wd / 2) * ch, row * stride + 4 + Math.floor(wd / 2) * ch)).join(',') : 'filtered';
    }
    is(there && dims === wd + 'x' + ht && Number.isInteger(wd / ratio) && Number.isInteger(ht / ratio),
       f + ': ' + (wd / ratio) + '×' + (ht / ratio) + ' points at ' + ratio + 'x', dims);
    is(corner === '11,31,58' || corner === 'filtered', '  navy to the edge', corner);
  }
  const total = pics.reduce((s, f) => s + fs.statSync(R('images/launch/' + f)).size, 0);
  is(total < 1024 * 1024, 'all twelve together under 1 MB (' + Math.round(total / 1024) + ' KB), fetched only by an iPhone adding the app');

  group('Settings > Shop app is off as delivered, and recorded by name');
  const setting = fs.readFileSync(R('assets/admin/settings/shop-app.js'), 'utf8');
  is(/key:\s*'app'/.test(setting) && /enabled:\s*false/.test(setting) && /installOffer:\s*true/.test(setting),
     'key app, switched off, with the invitation ready for when it is switched on');
  is(/app:\s*'Settings · Shop app'/.test(fs.readFileSync(R('assets/admin/audit.js'), 'utf8')), 'the record names it Settings · Shop app');
  const shopApp = fs.readFileSync(R('assets/shop-app.js'), 'utf8');
  is(/s\.enabled === true/.test(shopApp), 'the shop treats anything but a saved "on" as off');
  /* Build 100 (the owner: "I don't want it to show on customers, it should
     update automatically"): build 99's check here was that a new version
     is announced (showRefresh) and never loaded by itself. Now it is
     never announced, and still never loaded under the customer: it waits
     for the next page they open, with nothing open over the page and
     nothing being typed. In a real browser: tests/customer-app.browser.cjs, section 6. */
  is(!/showRefresh|kind: 'refresh'/.test(shopApp) &&
     !/location\.reload\(\)[\s\S]{0,40}controllerchange|controllerchange[^}]*location\.reload/.test(shopApp) &&
     /controllerchange[\s\S]{0,400}pending = true;/.test(shopApp) &&
     /function freshLoad\(url\) \{\s*if \(!pending \|\| covered\(\) \|\| typing\(\)\) return false;/.test(shopApp),
     'build 100: a new version is never announced, and never loaded under the customer: it waits for the next page they open');

  group('netlify.toml sends each app\'s details to the function, before the shop\'s catch-all');
  const toml = fs.readFileSync(R('netlify.toml'), 'utf8');
  const lit = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const rule = (from) => {
    const m = new RegExp('\\[\\[redirects\\]\\]\\s*\\n\\s*from = "' + lit(from) + '"\\s*\\n\\s*to = "([^"]*)"\\s*\\n\\s*status = (\\d+)(?:\\s*\\n\\s*force = (true|false))?').exec(toml);
    return m ? { at: m.index, to: m[1], status: m[2], force: m[3] || '' } : null;
  };
  const headersFor = (p) => {
    const m = new RegExp('\\[\\[headers\\]\\]\\s*\\n\\s*for = "' + lit(p) + '"\\s*\\n\\s*\\[headers\\.values\\]((?:\\s*\\n[ \\t]+[A-Za-z-]+ = "[^"\\n]*")+)').exec(toml);
    return m ? m[1] : '';
  };
  const shopRule = rule('/customer-manifest.webmanifest'), deskRule = rule('/manifest.webmanifest'), catchAll = rule('/*');
  is(!!shopRule && shopRule.to === '/.netlify/functions/manifest?app=shop' && shopRule.status === '200' && shopRule.force === 'true',
     'the customer app\'s details are made by the function, for the shop', J(shopRule));
  is(!!deskRule && deskRule.to === '/.netlify/functions/manifest' && deskRule.status === '200' && deskRule.force === 'true',
     'and the Shop Desk\'s by the same function, as before', J(deskRule));
  is(!!(shopRule && deskRule && catchAll) && catchAll.to === '/index.html' && shopRule.at < catchAll.at && deskRule.at < catchAll.at,
     'both come before the rule that answers every other address with the shop\'s page');
  is(/Content-Type = "application\/manifest\+json/.test(headersFor('/customer-manifest.webmanifest')),
     'the customer app\'s details are sent as a manifest', headersFor('/customer-manifest.webmanifest'));
  is(/X-Robots-Tag = "noindex"/.test(headersFor('/offline.html')), 'the offline page is marked noindex in its headers too');

  console.log('\ncustomer app: ' + (failures === 0 ? 'all ' + checks + ' checks passed' : (checks - failures) + ' passed, ' + failures + ' failed'));
  process.exit(failures === 0 ? 0 : 1);
})().catch((e) => { console.error('\nthe checks themselves fell over:\n', e); process.exit(1); });
