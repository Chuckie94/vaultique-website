/* ===========================================================================
   WHAT ONE VISITOR ASKS FOR, AND HOW OFTEN (build 96)

   The load test's model of a visitor, written from the storefront's own
   code and checked against a real browser (tests/feed-refresh.browser.cjs
   watches the page make exactly these requests). Every number is either
   the code's own or an assumption, and each is named as one.

   THE CODE'S OWN (assets/app.js, assets/analytics.js):
     - opening the shop:  the feed once; 18 reads straight from this
                          website's Supabase (the settings, one by one, the
                          photos' list, the content, reviews, policies);
                          /.netlify/functions/visit-where once a visit
     - "here now":        site_beat every 15 seconds while the page is in
                          front of somebody, for up to an hour
     - the record:        one write per page seen (a few pages batched)
     - live products:     one Realtime socket per open tab, which asks
                          /api/products once, past the cache, as it opens;
                          on a change, every tab asks /api/products again;
                          behind it a plain refresh every 15 minutes with the
                          socket up, every 3 minutes without one

   ASSUMED, and named wherever a result is given:
     - a visit lasts 5 minutes, so N visitors at once means N/300 new ones
       every second;
     - a page seen every 30 seconds;
     - every tab is in front of somebody (the worst case: hidden tabs do not
       beat and do not refresh);
     - Supabase's Free plan lets 200 sockets in at once (its published
       limit); the rest of the visitors have no socket and refresh on the
       3-minute timer;
     - the catalogue changes once in each stage of a test (one pulse).

   THE TWO STOREFRONTS. Build 95's refresh asked for
   /api/products?at=<the time>, an address nobody else asks for, so every
   refresh went past Netlify's cache to the function and the platform; it
   opened the shop on the plain /api/products, marked no-store. Build 96's
   asks for /api/products?since=<the pulse's time> after a pulse (one
   address for every tab told of the same change), for the plain
   /api/products on the timer, and opens the shop on
   /api/products?since=minute<n>, one address for everybody in that minute,
   unmarked.
   =========================================================================== */
'use strict';

const MODEL = {
  visitSeconds: 300,
  pageEverySeconds: 30,
  beatSeconds: 15,
  directReadsOnOpen: 18,
  socketsAllowed: 200,           // Supabase Free: 200 concurrent Realtime connections
  fallbackFastSeconds: 180,
  fallbackSlowSeconds: 900,
};

/* Requests per second, by kind, for n visitors at once. */
function rates(n, storefront, model) {
  const m = Object.assign({}, MODEL, model || {});
  const arrivals = n / m.visitSeconds;
  const sockets = Math.min(n, m.socketsAllowed);
  const noSocket = Math.max(0, n - sockets);
  return {
    arrivals,
    sockets,
    // through the website's own functions (what the load runner sends)
    feedOnOpen: arrivals,
    feedTimerSlow: sockets / m.fallbackSlowSeconds,
    feedTimerFast: noSocket / m.fallbackFastSeconds,
    feedSocketOpens: sockets / m.visitSeconds,   // each socket, once, as it opens: always past the cache
    visitWhere: arrivals,
    pulseBurst: sockets,           // requests, once per change, within about two seconds
    // straight to this website's Supabase (counted, not sent by the runner)
    directReadsOnOpen: arrivals * m.directReadsOnOpen,
    beats: n / m.beatSeconds,
    records: n / m.pageEverySeconds,
    storefront: storefront === '95' ? '95' : '96',
  };
}

/* The address each kind asks for, as each storefront writes it. */
function feedAddress(kind, storefront, stamp, i) {
  if (kind === 'open') return storefront === '95' ? '/api/products' : '/api/products?since=minute' + Math.floor(Date.now() / 60000);
  if (kind === 'socket') {                                                  // both storefronts: past the cache
    return storefront === '95' ? '/api/products?at=' + (Date.now() + i) : '/api/products?since=now' + (Date.now() + i);
  }
  if (storefront === '95') return '/api/products?at=' + (Date.now() + i);    // every refresh its own address
  if (kind === 'pulse') return '/api/products?since=' + encodeURIComponent(stamp);
  return '/api/products';
}

/* The request headers each storefront's browser adds (seen in a real
   browser, tests/feed-refresh.browser.cjs): a fetch marked cache: 'no-store'
   also sends Cache-Control: no-cache and Pragma: no-cache. Build 95 marked
   every feed request so; build 96 marks only the ones with an address of
   their own. Whether Netlify's cache obeys them is not published: the load
   test is run both ways (--cdn-obeys-no-cache). */
function feedHeaders(kind, storefront) {
  const marked = storefront === '95' || kind === 'socket';
  return marked ? { 'cache-control': 'no-cache', pragma: 'no-cache' } : {};
}

module.exports = { MODEL, rates, feedAddress, feedHeaders };
