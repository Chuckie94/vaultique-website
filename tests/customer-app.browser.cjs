/* ===========================================================================
   THE CUSTOMER APP, IN A REAL BROWSER (build 99)

   THE OWNER: "The app will start at build 99", and of the two apps: "You
   can change it to shop desk so that the customer app becomes Vaultique.
   It's reach should only be for admin login or authorised logins. The
   customer app shouldn't link to vaultiqueboutique.com/admin.html".

   The real index.html, admin.html, sw.js and assets, served as Netlify
   serves them (a file where there is one, the shop's page everywhere
   else), with the shop's Supabase answered here. A real service worker
   and real stores; "offline" is the site refusing every connection.

     1. Settings > Shop app off, as delivered: the website of build 98.
     2. On: the home-screen details, the worker, what Chrome reads.
     3. The invitation to install: only to somebody returning, never in
        checkout or the account, never again once dismissed; the iPhone
        guide; nothing inside Facebook's browser.
     4. Opened as the installed app: full screen around the notch and the
        home bar, with a navy strip under the status bar.
     5. Offline: pages seen open, any other shows the offline page, which
        carries on by itself when the connection is back; nothing private
        is kept.
     6. A new upload: "A new version is ready · Refresh", never a reload by
        itself; the old stores emptied, the pages seen carried over.
     7. The switch turned off: every store emptied, nothing answered.
     8. Build 98's sw.js put back: the stores are no longer used.
     9. The admin is never kept, and the admin opened inside the customer
        app's window is sent back to the shop with a note.
   The worker's rules one by one: tests/customer-app.test.cjs.
   =========================================================================== */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '..');

let checks = 0, failures = 0;
const ok = (m) => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x !== undefined ? '\n      ' + x : '')); };
const is = (c, m, x) => (c ? ok(m) : fail(m, x));
const J = (o) => JSON.stringify(o);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const P = (o) => Object.assign({ name: 'Piece', sku: '', category: 'Bags', price: 500, size: 'One size', color: '', material: '',
  available: true, lowStock: false, wasPrice: 0, brand: 'Vaultique Atelier', description: 'Cut and finished by hand.', details: [],
  variantGroup: '', maxQty: 5 }, o);
const CATALOGUE = [P({ name: 'Kudu Leather Satchel', sku: 'BG-KULE-BR-OS', color: 'Brown', price: 3200 }),
  P({ name: 'Linen Shirt', sku: 'MF-LISH-WH-L', category: "Men's Fashion", color: 'White', size: 'L', price: 650 })];
const SKU = 'BG-KULE-BR-OS';
const SW98 = fs.readFileSync(path.join(__dirname, 'sw-build98.js'), 'utf8');
const SW98_SHA = '0cd04f2532cc4695e89b53ed084f26871f6afc13677adb7efacd4eaad507f4a0';

let APP = { enabled: false, installOffer: true };
let DOWN = false;
let SW_OVER = null;
const ASKED = [];

