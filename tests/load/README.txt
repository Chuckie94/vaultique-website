THE LOAD TEST (build 96)
========================

What it is for: how much of each kind of request reaches this website's
functions and databases when 1,000, 5,000 or 10,000 people are on the site
at once, when 500 people go to the payment page within half a minute, and
when 100 orders arrive at the same moment. WEBSITE-96-SCALE.md has the
results, and what they do and do not show.


WHAT IT MEASURES, AND WHAT IT DOES NOT
--------------------------------------
It runs the website's real functions (netlify/functions) on one computer,
with a stand-in for everything they talk to: this website's Supabase, the
business platform's Supabase, Lenco and email. In front of them sits a
stand-in for Netlify's cache, which follows Netlify's published rules and
nothing more (cdn.cjs).

So it measures THIS WEBSITE'S OWN CODE: which requests Netlify's cache can
answer, how many reach a function, what each function asks of the
databases, and how long the code takes on this computer.

It does NOT measure Netlify's limits, Supabase's limits, Lenco's, or the
real network. Those need a staging copy (below) and, for the payment
companies, their own sandboxes and their consent. Every result says which
it was run against.


WHERE IT MAY BE SENT (guard.cjs)
--------------------------------
1. The stand-in on this computer. The default: run.cjs starts it itself.

2. A staging copy: a Netlify branch deploy or deploy preview, an address
   of the form name--site.netlify.app, that reads ITS OWN Supabase and its
   own copy of the platform. Two settings, both needed:
     LOAD_STAGING_URL            the copy's address
     LOAD_STAGING_OWN_DATABASES  yes
   On staging the checkout stops at the price; no payment is started and no
   order is placed.

Always refused, whatever is set: the live shop (vaultiqueboutique.com),
a site's main Netlify address (site.netlify.app, which IS the live shop),
Supabase, Lenco and Flutterwave. A refused address stops the run before a
single request is sent (exit 3).


HOW TO RUN IT
-------------
From the website folder, with Node 20 or newer, nothing to install:

  node tests/load/run.cjs                          everything, on the stand-in
  node tests/load/run.cjs --scenario browse        one scenario
  node tests/load/run.cjs --scenario browse --visitors 1000 --seconds 10

Scenarios: browse, misses, checkout, orders, all (the default).

Other options:
  --storefront 95 | 96     the visitor model of build 95's storefront or this
                           one's (96, the default), for a before-and-after
  --cdn-obeys-no-cache     the stand-in's cache obeys a visitor's
                           Cache-Control: no-cache (Netlify does not publish
                           whether its cache does; run both ways)
  --upstream-ms 25         how long each stand-in database answer takes
  --checkouts 500 --checkout-seconds 30 --orders 100 --misses 400
  --out results.json       where the numbers are written
  --target <address>       a staging copy (see above)

LOAD_FUNCTIONS=<folder> runs another copy's functions on the stand-in (an
earlier build's netlify/functions), for the "before" of a before-and-after.

On GitHub: Actions > Load test > Run workflow (.github/workflows/load.yml).
Started by hand only. The numbers are kept with the run for 30 days.


READING THE OUTPUT
------------------
For each kind of request: how many were sent, how many a second, how many
were answered, limited (429), refused (other 4xx) or failed, and how long
they took (p50, p95, p99, the longest), in milliseconds, on this computer.

"behind it": how many times each function ran, what the stand-in for
Netlify's cache did (hit: answered from a kept copy; miss: the function ran
and its answer was kept; notCacheable: the function ran and nothing was
kept; refusedCopy: the request said no-cache and the stand-in obeyed),
emails that would have been sent (counted, never sent), and anything that
tried to leave this computer (escaped: must be 0).

"calls behind it": every request the functions made of the stand-in
databases and Lenco, by kind.

A run fails (exit 1) when a p95 is over 1,000 ms, more than 1 in 100
requests fail, or anything escaped.


THE VISITOR MODEL (visitors.cjs)
--------------------------------
Taken from the storefront's own code and checked in a real browser
(tests/feed-refresh.browser.cjs). Assumed, and said wherever a result is
given: a visit lasts 5 minutes; a page is seen every 30 seconds; every tab
is in front of somebody (the worst case); Supabase's Free plan lets 200
Realtime connections in at once, so the rest of the visitors refresh on the
3-minute timer; the catalogue changes once in each stage.

The 18 reads each visitor makes straight from this website's Supabase as
the shop opens, the heartbeat every 15 seconds and the record of each page
are counted from the model, not sent: they go from the browser to Supabase,
not through Netlify, and only a staging copy with its own Supabase can show
what Supabase makes of them.
