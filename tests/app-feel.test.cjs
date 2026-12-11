/* ===========================================================================
   THE CUSTOMER APP'S FEEL, AND A NEW VERSION WITHOUT A WORD (build 100)

   THE OWNER: "I don't want it to show on customers, it should update
   automatically." And: "Nationwide delivery and shop and buy on WhatsApp
   should go. Best alternative, make a section I can edit them so that
   they're changed whenever I want."

   The files themselves, without a browser:
     1. index.html: the tabs (five, each with its word), the filter sheet
        and its button, and an announcement strip with no words of its
        own;
     2. styles.css: the tabs and the sheet only on a phone, or in the
        installed app on a touch screen, with Settings > Shop app on;
        never on a computer's screen and never with the switch off; 44 px
        and more to tap; the short fade, and none with reduce motion;
     3. assets/app.js: which tab each page belongs to, what counts as
        typing (the tabs step aside), which pages keep no place, and
        whose words the strip shows;
     4. sw.js, run as a browser runs it: a new version takes over at once
        only when every shop page open says it updates quietly, and
        waits for a page that does not answer within three seconds;
     5. assets/shop-app.js, run the same way: every shop page answers
        that it updates quietly, switch on or off, and asks a waiting
        version to take over, at once, once the page has settled, and
        each time it is looked at again;
     6. /orders is a customer's own page: not for search, never kept;
     7. the order timeline's steps (assets/progress.js);
     8. Settings > Homepage starts with the strip off and empty;
     9. and a shop that never saved the strip there is shown, in its
        fields, the words its site shows now (the older Site Content
        tab's), with a line saying so; a shop that did is left alone.

   The same in a real browser: tests/app-feel.browser.cjs and
   tests/customer-app.browser.cjs.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x !== undefined ? '\n      ' + x : '')); } };
const group = (t) => console.log('\n' + t);
const J = (o) => JSON.stringify(o);
const flush = () => new Promise((r) => setImmediate(r));
/* A run that stops before the end (a promise never settled leaves Node
   nothing to do, and it would otherwise exit as if all were well) fails. */
let finished = false;
process.on('exit', () => {
  if (!finished) { console.log('  ✗ the checks stopped before the end (' + checks + ' run)'); process.exitCode = 1; }
});
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };

const HTML = read('index.html');
const CSS = read('assets/styles.css');
const APP = read('assets/app.js');
const SW_TEXT = read('sw.js');
const SHOP_APP = read('assets/shop-app.js');
const HOMEPAGE = read('assets/admin/settings/homepage.js');
const ORIGIN = 'https://shop.example';
const CFG = { SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_ANON_KEY: 'anon-key-for-tests' };

/* A function of app.js, as written there, to be run on its own. */
function fnText(src, name) {
  const at = src.indexOf('function ' + name + '(');
  if (at < 0) throw new Error('assets/app.js has no function ' + name);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error(name + ' is not closed');
}
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');
const noHtmlComments = (s) => s.replace(/<!--[\s\S]*?-->/g, '');

/* styles.css as a list of rules: the @media (or other) blocks each sits
   in, its selector and its declarations. */
function cssRules(text) {
  text = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [], stack = [];
  let i = 0, start = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '{') {
      const prelude = text.slice(start, i).trim();
      if (/^@(media|supports|keyframes|-webkit-keyframes|layer|container)\b/.test(prelude)) { stack.push(prelude); start = ++i; continue; }
      const end = text.indexOf('}', i);
      const decl = {};
      text.slice(i + 1, end).split(';').forEach((d) => {
        const k = d.indexOf(':');
        if (k > 0) decl[d.slice(0, k).trim().toLowerCase()] = d.slice(k + 1).trim();
      });
      rules.push({ at: stack.slice(), sel: prelude.replace(/\s+/g, ' '), decl });
      i = end + 1; start = i; continue;
    }
    if (ch === '}') { stack.pop(); start = ++i; continue; }
    if (ch === ';' && !stack.length) start = i + 1;
    i++;
  }
  return rules;
}
const RULES = cssRules(CSS);
const PHONE = '@media (max-width:760px), (display-mode:standalone) and (pointer:coarse)';
const REDUCE = /^@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)$/;
const APP_ON = 'html.vbp-app.vbp-app-on';
const ruleOf = (sel, where) => RULES.find((r) => r.sel === sel && (where === undefined ? r.at.length === 0 : r.at.length === 1 && (where instanceof RegExp ? where.test(r.at[0]) : r.at[0] === where)));
const px = (v) => { const m = /^(\d+(?:\.\d+)?)px$/.exec(String(v || '').trim()); return m ? Number(m[1]) : NaN; };

