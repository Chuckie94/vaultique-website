/* =====================================================================
   Vaultique Boutique Point — the part that is awake when nobody is
   ---------------------------------------------------------------------
   A service worker is the only thing a browser will run when its tab is
   shut and the phone is in a pocket. That is the whole reason this file
   exists. It receives the push the shop's server sent, shows it, and
   opens the chats screen when it is tapped.

   UNTIL BUILD 99 IT CACHED NOTHING, AND WHY. A service worker can also
   serve files from its own store, and most of them do. This one
   deliberately had no fetch handler at all. The admin panel is updated by
   uploading a new folder; a caching worker would go on serving
   yesterday's JavaScript to a shop that had just been told the fix was
   live, and the usual cure — clearing site data on a phone — is not
   something to ask of anyone. A notification worker that caches nothing
   cannot be wrong about anything.

   BUILD 99 · THE CUSTOMER APP KEEPS WHAT IT HAS SHOWN, AND THE REASONS
   ABOVE STILL HOLD. Settings > Shop app (off as delivered) lets the shop
   install as an app that opens pages already seen when the phone is
   offline. That needs a store, and the store is built so that the fear
   above cannot come true:

   - THE ADMIN IS NEVER TOUCHED. admin.html and everything it loads go
     past this file as if it were not here: never stored, never served
     from a store. Its own scripts are under /assets/admin/, and anything
     else the admin asks for is recognised by the page that asked.
   - PAGES COME FROM THE NETWORK. The copy kept is used only when there
     is no network, so an upload is seen at once.
   - SCRIPTS AND STYLES ARE KEPT BY THEIR FINGERPRINT. tools/build-site.cjs
     puts one in every address it publishes (/assets/app.js?v=3f9c2a1b7e);
     a changed file is a new address, so a kept copy can never be an old
     version of a new file. Any other script or style comes from the
     network, with the copy used only offline.
   - THE PAGES AND FILES STORES CARRY THE BUILD'S VERSION (BUILD, below),
     which the deploy writes in from everything the shop's side publishes.
     A new upload is a new worker, which empties the old stores when it
     takes over. Before that, it fetches the shop's home page afresh and
     carries over only what cannot have changed: a file whose fingerprint
     is the same, and the list of pages already seen (each shown with the
     new home page's copy, since every shop address is served that same
     page). Product pictures are kept in a store of their own across
     uploads; they are always fetched afresh when there is a network.
   - ONLY WHAT IS LISTED IS EVER KEPT: the shop's pages (not the account,
     the Orders tab, an order's private link, a gift list or a payment's
     return), the
     offline page, scripts and styles, config.js (the public address and
     key every page already carries), the public product list without a
     preview key, and product pictures (the shop's own and the public ones
     in its own picture store, at most MAX_PICTURES, the oldest dropped
     first). Each only if it is what was asked for: a picture that is not
     a picture (Netlify answers a missing one with the shop's page) is
     never kept. Never: the admin, any other /api/ or /.netlify/ address,
     any Supabase answer (sign-in, accounts, orders, laybys, tracking),
     payments, chat photos, or anything sent with a sign-in header.
   - A PAYMENT'S RETURN IS NOT TOUCHED AT ALL. The page a payment provider
     sends the customer back to goes past this file, online or offline,
     so nothing stands between the provider and the shop's own page.
   - THE WAY BACK. With Settings > Shop app off, the page says so and this
     file empties its stores, keeps nothing and serves nothing from them.
     Putting back build 98's sw.js ends it as well: netlify.toml forbids
     keeping the worker, so every browser fetches it afresh.

   WHERE IT LIVES. At the site root, and it has to be. A worker's reach
   is the folder it was served from, so one at /assets/sw.js could not
   watch over /admin.html.
   ===================================================================== */