const server = http.createServer((req, res) => {
  if (DOWN) { req.socket.destroy(); return; }
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  ASKED.push(p + u.search);
  const json = (o, h) => { res.writeHead(200, Object.assign({ 'Content-Type': 'application/json' }, h || {})); res.end(JSON.stringify(o)); };
  if (p === '/api/products') {
    return json({ products: CATALOGUE, count: CATALOGUE.length, version: 'v1', generatedAt: new Date().toISOString() },
                { 'Cache-Control': 'public, max-age=60' });
  }
  if (p === '/rest/v1/site_settings') {
    const key = (u.searchParams.get('key') || '').replace('eq.', '');
    return json(key === 'app' && APP ? [{ data: APP }] : []);
  }
  if (p.indexOf('/rest/v1/') === 0 || p.indexOf('/auth/v1/') === 0) return json([]);
  if (p === '/config.js') {
    res.writeHead(200, { 'Content-Type': TYPES['.js'] });
    return res.end('window.VBP_CONFIG={SUPABASE_URL:"http://127.0.0.1:' + server.address().port + '",SUPABASE_ANON_KEY:"test-anon-key"};');
  }
  if (p === '/sw.js') {
    res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache, no-store, must-revalidate' });
    return res.end(SW_OVER !== null ? SW_OVER : fs.readFileSync(path.join(ROOT, 'sw.js')));
  }
  if (p.indexOf('/.netlify/') === 0 || p.indexOf('/api/') === 0) return json({});
  let file = path.join(ROOT, decodeURIComponent(p));
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

/* What this page's origin keeps, store by store. */
const stores = (page) => page.evaluate(async () => {
  const out = {};
  for (const n of await caches.keys()) {
    out[n] = (await (await caches.open(n)).keys()).map((r) => { const u = new URL(r.url); return u.origin === location.origin ? u.pathname + u.search : r.url; });
  }
  return out;
});
const ready = (page) => page.evaluate(() => (window.VBP_APP && window.VBP_APP.ready) || null);
/* Notes anything of the customer app's that is ever in the page, even for
   a moment before the page has read the switch and taken it out again:
   a home-screen tag, a link to the app's details, the app's layout. */
const EVER_TAGS = () => {
  const seen = window.__everTags = [];
  const look = (n) => {
    if (!n || n.nodeType !== 1) return;
    if (n.hasAttribute('data-vbp-app') || (n.tagName === 'LINK' && /(^|\s)manifest(\s|$)/i.test(n.getAttribute('rel') || ''))) seen.push(n.outerHTML);
    if (n.tagName === 'HTML' && /(^|\s)vbp-app(\s|$)/.test(n.className)) seen.push('class vbp-app');
    if (n.tagName === 'META' && n.getAttribute('name') === 'viewport' && /viewport-fit/.test(n.getAttribute('content') || '')) seen.push('viewport-fit');
  };
  new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'attributes') look(m.target); else m.addedNodes.forEach(look); } })
    .observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'content'] });
};
const sheet = (page) => page.evaluate(() => {
  const s = document.querySelector('.vbp-sheet');
  if (!s) return null;
  const r = s.getBoundingClientRect();
  return { cls: s.className, t: (s.querySelector('.vs-t') || {}).textContent, s: (s.querySelector('.vs-s') || {}).textContent,
    go: (s.querySelector('.vs-go') || {}).textContent, share: !!s.querySelector('svg.vs-share'), bottom: window.innerHeight - r.bottom,
    left: r.left, right: window.innerWidth - r.right, role: s.getAttribute('role') };
});
async function waitSheet(page, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await sheet(page); if (s) return s; await page.waitForTimeout(250); }
  return null;
}
/* Chrome's own install window, as the shop's page receives it. A test
   browser never fires it (it has no install banner); the event is the
   same object a phone hands over. */