(async () => {
  /* ================================================================ 1 */
  group('index.html: the tabs, the filter sheet, and a strip with no words of its own');
  const page = noHtmlComments(HTML);
  const nav = /<nav class="vbp-tabs" id="appTabs" aria-label="([^"]+)">([\s\S]*?)<\/nav>/.exec(page);
  is(!!nav && nav[1] === 'Shop sections', 'the tabs are a named navigation (Shop sections)', nav && nav[1]);
  const tabs = nav ? Array.from(nav[2].matchAll(/<a href="([^"]+)" data-tab="([a-z]+)">([\s\S]*?)<\/a>/g)).map((m) => ({ href: m[1], tab: m[2], inner: m[3] })) : [];
  is(J(tabs.map((t) => t.tab + ' ' + t.href)) === J(['home /', 'shop /shop', 'wishlist /wishlist', 'orders /orders', 'account /account']),
     'five tabs, in order: Home, Shop, Wishlist, Orders and Account, each a plain link to its page', J(tabs.map((t) => t.href)));
  is(tabs.length === 5 && tabs.every((t) => /<svg[^>]*aria-hidden="true"[^>]*focusable="false"/.test(t.inner) && /<span>(Home|Shop|Wishlist|Orders|Account)<\/span>/.test(t.inner)),
     'each with its word under the picture, the picture hidden from screen readers');
  is(!/aria-current/.test(nav ? nav[2] : 'x'), 'no tab is marked open in the page itself (the shop marks the one shown)');
  const btn = /<button type="button" class="refine-btn" id="refineBtn"([^>]*)>/.exec(page);
  is(!!btn && /aria-haspopup="dialog"/.test(btn[1]) && /aria-controls="refineSheet"/.test(btn[1]) && /aria-expanded="false"/.test(btn[1]),
     'the filter button says it opens the sheet, and that the sheet is closed', btn && btn[1]);
  is(/<span>Filter and sort<\/span>/.test(page), 'and says what it is for in words');
  const sheet = /<div class="modal refine-modal" id="refineSheet"([^>]*)>/.exec(page);
  is(!!sheet && /role="dialog"/.test(sheet[1]) && /aria-modal="true"/.test(sheet[1]) && /aria-labelledby="refineTitle"/.test(sheet[1]) &&
     /id="refineTitle">Filter and sort</.test(page), 'the sheet is a dialog named by its heading', sheet && sheet[1]);
  is(/id="refineClose" aria-label="Close"/.test(page) && /id="refineDone">Done</.test(page), 'with a Close button named for screen readers, and Done');
  is(/<div class="refine-body" id="refineBody"><\/div>/.test(page), 'and nothing inside it of its own: the shop\'s own filters and sort are moved in');
  is(/<select class="select" id="filterColor"/.test(page) && /<select class="select" id="filterSize"/.test(page) && /id="filterStock"/.test(page),
     'the filters themselves are where they were, in the toolbar');
  const bar = /<div([^>]*)id="announceBar"([^>]*)>([\s\S]*?)<\/div>/.exec(HTML);
  is(!!bar && bar[3] === '' && /class="announce hide"/.test(bar[1] + bar[2]), 'the announcement strip starts empty and hidden', bar && bar[0]);
  /* The strip's words only: the description search engines and link
     previews show (the <meta> tags in the head) is the shop's own text,
     unchanged, and the "Nationwide Delivery" card further down is
     another section. */
  const shownPage = page.slice(page.indexOf('<body'));
  is(!/Shop (&amp;|&) buy on WhatsApp/i.test(shownPage) && !/Nationwide delivery where possible/.test(shownPage),
     'build 99\'s strip ("Nationwide delivery where possible · Shop & buy on WhatsApp") is nowhere in the page shown');
  is(page.indexOf('id="appTabs"') > page.indexOf('id="refineSheet"') && page.indexOf('id="appTabs"') < page.indexOf('</body>'),
     'the tabs come after the page\'s content, so a keyboard reaches them last');

  /* ================================================================ 2 */
  group('styles.css: only on a phone or in the installed app, with the switch on');
  is(RULES.length > 500, 'styles.css read (' + RULES.length + ' rules)');
  is((ruleOf('.vbp-tabs') || { decl: {} }).decl.display === 'none', 'the tabs are hidden everywhere to begin with');
  is((ruleOf('.refine-btn') || { decl: {} }).decl.display === 'none', 'and so is the filter button');
  const tabRules = RULES.filter((r) => /\.vbp-tabs/.test(r.sel) && !(r.sel === '.vbp-tabs' && r.at.length === 0));
  is(tabRules.length >= 10 && tabRules.every((r) => r.sel.split(',').every((s) => s.trim().indexOf(APP_ON + ' ') === 0)),
     'every other rule for the tabs is for ' + APP_ON + ' alone', J(tabRules.filter((r) => !r.sel.split(',').every((s) => s.trim().indexOf(APP_ON) === 0)).map((r) => r.sel)));
  const shown = tabRules.filter((r) => /\.vbp-tabs$/.test(r.sel) && r.decl.display && r.decl.display !== 'none');
  is(shown.length === 1 && shown[0].sel === APP_ON + ' .vbp-tabs' && J(shown[0].at) === J([PHONE]),
     'the tabs are shown in one place only: the app, on a phone or in the installed app on a touch screen',
     J(shown.map((r) => [r.sel, r.at])));
  is(tabRules.every((r) => r.at.length === 1 && (r.at[0] === PHONE || REDUCE.test(r.at[0]))),
     'never on a computer\'s screen: each rule sits inside that one condition (or reduce motion)', J(tabRules.filter((r) => !(r.at.length === 1)).map((r) => r.sel)));
  const tb = ruleOf(APP_ON + ' .vbp-tabs', PHONE) || { decl: {} };
  is(tb.decl.position === 'fixed' && tb.decl.bottom === '0' && tb.decl['z-index'] === '120', 'fixed to the foot of the screen, above the page', J(tb.decl));
  const modal = ruleOf('.modal') || { decl: {} };
  is(Number(tb.decl['z-index']) < Number(modal.decl['z-index']), 'and below the shop\'s windows (the cart, a product, the filter sheet: ' + modal.decl['z-index'] + ')');
  is(/env\(safe-area-inset-bottom/.test(tb.decl.padding || ''), 'clear of the phone\'s home bar');
  const ta = ruleOf(APP_ON + ' .vbp-tabs a', PHONE) || { decl: {} };
  is(px(ta.decl['min-height']) >= 44 && px(ta.decl['min-height']) === 58, 'each tab is 58 px tall (44 px is the least a finger needs)', ta.decl['min-height']);
  is(ta.decl.flex === '1 1 0', 'and as wide as its share of the screen');
  const cur = RULES.filter((r) => r.sel.indexOf(APP_ON + ' .vbp-tabs a[aria-current="page"]') === 0);
  is(cur.some((r) => r.decl['font-weight'] === '600') && cur.some((r) => /::after$/.test(r.sel) && r.decl.content === '""') &&
     cur.some((r) => / svg$/.test(r.sel) && r.decl['stroke-width']),
     'the tab open is marked by more than colour: heavier words, a dot under it, and a heavier picture');
  is(!!RULES.find((r) => r.sel === APP_ON + ' .vbp-tabs a:focus-visible' && /solid/.test(r.decl.outline || '')), 'a tab reached by keyboard shows a ring');
  const typingRule = ruleOf(APP_ON + ' body.vbp-typing .vbp-tabs', PHONE) || { decl: {} };
  is(typingRule.decl.display === 'none', 'the tabs step aside while a box is being typed in');
  const room = ruleOf(APP_ON + ' body', PHONE) || { decl: {} };
  is(/58px/.test(room.decl['padding-bottom'] || ''), 'the page leaves room under its foot for the tabs');
  const lift = ruleOf(APP_ON, PHONE) || { decl: {} };
  is(/var\(--vbp-tabs\)/.test(lift.decl['--vbp-foot'] || ''), 'what floats at the foot (the chat, WhatsApp, the bars) is lifted clear of them (--vbp-foot)');
  for (const s of ['.toolbar-inner > .filters', '.toolbar-inner > .toolbar-end']) {
    const r = RULES.find((x) => x.sel.split(',').map((y) => y.trim()).indexOf(APP_ON + ' ' + s) > -1);
    is(!!r && J(r.at) === J([PHONE]) && r.decl.display === 'none', 'in the app on a phone the toolbar\'s ' + s.split('> ')[1] + ' moves into the sheet; elsewhere it stays');
  }
  const rb = ruleOf(APP_ON + ' .refine-btn', PHONE) || { decl: {} };
  is(rb.decl.display === 'inline-flex' && px(rb.decl['min-height']) >= 44, 'the filter button, there instead, is 44 px tall', J(rb.decl));
  const rx = ruleOf('.refine-x') || { decl: {} };
  is(px(rx.decl['min-width']) >= 44 && px(rx.decl['min-height']) >= 44, 'the sheet\'s Close is 44 px each way');
  is(px((ruleOf('.refine-body .select') || { decl: {} }).decl['min-height']) >= 44 && px((ruleOf('.refine-body .stock-toggle') || { decl: {} }).decl['min-height']) >= 44,
     'and each control in it 44 px tall');
  is(px((ruleOf('.refine-foot .btn') || { decl: {} }).decl['min-height']) >= 44, 'Done as well, across the sheet');
  is(/85vh/.test((ruleOf('.refine-card') || { decl: {} }).decl['max-height'] || '') && /auto/.test((ruleOf('.refine-card') || { decl: {} }).decl.overflow || ''),
     'the sheet never covers the whole screen, and scrolls if it must');

  group('styles.css: the short fade, none with reduce motion, and the place put back at once');
  const vi = ruleOf('.view-in') || { decl: {} };
  is(/\.45s/.test(vi.decl.animation || ''), 'the website\'s own fade between pages is as it was (0.45 s)', vi.decl.animation);
  const avi = ruleOf(APP_ON + ' .view-in', PHONE) || { decl: {} };
  is(avi.decl['animation-duration'] === '.22s', 'in the app, a quarter of a second', avi.decl['animation-duration']);
  is(!!RULES.find((r) => r.sel === '.view-in' && r.at.length === 1 && REDUCE.test(r.at[0]) && r.decl.animation === 'none'),
     'none at all with reduce motion, on any screen');
  is(!!RULES.find((r) => r.sel === '.refine-card' && r.at.length === 1 && REDUCE.test(r.at[0]) && r.decl.transition === 'none' && r.decl.transform === 'none'),
     'the sheet does not slide with reduce motion');
  is(!!RULES.find((r) => r.sel === APP_ON + ' .vbp-tabs a:active svg' && r.at.length === 1 && REDUCE.test(r.at[0]) && r.decl.transform === 'none'),
     'nor does a tab\'s picture shrink when pressed');
  const smooth = ruleOf('html') || { decl: {} };
  is(smooth.decl['scroll-behavior'] === 'smooth', 'the website still glides to a link\'s place');
  is(!!RULES.find((r) => r.sel === APP_ON && J(r.at) === J([PHONE]) && r.decl['scroll-behavior'] === 'auto'),
     'the app does not: a new page starts at the top at once, and Back puts the place back at once');

  group('styles.css: the install offer on a phone, beside the chat\'s button');
  const vl = ruleOf('.vbp-sheet.vs-lift') || { decl: {} };
  is(/12px/.test(vl.decl.left || '') && /12px/.test(vl.decl.right || '') && vl.decl['max-width'] === 'none',
     'lifted above the corner\'s buttons, it takes the whole width', J(vl.decl));
  const vg = ruleOf('.vbp-sheet.vs-lift .vs-go') || { decl: {} };
  is(vg.decl.flex === '1 1 100%' && px(vg.decl['min-height']) >= 44, 'its button on a line of its own, 44 px tall', J(vg.decl));
  is(((ruleOf('.vbp-sheet.vs-lift .vs-words') || { decl: {} }).decl['min-width']) === '0', 'its words beside the picture, not squeezed by the button');
  is(/var\(--vbp-foot/.test((ruleOf('.vbp-sheet') || { decl: {} }).decl.bottom || ''), 'and above the tabs, where there are tabs');

  /* ================================================================ 3 */
  group('assets/app.js: which tab each page belongs to');
  const ctxA = vm.createContext({ BASE: '/', HOME: null, CONTENT: null });
  vm.runInContext([fnText(APP, 'tabFor'), fnText(APP, 'textField'), fnText(APP, 'privatePath'), fnText(APP, 'announceWords')].join('\n'), ctxA);
  const tabCases = [['', 'home'], ['faq', 'home'], ['shop', 'shop'], ['shop/bags', 'shop'], ['product/BG-1', 'shop'], ['compare', 'shop'],
    ['wishlist', 'wishlist'], ['account/giftlist', 'wishlist'], ['orders', 'orders'], ['order/VB-ABC123', 'orders'], ['account/orders', 'orders'],
    ['account/orders/VB-ABC123', 'orders'], ['account', 'account'], ['account/details', 'account'], ['account/rewards', 'account'],
    ['policies', ''], ['gift/list-1', ''], ['payment-return', ''], ['shopping', ''], ['accounts', ''], ['ordersx', ''], ['wishlist/x', '']];
  for (const [h, t] of tabCases) is(ctxA.tabFor(h) === t, (h || '(home)') + ' → ' + (t || 'no tab marked'), ctxA.tabFor(h));

  group('assets/app.js: what counts as typing (the tabs step aside for the keyboard)');
  const el = (tag, type, extra) => Object.assign({ tagName: tag.toUpperCase(), type: type, isContentEditable: false }, extra || {});
  for (const [n, want, say] of [
    [el('input', 'text'), true, 'a text box'], [el('input', ''), true, 'a box with no type (text)'], [el('input', 'email'), true, 'an email box'],
    [el('input', 'tel'), true, 'a phone number'], [el('input', 'search'), true, 'the search box'], [el('input', 'password'), true, 'a password'],
    [el('input', 'number'), true, 'a number'], [el('textarea'), true, 'a message box'], [el('div', undefined, { isContentEditable: true }), true, 'a box written in place'],
    [el('select'), false, 'a list (the phone\'s own picker)'], [el('input', 'date'), false, 'a date (a picker, not the keyboard)'],
    [el('input', 'time'), false, 'a time'], [el('input', 'checkbox'), false, 'a tick box'], [el('input', 'radio'), false, 'a choice'],
    [el('input', 'range'), false, 'a slider'], [el('input', 'submit'), false, 'a button'], [el('input', 'file'), false, 'a file'],
    [el('input', 'hidden'), false, 'a hidden field'], [el('button', 'button'), false, 'a button element'], [el('a'), false, 'a link'], [null, false, 'nothing']]) {
    is(ctxA.textField(n) === want, (want ? 'typing: ' : 'not typing: ') + say);
  }

  group('assets/app.js: the pages whose place is never kept (a customer\'s own)');
  for (const [p, want] of [['/orders', true], ['/order/VB-ABC123', true], ['/account', true], ['/account/orders', true], ['/account/details', true],
    ['/gift/list-1', true], ['/', false], ['/shop', false], ['/shop/bags', false], ['/product/BG-1', false], ['/wishlist', false], ['/faq', false],
    ['/ordersx', false], ['/accounts', false], ['/shop/orders', false]]) {
    is(ctxA.privatePath(p) === want, (want ? 'never kept: ' : 'kept: ') + p);
  }
  const keep = fnText(APP, 'keepPlaceAway');
  is(/if \(privatePath\(location\.pathname\)\) return;/.test(keep) && keep.indexOf('privatePath') < keep.indexOf('sessionStorage'),
     'the place is written to the window\'s store only after that test');
  is(/JSON\.stringify\(\{ p: location\.pathname, y: Math\.round\(window\.scrollY \|\| 0\) \}\)/.test(keep),
     'and holds the address and how far down, nothing else');
  const away = fnText(APP, 'placeFromAway');
  is(/sessionStorage\.removeItem\(PLACE\)/.test(away) && away.indexOf('removeItem') < away.indexOf("kind !== 'reload'"),
     'it is read once and removed, whatever happens next');
  is(/kind !== 'reload' && kind !== 'back_forward'/.test(away) && /memo\.p === location\.pathname/.test(away),
     'and used only for the same page loaded again (reload, Back or Forward), never for a new visit');
  is(/^\s*if \(!appMode\(\)\) return;/m.test(fnText(APP, 'keepPlace')) && /^\s*if \(!appMode\(\)\) return;/m.test(keep) && /^\s*if \(!appMode\(\)\) return;/m.test(fnText(APP, 'backTo')),
     'with the switch off nothing is kept or put back');

  group('assets/app.js: the strip shows the shop\'s own words, or nothing');
  const words = (home, content) => { ctxA.HOME = home; ctxA.CONTENT = content; return vm.runInContext('announceWords()', ctxA); };
  is(words(null, null) === '', 'nothing saved anywhere: no strip');
  is(words(null, {}) === '' && words({ heroEnabled: true }, {}) === '', 'Settings > Homepage saved without the strip, and nothing in Site Content: no strip');
  is(words(null, { announce: 'Old words' }) === 'Old words', 'a shop that never saved the section: the strip the retired Site Content tab held');
  is(words({ announceEnabled: true, announceText: '  Free delivery in Lusaka  ' }, { announce: 'Old words' }) === 'Free delivery in Lusaka',
     'the section saved: its words, over Site Content\'s');
  is(words({ announceEnabled: false, announceText: 'Free delivery in Lusaka' }, { announce: 'Old words' }) === '', 'switched off there: no strip, whatever else says');
  is(words({ announceEnabled: true, announceText: '   ' }, { announce: 'Old words' }) === '', 'blank words there: no strip');
  is(words({ announceText: 'Only words' }, null) === 'Only words', 'words saved without the switch (an older save): shown');
  ctxA.HOME = null; ctxA.CONTENT = null;
  const code = noComments(APP);
  is(!/buy on WhatsApp/i.test(code) && !/Nationwide delivery/i.test(code), 'assets/app.js has no words of its own for the strip (only its comments name build 99\'s)');
  is(/localStorage\.setItem\(ANNOUNCE_MEMO, words\)/.test(APP) && /localStorage\.removeItem\(ANNOUNCE_MEMO\)/.test(APP),
     'what this browser last showed is remembered for the next visit, and forgotten when the strip goes');

  /* ================================================================ 4 */
  group('sw.js: a new version takes over at once only when every shop page open says it updates quietly');
  const sw = makeWorker();
  is(sw.run('KEPT_PAGE').test('/orders') === false && sw.run('KEPT_PAGE').test('/orders/') === false, '/orders is never kept for reading offline');
  is(sw.run('SHOP_PAGE').test('/orders'), 'and is one of the shop\'s own pages (a notification may open it)');
  is(sw.run('KEPT_PAGE').test('/shop') && sw.run('KEPT_PAGE').test('/wishlist') && !sw.run('KEPT_PAGE').test('/account'),
     'the shop\'s other pages are kept as in build 99, and the account still is not');

  let r = await installs({ active: false, windows: [['shop', 'quiet']] });
  is(r.skipped && r.asked.length === 0, 'the first version on a phone takes over at once, asking nobody', J(r));
  r = await installs({ active: true, windows: [] });
  is(r.skipped, 'a new version with no page open takes over at once', J(r));
  r = await installs({ active: true, windows: [['shop', 'quiet']] });
  is(r.skipped && J(r.asked) === J([['/shop', 'vbp-quiet?', true]]), 'with a build 100 page open, that page is asked, answers, and the new version takes over', J(r));
  r = await installs({ active: true, windows: [['shop', 'quiet'], ['product/BG-1', 'quiet'], ['', 'quiet']] });
  is(r.skipped && r.asked.length === 3, 'with three, each is asked and each answers', J(r));
  r = await installs({ active: true, windows: [['shop', 'quiet'], ['', 'silent']] });
  is(!r.skipped && r.pendingTimers === 0 && r.timerMs === 3000, 'a page that never answers (build 99 or earlier, the offline page) is waited for three seconds, then the new version waits', J(r));
  r = await installs({ active: true, windows: [['shop', 'no']] });
  is(!r.skipped, 'a page that answers it does not update quietly: the new version waits', J(r));
  r = await installs({ active: true, windows: [['shop', 'other']] });
  is(!r.skipped, 'an answer of another kind is not taken as yes', J(r));
  r = await installs({ active: true, windows: [['shop', 'throws']] });
  is(!r.skipped, 'a page that cannot be asked: the new version waits', J(r));
  r = await installs({ active: true, windows: [['shop', 'quiet'], ['admin.html', 'silent'], ['assets/admin/x.html', 'silent']] });
  is(r.skipped && J(r.asked.map((a) => a[0])) === J(['/shop']), 'the admin\'s windows are not asked (they never showed the notice)', J(r));
  r = await installs({ active: true, windows: [['admin.html', 'silent']] });
  is(r.skipped, 'with only the admin open, the new version takes over', J(r));
  r = await installs({ active: true, windows: [['shop', 'quiet']], matchAllFails: true });
  is(!r.skipped, 'if the open pages cannot be listed, the new version waits', J(r));

  group('sw.js: a waiting version asked by a build 100 page to take over');
  r = await message({ type: 'vbp-take-over' }, [['shop', 'quiet']]);
  is(r.skipped && r.asked.length === 1, 'every page says yes: it takes over', J(r));
  r = await message({ type: 'vbp-take-over' }, [['shop', 'quiet'], ['', 'silent']]);
  is(!r.skipped && r.timerMs === 3000, 'a page that does not answer within three seconds: it goes on waiting', J(r));
  r = await message({ type: 'skip-waiting' }, [['shop', 'silent']]);
  is(r.skipped, 'build 99\'s Refresh button (skip-waiting) still works, for a phone with build 99\'s page open', J(r));
  r = await message({ type: 'something-else' }, [['shop', 'quiet']]);
  is(!r.skipped && r.asked.length === 0, 'any other message changes nothing', J(r));

  /* ================================================================ 5 */
  group('assets/shop-app.js: every shop page answers that it updates quietly');
  let s = makeShopApp({ config: null });
  await settle();
  is(typeof s.sw.handlers.message === 'function', 'it listens to the worker as soon as it loads, before the switch is read');
  let said = [];
  s.sw.handlers.message({ data: { type: 'vbp-quiet?' }, ports: [{ postMessage: (m) => said.push(m) }] });
  is(J(said) === J([{ type: 'vbp-quiet', quiet: true }]), 'asked, it answers on the port it was given: it updates quietly', J(said));
  said = [];
  s.sw.handlers.message({ data: { type: 'vbp-app' }, ports: [{ postMessage: (m) => said.push(m) }] });
  s.sw.handlers.message({ data: null, ports: [{ postMessage: (m) => said.push(m) }] });
  let threw = false;
  try { s.sw.handlers.message({ data: { type: 'vbp-quiet?' } }); s.sw.handlers.message({ data: { type: 'vbp-quiet?' }, ports: [] }); } catch (e) { threw = true; }
  is(said.length === 0 && !threw, 'other messages, and a question with no port to answer on, are left alone');
  is(s.sw.started, 'the worker\'s messages are let through at once');
  is(s.sheets() === 0, 'nothing is shown');

  s = makeShopApp({ config: CFG, switchOn: false });
  await settle();
  said = [];
  s.sw.handlers.message({ data: { type: 'vbp-quiet?' }, ports: [{ postMessage: (m) => said.push(m) }] });
  is(s.fetched === 1 && J(said) === J([{ type: 'vbp-quiet', quiet: true }]), 'with Settings > Shop app off it answers the same (neither shows anything)', J(said));
  is(!s.html.has('vbp-app-on'), 'and the page is not marked as the app');

  group('assets/shop-app.js: a waiting version is asked to take over, again and again');
  s = makeShopApp({ config: CFG, switchOn: true, waiting: true });
  await settle();
  is(s.html.has('vbp-app-on'), 'switch on: the page is marked as the app (the tabs, the fades)');
  is(J(s.told()) === J(['vbp-take-over']), 'a version waiting as the page opens is asked at once', J(s.told()));
  const t3 = s.timers.filter((t) => t.ms === 3000);
  is(t3.length === 1, 'and once more three seconds after the page has loaded', J(s.timers.map((t) => t.ms)));
  if (t3[0]) t3[0].fn();
  is(J(s.told()) === J(['vbp-take-over', 'vbp-take-over']), 'which it is', J(s.told()));
  s.visible('hidden');
  is(s.told().length === 2, 'not while the page is put away');
  s.visible('visible');
  is(s.told().length === 3, 'and again each time the page is looked at', J(s.told()));
  s.reg.waiting = null;
  s.visible('hidden'); s.visible('visible');
  if (t3[0]) t3[0].fn();
  is(s.told().length === 3, 'once the new version has taken over, nobody is asked');
  is(s.sheets() === 0 && s.reloads === 0, 'nothing is shown, and the page is not reloaded under the customer');

  s = makeShopApp({ config: CFG, switchOn: true, waiting: false });
  await settle();
  is(s.told().length === 0 && s.app.updatePending() === false, 'no version waiting: nothing asked, nothing pending');
  const nw = s.newWorker();
  s.reg.handlers.updatefound();
  nw.state = 'installed';
  nw.handlers.statechange();
  is(J(nw.told) === J(['vbp-take-over']) && s.app.updatePending() === true,
     'a new upload installed while the page is open: asked to take over, and noted for the page\'s next quiet moment', J(nw.told));
  is(s.sheets() === 0, 'still nothing shown');
  is(!/A new version is ready/.test(noComments(SHOP_APP)), 'build 99\'s "A new version is ready" is gone from the shop\'s page');

  /* ================================================================ 6 */
  group('/orders: a customer\'s own page');
  const SEO = require(path.join(ROOT, 'assets', 'seo.js'));
  const o = SEO.forRoute({ general: { businessName: 'Vaultique' } }, 'orders');
  is(o.robots === 'noindex, follow' && o.title === 'Your orders · Vaultique', 'not for search, and called Your orders', J({ robots: o.robots, title: o.title }));
  const rows = SEO.sitemap({ general: {}, seo: {} }, [], []) || [];
  is(rows.length > 0 && !rows.some((x) => /\/orders/.test(x.loc)), 'and never in the sitemap', J(rows.map((x) => x.loc)));
  for (const f of ['customer-manifest.webmanifest']) {
    let m = {};
    try { m = JSON.parse(read(f)); } catch (e) {}
    const sc = (m.shortcuts || []).find((x) => /Orders/i.test(x.name || ''));
    is(!!sc && sc.url === '/orders', 'the app\'s Orders shortcut (press and hold the icon) opens /orders', J(sc));
  }

  /* ================================================================ 7 */
  group('assets/progress.js: the order timeline');
  const P = loadProgress();
  const steps = (t) => P.timelineSteps(t).map((x) => x.key + (x.done ? '+' : '-') + (x.now ? '*' : '')).join(' ');
  is(steps({ status: 'pending' }) === 'placed+* confirmed- onway- delivered-', 'just placed: Placed now, the rest to come', steps({ status: 'pending' }));
  is(steps({ status: 'pending', online: true }) === 'placed+* confirmed- paid- onway- delivered-', 'paying online: a Paid step to come');
  is(steps({ status: 'confirmed', online: true, paid: true }) === 'placed+ confirmed+ paid+* onway- delivered-', 'paid online and confirmed');
  is(steps({ status: 'dispatched', paid: true, dispatchedAt: '2026-12-01T10:00:00Z' }) === 'placed+ confirmed+ paid+ onway+* delivered-', 'on its way');
  is(steps({ status: 'ready', fulfilment: 'collection', paid: true, readyAt: '2026-12-01T10:00:00Z' }) === 'placed+ confirmed+ paid+ ready+* delivered-',
     'for collection: Ready to collect instead of On its way');
  const coll = P.timelineSteps({ status: 'delivered', fulfilment: 'collection', paid: true, readyAt: '2026-12-01T10:00:00Z' });
  is(coll[coll.length - 1].label === 'Collected', 'and Collected, not Delivered');
  is(steps({ status: 'delivered', paid: true, dispatchedAt: '2026-12-01T10:00:00Z' }) === 'placed+ confirmed+ paid+ onway+ delivered+*', 'delivered');
  is(steps({ status: 'delivered', paid: true }) === 'placed+ confirmed+ paid+ delivered+*', 'delivered with no record of going out: no On its way step left hanging');
  is(!/completed/.test(steps({ status: 'delivered', paid: true })), 'a delivered order is not shown a Completed step it may never reach');
  is(steps({ status: 'completed', paid: true }) === 'placed+ confirmed+ paid+ delivered+ completed+*', 'Completed only once the shop has completed it');
  is(steps({ status: 'cancelled', paid: false }) === 'placed+ cancelled+*', 'cancelled: Placed, then Cancelled, nothing else');
  const tl = P.timelineSteps({ status: 'delivered', deliveredBy: 'customer', paid: true });
  is(tl.filter((x) => x.now).length === 1, 'exactly one step is marked Now');
  const link = P.fromLink({ createdAt: '2026-12-01T08:00:00Z' }, { status: 'confirmed', paidAt: '2026-12-01T09:30:00Z', preparingAt: '2026-12-01T09:00:00Z' });
  is(link.confirmedAt === '2026-12-01T09:00:00Z', 'the private link\'s Confirmed is the earlier of paid and preparing', link.confirmedAt);
  is(P.fromLink({}, { status: 'confirmed', paidAt: '2026-12-01T09:30:00Z' }).confirmedAt === '2026-12-01T09:30:00Z' &&
     P.fromLink({}, { status: 'confirmed' }).confirmedAt === null, 'either one alone, or none');

  /* ================================================================ 8 */
  group('Settings > Homepage: the strip starts off and empty');
  is(/var DEFAULTS = \{\s*announceEnabled: false,\s*announceText: '',/.test(HOMEPAGE), 'the section\'s defaults: off, no words');
  is(!/buy on WhatsApp/i.test(noComments(HOMEPAGE)) && !/Nationwide delivery/i.test(noComments(HOMEPAGE)), 'and no words of its own to put back');
  is(/name: 'announceText'[\s\S]{0,200}maxLength: 140/.test(HOMEPAGE), 'the words are the shop\'s, up to 140 letters');
  is(/Write something, or switch the bar off\./.test(HOMEPAGE), 'switched on with no words, it asks for words or for the bar to be switched off');

  /* ================================================================ 9 */
  group('Settings > Homepage: a shop that never saved the strip there is shown the words its site shows now');
  {
    const OLD = 'Nationwide delivery · <b>Shop &amp; buy on WhatsApp</b>';
    const NOTE = 'These are the words on your site now, from the older Site Content tab. ' +
                 'Change them, or switch the bar off, then Save: from then on this section alone decides.';
    is(/afterLoad: function \(values, form\) \{\s*stored = values;\s*seedAnnounce\(form\);/.test(HOMEPAGE),
       'it is looked at each time the section has loaded what is saved');
    const seedSrc = fnText(HOMEPAGE, 'seedAnnounce');
    /* The section as settings-ui.js draws it: a card per group, its
       title (h3), its note, then its fields. */
    function node(tag, cls, text) {
      const n = { tagName: tag.toUpperCase(), className: cls || '', textContent: text || '', children: [], parentNode: null,
        appendChild(c) { c.parentNode = n; n.children.push(c); return c; },
        insertBefore(c, before) {
          c.parentNode = n;
          const at = before ? n.children.indexOf(before) : -1;
          if (at < 0) n.children.push(c); else n.children.splice(at, 0, c);
          return c;
        },
        all() { return n.children.reduce((a, c) => a.concat([c], c.all()), []); },
        querySelectorAll(sel) { return n.all().filter((c) => c.tagName === sel.toUpperCase()); },
        querySelector(sel) {
          const cls = sel.replace(/^\./, '');
          return n.all().find((c) => (' ' + c.className + ' ').indexOf(' ' + cls + ' ') >= 0) || null;
        } };
      return n;
    }
    function section() {
      const host = node('div');
      ['Announcement bar', 'Hero', 'Our story'].forEach((title) => {
        const card = host.appendChild(node('div', 'card'));
        card.appendChild(node('h3', '', title));
        card.appendChild(node('p', 'grp-note', 'about ' + title));
        card.appendChild(node('label', 'fld', 'a field'));
      });
      return host;
    }
    /* A stand-in Supabase: the saved section, and the older tab's row. */
    function supabase(home, content, broken) {
      return { from(table) {
        const q = { select() { return q; }, eq() { return q; },
          maybeSingle() {
            if (broken) return Promise.reject(new Error('offline'));
            if (table === 'site_settings') return Promise.resolve({ data: home === undefined ? null : { data: home }, error: null });
            return Promise.resolve({ data: content === undefined ? null : { data: content }, error: null });
          } };
        return q;
      } };
    }
    async function seed(sb, host) {
      host = host || section();
      const sets = [];
      const form = { set(name, v) { sets.push([name, v]); } };
      const doc = { createElement: (tag) => node(tag) };
      const fn = new vm.Script('(function (ctx, A, host, document) {\n' + seedSrc + '\nreturn seedAnnounce;\n})')
        .runInNewContext({})({ sb }, {}, host, doc);
      let threw = null;
      try { fn(form); } catch (e) { threw = e; }
      await new Promise((r) => setImmediate(r));
      await new Promise((r) => setImmediate(r));
      const notes = host.all().filter((c) => /vbp-announce-was/.test(c.className));
      return { sets, notes, host, threw };
    }

    let s = await seed(supabase(undefined, { announce: OLD }));
    is(J(s.sets) === J([['announceEnabled', true], ['announceText', OLD]]),
       'never saved here: the bar shown, with the words the site shows now (the older tab\'s), as they are', J(s.sets));
    const card = s.host.children[0];
    is(s.notes.length === 1 && s.notes[0].parentNode === card && card.children.indexOf(s.notes[0]) === 2 &&
       s.notes[0].textContent === NOTE,
       'with a line in the Announcement bar\'s own card, under its note, saying where the words came from',
       J(s.notes.map((n) => [n.parentNode && n.parentNode.children[0].textContent, n.parentNode && n.parentNode.children.indexOf(n), n.textContent])));
    const again = await seed(supabase(undefined, { announce: OLD }), s.host);
    is(again.notes.length === 1, 'loaded again, still one line', again.notes.length);
    s = await seed(supabase({ heroEnabled: true, heroTitle: 'New in' }, { announce: '  ' + OLD + '  ' }));
    is(J(s.sets) === J([['announceEnabled', true], ['announceText', OLD]]) && s.notes.length === 1,
       'a section saved for its other parts but never for the strip: the same', J(s.sets));
    s = await seed(supabase({ announceEnabled: false, announceText: '' }, { announce: OLD }));
    is(s.sets.length === 0 && s.notes.length === 0, 'the strip switched off here: left off, the older words not brought back', J(s.sets));
    s = await seed(supabase({ announceText: 'Free fitting on Saturdays' }, { announce: OLD }));
    is(s.sets.length === 0 && s.notes.length === 0, 'the strip written here: its own words left as they are', J(s.sets));
    s = await seed(supabase(undefined, { announce: '   ' }));
    const none = await seed(supabase(undefined, undefined));
    is(s.sets.length === 0 && s.notes.length === 0 && none.sets.length === 0 && none.notes.length === 0,
       'nothing in the older tab either: the section as it loaded, off and empty', J([s.sets, none.sets]));
    s = await seed(undefined);
    is(!s.threw && s.sets.length === 0 && s.notes.length === 0, 'no Supabase to ask: nothing changed, no error', String(s.threw));
    s = await seed(supabase(undefined, { announce: OLD }, true));
    is(!s.threw && s.sets.length === 0 && s.notes.length === 0, 'the database not answering: nothing changed, no error', String(s.threw));
  }

  finished = true;
  console.log('\napp feel: ' + (failures ? failures + ' of ' + checks + ' checks failed' : 'all ' + checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})().catch((e) => { finished = true; console.log('  ✗ the checks stopped: ' + (e && e.stack || e)); process.exit(1); });

/* ------------------------------------------------------------ helpers */

/* sw.js, run as a browser runs it, with timers and message ports of the
   test's own, so "three seconds" can be checked without waiting them. */
function makeWorker(o) {
  o = o || {};
  const handlers = {};
  const timers = [];
  const out = { skipped: 0, asked: [], timers };
  function Channel() {
    const port1 = { onmessage: null };
    const port2 = { postMessage: (data) => Promise.resolve().then(() => { if (port1.onmessage) port1.onmessage({ data }); }) };
    this.port1 = port1; this.port2 = port2;
  }
  const ctx = {
    console, URL, Response, Headers, Uint8Array, TextEncoder, crypto: globalThis.crypto,
    MessageChannel: Channel,
    setTimeout: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
    clearTimeout: (t) => { if (t) t.live = false; },
    caches: { has: async () => false, open: async () => ({ match: async () => undefined, put: async () => {}, keys: async () => [] }),
              keys: async () => [], delete: async () => true, match: async () => undefined },
    fetch: async () => { throw new TypeError('offline'); },
    location: { origin: ORIGIN, href: ORIGIN + '/sw.js' },
    registration: { active: o.active ? { state: 'activated' } : null, showNotification: async () => {} },
    clients: {
      matchAll: async () => { if (o.matchAllFails) throw new Error('no'); return (o.windows || []).map(win); },
      claim: async () => {}, openWindow: async () => null, get: async () => null
    },
    skipWaiting: async () => { out.skipped++; },
    addEventListener: (type, fn) => { handlers[type] = fn; }
  };
  ctx.self = ctx;
  function win([where, how]) {
    return {
      id: where, url: ORIGIN + '/' + where,
      postMessage: (m, ports) => {
        out.asked.push(['/' + where, m && m.type, !!(ports && ports[0])]);
        if (how === 'throws') throw new Error('gone');
        const p = ports && ports[0];
        if (!p) return;
        if (how === 'quiet') p.postMessage({ type: 'vbp-quiet', quiet: true });
        if (how === 'no') p.postMessage({ type: 'vbp-quiet', quiet: false });
        if (how === 'other') p.postMessage({ type: 'vbp-app', quiet: true });
        /* 'silent': never answers */
      }
    };
  }
  vm.createContext(ctx);
  vm.runInContext(SW_TEXT, ctx, { filename: 'sw.js' });
  return { ctx, handlers, out, timers, run: (c) => vm.runInContext(c, ctx) };
}
/* One install of a new version; any three-second wait is let run out. */
async function installs(o) {
  const w = makeWorker(o);
  let p = null;
  w.handlers.install({ waitUntil: (x) => { p = x; } });
  return finish(w, p);
}
async function message(data, windows) {
  const w = makeWorker({ active: true, windows });
  let p = null;
  w.handlers.message({ data, ports: [], waitUntil: (x) => { p = x; } });
  return finish(w, p);
}
async function finish(w, p) {
  await settle();
  /* Every wait still running is let run out, whatever its length, so a
     longer wait is seen (timerMs) rather than never ending. */
  const live = w.timers.filter((t) => t.live);
  const timerMs = live.length ? Math.max.apply(null, live.map((t) => t.ms)) : 0;
  live.forEach((t) => { t.live = false; t.fn(); });
  if (p) await p;
  await settle();
  return { skipped: w.out.skipped > 0, asked: w.out.asked, timerMs, pendingTimers: w.timers.filter((t) => t.live).length };
}

/* assets/shop-app.js, run as a page runs it, with a worker, timers and a
   page of the test's own. */
function makeShopApp(o) {
  const timers = [];
  const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const classes = new Set();
  const docHandlers = {};
  const winHandlers = {};
  let sheetsOpened = 0;
  const waitingWorker = { state: 'installed', told: [], postMessage(m) { this.told.push(m && m.type); }, addEventListener() {} };
  const reg = {
    active: { state: 'activated', postMessage() {} },
    waiting: o.waiting ? waitingWorker : null,
    installing: null,
    handlers: {},
    addEventListener(type, fn) { this.handlers[type] = fn; },
    update: async () => {}
  };
  const sw = {
    controller: { state: 'activated' },
    handlers: {}, started: false,
    addEventListener(type, fn) { this.handlers[type] = fn; },
    startMessages() { this.started = true; },
    register: async () => reg,
    get ready() { return Promise.resolve(reg); },
    getRegistration: async () => reg
  };
  const doc = {
    documentElement: { classList: { contains: (c) => classes.has(c), toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); return !!on; }, add: (c) => classes.add(c), remove: (c) => classes.delete(c) } },
    readyState: 'complete', visibilityState: 'visible', body: null,
    addEventListener(type, fn) { (docHandlers[type] = docHandlers[type] || []).push(fn); },
    querySelectorAll: () => [], querySelector: () => null,
    createElement: () => { sheetsOpened++; return { classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {}, removeProperty() {} }, setAttribute() {}, appendChild() {}, addEventListener() {}, querySelector: () => null }; }
  };
  const out = { fetched: 0, reloads: 0 };
  const ctx = {
    console, URL, Promise, Event: function Event(t) { this.type = t; },
    document: doc, navigator: { serviceWorker: sw, userAgent: 'Mozilla/5.0 (Linux; Android 14)' },
    location: { pathname: '/shop', href: ORIGIN + '/shop', reload: () => { out.reloads++; } },
    localStorage: store(), sessionStorage: store(), innerHeight: 800, innerWidth: 400,
    VBP_CONFIG: o.config, VBP_APP_WINDOW: { installed: false, addTags() {}, removeTags() {} },
    addEventListener(type, fn) { (winHandlers[type] = winHandlers[type] || []).push(fn); },
    removeEventListener() {}, dispatchEvent() { return true; },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    setTimeout: (fn, ms) => { const t = { fn, ms }; timers.push(t); return timers.length; },
    clearTimeout() {}, setInterval: (fn, ms) => { timers.push({ fn, ms, every: true }); return timers.length; }, clearInterval() {},
    fetch: async () => { out.fetched++; return { ok: true, json: async () => [{ data: { enabled: !!o.switchOn, installOffer: true } }] }; }
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(SHOP_APP, ctx, { filename: 'shop-app.js' });
  return {
    sw, reg, timers, html: classes, app: ctx.VBP_APP,
    get fetched() { return out.fetched; }, get reloads() { return out.reloads; },
    told: () => waitingWorker.told.slice(),
    sheets: () => sheetsOpened,
    visible(state) { doc.visibilityState = state; (docHandlers.visibilitychange || []).forEach((fn) => fn()); },
    newWorker() {
      const nw = { state: 'installing', told: [], handlers: {}, postMessage(m) { this.told.push(m && m.type); }, addEventListener(type, fn) { this.handlers[type] = fn; } };
      reg.installing = nw;
      return nw;
    }
  };
}

/* assets/progress.js, as the account page and the private link load it. */
function loadProgress() {
  const ctx = { console, Date, window: {}, document: { createElement: () => ({ setAttribute() {}, appendChild() {}, classList: { add() {} } }) } };
  vm.createContext(ctx);
  vm.runInContext(read('assets/progress.js'), ctx, { filename: 'progress.js' });
  return ctx.window.VBP_PROGRESS;
}