/* A new upload takes over at once rather than waiting for every tab in
   the shop to be closed — which, on a till that is never shut down,
   could be weeks. Build 99: if the customer app is on, the new version
   first fetches the shop's home page and the offline page (with what they
   load) into its own stores, so the app still opens offline after an
   upload.

   BUILD 100 · QUIETLY. "I don't want it to show on customers, it should
   update automatically." Build 99's pages said "A new version is ready ·
   Refresh" when a new version took over. Build 100's pages say nothing:
   they load the new version by themselves at the next moment it cannot
   be noticed (assets/shop-app.js). So the new version takes over at once
   only when every shop page open in the browser is one that does that.
   Each is asked (vbp-quiet?), and one that does not answer within three
   seconds (a page from build 99 or earlier, the offline page, a page
   asleep in the background) is left alone: the new version waits,
   as browsers make it wait by default, until that page is closed, or
   until a build 100 page asks again (vbp-take-over, below) and every
   page answers. The admin's windows are not asked: they never showed the
   notice. Waiting changes nothing a customer sees: every page is fetched
   from the site first, so a page opened meanwhile is the new upload's. */
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const s = await known;
    if (s.on) await whileOn(() => fill('').then(carrySeen));
    if (!self.registration.active || await quietEverywhere()) await self.skipWaiting();
  })());
});

/* Whether every shop page open in this browser updates quietly (build
   100 on). The admin's windows are not asked. */
async function quietEverywhere() {
  let list = [];
  try { list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); } catch (e) { return false; }
  const shop = list.filter((c) => { try { return !adminPath(new URL(c.url).pathname); } catch (e) { return true; } });
  const said = await Promise.all(shop.map((c) => new Promise((resolve) => {
    let ch = null;
    try { ch = new MessageChannel(); } catch (e) { resolve(false); return; }
    const t = setTimeout(() => resolve(false), 3000);
    ch.port1.onmessage = (ev) => { clearTimeout(t); resolve(!!(ev.data && ev.data.type === 'vbp-quiet' && ev.data.quiet === true)); };
    try { c.postMessage({ type: 'vbp-quiet?' }, [ch.port2]); } catch (e) { clearTimeout(t); resolve(false); }
  })));
  return said.every(Boolean);
}
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  /* Build 99: every store but this version's own is emptied; with the
     app off, every store at all. */
  const s = await known;
  try {
    const keep = s.on ? [SWITCH, FILES, PAGES, PICTURES] : [];
    const names = await caches.keys();
    await Promise.all(names.filter((n) => ours(n) && keep.indexOf(n) < 0).map((n) => caches.delete(n)));
  } catch (err) { /* a store that cannot be emptied now is emptied by the next version */ }
  await self.clients.claim();
})()));

const ICON = '/images/icon-192.png';
const BADGE = '/images/badge-96.png';

/* ---------------------------------------------------------------------
   BUILD 99 · THE CUSTOMER APP'S STORES
   --------------------------------------------------------------------- */

/* Written by tools/build-site.cjs on every deploy, from every file it
   publishes. The folder's own copy says 'dev'. */
const BUILD = 'dev';

const FILES = 'vbp-files-' + BUILD;        // the offline page, scripts, styles, config.js, the product list
const PAGES = 'vbp-pages-' + BUILD;        // the shop's pages already seen
/* Pictures are always fetched afresh when there is a network, so the
   copies need not be thrown away with each upload: this store is named
   after the way it is kept, not after the build. */
const PICTURES = 'vbp-pictures-1';         // product pictures already seen
const SWITCH = 'vbp-switch';               // whether Settings > Shop app is on, as a page last said
const SWITCH_KEY = '/__vbp-switch';
const OFFLINE = '/offline.html';
const MAX_PAGES = 30;
const MAX_PICTURES = 100;

/* The shop's pages that are kept once seen. The rest (the account, the
   Orders tab (/orders, build 100), an order's private link, a gift list, a
   payment's return) are shown from the network only; offline, they show
   the offline page. */