const offerable = (page, choice) => page.evaluate((c) => {
  window.__prompted = 0;
  const e = new Event('beforeinstallprompt', { cancelable: true });
  e.prompt = () => { window.__prompted++; return Promise.resolve(); };
  e.userChoice = Promise.resolve({ outcome: c || 'accepted', platform: 'web' });
  window.dispatchEvent(e);
}, choice);

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const errors = [];
  const watch = (page) => page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
  const IPHONE = Object.assign({}, devices['iPhone 13'], { deviceScaleFactor: 1 });

  try {
    /* ================================================================ 1 */
    console.log('\n1. Settings > Shop app off, as delivered');
    APP = { enabled: false, installOffer: true };
    let ctx = await browser.newContext(PHONE);
    await ctx.addInitScript(EVER_TAGS);
    let page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await ready(page);
    let s = await page.evaluate(async () => ({
      manifest: !!document.querySelector('link[rel="manifest"]'), tags: document.querySelectorAll('[data-vbp-app]').length,
      cls: document.documentElement.className, vp: document.querySelector('meta[name="viewport"]').content,
      reg: !!(await navigator.serviceWorker.getRegistration('/')), caches: (await caches.keys()).length,
      remembered: localStorage.getItem('vbp_app'), line: window.VBP_APP.accountLine(), ever: window.__everTags }));
    is(!s.manifest && s.tags === 0, 'no link to the app\'s details and no home-screen tags: nothing offers to install', J(s));
    is(Array.isArray(s.ever) && s.ever.length === 0,
       'not even for a moment before the page reads the switch: nothing of the app is ever put in the page', J(s.ever));
    is(!/vbp-app|vbp-installed/.test(s.cls) && !/viewport-fit/.test(s.vp), 'laid out as the website, exactly as before', s.cls + ' | ' + s.vp);
    is(!s.reg, 'no worker is registered for it');
    is(s.caches === 0 && s.remembered === null, 'nothing is kept and nothing remembered');
    is(s.line === null, 'and Account has no app line');
    await ctx.close();

    ctx = await browser.newContext(PHONE);
    await ctx.addInitScript(() => {
      try { localStorage.setItem('vbp_app', '1'); } catch (e) {}
      document.addEventListener('DOMContentLoaded', () => { window.__tagsAtStart = !!document.querySelector('link[rel="manifest"]'); });
    });
    await ctx.addInitScript(EVER_TAGS);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await ready(page);
    s = await page.evaluate(() => ({ start: window.__tagsAtStart, now: !!document.querySelector('[data-vbp-app]'),
      cls: document.documentElement.className, remembered: localStorage.getItem('vbp_app'), ever: window.__everTags }));
    is(s.start === true, 'a phone that remembers "on" has the tags from the first moment');
    is(Array.isArray(s.ever) && s.ever.some((x) => /customer-manifest/.test(x)) && s.ever.indexOf('class vbp-app') > -1,
       '(the watch used above does see them, when they are there)', J(s.ever));
    is(!s.now && !/vbp-app/.test(s.cls) && s.remembered === null, 'and loses them, and the memory, once the page reads the switch is now off', J(s));
    await ctx.close();

    /* ================================================================ 2 */
    console.log('\n2. Switched on');
    APP = { enabled: true, installOffer: true };
    ctx = await browser.newContext(PHONE);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    let reply = await ready(page);
    s = await page.evaluate(() => ({
      manifest: (document.querySelector('link[rel="manifest"]') || {}).getAttribute ? document.querySelector('link[rel="manifest"]').getAttribute('href') : null,
      capable: (document.querySelector('meta[name="apple-mobile-web-app-capable"]') || {}).content,
      bar: (document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]') || {}).content,
      title: (document.querySelector('meta[name="apple-mobile-web-app-title"]') || {}).content,
      touch: (document.querySelector('link[rel="apple-touch-icon"]') || {}).href,
      launch: Array.from(document.querySelectorAll('link[rel="apple-touch-startup-image"]')).map((l) => [l.getAttribute('href'), l.media]),
      vp: document.querySelector('meta[name="viewport"]').content, cls: document.documentElement.className,
      remembered: localStorage.getItem('vbp_app') }));
    is(s.manifest === '/customer-manifest.webmanifest', 'the page links to the customer app\'s own details', s.manifest);
    is(s.capable === 'yes' && s.bar === 'black-translucent' && s.title === 'Vaultique' && /\/images\/icon-192\.png$/.test(s.touch),
       'an iPhone is told: full screen, a status bar over the page\'s navy, the name Vaultique, the app\'s icon', J([s.capable, s.bar, s.title, s.touch]));
    is(s.launch.length === 12, 'twelve launch pictures, one per iPhone screen', String(s.launch.length));
    let launchOk = true;
    for (const [href, media] of s.launch) {
      const m = /launch-(\d+)x(\d+)\.png$/.exec(href) || [];
      const r = /device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\)/.exec(media) || [];
      const got = await page.evaluate(async (h) => { const x = await fetch(h); return x.status + ' ' + x.headers.get('content-type'); }, href);
      if (!(r[1] * r[3] === Number(m[1]) && r[2] * r[3] === Number(m[2]) && /^200 image\/png/.test(got))) { launchOk = false; fail(href + ' ' + media + ' ' + got); }
    }
    is(launchOk, 'each picture is there, and is the size of the screen its line names');
    is(/viewport-fit=cover/.test(s.vp) && /vbp-app/.test(s.cls), 'the page is laid out to the edges of the screen');
    is(s.remembered === '1', 'and remembers the switch for its next visit');
    is(reply && reply.type === 'vbp-app' && reply.on === true && reply.build === 'dev', 'the worker is registered and answers that the app is on', J(reply));
    const reg = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/'); return r && { scope: r.scope, script: (r.active || {}).scriptURL }; });
    is(reg && reg.scope === base + '/' && reg.script === base + '/sw.js', 'one worker, /sw.js, for the whole site, as before', J(reg));
    let st = await stores(page);
    is(st['vbp-pages-dev'] && st['vbp-pages-dev'].indexOf('/') > -1 && (st['vbp-files-dev'] || []).indexOf('/offline.html') > -1,
       'the home page and the offline page are kept at once, so the app opens offline from its first day', J(Object.keys(st)));
    const cdp = await ctx.newCDPSession(page);
    const man = await cdp.send('Page.getAppManifest');
    const mf = man.manifest || {};
    is(man.url === base + '/customer-manifest.webmanifest' && (man.errors || []).length === 0, 'Chrome reads the customer app\'s details without an error', J([man.url, man.errors]));
    is(mf.id === base + '/' && mf.startUrl === base + '/' && mf.scope === base + '/', 'its own identity: id, start and reach are the shop', J([mf.id, mf.startUrl, mf.scope]));
    const shortName = await page.evaluate(async (u) => (await (await fetch(u)).json()).short_name, man.url);
    is(mf.display === 'kStandalone' && /Vaultique/.test(mf.name || '') && shortName === 'Vaultique', 'full screen, named Vaultique', J([mf.display, mf.name, shortName]));
    const sizes = (mf.icons || []).map((i) => i.sizes).join(' ');
    is(/192x192/.test(sizes) && /512x512/.test(sizes) && !mf.preferRelatedApplications,
       'with the icons Chrome asks for before it offers to install (192 and 512)', sizes);
    is(J((mf.shortcuts || []).map((x) => [x.name, x.url.replace(base, '')])) === J([['Shop', '/shop'], ['Orders', '/account/orders'], ['Wishlist', '/wishlist']]),
       'and the shortcuts Shop, Orders and Wishlist', J(mf.shortcuts));
    const adminPage = await ctx.newPage(); watch(adminPage);
    await adminPage.goto(base + '/admin.html', { waitUntil: 'networkidle' });
    const deskCdp = await ctx.newCDPSession(adminPage);
    const desk = await deskCdp.send('Page.getAppManifest');
    const deskShort = await adminPage.evaluate(async (u) => (await (await fetch(u)).json()).short_name, desk.url);
    is(desk.url === base + '/manifest.webmanifest' && desk.manifest.id === base + '/admin.html' && desk.manifest.scope === base + '/admin.html' &&
       deskShort === 'Shop Desk', 'the admin is the Shop Desk: its own id, reaching the admin page only', J([desk.url, desk.manifest.id, desk.manifest.scope, deskShort]));
    is(desk.manifest.id !== mf.id, 'so the two apps are two, and a phone can have both');
    await adminPage.close();
    await ctx.close();

    /* ================================================================ 3 */
    console.log('\n3. The invitation to install');
    ctx = await browser.newContext(PHONE);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await ready(page);
    await offerable(page);
    is(!(await waitSheet(page, 5500)), 'not on a first visit, even where Chrome could install it');
    let line = await page.evaluate(() => { const l = window.VBP_APP.accountLine(); return l && { app: l.getAttribute('data-app'), text: l.textContent }; });
    is(line && line.app === 'offer' && /Install it on this phone/.test(line.text), 'but Account offers it, on a phone in words for a phone', J(line));
    await page.close();
    page = await ctx.newPage(); watch(page);                        // a second visit: a new tab
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await ready(page);
    await page.evaluate(() => {
      const foot = document.createElement('div'); foot.className = 'pt-foot'; foot.id = 'testFoot';
      const l = window.VBP_APP.accountLine(); if (l) foot.appendChild(l); document.body.appendChild(foot);
    });
    line = await page.evaluate(() => { const l = document.querySelector('#testFoot .pt-app'); return l && { app: l.getAttribute('data-app'), hidden: l.hidden }; });
    is(line && line.app === 'waiting' && line.hidden, 'before the browser has said it can install, Account keeps an empty place for the line', J(line));
    await page.evaluate(() => document.querySelector('.modal#orderModal, .modal').classList.add('open'));
    await offerable(page);
    is(!(await waitSheet(page, 5500)), 'a returning customer with checkout open is not interrupted');
    line = await page.evaluate(() => { const l = document.querySelector('#testFoot .pt-app'); return l && { app: l.getAttribute('data-app'), hidden: l.hidden }; });
    is(line && line.app === 'offer' && !line.hidden, 'the line fills in as soon as the browser says it can install', J(line));
    await page.evaluate(() => document.querySelectorAll('.modal.open').forEach((m) => m.classList.remove('open')));
    s = await waitSheet(page, 6000);
    is(s && /vbp-sheet-install/.test(s.cls) && s.t === 'Install the Vaultique app' && s.go === 'Install', 'once checkout is closed, the invitation', J(s));
    is(s && s.left >= 12 && s.right >= 54, 'bottom left, clear of the buttons in the right-hand corner', J(s && [s.left, s.right]));
    await page.click('.vbp-sheet .vs-go');
    await page.waitForTimeout(300);
    s = await page.evaluate(() => ({ prompted: window.__prompted, said: localStorage.getItem('vbp_app_offer'), sheet: !!document.querySelector('.vbp-sheet') }));
    is(s.prompted === 1 && s.said === 'installed' && !s.sheet, 'Install opens the phone\'s own install window, and the bar goes', J(s));
    line = await page.evaluate(() => { const l = window.VBP_APP.accountLine(); return l && { app: l.getAttribute('data-app'), text: l.textContent }; });
    is(line && line.app === 'installed' && /Installed on this phone/.test(line.text), 'Account then says Installed on this phone', J(line));
    await ctx.close();

    ctx = await browser.newContext(PHONE);
    page = await ctx.newPage(); await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.close();
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/account', { waitUntil: 'networkidle' });
    await offerable(page);
    is(!(await waitSheet(page, 5500)), 'never on the account\'s pages');
    await page.goto(base + '/order/VB-ABC123?t=tok', { waitUntil: 'networkidle' });
    await offerable(page);
    is(!(await waitSheet(page, 5500)), 'nor on an order\'s page');
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await offerable(page, 'dismissed');
    s = await waitSheet(page, 6000);
    is(!!s, 'back on the shop, it is offered');
    await page.click('.vbp-sheet .vs-x');
    s = await page.evaluate(() => ({ said: localStorage.getItem('vbp_app_offer'), sheet: !!document.querySelector('.vbp-sheet') }));
    is(s.said === 'no' && !s.sheet, '× (Not now) closes it and is remembered', J(s));
    await page.close();
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await offerable(page);
    is(!(await waitSheet(page, 5500)), 'and it is never offered on this phone again');
    await ctx.close();

    APP = { enabled: true, installOffer: false };
    ctx = await browser.newContext(PHONE);
    page = await ctx.newPage(); await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.close();
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await offerable(page);
    is(!(await waitSheet(page, 5500)), 'Settings > Shop app with the invitation off: no invitation, the app still on');
    await ctx.close();
    APP = { enabled: true, installOffer: true };

    ctx = await browser.newContext(IPHONE);
    page = await ctx.newPage(); await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.close();
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    s = await waitSheet(page, 6000);
    is(s && s.t === 'Install the Vaultique app' && s.s === 'Tap Share, then Add to Home Screen.' && s.share && s.go === 'Got it',
       'on an iPhone, which has no install button, a short guide with Safari\'s Share symbol', J(s));
    line = await page.evaluate(() => { const l = window.VBP_APP.accountLine(); return l && { app: l.getAttribute('data-app'), text: l.textContent }; });
    is(line && line.app === 'guide' && /tap Share, then Add to Home Screen/.test(line.text), 'and the same words in Account', J(line));
    await page.click('.vbp-sheet .vs-go');
    is((await page.evaluate(() => localStorage.getItem('vbp_app_offer'))) === 'no' && !(await sheet(page)), 'Got it closes it for good');
    await ctx.close();

    ctx = await browser.newContext(Object.assign({}, IPHONE, { userAgent: IPHONE.userAgent + ' [FBAN/FBIOS;FBAV/450.0]' }));
    page = await ctx.newPage(); await page.goto(base + '/', { waitUntil: 'networkidle' }); await page.close();
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    is(!(await waitSheet(page, 5500)), 'inside Facebook\'s or Instagram\'s browser, which cannot add to a home screen, no guide is shown');
    await ctx.close();

    /* ================================================================ 4 */
    console.log('\n4. Opened as the installed app');
    ctx = await browser.newContext(IPHONE);
    await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true }); });
    page = await ctx.newPage(); watch(page);
    let pcdp = await ctx.newCDPSession(page);
    await pcdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await ready(page);
    s = await page.evaluate(() => {
      const cs = (sel, pseudo) => { const e = document.querySelector(sel); return e ? getComputedStyle(e, pseudo || null) : {}; };
      const strip = cs('body', '::before');
      return { cls: document.documentElement.className, padTop: cs('body').paddingTop, header: cs('header.site').top,
        strip: [strip.position, strip.height, strip.backgroundColor, strip.pointerEvents], toTop: cs('.to-top').marginBottom,
        menu: cs('.mobile-menu').borderTopWidth, window: sessionStorage.getItem('vbp_window') };
    });
    is(/vbp-installed/.test(s.cls) && /vbp-app/.test(s.cls), 'the page knows it is the installed app', s.cls);
    is(s.padTop === '47px' && s.header === '47px', 'the page and its header start below the status bar', J([s.padTop, s.header]));
    is(J(s.strip) === J(['fixed', '47px', 'rgb(11, 31, 58)', 'none']), 'with a navy strip behind the clock and battery, that never takes a tap', J(s.strip));
    is(s.toTop === '34px', 'the buttons at the foot of the screen stay above the home bar', s.toTop);
    is(s.menu === '47px', 'and the full-screen menu keeps clear of the status bar', s.menu);
    is(s.window === 'shop', 'the window remembers it began as the shop', s.window);
    line = await page.evaluate(() => { const l = window.VBP_APP.accountLine(); return l && { app: l.getAttribute('data-app'), text: l.textContent }; });
    is(line && line.app === 'installed' && /Installed on this phone/.test(line.text), 'Account: Installed on this phone', J(line));
    await page.evaluate(() => sessionStorage.setItem('vbp_note', 'admin'));
    await page.reload({ waitUntil: 'networkidle' });
    s = await waitSheet(page, 3000);
    is(s && s.bottom === 50, 'a bar shown there sits above the home bar too', J(s && s.bottom));
    await ctx.close();

    ctx = await browser.newContext(IPHONE);                          // the same phone in Safari, switch on
    page = await ctx.newPage(); watch(page);
    pcdp = await ctx.newCDPSession(page);
    await pcdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    s = await page.evaluate(() => ({ padTop: getComputedStyle(document.body).paddingTop, header: getComputedStyle(document.querySelector('header.site')).top,
      toTop: getComputedStyle(document.querySelector('.to-top')).marginBottom }));
    is(s.padTop === '0px' && s.header === '0px' && s.toTop === '34px', 'in Safari the browser keeps the status bar, and only the foot moves', J(s));
    await ctx.close();
    APP = { enabled: false, installOffer: true };
    ctx = await browser.newContext(IPHONE);                          // switch off
    page = await ctx.newPage(); watch(page);
    pcdp = await ctx.newCDPSession(page);
    await pcdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    s = await page.evaluate(() => ({ padTop: getComputedStyle(document.body).paddingTop, toTop: getComputedStyle(document.querySelector('.to-top')).marginBottom }));
    is(s.padTop === '0px' && s.toTop === '0px', 'with the switch off, none of it applies: the layout of build 98', J(s));
    await ctx.close();

    /* ================================================================ 5 */
    console.log('\n5. Offline');
    APP = { enabled: true, installOffer: true };
    ctx = await browser.newContext(PHONE);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await ready(page);
    await page.goto(base + '/product/' + SKU, { waitUntil: 'networkidle' });
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await page.goto(base + '/account', { waitUntil: 'networkidle' });
    await page.goto(base + '/order/VB-ABC123?t=tok', { waitUntil: 'networkidle' });
    await page.goto(base + '/gift/list-1', { waitUntil: 'networkidle' });
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      await fetch('/api/products?preview=secret-key').catch(() => {});
      const img = new Image(); img.src = '/images/no-such-picture.jpg';
      await new Promise((r) => { img.onload = img.onerror = r; });
    });
    await page.waitForTimeout(500);
    DOWN = true;
    await page.goto(base + '/product/' + SKU, { waitUntil: 'load' }).catch(() => {});
    await page.waitForTimeout(1200);
    let title = await page.title();
    is(/Kudu Leather Satchel/.test(title), 'a product page seen before opens, with its product, without a connection', title);
    await page.goto(base + '/shop', { waitUntil: 'load' }).catch(() => {});
    await page.waitForTimeout(800);
    is(!/offline/i.test(await page.title()) && (await page.evaluate(() => !!document.querySelector('header.site'))), 'so does the shop', await page.title());
    for (const u of ['/policies', '/product/MF-LISH-WH-L', '/account', '/order/VB-ABC123?t=tok']) {
      await page.goto(base + u, { waitUntil: 'load' }).catch(() => {});
      s = await page.evaluate(() => ({ title: document.title, tryIt: !!document.getElementById('offTry'), home: !!document.querySelector('a[href="/"]'),
        icon: (() => { const i = document.querySelector('.off img'); return !!(i && i.complete && i.naturalWidth); })() }));
      is(/You are offline/.test(s.title) && s.tryIt && s.home && s.icon, u + ': the offline page, with Try again and its picture', J(s));
    }
    is((await page.evaluate(() => location.pathname + location.search)) === '/order/VB-ABC123?t=tok', 'shown at the address that was asked for');
    st = await stores(page);
    const allKept = [].concat.apply([], Object.values(st));
    const allowed = (k) => /^\/__vbp-switch$/.test(k) || /^\/(?:|shop(?:\/[^/]+)?|product\/[^/]+|policies(?:\/[^/]+)?|compare|wishlist|faq)$/.test(k) ||
      k === '/offline.html' || /^\/assets\/(?!admin\/)(?:vendor\/)?[\w.-]+\.(js|css)$/.test(k) || /^\/images\/[\w./-]+\.(png|jpe?g|webp)$/.test(k) ||
      k === '/config.js' || k === '/api/products';
    const odd = allKept.filter((k) => !allowed(k));
    is(odd.length === 0, 'everything kept is of a kind on the list (' + allKept.length + ' copies)', J(odd));
    for (const [never, said] of [[/^\/account(\/|$)/, 'the account'], [/^\/order\//, 'an order\'s page'], [/[?&]t=/, 'an order\'s private link'],
                                 [/^\/gift\//, 'a gift list'], [/preview|secret-key/, 'a preview of the catalogue'], [/\/rest\/v1|\/auth\/v1/, 'any Supabase answer'],
                                 [/^\/admin|\/assets\/admin\//, 'the admin'], [/no-such-picture/, 'a missing picture (answered with the shop\'s page)']]) {
      is(!allKept.some((k) => never.test(k)), 'never kept: ' + said, J(allKept.filter((k) => never.test(k))));
    }
    const pageKeys = st['vbp-pages-dev'] || [];
    is(pageKeys.indexOf('/product/' + SKU) > -1 && pageKeys.indexOf('/shop') > -1 && pageKeys.indexOf('/') > -1, 'the pages seen are the ones kept', J(pageKeys));
    await page.goto(base + '/policies', { waitUntil: 'load' }).catch(() => {});
    await page.click('#offTry');
    await page.waitForTimeout(800);
    is(/still no connection/i.test(await page.evaluate(() => document.getElementById('offWait').textContent)), 'Try again, still offline, says so');
    DOWN = false;
    const t0 = Date.now();
    await page.waitForFunction(() => !document.getElementById('offTry'), null, { timeout: 25000 }).catch(() => {});
    const back = await page.title();
    is(/Policies/.test(back) && !/offline/i.test(back), 'once the connection is back, the page asked for opens by itself (' + Math.round((Date.now() - t0) / 1000) + ' s)', back);
    DOWN = true;
    await page.goto(base + '/faq', { waitUntil: 'load' }).catch(() => {});
    DOWN = false;
    await page.click('#offTry');
    await page.waitForFunction(() => !document.getElementById('offTry'), null, { timeout: 8000 }).catch(() => {});
    s = await page.evaluate(() => ({ path: location.pathname, offline: !!document.getElementById('offTry'), shop: !!document.querySelector('header.site') }));
    is(s.path === '/faq' && !s.offline && s.shop, 'and Try again opens it at once', J(s));

    /* ================================================================ 6 */
    console.log('\n6. A new upload');
    await page.goto(base + '/shop', { waitUntil: 'networkidle' });
    await page.evaluate(() => { window.__notReloaded = true; });
    SW_OVER = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').replace(/^const BUILD = 'dev';$/m, "const BUILD = 'a1b2c3d4e5';");
    await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/'); await r.update(); });
    s = await waitSheet(page, 15000);
    is(s && /vbp-sheet-refresh/.test(s.cls) && s.t === 'A new version is ready' && s.go === 'Refresh' && s.role === 'status',
       'a phone left open is told: A new version is ready · Refresh', J(s));
    await page.waitForTimeout(1500);
    is(await page.evaluate(() => window.__notReloaded === true), 'and is not reloaded by itself, so nothing half done is lost');
    st = await stores(page);
    is(!st['vbp-files-dev'] && !st['vbp-pages-dev'] && st['vbp-files-a1b2c3d4e5'] && st['vbp-pages-a1b2c3d4e5'],
       'the old version\'s stores are emptied; the new one has its own', J(Object.keys(st)));
    is((st['vbp-pages-a1b2c3d4e5'] || []).indexOf('/product/' + SKU) > -1, 'the pages seen before are carried over', J(st['vbp-pages-a1b2c3d4e5']));
    await page.click('.vbp-sheet .vs-go');
    await page.waitForLoadState('networkidle');
    is(await page.evaluate(() => window.__notReloaded !== true && !document.querySelector('.vbp-sheet')), 'Refresh loads the new version');
    reply = await page.evaluate(async () => {
      const r = await navigator.serviceWorker.getRegistration('/');
      return new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = (e) => res(e.data); r.active.postMessage({ type: 'vbp-app', on: true, page: '/' }, [ch.port2]); });
    });
    is(reply && reply.build === 'a1b2c3d4e5', 'which is the one now running', J(reply));
    DOWN = true;
    await page.goto(base + '/product/' + SKU, { waitUntil: 'load' }).catch(() => {});
    await page.waitForTimeout(1000);
    is(/Kudu Leather Satchel/.test(await page.title()), 'and a page seen before the upload still opens offline after it', await page.title());
    DOWN = false;

    /* ================================================================ 7 */
    console.log('\n7. The switch turned off later');
    APP = { enabled: false, installOffer: true };
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await ready(page);
    await page.waitForTimeout(300);
    st = await stores(page);
    s = await page.evaluate(() => ({ tags: document.querySelectorAll('[data-vbp-app]').length, remembered: localStorage.getItem('vbp_app') }));
    is(Object.keys(st).length === 0, 'every store on the phone is emptied', J(Object.keys(st)));
    is(s.tags === 0 && s.remembered === null, 'the home-screen details come out again', J(s));
    DOWN = true;
    let failed = false;
    await page.goto(base + '/product/' + SKU, { waitUntil: 'load' }).catch(() => { failed = true; });
    is(failed || !/Kudu|offline/i.test(await page.title()), 'and offline nothing is shown from the phone: the browser\'s own error, as in build 98');
    DOWN = false;
    await page.waitForTimeout(600); await page.goto('about:blank').catch(() => {});
    await ctx.close();

    /* ================================================================ 8 */
    console.log('\n8. Build 98\'s sw.js put back');
    is(crypto.createHash('sha256').update(SW98).digest('hex') === SW98_SHA && SW98.indexOf("addEventListener('fetch'") < 0,
       'the copy here is build 98\'s worker, byte for byte, with no fetch handler');
    APP = { enabled: true, installOffer: true };
    SW_OVER = null;
    ctx = await browser.newContext(PHONE);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await ready(page);
    await page.goto(base + '/product/' + SKU, { waitUntil: 'networkidle' });
    is(Object.keys(await stores(page)).length >= 3, 'the app on, with its stores');
    SW_OVER = SW98;
    await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration('/'); await r.update(); });
    await page.waitForFunction(async () => {
      const r = await navigator.serviceWorker.getRegistration('/');
      const t = r && r.active ? await (await fetch(r.active.scriptURL, { cache: 'no-store' })).text() : '';
      return r && r.active && !r.installing && !r.waiting && t.indexOf('vbp-files-') < 0;
    }, null, { timeout: 15000 }).catch(() => {});
    DOWN = true;
    failed = false;
    await page.goto(base + '/product/' + SKU, { waitUntil: 'load' }).catch(() => { failed = true; });
    is(failed || !/Kudu|offline/i.test(await page.title()), 'with build 98\'s worker back, the stores are no longer used: offline is the browser\'s error again');
    DOWN = false;
    await page.waitForTimeout(600); await page.goto('about:blank').catch(() => {});
    APP = { enabled: false, installOffer: true };
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    is(Object.keys(await stores(page)).length === 0, 'and turning the switch off empties them from the page, though that worker cannot be told');
    SW_OVER = null;
    await ctx.close();

    /* ================================================================ 9 */
    console.log('\n9. The admin');
    APP = { enabled: true, installOffer: true };
    ctx = await browser.newContext(PHONE);
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await ready(page);
    await page.evaluate(async () => { for (const n of await caches.keys()) if (n !== 'vbp-switch') await caches.delete(n); });
    await page.goto(base + '/admin.html', { waitUntil: 'networkidle' });
    await page.waitForTimeout(800);
    s = await page.evaluate(async () => ({ ctrl: !!navigator.serviceWorker.controller, path: location.pathname }));
    st = await stores(page);
    is(s.path === '/admin.html' && J(st) === J({ 'vbp-switch': ['/__vbp-switch'] }),
       'the admin opened with the app on: nothing it loads is kept', J(st));
    DOWN = true;
    failed = false;
    await page.goto(base + '/admin.html', { waitUntil: 'load' }).catch(() => { failed = true; });
    is(failed || !/offline/i.test(await page.title()), 'nor is it ever answered from the phone: offline, the admin is the browser\'s error, never the app\'s offline page');
    DOWN = false;
    await page.waitForTimeout(600); await page.goto('about:blank').catch(() => {});
    await ctx.close();

    ctx = await browser.newContext(IPHONE);
    await ctx.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true }); });
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.goto(base + '/admin.html', { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    s = await waitSheet(page, 3000);
    is((await page.evaluate(() => location.pathname)) === '/', 'the admin, opened inside the customer app\'s window, sends it back to the shop');
    is(s && /vbp-sheet-note/.test(s.cls) && s.t === 'The admin opens elsewhere' && /Shop Desk/.test(s.s), 'which says where the admin opens', J(s));
    is((await page.evaluate(() => sessionStorage.getItem('vbp_note'))) === null, 'once');
    await page.close();
    const desk2 = await ctx.newPage(); watch(desk2);                // a window that begins on the admin
    await desk2.goto(base + '/admin.html', { waitUntil: 'networkidle' });
    is((await desk2.evaluate(() => [location.pathname, sessionStorage.getItem('vbp_window')]).then(J)) === J(['/admin.html', 'desk']),
       'a window that began on the admin is the Shop Desk\'s, and stays on the admin');
    await ctx.close();
    ctx = await browser.newContext(PHONE);                           // a browser tab, not an app
    page = await ctx.newPage(); watch(page);
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.goto(base + '/admin.html', { waitUntil: 'networkidle' });
    is((await page.evaluate(() => location.pathname)) === '/admin.html', 'in an ordinary browser tab the admin opens as it always has');
    await ctx.close();

    console.log('\nPage errors');
    const real = errors.filter((e) => !/WebSocket|realtime|Failed to fetch|NetworkError|Load failed/i.test(e));
    is(real.length === 0, 'no page error anywhere above', J(real.slice(0, 5)));
  } catch (e) {
    fail('the run itself', e && e.stack);
  }
  await browser.close();
  server.close();
  console.log('\ncustomer app (browser): ' + (failures === 0 ? 'all ' + checks + ' checks passed' : (checks - failures) + ' passed, ' + failures + ' failed'));
  process.exit(failures === 0 ? 0 : 1);
})();
