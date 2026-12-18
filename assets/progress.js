/* =====================================================================
   Vaultique Boutique Point - an order's progress, for the customer
   ---------------------------------------------------------------------
   BUILD 78. Once the platform's till has rung an order up, the customer
   sees where it is: Paid, Preparing, On its way (or Ready for
   collection), Delivered (or Collected). While it is on its way they
   have two buttons, Confirm delivery and Ask for more time.

   One copy of the steps and their words, used by the account page
   (assets/account.js) and by the private link a customer gets by email
   (assets/app.js), so the two never say different things about the same
   order. It draws; the two pages ask the database.

   The shape is what supabase-order-progress.sql hands out
   (order_progress_out); fromRow() turns an orders row, as the account
   page reads it, into the same shape.

   BUILD 100 · THE TIMELINE (timeline(), below): every order, rung up at
   the till or not, from the moment it was placed, on the order's own
   page in the account and behind its private link alike.

   BUILD 103 · AN ORDER'S TRACKING HISTORY (historyLines(), below): the
   steps the shop, and later a courier, recorded (supabase-tracking.sql),
   shown where the shop's updates were, and in their place.
   ===================================================================== */
(function () {
  'use strict';

  var LABELS = {
    placed: 'Paid',
    preparing: 'Preparing',
    onway: 'On its way',
    ready: 'Ready for collection',
    delivered: 'Delivered',
    collected: 'Collected'
  };
  var BY = {
    customer: 'confirmed by you',
    shop: 'marked by the shop',
    auto: 'marked automatically when the days ran out'
  };

  function num(v, d) { var n = Number(v); return isFinite(n) && v !== null && v !== '' ? n : d; }

  /* An orders row (the account page's own read) as order_progress_out has it. */
  function fromRow(o) {
    o = o || {};
    var days = num(o.extend_days, 3), max = num(o.extend_max, 2), used = num(o.extend_used, 0);
    var status = o.status || 'pending';
    return {
      ref: o.ref,
      status: status,
      fulfilment: o.fulfilment === 'collection' ? 'collection' : 'delivery',
      rungUp: !!(o.pos_completed_at || o.pos_receipt_no || o.pos_sale_id),
      paidAt: o.paid_at || o.pos_completed_at || null,
      preparingAt: o.pos_completed_at || null,
      dispatchedAt: o.dispatched_at || null,
      readyAt: o.ready_at || null,
      deliveredAt: o.delivered_at || null,
      deliveredBy: o.delivered_by || null,
      note: o.ship_note || null,
      autoAt: o.auto_deliver_at || null,
      remindDays: o.remind_days == null ? null : num(o.remind_days, null),
      extend: {
        days: days, max: max, used: used, left: Math.max(0, max - used),
        can: status === 'dispatched' && !!o.auto_deliver_at && !o.delivered_at && used < max && days > 0
      },
      refund: o.refund_state ? { state: o.refund_state, amount: o.refund_amount, ref: o.refund_ref,
                                 note: o.refund_note, at: o.refund_at } : null,
      // BUILD 89 · the courier and the tracking number (supabase-delivery.sql)
      // BUILD 103 · and the tracking history, when the page read one
      ship: (o.ship_courier || o.ship_tracking || o.ship_tracking_url ||
             (Array.isArray(o.ship_updates) && o.ship_updates.length) ||
             (Array.isArray(o.tracking_steps) && o.tracking_steps.length))
        ? { courier: o.ship_courier || null, tracking: o.ship_tracking || null, url: o.ship_tracking_url || null,
            updates: Array.isArray(o.ship_updates) ? o.ship_updates : [],
            history: Array.isArray(o.tracking_steps) && o.tracking_steps.length ? o.tracking_steps : null }
        : null
    };
  }

  /* BUILD 89 · the courier's own tracking page: a plain https address only,
     as the database allows. */
  function trackLink(u) {
    return /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?(\/[^\s<>"'`\\]*)?$/.test(String(u || '')) ? String(u) : '';
  }
  /* The courier, the tracking number, the link and the shop's updates (the
     newest first, at most five), once the order is on its way. */
  function shipBlock(p) {
    var sh = p.ship;
    if (!sh || p.fulfilment === 'collection' || (p.status !== 'dispatched' && p.status !== 'delivered')) return null;
    var box = el('div', 'pg-ship');
    if (sh.courier) box.appendChild(el('p', 'pg-ship-line', 'Courier: ' + sh.courier));
    if (sh.tracking) box.appendChild(el('p', 'pg-ship-line', 'Tracking number: ' + sh.tracking));
    var link = trackLink(sh.url);
    if (link) {
      var a = el('a', 'btn btn-outline btn-sm pg-track', 'Track your delivery');
      a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer';
      box.appendChild(a);
    }
    /* BUILD 103 · the tracking history, when there is one, in place of
       the updates (which carry the same lines): newest first, five of them
       as before, and the rest a press away. */
    if (Array.isArray(sh.history) && sh.history.length) {
      var hl = historyList(historyLines(sh.history, p), 'pg-updates pg-history', 'pg-up', 5);
      if (hl) box.appendChild(hl);
      return box.childNodes.length ? box : null;
    }
    var ups = (Array.isArray(sh.updates) ? sh.updates : []).slice(-5).reverse();
    if (ups.length) {
      var list = el('ul', 'pg-updates');
      ups.forEach(function (u) {
        var li = el('li');
        li.appendChild(el('span', 'pg-up-at', u && u.at ? when(u.at) : ''));
        li.appendChild(el('span', 'pg-up-txt', u && u.text ? String(u.text) : ''));
        list.appendChild(li);
      });
      box.appendChild(list);
    }
    return box.childNodes.length ? box : null;
  }

  /* ---------------------------------------------------------------------
     BUILD 103 · AN ORDER'S TRACKING HISTORY (supabase-tracking.sql:
     order_tracking_out, oldest first: { id, shipment, kind, at, note,
     courier, tracking, url, corrects, from }).

     Since build 103 the shop's updates on the order (ship_updates, at most
     20, which the till and older pages still read) and this history carry
     the same lines, so a page shows the history when the order has one and
     the updates when it has not, never both. Within the history, what the
     order's own steps already show is not said twice: the first parcel's
     courier and tracking number (shown above the list), and "Handed to the
     courier" or "Delivered by the courier" recorded at the same moment as
     the order's On its way or Delivered, with nothing more to say. A step
     the shop later corrected stays, marked corrected; the correction is a
     line of its own. A second parcel says so on each of its lines. */
  var STEP_WORDS = {
    dispatched: 'Handed to the courier',
    at_hub: 'At the courier\'s hub',
    out_for_delivery: 'Out for delivery',
    attempt_failed: 'The courier could not deliver it this time',
    problem: 'A problem with the delivery',
    delivered: 'Delivered by the courier'
  };
  /* BUILD 104 · a step's name: the shop's own (Settings › Emails, "The
     steps' names", read by app.js into VBP_STEP_NAMES, the same words its
     emails and phone messages use), or these. The same checks as
     assets/admin/emails.js (stepName): one line, sixty characters at
     most, no { } [[ ]]; anything else keeps the original. */
  function stepWord(kind) {
    var own = window.VBP_STEP_NAMES && window.VBP_STEP_NAMES[kind];
    if (typeof own === 'string' && Object.prototype.hasOwnProperty.call(STEP_WORDS, kind)) {
      var v = own.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
      if (v && v.length <= 60 && !/[{}]|\[\[|\]\]/.test(v)) return v;
    }
    return STEP_WORDS[kind] || '';
  }
  /* The words of one step: the same as the database writes on the order's
     updates (supabase-tracking.sql, tracking_line), with the shop's own
     names for the steps once it has given some (build 104). */
  function stepText(e) {
    e = e || {};
    var n = Math.floor(Number(e.shipment)) || 1, note = e.note ? String(e.note) : '';
    var pre = n > 1 ? 'Parcel ' + n + ': ' : '';
    if (e.kind === 'correction') return pre + 'Correction: ' + note;
    if (e.kind === 'update') return pre + note;
    var base = e.kind === 'courier'
      ? ([e.courier, e.tracking].filter(Boolean).join(' \u00b7 ') || 'Tracking details')
      : stepWord(e.kind);
    return pre + base + (note ? ': ' + note : '');
  }
  function near(a, b, minutes) {
    var x = Date.parse(a || ''), y = Date.parse(b || '');
    return !isNaN(x) && !isNaN(y) && Math.abs(x - y) <= minutes * 60000;
  }
  /* The lines to show, newest first. t: the order's progress (fromRow,
     the private link's progress): dispatchedAt, deliveredAt, note. */
  function historyLines(events, t) {
    t = t || {};
    var list = (Array.isArray(events) ? events : []).filter(function (e) {
      return e && typeof e === 'object' && typeof e.kind === 'string';
    });
    var fixed = {};
    list.forEach(function (e) { if (e.kind === 'correction' && e.corrects) fixed[String(e.corrects)] = true; });
    var out = [];
    list.forEach(function (e) {
      var n = Math.floor(Number(e.shipment)) || 1, corrected = !!fixed[String(e.id)];
      if (n === 1 && !corrected) {
        if (e.kind === 'courier' && !e.note) return;
        if (e.kind === 'dispatched' && near(e.at, t.dispatchedAt, 10) && (!e.note || String(e.note) === String(t.note || ''))) return;
        if (e.kind === 'delivered' && near(e.at, t.deliveredAt, 10) && !e.note) return;
      }
      out.push({ id: e.id || null, at: e.at || null, text: stepText(e), kind: e.kind, parcel: n, corrected: corrected,
                 correction: e.kind === 'correction', from: e.from === 'courier' ? 'courier' : 'shop',
                 url: e.kind === 'courier' && n > 1 ? trackLink(e.url) : '' });
    });
    return out.reverse();
  }
  /* The lines, as a list (null when there are none). cls: the list's
     classes; pre: each part's class prefix; limit: how many to show before
     "Show all" (none: every one). */
  function historyList(lines, cls, pre, limit) {
    if (!lines || !lines.length) return null;
    var list = el('ul', cls);
    list.setAttribute('aria-label', 'Delivery steps');
    function line(x) {
      var li = el('li', x.corrected ? 'is-corrected' : (x.correction ? 'is-correction' : null));
      li.appendChild(el('span', pre + '-at', x.at ? when(x.at) : ''));
      var tx = el('span', pre + '-txt', x.text);
      if (x.corrected) tx.appendChild(el('span', pre + '-fix', ' (corrected)'));
      if (x.from === 'courier') tx.appendChild(el('span', pre + '-from', ' \u00b7 from the courier'));
      li.appendChild(tx);
      if (x.url) {
        var a = el('a', pre + '-track', 'Track parcel ' + x.parcel);
        a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
        li.appendChild(a);
      }
      return li;
    }
    var first = limit && lines.length > limit + 1 ? lines.slice(0, limit) : lines;
    first.forEach(function (x) { list.appendChild(line(x)); });
    if (first.length < lines.length) {
      var more = el('li', pre + '-more');
      var b = el('button', 'btn btn-outline btn-sm', 'Show all ' + lines.length + ' steps');
      b.type = 'button';
      b.addEventListener('click', function () {
        list.removeChild(more);
        lines.slice(first.length).forEach(function (x) { list.appendChild(line(x)); });
      });
      more.appendChild(b);
      list.appendChild(more);
    }
    return list;
  }

  /* "23 Nov 2026, 10:30", in the customer's own time. */
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function when(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' +
      ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  /* The word on the order's badge. Orders the till never rang up keep the
     words they always had. */
  function headline(p) {
    var s = p.status;
    if (s === 'cancelled') return 'Cancelled';
    if (s === 'completed') return 'Completed';
    if (s === 'delivered') return p.fulfilment === 'collection' ? LABELS.collected : LABELS.delivered;
    if (s === 'dispatched') return LABELS.onway;
    if (s === 'ready') return LABELS.ready;
    if (s === 'confirmed' && p.rungUp) return LABELS.preparing;
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  /* The badge's own class: Preparing reads as its own state. */
  function badgeClass(p) {
    return 'is-' + (p.status === 'confirmed' && p.rungUp ? 'preparing' : p.status);
  }

  /* The four steps, each done or not, with its date. */
  function steps(p) {
    var collect = p.fulfilment === 'collection';
    var s = p.status;
    var gone = s === 'dispatched' || s === 'ready' || s === 'delivered';
    return [
      { key: 'placed', label: LABELS.placed, at: p.paidAt, done: true },
      { key: 'preparing', label: LABELS.preparing, at: p.preparingAt, done: true, now: s === 'confirmed' },
      collect
        ? { key: 'ready', label: LABELS.ready, at: p.readyAt, done: s === 'ready' || s === 'delivered', now: s === 'ready',
            note: s === 'ready' ? p.note : null }
        : { key: 'onway', label: LABELS.onway, at: p.dispatchedAt, done: s === 'dispatched' || s === 'delivered',
            now: s === 'dispatched', note: gone ? p.note : null },
      { key: 'delivered', label: collect ? LABELS.collected : LABELS.delivered, at: p.deliveredAt,
        done: s === 'delivered', now: s === 'delivered', by: s === 'delivered' ? BY[p.deliveredBy] || '' : '' }
    ];
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }

  /* Draw the steps, what happens next, a refund, and the two buttons.
     opts.money(v)        the shop's money, as the page shows it
     opts.onConfirm()     a promise of the database's answer
     opts.onExtend()      the same, for more time
     opts.after(answer, words)  once either has answered: the page redraws,
                          and shows the words on the order drawn again
     opts.message         those words, on the order drawn again
     opts.steps           false: no steps of its own (build 100: the page
                          shows the order's timeline above it instead) */
  function draw(host, p, opts) {
    opts = opts || {};
    var box = el('div', 'pg');
    var list = el('ol', 'pg-steps');
    if (opts.steps === false) list.hidden = true;
    steps(p).forEach(function (st) {
      var li = el('li', 'pg-step' + (st.done ? ' done' : '') + (st.now ? ' now' : ''));
      li.setAttribute('data-step', st.key);
      li.appendChild(el('span', 'pg-dot'));
      var t = el('div', 'pg-txt');
      t.appendChild(el('b', null, st.label));
      if (st.done && st.at) t.appendChild(el('span', 'pg-at', ' ' + when(st.at)));
      if (st.by) t.appendChild(el('span', 'pg-by', ' · ' + st.by));
      if (st.note) t.appendChild(el('div', 'pg-note', st.note));
      li.appendChild(t);
      list.appendChild(li);
    });
    if (opts.steps !== false) box.appendChild(list);
    var shipped = shipBlock(p);
    if (shipped) box.appendChild(shipped);

    if (p.status === 'dispatched' && p.autoAt) {
      box.appendChild(el('p', 'pg-auto', 'It will be marked delivered on ' + when(p.autoAt) +
        ' unless you confirm first.'));
    }
    var ex = p.extend || {};
    if (p.status === 'dispatched' && p.autoAt) {
      box.appendChild(el('p', 'pg-more', ex.can
        ? 'Not arrived yet? You can ask for ' + ex.days + ' more days' +
          (ex.left === 1 ? ', once more.' : ', ' + ex.left + ' times.')
        : 'More time has been given as often as it can be. If it has not arrived, please contact the shop.'));
    }
    if (p.refund) {
      var money = opts.money || function (v) { return String(v); };
      box.appendChild(el('p', 'pg-refund', (p.refund.state === 'part' ? 'Part refunded: ' : 'Refunded: ') +
        money(p.refund.amount) + (p.refund.at ? ' on ' + when(p.refund.at) : '') +
        (p.refund.ref ? ' (reference ' + p.refund.ref + ')' : '') + '.'));
    }

    var msg = el('p', 'pg-msg');
    if (opts.message) { msg.textContent = opts.message; msg.className = 'pg-msg ok'; }
    if (p.status === 'dispatched' && (opts.onConfirm || opts.onExtend)) {
      var acts = el('div', 'pg-acts');
      var mk = function (label, cls, fn, done) {
        var b = el('button', 'btn btn-sm ' + cls, label);
        b.type = 'button';
        b.addEventListener('click', function () {
          var all = acts.querySelectorAll('button');
          for (var i = 0; i < all.length; i++) all[i].disabled = true;
          msg.textContent = 'One moment…'; msg.className = 'pg-msg busy';
          Promise.resolve().then(fn).then(function (r) {
            if (r && r.ok) {
              var said = done(r);
              if (opts.after) { opts.after(r, said); return; }
              msg.textContent = said; msg.className = 'pg-msg ok';
              return;
            }
            msg.textContent = sorry(r && r.why); msg.className = 'pg-msg err';
            for (var j = 0; j < all.length; j++) all[j].disabled = false;
          }, function () {
            msg.textContent = sorry('offline'); msg.className = 'pg-msg err';
            for (var j = 0; j < all.length; j++) all[j].disabled = false;
          });
        });
        return b;
      };
      if (opts.onConfirm) acts.appendChild(mk('Confirm delivery', 'btn-gold pg-confirm', opts.onConfirm, function () {
        return 'Thank you. Your order is marked delivered.';
      }));
      if (opts.onExtend && ex.can) acts.appendChild(mk('Ask for more time', 'btn-outline pg-extend', opts.onExtend, function (r) {
        var np = (r && r.progress) || {};
        return 'Done: ' + ex.days + ' more days. It will now be marked delivered on ' + when(np.autoAt) + '.';
      }));
      box.appendChild(acts);
    }
    box.appendChild(msg);
    host.appendChild(box);
    return box;
  }

  /* ---------------------------------------------------------------------
     BUILD 100 · THE ORDER'S TIMELINE (PLAN-CUSTOMER-APP, section 6.3:
     example 2's idea, in the shop's own colours). One line for each step
     the order has passed or still has to pass, each with its date and
     time where the order records one, the step it has reached marked
     (aria-current, a ring and the word Now: not colour alone), and a
     sentence under that one. Everything comes from what the order already
     records; nothing is guessed, and a step with no date of its own shows
     none:
       Placed                 when it was placed
       Confirmed              dated by the first payment, online or at
                              the till (a payment is taken only for a
                              confirmed order); a confirmation on
                              WhatsApp has no date of its own
       Paid                   only where a payment is recorded, or the
                              order is paid online (a payment at the shop
                              that nobody recorded is not shown as owing)
       On its way             when it left, or Ready to collect; left out
                              of an order that reached the customer without
                              that step being recorded
       Delivered, Collected   when, and who said so
       Completed              when the till completed it, and only then:
                              no order is shown a step it may never reach
     A cancelled order: Placed, then Cancelled.

     t: { status, fulfilment, createdAt, paid, paidAt, online, rungUp,
          confirmedAt, dispatchedAt, readyAt, deliveredAt, deliveredBy,
          completedAt, cancelledAt, note } (fromLink and the account page's
          own reading make it). */
  function timelineSteps(t) {
    t = t || {};
    var s = t.status || 'pending', collect = t.fulfilment === 'collection';
    var completed = s === 'completed', reached = s === 'delivered' || completed;
    var out = [{ key: 'placed', label: 'Placed', at: t.createdAt || null, done: true }];
    if (s === 'cancelled') {
      out.push({ key: 'cancelled', label: 'Cancelled', at: t.cancelledAt || null, done: true, stop: true });
    } else {
      var confirmed = s !== 'pending' || !!t.rungUp || !!t.paid;
      out.push({ key: 'confirmed', label: 'Confirmed', at: confirmed ? (t.confirmedAt || null) : null, done: confirmed });
      if (t.online || t.paid) out.push({ key: 'paid', label: 'Paid', at: t.paid ? (t.paidAt || null) : null, done: !!t.paid });
      var gone = collect ? (s === 'ready' || !!t.readyAt) : (s === 'dispatched' || !!t.dispatchedAt);
      if (gone || !reached) {
        out.push(collect
          ? { key: 'ready', label: 'Ready to collect', at: t.readyAt || null, done: gone || reached, note: gone ? t.note : null }
          : { key: 'onway', label: 'On its way', at: t.dispatchedAt || null, done: gone || reached, note: gone ? t.note : null });
      }
      out.push({ key: 'delivered', label: collect ? 'Collected' : 'Delivered', at: t.deliveredAt || null, done: reached,
                 by: reached ? (BY[t.deliveredBy] || '') : '' });
      /* Completed is the till's word for an order finished at the shop. An
         order is not shown a Completed step it may never reach: the steps
         end at Delivered or Collected unless the shop has completed it. */
      if (completed) out.push({ key: 'completed', label: 'Completed', at: t.completedAt || null, done: true });
    }
    var last = -1;
    out.forEach(function (x, i) { if (x.done) last = i; });
    if (last > -1) out[last].now = true;
    return out;
  }

  /* What the step reached means, for the private link, which has no
     sentence of its own (the account page passes its own). */
  function sayFor(t) {
    var s = (t && t.status) || 'pending', collect = t && t.fulfilment === 'collection';
    if (s === 'cancelled') return 'This order was cancelled.';
    if (s === 'completed') return 'Completed. Nothing is left to do.';
    if (s === 'delivered') return collect ? 'You have collected it.' : 'Delivered.';
    if (s === 'dispatched') return 'On its way to you.';
    if (s === 'ready') return 'Ready for you to collect at the shop.';
    if (s === 'confirmed') return t.rungUp ? 'Paid, and we are getting it ready' + (collect ? ' for you to collect.' : ' to send.')
                                           : 'We have confirmed your order.';
    return t && t.paid ? 'Paid. We are getting it ready.' : 'We have your order, and will confirm it with you.';
  }

  /* The earlier of two times (either may be missing). */
  function earlier(a, b) {
    var x = Date.parse(a || ''), y = Date.parse(b || '');
    if (isNaN(x)) return isNaN(y) ? null : b;
    if (isNaN(y)) return a;
    return y < x ? b : a;
  }

  /* The private link's answer (order_progress_link: order and progress)
     in the timeline's shape. Confirmed: as on the account's page, the
     first payment (online, or at the till), since no order records
     when it was confirmed. */
  function fromLink(order, p) {
    order = order || {}; p = p || {};
    var status = p.status || 'pending';
    return {
      status: status,
      fulfilment: p.fulfilment === 'collection' ? 'collection' : 'delivery',
      createdAt: order.createdAt || null,
      paid: !!p.paidAt, paidAt: p.paidAt || null, online: false,
      rungUp: !!p.rungUp,
      confirmedAt: earlier(p.paidAt, p.preparingAt),
      dispatchedAt: p.dispatchedAt || null, readyAt: p.readyAt || null,
      deliveredAt: p.deliveredAt || null, deliveredBy: p.deliveredBy || null,
      completedAt: status === 'completed' && !p.deliveredAt ? (p.preparingAt || null) : null,
      cancelledAt: null,
      note: p.note || null
    };
  }

  /* opts.say: the sentence under the step reached (sayFor otherwise). */
  function timeline(host, t, opts) {
    opts = opts || {};
    var list = el('ol', 'otl');
    list.setAttribute('aria-label', 'Where your order is');
    var stepsNow = timelineSteps(t);
    stepsNow.forEach(function (st) {
      var li = el('li', 'otl-step' + (st.done ? ' done' : ' todo') + (st.now ? ' now' : '') + (st.stop ? ' stop' : ''));
      li.setAttribute('data-step', st.key);
      if (st.now) li.setAttribute('aria-current', 'step');
      var dot = el('span', 'otl-dot');
      dot.setAttribute('aria-hidden', 'true');
      li.appendChild(dot);
      var tx = el('div', 'otl-txt');
      var row = el('div', 'otl-row');
      row.appendChild(el('b', null, st.label));
      if (st.now) row.appendChild(el('span', 'otl-now', 'Now'));
      else if (!st.done) row.appendChild(el('span', 'otl-later', 'Still to come'));
      tx.appendChild(row);
      var at = st.done && st.at ? when(st.at) : '';
      if (at || st.by) tx.appendChild(el('span', 'otl-at', at + (at && st.by ? ' · ' : '') + (st.by || '')));
      if (st.note) tx.appendChild(el('p', 'otl-note', String(st.note)));
      if (st.now) {
        var said = opts.say != null ? String(opts.say) : sayFor(t);
        if (said) tx.appendChild(el('p', 'otl-say', said));
      }
      li.appendChild(tx);
      list.appendChild(li);
    });
    if (host) host.appendChild(list);
    return list;
  }

  function sorry(why) {
    if (why === 'no_more_time') return 'More time has been given as often as it can be. Please contact the shop.';
    if (why === 'not_on_its_way') return 'This order is no longer on its way, so there is nothing to confirm. Reload to see where it is.';
    if (why === 'signin') return 'Please sign in again, then try once more.';
    if (why === 'not_found') return 'This order could not be found.';
    return 'That did not go through. Check the internet and try again.';
  }

  window.VBP_PROGRESS = { LABELS: LABELS, fromRow: fromRow, steps: steps, headline: headline,
                          badgeClass: badgeClass, when: when, draw: draw, sorry: sorry, trackLink: trackLink,
                          // build 100
                          timeline: timeline, timelineSteps: timelineSteps, fromLink: fromLink, sayFor: sayFor,
                          // build 103
                          stepText: stepText, historyLines: historyLines, historyList: historyList,
                          // build 104
                          stepWord: stepWord };
})();