const KEPT_PAGE = /^\/(?:|shop(?:\/[^/]+)?|product\/[^/]+|policies(?:\/[^/]+)?|compare|wishlist|faq)\/?$/;
/* A script or style with tools/build-site.cjs's fingerprint. */
const FINGERPRINT = /^\?v=[0-9a-f]{10}$/;
/* The picture store's bucket for product photos (assets/admin/shell.js);
   a page may name another, never the chat's. */
const PICTURE_BUCKET = 'product-images';

function ours(name) {
  return name === SWITCH || /^vbp-(files|pages|pictures)-/.test(name);
}
function adminPath(p) {
  return String(p || '').indexOf('/admin') === 0 || String(p || '').indexOf('/assets/admin/') === 0;
}
/* The shop's own picture store, as its page names it (the address in
   config.js): pictures are kept from there only. Before a page has named
   it, any Supabase project's public pictures in the bucket are. */
function storeOrigin(named) {
  try {
    const u = new URL(String(named || ''));
    return u.protocol === 'https:' && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash ? u.origin : '';
  } catch (e) { return ''; }
}
function bucketsFor(named) {
  const b = String(named || '').trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{0,62}$/.test(b) && b !== 'chat-uploads' && b !== PICTURE_BUCKET
    ? [PICTURE_BUCKET, b] : [PICTURE_BUCKET];
}

/* What a page last said about the switch. Unknown (null) for the moment
   after the worker wakes, until the store has been read. */
let state = null;
let known = readSwitch();

async function readSwitch() {
  try {
    if (!(await caches.has(SWITCH))) return (state = { on: false, buckets: bucketsFor(''), pictures: '' });
    const said = await (await caches.open(SWITCH)).match(SWITCH_KEY);
    const j = said ? await said.json() : null;
    return (state = { on: !!(j && j.on === true), buckets: bucketsFor(j && j.bucket), pictures: storeOrigin(j && j.pictures) });
  } catch (e) {
    return (state = { on: false, buckets: bucketsFor(''), pictures: '' });
  }
}

async function switchOn(bucket, page, pictures) {
  const c = await caches.open(SWITCH);
  await c.put(SWITCH_KEY, new Response(JSON.stringify({ on: true, bucket: bucketsFor(bucket)[1] || '', pictures: storeOrigin(pictures) }),
    { headers: { 'Content-Type': 'application/json' } }));
  state = { on: true, buckets: bucketsFor(bucket), pictures: storeOrigin(pictures) };
  known = Promise.resolve(state);
  await whileOn(() => fill(page));
  return state;
}

async function switchOff() {
  state = { on: false, buckets: bucketsFor(''), pictures: '' };
  known = Promise.resolve(state);
  /* A write already under way finishes first, so nothing is put back
     after the stores are emptied (whileOn, below). */
  await Promise.all(Array.from(writing));
  const names = await caches.keys();
  await Promise.all(names.filter(ours).map((n) => caches.delete(n)));
  return state;
}

/* EVERY WRITE TO THE STORES GOES THROUGH HERE. It is started only while
   the app is on, and switching off waits for those under way before it
   empties the stores; one asked for after that is never started. So a
   page, file or picture fetched just before the switch went off cannot
   make a store again once it has been emptied. */
const writing = new Set();
function whileOn(work) {
  if (!state || !state.on) return Promise.resolve();
  let p;
  try { p = Promise.resolve(work()); } catch (e) { p = Promise.resolve(); }
  p = p.catch(() => {});
  writing.add(p);
  p.then(() => writing.delete(p));
  return p;
}

/* A read: what a store holds at this address, without making the store
   if it is not there (opening a store makes it). */
function lookIn(name, key) {
  return caches.match(key, { cacheName: name, ignoreVary: true });
}

/* A response worth keeping: a whole, plain answer from this site or a
   picture store that allows it, and the kind of thing that was asked for.
   Never an opaque one (it cannot be checked), never a part of a file, and
   never one marked not to be kept. */
function keepable(res, kind, url) {
  return !!res && res.status === 200 && (res.type === 'basic' || res.type === 'cors') &&
    !/no-store|private/i.test(res.headers.get('Cache-Control') || '') && fits(kind, url, res);
}

/* A page must be a page, a script a script and a picture a picture. On
   Netlify an address with no file behind it is answered with the shop's
   page (netlify.toml's last rule), and that must never be kept as a
   missing picture or script. */
function fits(kind, url, res) {
  const type = String(res.headers.get('Content-Type') || '').toLowerCase();
  let p = '';
  try { p = new URL(url).pathname; } catch (e) { return false; }
  if (kind === 'page' || p === OFFLINE) return type.indexOf('text/html') === 0;
  if (kind === 'picture' || p.indexOf('/images/') === 0) return type.indexOf('image/') === 0;
  if (kind === 'products') return type.indexOf('json') > -1;
  if (/\.m?js$/.test(p)) return type.indexOf('javascript') > -1;
  if (/\.css$/.test(p)) return type.indexOf('text/css') === 0;
  return type !== '' && type.indexOf('text/html') !== 0;
}

/* The scripts, styles and pictures a page of this site names, as this
   site's addresses. */
function partsOf(html, base) {
  const out = [];
  const re = /<(script|link|img)\b[^>]*?\b(src|href)\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const tag = m[0];
    if (m[1].toLowerCase() === 'link' && !/\brel\s*=\s*["']?(stylesheet|icon)\b/i.test(tag)) continue;
    let u;
    try { u = new URL(m[3], base); } catch (e) { continue; }
    if (u.origin !== self.location.origin || adminPath(u.pathname)) continue;
    if (u.pathname === '/config.js' || u.pathname.indexOf('/assets/') === 0 || u.pathname.indexOf('/images/') === 0) {
      if (out.indexOf(u.href) < 0) out.push(u.href);
    }
  }
  return out;
}

/* The offline page, the home page and the page the visitor is on, with
   the scripts, styles and pictures they name. Only what is missing is
   fetched, so a page that says "on" on every visit costs nothing. */
async function fill(page) {
  const files = await caches.open(FILES);
  const pages = await caches.open(PAGES);
  const want = [[files, OFFLINE], [pages, '/']];
  if (page && page !== '/' && KEPT_PAGE.test(page)) want.push([pages, page]);
  for (const [store, path] of want) {
    if (!state || !state.on) return;
    const key = new URL(path, self.location.origin).href;
    if (await store.match(key, { ignoreVary: true })) continue;
    try {
      const res = await fetch(key, { cache: 'no-cache', credentials: 'same-origin' });
      if (!keepable(res, 'page', key) || res.redirected) continue;
      const html = await res.clone().text();
      await store.put(key, res);
      for (const part of partsOf(html, key)) {
        if (!state || !state.on) return;
        if (await files.match(part, { ignoreVary: true })) continue;
        const before = await fromEarlier(part);
        if (before) { await files.put(part, before); continue; }
        try {
          const r = await fetch(part, { credentials: 'same-origin' });
          if (keepable(r, 'file', part)) await keepPrinted(files, part, r);
        } catch (e) { /* the next visit fetches it */ }
      }
    } catch (e) { /* offline, or the site did not answer: nothing kept */ }
  }
}

/* A fingerprinted file kept by an earlier version is the same file (the
   fingerprint is taken from its contents, and it was checked when kept),
   so it is copied across rather than downloaded again. */
async function fromEarlier(url) {
  let search = '';
  try { search = new URL(url).search; } catch (e) { return null; }
  if (!FINGERPRINT.test(search)) return null;
  for (const name of await caches.keys()) {
    if (name === FILES || !/^vbp-files-/.test(name)) continue;
    const r = await (await caches.open(name)).match(url, { ignoreVary: true });
    if (r) return r;
  }
  return null;
}

/* After an upload: the pages seen with an earlier version are kept again,
   each with the new home page's copy, if that is what they were (every
   shop address is served the same page, index.html). One that was not is
   left to be seen again. */
async function carrySeen() {
  const origin = self.location.origin;
  const pages = await caches.open(PAGES);
  const home = await pages.match(origin + '/', { ignoreVary: true });
  if (!home) return;
  for (const name of await caches.keys()) {
    if (name === PAGES || !/^vbp-pages-/.test(name)) continue;
    const old = await caches.open(name);
    const oldHome = await old.match(origin + '/', { ignoreVary: true });
    if (!oldHome) continue;
    const shell = await oldHome.text();
    for (const req of await old.keys()) {
      let p = '';
      try { p = new URL(req.url).pathname; } catch (e) { continue; }
      if (p === '/' || !KEPT_PAGE.test(p) || await pages.match(req.url, { ignoreVary: true })) continue;
      const was = await old.match(req, { ignoreVary: true });
      if (!was || (await was.text()) !== shell) continue;
      await keepInOrder(PAGES, origin + p, home.clone(), MAX_PAGES);
    }
  }
}

/* A fingerprinted file is kept only if it is the file its address
   names: the first ten characters of the SHA-256 of what came back must
   be the fingerprint (tools/build-site.cjs makes it the same way). A tab
   left open from before an upload that asks for an old address gets
   whatever the site has now, as it would with no worker, and that is not
   kept under the old address. */
async function keepPrinted(store, url, res) {
  const v = new URL(url).searchParams.get('v');
  if (v !== null) {
    if (!FINGERPRINT.test('?v=' + v)) return;
    const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer()));
    const hex = Array.prototype.map.call(sum, (b) => ('0' + b.toString(16)).slice(-2)).join('');
    if (hex.slice(0, 10) !== v) return;
  }
  await store.put(url, res);
}

/* The newest last; past the limit, the oldest go first. The shop's home
   page, which the app opens on, is never one of them. */
async function keepInOrder(name, key, res, max) {
  const store = await caches.open(name);
  await store.delete(key, { ignoreVary: true });
  await store.put(key, res);
  const home = self.location.origin + '/';
  const keys = (await store.keys()).filter((r) => !(name === PAGES && r.url === home));
  for (let i = 0; i < keys.length - max; i++) await store.delete(keys[i]);
}

/* A picture this file may keep: the site's own, or a public one in the
   shop's picture store. */
function pictureAddress(raw) {
  let u;
  try { u = new URL(String(raw || ''), self.location.origin); } catch (e) { return false; }
  if (u.origin === self.location.origin) return u.pathname.indexOf('/images/') === 0;
  const from = state ? state.pictures : '';
  if (from ? u.origin !== from : !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(u.origin)) return false;
  const m = /^\/storage\/v1\/(?:object|render\/image)\/public\/([^/?#]+)\//.exec(u.pathname);
  if (!m) return false;
  let bucket = '';
  try { bucket = decodeURIComponent(m[1]).toLowerCase(); } catch (e) { return false; }
  return (state ? state.buckets : bucketsFor('')).indexOf(bucket) > -1;
}

/* Which of the app's kinds a request is, or null for everything this
   file leaves alone. */
function kindOf(req) {
  if (req.method !== 'GET' || req.cache === 'no-store') return null;
  if (req.headers.has('Authorization') || req.headers.has('apikey') || req.headers.has('Range')) return null;
  let u;
  try { u = new URL(req.url); } catch (e) { return null; }
  if (u.origin !== self.location.origin) {
    return req.destination === 'image' && pictureAddress(u.href) ? 'picture' : null;
  }
  if (adminPath(u.pathname)) return null;
  const nav = req.mode === 'navigate';
  if (nav && /^\/payment-return(?:\/|$)/.test(u.pathname)) return null;   // see A PAYMENT'S RETURN, above
  /* Asked for by the admin page or by one of its own files. */
  let from = null;
  try { from = req.referrer && req.referrer !== 'about:client' ? new URL(req.referrer) : null; } catch (e) { from = null; }
  if (!nav && from && from.origin === self.location.origin && adminPath(from.pathname)) return null;
  /* The site's functions are left alone, opened as a page or not (an
     invoice, an unsubscribe link), apart from the public product list and
     the picture service. */
  if (u.pathname === '/api/products') return nav || u.searchParams.has('preview') ? null : 'products';
  if (u.pathname === '/.netlify/images') return !nav && pictureAddress(u.searchParams.get('url')) ? 'picture' : null;
  if (/^\/(api|\.netlify)\//.test(u.pathname)) return null;
  if (nav) return 'page';
  if (u.pathname.indexOf('/assets/') === 0) return FINGERPRINT.test(u.search) ? 'kept' : 'file';
  if (u.pathname.indexOf('/images/') === 0) return 'picture';
  if (u.pathname === '/config.js') return 'file';
  return null;
}

self.addEventListener('fetch', (event) => {
  const kind = kindOf(event.request);
  if (!kind) return;                    // the browser fetches it as if this file were not here
  if (state && !state.on) return;       // the app is off: the same
  event.respondWith(answer(event, kind));
});

async function answer(event, kind) {
  const req = event.request;
  const s = state || await known;
  /* Only in the moment after the worker woke, before it knew the app was
     off: fetched as it would have been. */
  if (!s.on) return fetch(req);
  if (kind !== 'page' && await askedByAdmin(event)) return fetch(req);
  if (kind === 'page') return page(event);
  if (kind === 'kept') return keptFirst(event);
  if (kind === 'file') return networkFirst(event, FILES, req.url, kind);
  if (kind === 'products') return networkFirst(event, FILES, self.location.origin + '/api/products', kind);
  return picture(event);
}

/* The page that asked, when the referrer did not say: an admin window is
   left alone. */
async function askedByAdmin(event) {
  if (!event.clientId) return false;
  try {
    const c = await self.clients.get(event.clientId);
    return !!c && adminPath(new URL(c.url).pathname);
  } catch (e) { return false; }
}

async function page(event) {
  const req = event.request;
  const u = new URL(req.url);
  const key = u.origin + u.pathname;
  const kept = KEPT_PAGE.test(u.pathname);
  try {
    const res = await fetch(req);
    if (kept && keepable(res, 'page', req.url) && !res.redirected) {
      const copy = res.clone();
      event.waitUntil(whileOn(() => keepInOrder(PAGES, key, copy, MAX_PAGES)));
    }
    return res;
  } catch (err) {
    const copy = kept ? await lookIn(PAGES, key) : null;
    if (copy) return copy;
    const offline = await lookIn(FILES, new URL(OFFLINE, self.location.origin).href);
    return offline || new Response('You are offline.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

async function keptFirst(event) {
  const req = event.request;
  const kept = await lookIn(FILES, req.url);
  if (kept) return kept;
  const res = await fetch(req);
  if (keepable(res, 'kept', req.url)) {
    const copy = res.clone();
    event.waitUntil(whileOn(async () => keepPrinted(await caches.open(FILES), req.url, copy)));
  }
  return res;
}

async function networkFirst(event, name, key, kind) {
  const req = event.request;
  try {
    const res = await fetch(req);
    if (keepable(res, kind, req.url)) {
      const copy = res.clone();
      event.waitUntil(whileOn(async () => (await caches.open(name)).put(key, copy)));
    }
    return res;
  } catch (err) {
    const kept = await lookIn(name, key);
    if (kept) return kept;
    throw err;
  }
}

async function picture(event) {
  const req = event.request;
  const u = new URL(req.url);
  const here = u.origin === self.location.origin;
  try {
    /* Another site's picture is asked for openly (cors), so that what
       comes back can be checked before it is kept. */
    const res = here ? await fetch(req) : await fetch(u.href, { mode: 'cors', credentials: 'omit' });
    if (keepable(res, 'picture', u.href)) {
      const copy = res.clone();
      event.waitUntil(whileOn(() => keepInOrder(PICTURES, u.href, copy, MAX_PICTURES)));
    }
    return res;
  } catch (err) {
    const kept = (await lookIn(PICTURES, u.href)) || (await lookIn(FILES, u.href));
    if (kept) return kept;
    /* Not kept, and either offline or refused an open request: asked for
       exactly as the page asked, and not kept. */
    if (!here) return fetch(req);
    throw err;
  }
}

/* ---------------------------------------------------------------------
   NOTIFICATIONS
   --------------------------------------------------------------------- */

/* BUILD 99 · WHAT A TAP OPENS. Each notification carries a type and a
   destination. The admin's types open the admin page; the customer's
   open the shop's own pages, never the admin. A destination on another
   site, or not on its side's list, is refused: the admin's start page or
   the shop's home page opens instead. A notification sent before build 99
   has no type and is read from its address, as it always was. */
const ADMIN_TYPES = ['chat', 'mention', 'monitor'];  // the monitor's test alert is a 'monitor' too
const SHOP_TYPES = ['chat-reply'];             // the tracking builds add shipment-…
/* Build 100: /orders, the app's Orders tab, joins the list. It is never
   kept (KEPT_PAGE, above): it is a customer's own. */
const SHOP_PAGE = /^\/(?:|shop(?:\/[^/]+)?|product\/[^/]+|policies(?:\/[^/]+)?|compare|wishlist|orders|faq|gift\/[A-Za-z0-9_-]{1,80}|order\/VB-[0-9A-Za-z]{3,10}|account(?:\/[a-z-]+(?:\/[^/]+)?)?)\/?$/;

function typeOf(t) {
  const v = typeof t === 'string' ? t.trim() : '';
  return /^[a-z][a-z-]{0,39}$/.test(v) ? v : '';
}
function sideOf(type) {
  if (ADMIN_TYPES.indexOf(type) > -1) return 'admin';
  if (SHOP_TYPES.indexOf(type) > -1 || /^shipment-[a-z-]{1,30}$/.test(type)) return 'shop';
  return '';
}

function whereTo(data) {
  const raw = String((data && data.url) || '');
  const type = typeOf(data && data.type);
  let u = null;
  try { u = new URL(raw || '/admin.html#/chats', self.location.origin); } catch (e) { u = null; }
  const here = !!u && u.origin === self.location.origin;
  const side = sideOf(type) || (!raw || (here && u.pathname === '/admin.html') ? 'admin' : 'shop');
  const allowed = here && (side === 'admin' ? u.pathname === '/admin.html' : SHOP_PAGE.test(u.pathname));
  return {
    side,
    type,
    url: allowed ? u.pathname + u.search + u.hash : (side === 'admin' ? '/admin.html' : '/'),
    refused: !allowed
  };
}

function adminWindow(c) {
  try { return adminPath(new URL(c.url).pathname); } catch (e) { return false; }
}

self.addEventListener('push', (event) => {
  /* Everything below has to survive a push that arrives malformed. A
     browser that is handed a push its worker throws on will, after a few
     of them, quietly stop delivering pushes to the site at all — so the
     cost of an unguarded parse here is not one lost buzz, it is all of
     them. */
  let d = {};
  try { d = event.data ? event.data.json() : {}; }
  catch (e) {
    try { d = { body: event.data ? event.data.text() : '' }; }
    catch (e2) { d = {}; }
  }
  if (!d || typeof d !== 'object') d = {};

  const type = typeOf(d.type);
  const shop = sideOf(type) === 'shop';
  const title = d.title || 'Vaultique Boutique';
  const options = {
    body: d.body || (shop ? 'Tap to open the shop.' : 'Someone is waiting in chat.'),
    icon: ICON,
    badge: BADGE,
    /* One notification per conversation. A customer sending four
       messages should leave one line on the lock screen saying the
       newest thing, not four saying the same. */
    tag: d.tag || 'chat',
    renotify: true,
    /* It buzzes even if an older one from the same person is still
       showing — a second question is still a customer waiting. */
    vibrate: [200, 100, 200],
    timestamp: Date.now(),
    data: { url: d.url || (shop ? (type === 'chat-reply' ? '/?chat=open' : '/') : '/admin.html#/chats'), type: type }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const go = whereTo(event.notification.data);

  event.waitUntil((async () => {
    const open = await self.clients.matchAll({
      type: 'window', includeUncontrolled: true
    });

    /* The customer's side (build 83, build 99): the shop's own pages,
       never the admin. A chat reply brings a shop tab already open
       forward and opens its chat; otherwise the site opens with the chat
       open. Any other page of the shop is opened in that tab, or in a new
       one. */
    if (go.side === 'shop') {
      const chat = go.type === 'chat-reply' || (!go.type && /[?&]chat=open(&|$)/.test(go.url));
      for (const c of open) {
        if (adminWindow(c)) continue;
        try { await c.focus(); } catch (e) {}
        if (chat) {
          try { c.postMessage({ type: 'chat-open-customer' }); } catch (e) {}
          return;
        }
        try { if (c.navigate && await c.navigate(go.url)) return; } catch (e) { /* not this worker's tab: a new one */ }
        break;
      }
      if (self.clients.openWindow) await self.clients.openWindow(go.url);
      return;
    }

    /* If the admin panel is already open somewhere — very often it is,
       on the shop's own computer — bring that window forward rather than
       opening a second copy of it. Two admin tabs polling the same
       conversation is how a reply gets sent twice. */
    for (const c of open) {
      if (adminWindow(c)) {
        try { await c.focus(); } catch (e) {}
        /* The panel listens for this and moves itself to the right
           conversation without reloading, which would lose a half-typed
           reply. An alert from the shop's monitor (build 95) is not a
           chat: the panel opens the page it names, Infrastructure Health. */
        const kind = go.url.indexOf('#/chats') !== -1 ? 'chat-open' : 'admin-open';
        try { c.postMessage({ type: kind, url: go.url }); } catch (e) {}
        return;
      }
    }

    if (self.clients.openWindow) await self.clients.openWindow(go.url);
  })());
});

/* A browser may replace a subscription on its own — after an update, or
   when it has not been used for a long time. The old one stops working
   the moment it does.

   There is nothing this file can do about that by itself: saving the new
   subscription means writing to the database, and a service worker has
   no login. So it tells any open page, which does have one. If no page
   is open, the next person to open the panel puts it right, because the
   panel checks its subscription every time it loads. */
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({
      type: 'window', includeUncontrolled: true
    });
    for (const c of open) {
      try { c.postMessage({ type: 'chat-resubscribe' }); } catch (e) {}
    }
  })());
});

/* The panel asks for this after uploading a new build, so the new worker
   does not sit waiting behind the old one. Build 99: the shop's pages
   say whether Settings > Shop app is on (assets/shop-app.js); the answer
   goes back on the port they sent, if any. */
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.type === 'skip-waiting') { self.skipWaiting(); return; }
  /* Build 100: a waiting version, asked by a build 100 page to take over,
     does so if every shop page now open updates quietly (see QUIETLY,
     above). Said to the version already running, it changes nothing. */
  if (d.type === 'vbp-take-over') {
    const over = quietEverywhere().then((q) => (q ? self.skipWaiting() : null)).catch(() => null);
    if (e.waitUntil) e.waitUntil(over);
    return;
  }
  if (d.type !== 'vbp-app') return;
  const done = (d.on === true ? switchOn(d.bucket, typeof d.page === 'string' ? d.page : '', d.pictures) : switchOff())
    .then((s) => ({ type: 'vbp-app', on: s.on, build: BUILD }))
    .catch(() => ({ type: 'vbp-app', on: !!(state && state.on), build: BUILD, error: true }))
    .then((reply) => { try { if (e.ports && e.ports[0]) e.ports[0].postMessage(reply); } catch (err) {} });
  if (e.waitUntil) e.waitUntil(done);
});
