/* =====================================================================
   Vaultique Boutique Point - customer accounts
   ---------------------------------------------------------------------
   Signing in, the account panel, saved addresses, and the wishlist that
   follows the person who made it.

   Kept out of app.js on purpose. The storefront is already long, and
   none of this exists at all for a shop with accounts switched off: with
   no Supabase client and no account settings, everything below is inert
   and the shop behaves exactly as it did before.

   What signing in does NOT do
   ---------------------------
   It gives a customer power over their own rows and nothing else.
   supabase-setup.sql keeps an admins table, and every rule that guards
   the shop's own data asks whether this user is in it. Before that file
   was rewritten, being signed in was enough to read the bank details.

   Guests are first class
   ----------------------
   A guest can buy, keep a wishlist and be remembered on their own
   device, because most people will never make an account and the shop
   should not punish them for it. Signing in adds; it does not gate.
   ===================================================================== */
(function () {
  'use strict';

  var api = {
    ready: false,
    user: null,          // { id, email, emailConfirmed }
    profile: null,       // row from customers
    settings: null,      // Settings > Customer Accounts
    addresses: [],
    /* Back from a "set a new password" email: signed in by the link, and
       asked for the new password before anything else. Read from the
       address now, because the client tidies its part of it away. */
    recovering: (function () {
      try {
        return /[?&]reset=1(&|$)/.test(location.search) ||
               /(^#|&)type=recovery(&|$)/.test(location.hash);
      } catch (e) { return false; }
    }())
  };

  var sb = null;
  var listeners = [];

  function tell() {
    listeners.forEach(function (fn) { try { fn(api); } catch (e) {} });
  }

  /* ---- what the shop has decided ------------------------------------ */

  function enabled() { return !!(api.settings && api.settings.accountsEnabled); }
  function canRegister() {
    return enabled() && (api.settings.registration || 'open') === 'open';
  }
  function guestsMayBuy() {
    /* Defaults to yes. A shop that has never opened the section lets
       everybody buy, which is how it ran before accounts existed. */
    return !api.settings || api.settings.guestCheckout !== false;
  }
  function needsVerifiedEmail() {
    return enabled() && api.settings.emailVerification !== false;
  }
  function signedIn() { return !!api.user; }

  /* Whether this person may reach the WhatsApp step at all. A guest may
     unless the shop has said otherwise; a customer always may once their
     email is confirmed. */
  function mayCheckout() {
    if (!enabled()) return true;
    if (signedIn()) {
      if (needsVerifiedEmail() && !api.user.emailConfirmed) return false;
      return true;
    }
    return guestsMayBuy();
  }
  function whyNotCheckout() {
    if (mayCheckout()) return '';
    if (signedIn()) return 'Please confirm your email address first — check your inbox.';
    return 'Please sign in to check out.';
  }

  /* ---- passwords ----------------------------------------------------
     Supabase enforces its own minimum on the server. Everything here can
     only ever be stricter, and says what it wants before somebody
     submits rather than after. */
  function passwordProblem(pw) {
    var s = api.settings || {};
    var min = Number(s.passwordMinLength);
    if (!isFinite(min) || min < 6) min = 8;
    if (!pw || pw.length < min) return 'Use at least ' + min + ' characters.';
    if (s.passwordNeedsNumber && !/[0-9]/.test(pw)) return 'Include at least one number.';
    if (s.passwordNeedsSymbol && !/[^A-Za-z0-9]/.test(pw)) return 'Include at least one symbol.';
    return '';
  }

  /* ---- the session --------------------------------------------------- */

  function readUser(u) {
    if (!u) return null;
    var meta = (u.user_metadata && typeof u.user_metadata === 'object') ? u.user_metadata : {};
    return {
      id: u.id,
      email: u.email || '',
      /* Supabase spells this differently between versions; both are read
         so a confirmed customer is never told to confirm again. */
      emailConfirmed: !!(u.email_confirmed_at || u.confirmed_at),
      /* BUILD 98 · for the greeting (greeting(), below): when the account
         was made and confirmed, when it first came to the portal, and the
         name given at sign-up. */
      createdAt: String(u.created_at || ''),
      confirmedAt: String(u.email_confirmed_at || u.confirmed_at || ''),
      portalSince: typeof meta.portal_since === 'string' ? meta.portal_since : '',
      metaName: typeof meta.name === 'string' ? meta.name : ''
    };
  }

  function loadProfile() {
    if (!sb || !api.user) { api.profile = null; api.addresses = []; return Promise.resolve(); }
    return Promise.all([
      sb.from('customers').select('*').eq('id', api.user.id).maybeSingle(),
      sb.from('customer_addresses').select('*').eq('customer_id', api.user.id)
        .order('is_default', { ascending: false })
    ]).then(function (r) {
      api.profile = (r[0] && r[0].data) || null;
      api.addresses = (r[1] && r[1].data) || [];
      /* First sign-in on a device the shop has never seen: give them a
         row so a wishlist and a name have somewhere to live. */
      if (!api.profile) {
        return sb.from('customers')
          .upsert({ id: api.user.id, updated_at: new Date().toISOString() }, { onConflict: 'id' })
          .then(function () {
            api.profile = { id: api.user.id, wishlist: [] };
          }, function () {});
      }
    }, function () {});
  }

  /* The settings are known before the Supabase client is: the client is
     fetched over the network and the router runs long before it arrives.
     Taking them separately means enabled() tells the truth from the first
     moment, so #/account is not answered with the home page while a
     library downloads. */
  function configure(settings) {
    api.settings = settings || null;
    tell();
  }

  function start(client, settings) {
    sb = client || null;
    if (settings) api.settings = settings;

    if (!sb || !enabled()) { api.ready = true; tell(); return Promise.resolve(api); }

    return sb.auth.getSession().then(function (res) {
      var session = res && res.data && res.data.session;
      api.user = readUser(session && session.user);
      api.token = (session && session.access_token) || null;
      return loadProfile();
    }, function () {})
    .then(function () {
      api.ready = true;
      tell();
      /* A confirmation link brings them back signed in; a sign-out in
         another tab should not leave this one looking signed in. */
      try {
        sb.auth.onAuthStateChange(function (_e, session) {
          if (_e === 'PASSWORD_RECOVERY') api.recovering = true;
          var was = api.user && api.user.id;
          api.user = readUser(session && session.user);
          api.token = (session && session.access_token) || null;
          if (was && !api.user) forgetFirstVisit(was);
          if ((api.user && api.user.id) === was) { tell(); return; }
          loadProfile().then(tell);
        });
      } catch (e) {}
      return api;
    });
  }

  /* ---- signing up, in and out ---------------------------------------- */

  /* The website's own sign-up (netlify/functions/account-signup.js): it
     makes the account and sends the confirm link through the shop's own
     email. Resolves null when that function is not there or not set up,
     and the caller then uses Supabase's own way. */
  var SIGNUP_FN = '/.netlify/functions/account-signup';
  function viaSite(payload) {
    if (typeof fetch !== 'function') return Promise.resolve(null);
    return fetch(SIGNUP_FN, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    }).then(function (res) {
      if (res.status === 404 || res.status === 405) return null;
      return res.json().catch(function () { return null; }).then(function (b) {
        /* Not this function's answer (a page, or nothing): not here. */
        if (!b || typeof b !== 'object' || b.fallback) return null;
        if (!res.ok) {
          if (!b.error) return null;
          var e = new Error(b.error);
          e.waiting = !!b.waiting; e.site = true;
          throw e;
        }
        if (payload.action === 'signup' && !b.created) return null;
        if (payload.action === 'resend' && !b.message) return null;
        return b;
      });
    }, function () { return null; });
  }

  function signUp(email, password, name) {
    if (!sb) return Promise.reject(new Error('Accounts are not available.'));
    if (!canRegister()) return Promise.reject(new Error('New accounts are closed at the moment.'));
    var bad = passwordProblem(password);
    if (bad) return Promise.reject(new Error(bad));
    var to = String(email || '').trim();

    return viaSite({ action: 'signup', email: to, password: password, name: String(name || '').trim() })
      .then(function (r) {
        if (!r) return supabaseSignUp(to, password, name);
        if (r.confirm) return { signedIn: false, confirm: true, emailed: r.emailed !== false, note: r.error || '' };
        /* No confirmation asked for: the account is ready, so sign in. */
        return signIn(to, password).then(function () {
          if (name) return saveProfile({ name: name });
        }).then(function () { return { signedIn: true }; });
      });
  }

  /* Supabase's own sign-up, which also sends its own confirm email. */
  function supabaseSignUp(email, password, name) {
    return sb.auth.signUp({
      email: email,
      password: password,
      options: {
        /* When they agreed, kept on the account itself, so the shop can
           show it was given. */
        data: { name: String(name || '').trim(), consent_at: new Date().toISOString() },
        emailRedirectTo: confirmLanding()
      }
    }).then(function (r) {
      if (r.error) throw r.error;
      var u = readUser(r.data && r.data.user);
      /* With email confirmation on, Supabase returns the user but no
         session. That is not a failure: they have an account and need to
         click a link. */
      if (r.data && r.data.session) {
        api.user = u;
        return loadProfile().then(function () {
          if (name) return saveProfile({ name: name });
        }).then(function () { tell(); return { signedIn: true }; });
      }
      return { signedIn: false, confirm: true };
    });
  }

  /* Where the link in the "confirm your email" message brings them back.
     Supabase only follows it if the address is allowed in its URL
     Configuration; otherwise it uses the Site URL there. */
  function confirmLanding() { return location.origin + (window.VBP_BASE || '/') + 'account'; }

  /* The confirm link, sent again. Supabase answers the same whether or not
     the address has an account, so nothing is given away. */
  function resendLink(email) {
    if (!sb) return Promise.reject(new Error('Accounts are not available.'));
    var to = String(email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return Promise.reject(new Error('Enter your email address first.'));
    return viaSite({ action: 'resend', email: to }).then(function (r) {
      if (r) return true;
      if (!sb.auth.resend) throw new Error('Please try creating the account again.');
      return sb.auth.resend({ type: 'signup', email: to, options: { emailRedirectTo: confirmLanding() } })
        .then(function (x) { if (x && x.error) throw x.error; return true; });
    });
  }

  /* A "send the link again" button, quiet for a minute after each send. */
  function resendButton(getEmail, msg) {
    var b = el('button', 'ac-link ac-resend', 'Send the link again');
    b.type = 'button';
    b.addEventListener('click', function () {
      say(msg, 'Sending…', 'busy'); b.disabled = true;
      resendLink(getEmail()).then(function () {
        say(msg, 'Sent again. Check your inbox and the spam or junk folder. It can take a few minutes.', 'ok');
        setTimeout(function () { b.disabled = false; }, 60000);
      }, function (e) { b.disabled = false; say(msg, friendly(e), 'err'); });
    });
    return b;
  }

  function signIn(email, password) {
    if (!sb) return Promise.reject(new Error('Accounts are not available.'));
    return sb.auth.signInWithPassword({
      email: String(email || '').trim(), password: password
    }).then(function (r) {
      if (r.error) throw r.error;
      api.user = readUser(r.data && r.data.user);
      return loadProfile().then(function () { tell(); return api; });
    });
  }

  /* BUILD 86 · Signing out is this device only, unless asked otherwise.
     Until build 86 it was every device: the Supabase library's own default
     is 'global', so signing out on a laptop also signed the customer out on
     their phone. 'others' keeps this device signed in; 'global' is every
     one, this included. Resolves { ok }: whether Supabase heard it. This
     device is signed out either way (the library forgets the session even
     when the server cannot be reached), except for 'others'. */
  function signOut(scope) {
    if (!sb) return Promise.resolve({ ok: true });
    var how = (scope === 'global' || scope === 'others') ? scope : 'local';
    /* BUILD 104 · this browser is not told about the orders of an account
       signed out of it; signing out everywhere, no phone is. */
    var first = how === 'others' ? Promise.resolve() : ouForget(how === 'global');
    return first.then(function () { return sb.auth.signOut({ scope: how }); }).then(function (r) {
      if (how !== 'others') {
        forgetFirstVisit(api.user && api.user.id);
        api.user = null; api.profile = null; api.addresses = []; api.token = null;
        tell();
      }
      return { ok: !(r && r.error) };
    }, function () { return { ok: false }; });
  }

  function resetPassword(email) {
    if (!sb) return Promise.reject(new Error('Accounts are not available.'));
    if (api.settings && api.settings.passwordReset === false) {
      return Promise.reject(new Error('Password reset is not available. Please message us.'));
    }
    /* A real address with ?reset=1, not #/account: Supabase puts its own
       part of the link after a #, and two #s in one address broke it. */
    return sb.auth.resetPasswordForEmail(String(email || '').trim(), {
      redirectTo: location.origin + (window.VBP_BASE || '/') + 'account?reset=1'
    }).then(function (r) {
      if (r && r.error) throw r.error;
      return true;
    });
  }

  function changePassword(pw) {
    if (!sb || !api.user) return Promise.reject(new Error('Please sign in first.'));
    var bad = passwordProblem(pw);
    if (bad) return Promise.reject(new Error(bad));
    return sb.auth.updateUser({ password: pw }).then(function (r) {
      if (r.error) throw r.error;
      return true;
    });
  }

  /* ---- the profile ---------------------------------------------------- */

  function saveProfile(patch) {
    if (!sb || !api.user) return Promise.reject(new Error('Please sign in first.'));
    var row = { id: api.user.id, updated_at: new Date().toISOString() };
    for (var k in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, k)) row[k] = patch[k];
    }
    return sb.from('customers').upsert(row, { onConflict: 'id' }).then(function (r) {
      if (r.error) throw r.error;
      api.profile = api.profile || {};
      for (var k2 in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, k2)) api.profile[k2] = patch[k2];
      }
      tell();
      return api.profile;
    });
  }

  /* ---- addresses ------------------------------------------------------ */

  function addressesOn() {
    return enabled() && signedIn() && api.settings.savedAddresses !== false;
  }
  function addressLimit() {
    var n = Number(api.settings && api.settings.maxAddresses);
    return (isFinite(n) && n > 0) ? n : 5;
  }

  function saveAddress(a) {
    if (!addressesOn()) return Promise.reject(new Error('Saved addresses are not available.'));
    if (!a.id && api.addresses.length >= addressLimit()) {
      return Promise.reject(new Error('You can save up to ' + addressLimit() + ' addresses.'));
    }
    var row = {
      customer_id: api.user.id,
      label: a.label || '', recipient: a.recipient || '', phone: a.phone || '',
      address: a.address || '', city: a.city || '', is_default: !!a.is_default
    };
    if (a.id) row.id = a.id;

    /* One default, or none. Two would leave the checkout choosing
       arbitrarily between them. */
    var first = row.is_default
      ? sb.from('customer_addresses').update({ is_default: false }).eq('customer_id', api.user.id)
      : Promise.resolve();

    return Promise.resolve(first)
      .then(function () {
        return a.id
          ? sb.from('customer_addresses').update(row).eq('id', a.id)
          : sb.from('customer_addresses').insert(row);
      })
      .then(function (r) { if (r && r.error) throw r.error; return loadProfile(); })
      .then(function () { tell(); return api.addresses; });
  }

  function deleteAddress(id) {
    if (!addressesOn()) return Promise.resolve();
    return sb.from('customer_addresses').delete().eq('id', id)
      .then(function () { return loadProfile(); })
      .then(function () { tell(); });
  }

  function defaultAddress() {
    for (var i = 0; i < api.addresses.length; i++) {
      if (api.addresses[i].is_default) return api.addresses[i];
    }
    return api.addresses[0] || null;
  }

  /* ---- the wishlist ---------------------------------------------------
     The device keeps one and the account keeps one. On signing in they
     are merged rather than one overwriting the other: a customer who
     saved three pieces on their phone and two on a laptop should end up
     with five, not with whichever they signed in from last. */

  function wishlistFollows() {
    return enabled() && signedIn() && api.settings.wishlistFollowsAccount !== false;
  }

  function mergeWishlist(local) {
    if (!wishlistFollows()) return Promise.resolve(local || []);
    var mine = (api.profile && Array.isArray(api.profile.wishlist)) ? api.profile.wishlist : [];
    var out = mine.slice();
    (local || []).forEach(function (sku) { if (out.indexOf(sku) < 0) out.push(sku); });

    var changed = out.length !== mine.length;
    if (!changed) return Promise.resolve(out);
    return saveProfile({ wishlist: out }).then(function () { return out; },
                                              function () { return out; });
  }

  function pushWishlist(list) {
    if (!wishlistFollows()) return Promise.resolve();
    return saveProfile({ wishlist: list || [] }).then(function () {}, function () {});
  }

  /* ---- closing an account ---------------------------------------------
     BUILD 80 · A customer can always erase what identifies them, login and
     all. Until build 80 this ran here, in the browser: the profile and the
     addresses went and the orders lost their owner, but the login stayed,
     because removing one needs the website's service key, which no browser
     may ever hold. So the customer could sign in again with the same email
     and password, and the account seemed never to have closed.

     Now the website's own function does it (netlify/functions/
     account-delete.js), on the customer's own sign-in: the login goes, and
     the database takes the profile, the addresses and the rewards link with
     it; the orders stay, without their owner, as before. A login that is
     also one of the shop's administrators is refused there, and so is
     everything when Settings > Customer Accounts says customers may not
     close their account. Nothing is done here by halves: if the function
     cannot do it, nothing is removed and the customer is told why.

     BUILD 102 · and only after a fresh check (confirmIdentity, below): the
     customer proves again who they are, with the password or a passkey,
     and the check's own token goes with the request as "fresh". The
     function closes nothing unless that token is the same login's, signed
     in within the last ten minutes, so a phone left signed in is not
     enough to close the account. */
  var CLOSE_FN = '/.netlify/functions/account-delete';
  function deleteAccount(fresh) {
    if (!sb || !api.user) return Promise.reject(new Error('Please sign in first.'));
    if (api.settings && api.settings.accountDeletion === false) {
      return Promise.reject(new Error('Please message us to close your account.'));
    }
    return Promise.resolve(sb.auth.getSession()).then(function (r) {
      var session = r && r.data && r.data.session;
      var token = session && session.access_token;
      if (!token) throw new Error('Please sign in again, then close your account.');
      return fetch(CLOSE_FN, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fresh: String(fresh || '') })
      });
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (b) {
        if (!res.ok || !b || b.ok !== true) {
          throw new Error((b && b.error) ||
            'Your account could not be closed just now. Nothing has been removed. Please try again, or message us.');
        }
      });
    }, function (e) {
      if (e && e.message && !/fetch|network/i.test(e.message)) throw e;
      throw new Error('Check your connection and try again. Nothing has been removed.');
    }).then(function () {
      /* The login is gone, so signing out here only tidies this browser. */
      return signOut().catch(function () {});
    }).then(function () { return true; });
  }

  /* ---- orders ---------------------------------------------------------
     A row is written when somebody presses Continue, so it records what
     was ASKED FOR, not what the shop agreed to. Every new order is
     pending and the admin confirms or cancels it; the database refuses an
     insert that claims any other status.

     A guest's order carries no customer_id, which is what makes it
     unclaimable later: the rules only let a customer read orders that are
     already theirs.

     Failing to save must never stop the sale. The WhatsApp message is the
     order; this table is a convenience on top of it, and a shop should
     not lose a customer because a write timed out. */

  function historyOn() {
    return enabled() && api.settings.orderHistory !== false;
  }

  /* Recorded by the website's place-order function (build 76).

     The order used to be written from here, through the database's
     place_order, with the prices this page worked out. A browser can be
     made to say anything, so a WhatsApp order could reach the Orders tab
     saying K1 for anything and be added to Sales. Now this says only which
     pieces and how many; the function prices every line from the
     catalogue, the same way an online payment is priced, and writes the
     order with a key no browser holds.

     Who placed it goes with it as this browser's own sign-in, which the
     function checks with Supabase before filing the order under them.

     The reference is made in the database, so two people pressing
     Continue in the same second cannot land on the same one.

     Recorded whether or not customer accounts are switched on. This is
     the shop's own record of what was asked for; `orderHistory` is a
     setting about what an ACCOUNT holds, and it still governs whether a
     customer is shown their own, in myOrders() below. */
  function recordOrder(order) {
    var payload = {
      order: {
        name: order.name || null, phone: order.phone || null,
        email: order.email || null, address: order.address || null,
        notes: order.notes || null,
        instructions: order.fulfilment === 'collection' ? null : (order.instructions || null),   // build 89
        fulfilment: order.fulfilment === 'collection' ? 'collection' : 'delivery'
      },
      /* The name rides along only for a piece the catalogue no longer
         knows, so the shop can still see what was asked for. */
      items: (order.items || []).map(function (it) {
        return { sku: it.sku || null, name: it.name || null, qty: it.qty || 1 };
      }),
      /* Nothing while the shop is open. While it is shut the database
         refuses an order, and this is the owner's way to test one. */
      preview: (typeof renderHooks.previewKey === 'function'
                  ? (renderHooks.previewKey() || null) : null),
      /* BUILD 97 · the ticked box: that it was ticked, and how long before
         sending (netlify/functions/_agreement.js keeps it on the order). */
      agreement: (order.agreement && order.agreement.given === true)
        ? { given: true, ms: typeof order.agreement.ms === 'number' ? order.agreement.ms : null } : null
    };

    function answer(d) {
      if (d && d.id) return { id: d.id, ref: d.ref };
      return { error: new Error('The order was not recorded.') };
    }
    function lost(e) { return { error: e }; }

    var send = renderHooks.placeOrder;
    if (!send) return Promise.resolve(null);
    var token = (sb && signedIn())
      ? Promise.resolve(sb.auth.getSession()).then(function (r) {
          var s = r && r.data && r.data.session;
          return (s && s.access_token) || null;
        }, function () { return null; })
      : Promise.resolve(null);
    return token.then(function (t) { return send(payload, t); }).then(answer, lost);
  }

  var ORDER_COLS = 'id, ref, status, total, currency, fulfilment, created_at, order_items(sku, name, price, qty)';
  /* BUILD 76 · what the till wrote when it rang the order up: the receipt
     the customer can download. supabase-pos-orders.sql adds these columns;
     until it has been run they are not there, and asking for them would
     lose the whole list, so the list is asked for again without them. */
  var RECEIPT_COLS = ', pos_receipt_no, pos_receipt, pos_completed_at';
  /* BUILD 78 · where the order is once the till has rung it up
     (supabase-order-progress.sql). Asked for the same way: until that file
     has been run they are not there, and the list is asked for without them,
     so nothing is lost and no button shows. */
  var PROGRESS_COLS = ', pos_sale_id, ship_note, dispatched_at, ready_at, delivered_at, delivered_by, auto_deliver_at, ' +
    'extend_days, extend_max, extend_used, remind_days, refund_state, refund_amount, refund_ref, refund_note, refund_at, paid_at';
  /* BUILD 86 · what an order's own page shows: where it goes, how it was
     paid, and what it came to (supabase-payments.sql, website 77). Asked
     for the same way: a database without them still lists every order. */
  var DETAIL_COLS = ', address, payment_method, payment_status, pay_channel, goods_total, delivery_fee, paid_amount, updated_at';
  /* BUILD 89 · delivery (supabase-delivery.sql): the customer's own
     instructions, the courier, the tracking number and its link, the shop's
     updates; and the till's invoice number, for the invoice. Asked for the
     same way: a database without them still lists every order. */
  var DELIVERY_COLS = ', delivery_instructions, instructions_at, ship_courier, ship_tracking, ship_tracking_url, ' +
    'ship_updates, pos_invoice_no';

  /* BUILD 103 · each order's tracking history (supabase-tracking.sql),
     read with the orders for the delivery orders that can have one, and
     kept on each as tracking_steps. Before that file, or when it cannot be
     read just now, the orders are exactly as they were. */
  function withTracking(rows) {
    var list = Array.isArray(rows) ? rows : [];
    var ids = list.filter(function (o) {
      return o && o.id && o.fulfilment !== 'collection' && ['pending', 'cancelled'].indexOf(o.status || 'pending') < 0;
    }).slice(0, 200).map(function (o) { return o.id; });
    if (!ids.length || !sb || typeof sb.rpc !== 'function') return Promise.resolve(list);
    return Promise.resolve(sb.rpc('order_tracking_mine', { p_ids: ids })).then(function (r) {
      var got = r && !r.error && r.data && r.data.ok ? r.data.orders : null;
      if (got && typeof got === 'object') {
        list.forEach(function (o) { if (o && Array.isArray(got[o.id])) o.tracking_steps = got[o.id]; });
      }
      return list;
    }, function () { return list; });
  }

  function myOrders() {
    return ordersOnly().then(withTracking);
  }
  function ordersOnly() {
    if (!sb || !signedIn() || !historyOn()) return Promise.resolve([]);
    function ask(cols) {
      var q = sb.from('orders')
        .select(cols)
        .eq('customer_id', api.user.id)
        .order('created_at', { ascending: false });

      /* "Recent" is the shop's own window, so a customer is not shown five
         years of history when the shop meant one. */
      if ((api.settings.historyScope || 'all') === 'recent') {
        var months = Number(api.settings.historyMonths);
        if (isFinite(months) && months > 0) {
          var since = new Date();
          since.setMonth(since.getMonth() - months);
          q = q.gte('created_at', since.toISOString());
        }
      }
      return q;
    }
    function plain() {
      return ask(ORDER_COLS).then(function (r) { return (r && r.data) || []; }, function () { return []; });
    }
    function receipts() {
      return ask(ORDER_COLS + RECEIPT_COLS).then(function (r) {
        if (r && !r.error) return r.data || [];
        return plain();
      }, plain);
    }
    function progress() {
      return ask(ORDER_COLS + RECEIPT_COLS + PROGRESS_COLS).then(function (r) {
        if (r && !r.error) return r.data || [];
        return receipts();
      }, receipts);
    }
    function detail() {
      return ask(ORDER_COLS + RECEIPT_COLS + PROGRESS_COLS + DETAIL_COLS).then(function (r) {
        if (r && !r.error) return r.data || [];
        return progress();
      }, progress);
    }
    return ask(ORDER_COLS + RECEIPT_COLS + PROGRESS_COLS + DETAIL_COLS + DELIVERY_COLS).then(function (r) {
      if (r && !r.error) return r.data || [];
      return detail();
    }, detail);
  }

  /* BUILD 78 · the customer's two buttons, on their own order. The answer is
     the database's; a request that never got there says so. */
  function deliveryStep(fn, id) {
    if (!sb || !signedIn()) return Promise.resolve({ ok: false, why: 'signin' });
    return Promise.resolve(sb.rpc(fn, { p_id: id })).then(function (r) {
      if (r && !r.error && r.data && typeof r.data === 'object') return r.data;
      return { ok: false, why: 'offline' };
    }, function () { return { ok: false, why: 'offline' }; });
  }
  function confirmDelivery(id) { return deliveryStep('order_confirm_delivery', id); }
  function askMoreTime(id) { return deliveryStep('order_extend_delivery', id); }

  /* ---- the receipt, as a PDF ------------------------------------------
     BUILD 76 · The owner: "If the customer has an account, a receipt can
     then appear in a download able manner."

     Written here, by hand, rather than with a PDF library: the site has
     none, and a receipt needs very little of one. One page the width of
     the till's own paper (80 mm), in Courier, the till receipt's own
     typeface, so every column lines up exactly as it does on the paper
     receipt. Courier is one of the fonts every PDF reader carries, so
     nothing is embedded and the file stays a few kilobytes.

     What it says comes from what the till printed (orders.pos_receipt),
     never from this page: the website is not where the sale was made. */
  var PDF_W = 226.77, PDF_MARGIN = 12, PDF_SIZE = 8, PDF_LEAD = 10.5;
  var PDF_COLS = Math.floor((PDF_W - 2 * PDF_MARGIN) / (PDF_SIZE * 0.6));   // 42, as the till's 80 mm paper

  /* Unicode to the PDF's standard WinAnsi letters; anything else is "?". */
  var WIN = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86,
    0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E,
    0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
    0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F,
    0x2212: 0x2D };
  function winText(v) {
    var s = String(v == null ? '' : v), out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c === 9 || c === 10 || c === 13) c = 32;
      /* 0x80 to 0x9F are kept as they are: WinAnsi letters already (a
         second pass over text this has written must not spoil it). */
      if ((c >= 32 && c <= 126) || (c >= 0x80 && c <= 0xFF)) out += String.fromCharCode(c);
      else if (WIN[c]) out += String.fromCharCode(WIN[c]);
      else out += '?';
    }
    return out;
  }
  function pdfEsc(s) { return s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)'); }

  /* Words to lines of at most n letters. A word longer than a line is cut. */
  function wrap(text, n) {
    var words = winText(text).split(' '), lines = [], cur = '';
    words.forEach(function (w) {
      while (w.length > n) { if (cur) { lines.push(cur); cur = ''; } lines.push(w.slice(0, n)); w = w.slice(n); }
      if (!w) return;
      if (!cur) cur = w;
      else if ((cur + ' ' + w).length <= n) cur += ' ' + w;
      else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }
  /* A label on the left and a figure on the right, on one line. */
  function pair(left, right, n) {
    var r = winText(right), l = winText(left);
    if (!r) return wrap(l, n);
    var room = n - r.length - 1;
    if (room < 1) return [l.slice(0, n), r.slice(0, n)];
    if (l.length > room) {
      var first = wrap(l, room);
      var last = first.pop();
      return first.concat([last + new Array(n - last.length - r.length + 1).join(' ') + r]);
    }
    return [l + new Array(n - l.length - r.length + 1).join(' ') + r];
  }
  function centre(text, n) {
    return wrap(text, n).map(function (l) {
      var pad = Math.floor((n - l.length) / 2);
      return new Array(pad + 1).join(' ') + l;
    });
  }

  function receiptMoney(v) {
    var n = Number(v) || 0;
    if (renderHooks.money) return renderHooks.money(n);
    return 'K' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  /* The receipt's lines: [text, bold]. */
  function receiptLines(o) {
    var r = o.pos_receipt || {}, shop = r.shop || {}, n = PDF_COLS, out = [];
    var dash = new Array(n + 1).join('-');
    function add(list, bold) { list.forEach(function (l) { out.push([l, !!bold]); }); }
    if (shop.name) add(centre(String(shop.name).toUpperCase(), n), true);
    if (shop.slogan) add(centre(shop.slogan, n));
    if (shop.address) add(centre(shop.address, n));
    if (shop.contact) add(centre(shop.contact, n));
    if (shop.taxId) add(centre('Tax ID / TPIN: ' + shop.taxId, n));
    if (shop.regNo) add(centre('Reg No: ' + shop.regNo, n));
    add([dash]);
    var when = r.date ? new Date(r.date) : (o.pos_completed_at ? new Date(o.pos_completed_at) : null);
    var whenText = when && !isNaN(when.getTime())
      ? (renderHooks.date ? renderHooks.date(when.toISOString()) : when.toLocaleDateString()) + ' ' +
        ('0' + when.getHours()).slice(-2) + ':' + ('0' + when.getMinutes()).slice(-2)
      : '';
    add(pair(whenText, r.cashier ? 'Cashier: ' + r.cashier : '', n));
    add(pair('Receipt: ' + (r.receiptNo || o.pos_receipt_no || ''), '', n));
    if (r.invoiceNo) add(pair('Invoice: ' + r.invoiceNo, '', n));
    if (r.txnId) add(pair('Transaction ID', r.txnId, n));
    add(pair('Online order: ' + (o.ref || ''), '', n));
    if (r.customer) add(wrap('Customer: ' + r.customer, n));
    add([dash]);
    /* Quantity and price in columns of their own, right-aligned. */
    function col(v, w) { v = winText(v); return v.length >= w ? v : new Array(w - v.length + 1).join(' ') + v; }
    add(pair('Item', col('Qty', 3) + ' ' + col('Price', 12), n));
    (r.lines || []).forEach(function (l) {
      var name = [l.sku, l.name].filter(Boolean).join(' ');
      add(pair(name, col(l.qty == null ? '' : l.qty, 3) + ' ' + col(receiptMoney(l.total), 12), n));
    });
    add([dash]);
    if (r.subtotalNet != null && r.vat != null && Number(r.vatRate)) add(pair('Subtotal (excl. VAT)', receiptMoney(r.subtotalNet), n));
    if (Number(r.discount) > 0) add(pair('Discount', '- ' + receiptMoney(r.discount), n));
    if (r.vat != null && Number(r.vatRate)) add(pair('VAT (' + r.vatRate + '%)', receiptMoney(r.vat), n));
    add(pair('Delivery', receiptMoney(r.delivery || 0), n));
    add(pair('TOTAL', receiptMoney(r.total != null ? r.total : o.total), n), true);
    var pts = r.points || null;
    if (pts && Number(pts.value) > 0.004) {
      add(pair('Points redeemed (' + (pts.points || 0) + ')', '- ' + receiptMoney(pts.value), n));
      add(pair('AMOUNT PAID', receiptMoney(r.amountPaid != null ? r.amountPaid : Math.max(0, (Number(r.total) || 0) - Number(pts.value))), n), true);
    }
    (r.payments || []).forEach(function (p) {
      add(pair(p.method || '', receiptMoney(p.amount), n));
      if (p.ref) add(pair('Ref / Auth', p.ref, n));
    });
    add([dash]);
    if (r.footer) add(centre(r.footer, n), true);
    return out;
  }

  /* The PDF itself, as bytes. Only the parts every reader needs: one page,
     two of the standard fonts, one stream of text. */
  function receiptPdf(o) {
    var lines = receiptLines(o);
    var h = Math.max(300, Math.ceil(2 * PDF_MARGIN + lines.length * PDF_LEAD + 6));
    var y = h - PDF_MARGIN - PDF_SIZE;
    var body = 'BT\n';
    lines.forEach(function (l) {
      body += '/' + (l[1] ? 'F2' : 'F1') + ' ' + PDF_SIZE + ' Tf 1 0 0 1 ' + PDF_MARGIN + ' ' + y.toFixed(2) +
              ' Tm (' + pdfEsc(l[0]) + ') Tj\n';
      y -= PDF_LEAD;
    });
    body += 'ET\n';
    var title = winText('Receipt ' + ((o.pos_receipt && o.pos_receipt.receiptNo) || o.pos_receipt_no || '') + ' ' + (o.ref || ''));
    var objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PDF_W + ' ' + h + '] ' +
        '/Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>',
      '<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream',
      '<< /Title (' + pdfEsc(title) + ') /Producer (Vaultique Boutique Point) >>'
    ];
    var out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', offs = [];
    objs.forEach(function (ob, i) {
      offs.push(out.length);
      out += (i + 1) + ' 0 obj\n' + ob + '\nendobj\n';
    });
    var xref = out.length;
    out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offs.forEach(function (off) { out += ('000000000' + off).slice(-10) + ' 00000 n \n'; });
    out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info 7 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    var bytes = new Uint8Array(out.length);
    for (var i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xFF;
    return bytes;
  }

  function receiptFileName(o) {
    var no = String((o.pos_receipt && o.pos_receipt.receiptNo) || o.pos_receipt_no || o.ref || 'receipt');
    return 'Receipt-' + no.replace(/[^0-9A-Za-z-]+/g, '-') + '.pdf';
  }

  function downloadReceipt(o) {
    var blob = new Blob([receiptPdf(o)], { type: 'application/pdf' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = receiptFileName(o); a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }

  /* ---- BUILD 89 · the invoice, as a PDF ---------------------------------
     The portal plan: "the invoice to download: the platform's invoice, as
     the receipt is today (the platform gives the invoice number already)".

     Made from the same record of the sale as the receipt (what the till
     wrote: orders.pos_receipt), never from this page, and only for an order
     the till gave an invoice number. An A4 page in Helvetica, the shop's
     details at the top left and INVOICE at the right; who it is for; the
     pieces in columns; the totals, VAT and what was paid. Written by hand
     like the receipt: two of the fonts every PDF reader carries, nothing
     embedded, a few kilobytes. Long orders run onto more pages. */
  var A4_W = 595.28, A4_H = 841.89, INV_L = 48, INV_R = A4_W - 48, INV_BOTTOM = 64;
  /* Helvetica and Helvetica-Bold, the width of each letter from space to ~
     in thousandths of the type size (Adobe's metrics for the two fonts every
     reader carries). Any other letter is taken as 556. */
  var HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,
    556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,
    611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,
    556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  var HELV_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,
    556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,
    611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,
    611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  function textWidth(t, bold, size) {
    var s = winText(t), w = 0, table = bold ? HELV_B : HELV;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      w += (c >= 32 && c <= 126) ? table[c - 32] : 556;
    }
    return w * size / 1000;
  }
  /* Words to lines no wider than w points. A word wider than a line is cut. */
  function wrapTo(text, w, bold, size) {
    var words = winText(text).split(' '), lines = [], cur = '';
    words.forEach(function (word) {
      while (word && textWidth(word, bold, size) > w) {
        var cut = word.length;
        while (cut > 1 && textWidth(word.slice(0, cut), bold, size) > w) cut--;
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      if (!word) return;
      var next = cur ? cur + ' ' + word : word;
      if (textWidth(next, bold, size) <= w) cur = next;
      else { if (cur) lines.push(cur); cur = word; }
    });
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }
  function invoiceNo(o) {
    var r = (o && o.pos_receipt) || {};
    return String(o && o.pos_invoice_no || r.invoiceNo || '').trim();
  }
  function invoiceFileName(o) {
    return 'Invoice-' + (invoiceNo(o) || o.ref || 'invoice').replace(/[^0-9A-Za-z-]+/g, '-') + '.pdf';
  }

  /* The pages, each a list of drawing steps: text at a place, or a rule. */
  function invoicePages(o) {
    var r = o.pos_receipt || {}, shop = r.shop || {};
    var pages = [], ops = null, y = 0;
    function page() { ops = []; pages.push(ops); y = A4_H - 56; }
    function text(x, t, size, bold, align, colour) {
      ops.push({ x: x, y: y, t: winText(t), size: size, bold: !!bold, align: align || 'left', colour: colour || null });
    }
    function rule(yy, x1, x2, wgt) { ops.push({ rule: true, y: yy, x1: x1, x2: x2, w: wgt || 0.6 }); }
    page();

    /* The shop, on the left; INVOICE and its numbers, on the right. */
    var top = y, ly = y, ry = y;
    y = ly; text(INV_L, shop.name || '', 15, true); ly -= 19;
    [shop.slogan, shop.address, shop.contact, shop.taxId ? 'TPIN: ' + shop.taxId : '', shop.regNo ? 'Reg. No: ' + shop.regNo : '']
      .filter(Boolean).forEach(function (l) {
        wrapTo(l, 270, false, 9).forEach(function (w) { y = ly; text(INV_L, w, 9); ly -= 12; });
      });
    y = ry; text(INV_R, 'INVOICE', 20, true, 'right', 'navy'); ry -= 26;
    var when = r.date ? new Date(r.date) : (o.pos_completed_at ? new Date(o.pos_completed_at) : null);
    var whenText = when && !isNaN(when.getTime())
      ? (renderHooks.date ? renderHooks.date(when.toISOString()) : when.toLocaleDateString()) : '';
    [['Invoice No.', invoiceNo(o)], ['Date', whenText], ['Receipt No.', r.receiptNo || o.pos_receipt_no || ''],
     ['Online order', o.ref || '']].forEach(function (p) {
      if (!p[1]) return;
      y = ry; text(INV_R - 110, p[0], 9.5, false, 'right'); text(INV_R, p[1], 9.5, true, 'right'); ry -= 13;
    });
    y = Math.min(ly, ry) - 14;
    rule(y + 6, INV_L, INV_R, 0.8);
    y -= 12;

    /* Who it is for, and how it reached them. */
    text(INV_L, 'Bill to', 10, true);
    /* How it reaches the customer, not whether it has: the till rings an
       order for delivery up before it arrives. */
    text(INV_R, o.fulfilment === 'collection' ? 'Collected from the shop' : 'For delivery', 9.5, false, 'right');
    y -= 14;
    var who = [r.customer || o.name, o.fulfilment === 'collection' ? '' : o.address, o.phone, o.email].filter(Boolean);
    who.forEach(function (l) {
      wrapTo(l, 300, false, 9.5).forEach(function (w) { text(INV_L, w, 9.5); y -= 12.5; });
    });
    y -= 12;

    /* The pieces. */
    var C_QTY = 372, C_UNIT = 462;
    function header() {
      rule(y + 11, INV_L, INV_R, 0.8);
      text(INV_L, 'Description', 9.5, true);
      text(C_QTY, 'Qty', 9.5, true, 'right');
      text(C_UNIT, 'Unit price', 9.5, true, 'right');
      text(INV_R, 'Amount', 9.5, true, 'right');
      rule(y - 5, INV_L, INV_R, 0.6);
      y -= 19;
    }
    header();
    (r.lines || []).forEach(function (l) {
      var name = [l.sku, l.name].filter(Boolean).join(' \u00b7 ');
      var qty = l.qty == null ? '' : String(l.qty);
      var unit = l.unit != null ? l.unit : (l.total != null && Number(l.qty) ? Number(l.total) / Number(l.qty) : null);
      var lines = wrapTo(name, C_QTY - 40 - INV_L, false, 9.5);
      if (y - lines.length * 12.5 < INV_BOTTOM + 20) { page(); header(); }
      lines.forEach(function (w, i) {
        text(INV_L, w, 9.5);
        if (i === 0) {
          text(C_QTY, qty, 9.5, false, 'right');
          text(C_UNIT, unit == null ? '' : receiptMoney(unit), 9.5, false, 'right');
          text(INV_R, l.total == null ? '' : receiptMoney(l.total), 9.5, false, 'right');
        }
        y -= 12.5;
      });
      y -= 3;
    });
    rule(y + 8, INV_L, INV_R, 0.6);
    y -= 8;

    /* The totals, on the right. */
    var sums = [];
    var vatOn = r.vat != null && Number(r.vatRate);
    if (r.subtotalNet != null && vatOn) sums.push(['Subtotal (excl. VAT)', receiptMoney(r.subtotalNet)]);
    if (Number(r.discount) > 0) sums.push(['Discount', '- ' + receiptMoney(r.discount)]);
    if (vatOn) sums.push(['VAT (' + r.vatRate + '%)', receiptMoney(r.vat)]);
    sums.push([o.fulfilment === 'collection' ? 'Collection' : 'Delivery', receiptMoney(r.delivery || 0)]);
    var total = r.total != null ? Number(r.total) : Number(o.total) || 0;
    sums.push(['Total', receiptMoney(total), true]);
    var pts = r.points || null, ptsValue = pts && Number(pts.value) > 0.004 ? Number(pts.value) : 0;
    if (ptsValue) sums.push(['Points redeemed (' + (pts.points || 0) + ')', '- ' + receiptMoney(ptsValue)]);
    var paid = r.amountPaid != null ? Number(r.amountPaid)
      : (r.payments || []).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0);
    if (r.amountPaid != null || (r.payments || []).length) {
      sums.push(['Amount paid', receiptMoney(paid)]);
      sums.push(['Balance due', receiptMoney(Math.max(0, Math.round((total - ptsValue - paid) * 100) / 100)), true]);
    }
    if (y - sums.length * 15 - 40 < INV_BOTTOM) { page(); }
    sums.forEach(function (s) {
      text(C_UNIT, s[0], s[2] ? 10.5 : 9.5, !!s[2], 'right');
      text(INV_R, s[1], s[2] ? 10.5 : 9.5, !!s[2], 'right');
      y -= s[2] ? 16 : 13.5;
    });

    /* How it was paid. */
    if ((r.payments || []).length) {
      y -= 8;
      text(INV_L, 'Paid by', 10, true); y -= 14;
      r.payments.forEach(function (p) {
        if (y < INV_BOTTOM + 14) page();
        text(INV_L, [p.method || '', p.ref ? '(Ref ' + p.ref + ')' : ''].filter(Boolean).join(' '), 9.5);
        text(INV_R, receiptMoney(p.amount), 9.5, false, 'right');
        y -= 12.5;
      });
    }

    /* The shop's own closing words, at the foot of the last page. */
    var foot = wrapTo(r.footer || 'Thank you for shopping with us.', INV_R - INV_L, false, 9);
    y = INV_BOTTOM - 6 + (foot.length - 1) * 11.5;
    rule(y + 14, INV_L, INV_R, 0.6);
    foot.forEach(function (l) { text(A4_W / 2, l, 9, false, 'center'); y -= 11.5; });
    return pages;
  }

  function invoicePdf(o) {
    var pages = invoicePages(o);
    var n = pages.length;
    /* 1 catalogue, 2 pages, 3 and 4 the fonts, then each page and its
       contents, then the title. */
    var objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      null,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
    ];
    var kids = [];
    pages.forEach(function (ops, i) {
      var body = '', inText = false;
      ops.forEach(function (op) {
        if (op.rule) {
          body += '0.72 G ' + op.w + ' w ' + op.x1.toFixed(2) + ' ' + op.y.toFixed(2) + ' m ' +
                  op.x2.toFixed(2) + ' ' + op.y.toFixed(2) + ' l S\n';
          return;
        }
        if (!op.t) return;
        var w = textWidth(op.t, op.bold, op.size);
        var x = op.align === 'right' ? op.x - w : op.align === 'center' ? op.x - w / 2 : op.x;
        body += (op.colour === 'navy' ? '0.043 0.122 0.227 rg ' : '0 0 0 rg ') +
                'BT /' + (op.bold ? 'F2' : 'F1') + ' ' + op.size + ' Tf 1 0 0 1 ' + x.toFixed(2) + ' ' + op.y.toFixed(2) +
                ' Tm (' + pdfEsc(op.t) + ') Tj ET\n';
      });
      if (n > 1) {
        body += '0 0 0 rg BT /F1 8 Tf 1 0 0 1 ' + (INV_R - textWidth('Page ' + (i + 1) + ' of ' + n, false, 8)).toFixed(2) +
                ' 30 Tm (' + pdfEsc('Page ' + (i + 1) + ' of ' + n) + ') Tj ET\n';
      }
      var pageNo = objs.length + 1;
      objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + A4_W + ' ' + A4_H + '] ' +
                '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (pageNo + 1) + ' 0 R >>');
      objs.push('<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream');
      kids.push(pageNo + ' 0 R');
    });
    objs[1] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + n + ' >>';
    var title = winText('Invoice ' + invoiceNo(o) + ' ' + (o.ref || ''));
    objs.push('<< /Title (' + pdfEsc(title) + ') /Producer (Vaultique Boutique Point) >>');
    var info = objs.length;
    var out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', offs = [];
    objs.forEach(function (ob, i) {
      offs.push(out.length);
      out += (i + 1) + ' 0 obj\n' + ob + '\nendobj\n';
    });
    var xref = out.length;
    out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offs.forEach(function (off) { out += ('000000000' + off).slice(-10) + ' 00000 n \n'; });
    out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    var bytes = new Uint8Array(out.length);
    for (var i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xFF;
    return bytes;
  }

  function downloadInvoice(o) {
    var blob = new Blob([invoicePdf(o)], { type: 'application/pdf' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = invoiceFileName(o); a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }

  /* ---- BUILD 102 · "Download my personal data", on A4 --------------------
     The owner, 17 December: "check the customer details download, it's
     mediocre. Let the download be on an a4 paper and properly arranged."
     Until now it was the raw data file. Now it is a document to keep or
     print: the shop's name at the top, a list of what is in it with page
     numbers, one section for each kind of record, each with its heading, a
     table where the records are alike (addresses, pieces, payments,
     refunds, alerts), the same words the account pages use, every time in
     the shop's own time, and who it was made for and the page number at
     the foot of every page. Made by hand like the invoice: the two fonts
     every PDF reader carries, nothing embedded, made on the phone itself
     and sent nowhere. The data file (JSON) is still there, a press away,
     for taking the data to another service. */
  var DP_L = 48, DP_R = A4_W - 48, DP_W = DP_R - DP_L, DP_BOTTOM = 68, DP_TOP = A4_H - 76;
  var DP_NAVY = '0.043 0.122 0.227', DP_GOLD = '0.784 0.635 0.290', DP_INK = '0.082 0.125 0.180',
      DP_GREY = '0.380 0.408 0.447', DP_LINE = '0.800 0.808 0.824', DP_PALE = '0.957 0.937 0.890', DP_WHITE = '1 1 1';
  var DP_SECTIONS = ['Your account', 'Your details', 'Your addresses', 'Your orders', 'Payments', 'Refunds',
                     'What you asked of the shop', 'Shopping', 'The newsletter', 'Order updates', 'Chats with us', 'Rewards',
                     'Kept on this device only', 'Not kept against your account'];

  /* A time, in the shop's own time (Settings > General), with the date in
     the shop's date format: the same moment reads the same on any phone. */
  function dpZone() {
    var tz = typeof renderHooks.timezone === 'function' ? renderHooks.timezone() : '';
    return String(tz || '');
  }
  function dpParts(iso) {
    if (!iso) return null;
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    var tz = dpZone();
    if (tz && typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      try {
        var got = {};
        new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric',
                                           hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
          .formatToParts(d).forEach(function (p) { got[p.type] = p.value; });
        if (got.year && got.month && got.day && got.hour != null) {
          return { y: +got.year, m: +got.month, d: +got.day,
                   hh: ('0' + (+got.hour % 24)).slice(-2), mm: ('0' + (+got.minute)).slice(-2) };
        }
      } catch (e) { /* a zone this browser does not know: the phone's own time */ }
    }
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate(),
             hh: ('0' + d.getHours()).slice(-2), mm: ('0' + d.getMinutes()).slice(-2) };
  }
  function dpDay(iso) {
    var p = dpParts(iso);
    if (!p) return '';
    var noon = new Date(p.y, p.m - 1, p.d, 12, 0, 0);    // that day, wherever the phone is
    return renderHooks.date ? renderHooks.date(noon.toISOString()) : noon.toDateString();
  }
  function dpWhen(iso) {
    var p = dpParts(iso);
    return p ? dpDay(iso) + ', ' + p.hh + ':' + p.mm : '';
  }
  function dpStamp(iso) {
    var p = dpParts(iso);
    return p ? p.y + '-' + ('0' + p.m).slice(-2) + '-' + ('0' + p.d).slice(-2) : '';
  }
  function dpZoneName() {
    var tz = dpZone();
    return tz ? tz.split('/').pop().replace(/_/g, ' ') + ' time' : 'the time on this phone';
  }
  /* Letters the PDF's fonts cannot show (emoji, other alphabets) become
     "?". Said in the document when it happens: the data file keeps them. */
  function dpLossy(v) {
    var s = typeof v === 'string' ? v : JSON.stringify(v || '');
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c === 9 || c === 10 || c === 13 || (c >= 32 && c <= 126) || (c >= 0xA0 && c <= 0xFF) || WIN[c]) continue;
      return true;
    }
    return false;
  }
  /* An emoji (with its joiners, skin tones and variation marks) as one "?",
     as a reader would count it, rather than one for each part of it. */
  function dpText(t) {
    return String(t == null ? '' : t).replace(
      /(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF])(?:[\uFE0E\uFE0F\u20E3]|\uD83C[\uDFFB-\uDFFF]|\u200D(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]))*/g, '?');
  }
  function dpWrap(t, w, bold, size) { return wrapTo(dpText(t), w, bold, size); }
  function dpPiece(x) {
    if (x && typeof x === 'object') x = x.sku || x.name || '';
    var sku = String(x == null ? '' : x);
    var p = sku && typeof renderHooks.product === 'function' ? renderHooks.product(sku) : null;
    return p && p.name && p.name !== sku ? p.name + ' (' + sku + ')' : sku;
  }
  function dpMoney(v) { return v == null || v === '' ? '' : receiptMoney(v); }
  function dpList(a) { return (Array.isArray(a) ? a : []).map(function (s) { return String(s == null ? '' : s); }).filter(Boolean).join(', '); }

  var PAY_STATUS = { started: 'Started, not finished', paid: 'Paid', failed: 'Did not go through', expired: 'Timed out',
                     review: 'Being checked', refunded: 'Refunded' };
  var RW_KIND = { link: 'Link my rewards account', join: 'Join the rewards' };
  var RW_STATE = { waiting: 'With the shop', done: 'Done', declined: 'Not accepted' };
  var HOLD_STATE = { promised: 'Kept for this order', rung_up: 'Used at the till', released: 'Given back' };
  var SENDER = { customer: 'You', system: 'Automatic message' };

  /* The pages: each a list of drawing steps (text, a line, a filled box). */
  function dataPages(d, opts) {
    d = d || {};
    opts = opts || {};
    var acct = d.account || {}, det = d.details || {};
    var shop = String(opts.shop || 'Vaultique Boutique Point');
    var made = opts.made || new Date().toISOString();
    var email = String(acct.email || '');
    var who = String(det.name || acct.name_given_at_sign_up || '').trim();
    var pages = [], ops = null, y = 0, fresh = true;
    var cont = '';      // the order, chat or list a new page carries on with

    function put(x, yy, t, size, bold, align, colour) {
      var op = { k: 't', x: x, y: yy, t: winText(dpText(t)), size: size, bold: !!bold, align: align || 'left', colour: colour || DP_INK };
      ops.push(op);
      return op;
    }
    function rule(yy, x1, x2, w, colour) { ops.push({ k: 'r', y: yy, x1: x1, x2: x2, w: w || 0.6, colour: colour || DP_LINE }); }
    function box(x, yy, w, h, colour) { ops.push({ k: 'f', x: x, y: yy, w: w, h: h, colour: colour }); }
    function page() {
      ops = [];
      pages.push(ops);
      fresh = true;
      if (pages.length === 1) {
        box(0, A4_H - 96, A4_W, 96, DP_NAVY);
        box(0, A4_H - 99, A4_W, 3, DP_GOLD);
        put(DP_L, A4_H - 50, shop, 18, true, 'left', DP_WHITE);
        put(DP_L, A4_H - 70, 'YOUR PERSONAL DATA', 9, true, 'left', DP_GOLD);
        if (email) put(DP_R, A4_H - 50, email, 9.5, false, 'right', DP_WHITE);
        put(DP_R, A4_H - 66, 'Made ' + dpWhen(made), 9, false, 'right', DP_WHITE);
        y = A4_H - 99 - 40;
      } else {
        put(DP_L, A4_H - 40, shop, 9, true, 'left', DP_NAVY);
        put(DP_R, A4_H - 40, 'Your personal data' + (email ? ' \u00b7 ' + email : ''), 8.5, false, 'right', DP_GREY);
        rule(A4_H - 48, DP_L, DP_R, 0.6, DP_LINE);
        y = DP_TOP;
        if (cont) { put(DP_L, y, cont + ' (continued)', 8.5, true, 'left', DP_GREY); y -= 17; }
      }
    }
    function need(h) { if (y - h < DP_BOTTOM) page(); }
    function gap(h) { if (!fresh) y -= h; }

    /* Words, wrapped to the width, a new line for each line break. */
    function para(t, size, colour, bold, x, lead) {
      x = x == null ? DP_L : x;
      size = size || 9.5;
      lead = lead || Math.round(size * 1.38 * 10) / 10;
      String(t == null ? '' : t).split(/\r\n|\r|\n/).forEach(function (part) {
        dpWrap(part, DP_R - x, bold, size).forEach(function (line) {
          need(lead);
          put(x, y, line, size, bold, 'left', colour);
          y -= lead;
          fresh = false;
        });
      });
    }
    function quiet(t) { para(t, 9.5, DP_GREY); y -= 2; }

    var CONTENTS = {};
    function section(title) {
      cont = '';
      gap(18);
      need(86);       // the heading never ends a page alone
      CONTENTS[title] = pages.length;
      put(DP_L, y, title, 13.5, true, 'left', DP_NAVY);
      rule(y - 8, DP_L, DP_R, 1.1, DP_GOLD);
      y -= 28;
      fresh = false;
    }
    function sub(left, right) {
      cont = '';
      gap(10);
      need(62);
      put(DP_L, y, left, 10.5, true, 'left', DP_INK);
      if (right) put(DP_R, y, right, 9, false, 'right', DP_GREY);
      rule(y - 6, DP_L, DP_R, 0.5, DP_LINE);
      y -= 20;
      fresh = false;
      cont = left;
    }

    /* Label and value, the label on the left in grey. Empty ones are left
       out. A row is kept on one page, unless it is longer than a page. */
    var KV_LABEL = 142, KV_LEAD = 12.6;
    function kv(rows) {
      rows.forEach(function (r) {
        if (!r) return;
        var v = r[1];
        if (v == null || v === '' || (Array.isArray(v) && !v.length)) return;
        var lab = dpWrap(r[0], KV_LABEL - 12, false, 8.5);
        var lines = [];
        (Array.isArray(v) ? v : [v]).forEach(function (one) {
          String(one).split(/\r\n|\r|\n/).forEach(function (part) {
            dpWrap(part, DP_W - KV_LABEL, !!r[2], 9.5).forEach(function (l) { lines.push(l); });
          });
        });
        var n = Math.max(lab.length, lines.length);
        if (n * KV_LEAD < DP_TOP - DP_BOTTOM - 40) need(n * KV_LEAD);
        for (var i = 0; i < n; i++) {
          need(KV_LEAD);
          if (lab[i]) put(DP_L, y, lab[i], 8.5, false, 'left', DP_GREY);
          if (lines[i]) put(DP_L + KV_LABEL, y, lines[i], 9.5, !!r[2], 'left', DP_INK);
          y -= KV_LEAD;
        }
        y -= 3;
        fresh = false;
      });
    }

    /* A table: its headings on a pale band, repeated at the top of every
       page it runs onto; each row on one page; figures to the right. */
    function table(cols, rows) {
      var size = 8.8, lead = 11.4;
      function head() {
        need(15 + 20);
        box(DP_L, y - 4.5, DP_W, 16, DP_PALE);
        var x = DP_L;
        cols.forEach(function (c) {
          put(c.right ? x + c.w - 5 : x + 5, y, c.h, 8, true, c.right ? 'right' : 'left', DP_NAVY);
          x += c.w;
        });
        y -= 17;
        fresh = false;
      }
      head();
      rows.forEach(function (r) {
        var cells = cols.map(function (c, i) {
          return dpWrap(r[i] == null ? '' : String(r[i]), c.w - 10, !!c.bold, size);
        });
        var n = Math.max.apply(null, cells.map(function (c) { return c.length; }));
        if (y - (n - 1) * lead - 6 < DP_BOTTOM) { page(); head(); }
        var x = DP_L;
        cells.forEach(function (lines, i) {
          var c = cols[i];
          lines.forEach(function (l, j) {
            put(c.right ? x + c.w - 5 : x + 5, y - j * lead, l, size, !!c.bold, c.right ? 'right' : 'left', DP_INK);
          });
          x += c.w;
        });
        var last = y - (n - 1) * lead;
        rule(last - 4.5, DP_L, DP_R, 0.3, DP_LINE);
        y = last - 15;
      });
      y -= 2;
    }
    /* Figures at the right, under a table: [label, figure, bold]. */
    function sums(list) {
      list.forEach(function (s) {
        if (!s || s[1] == null || s[1] === '') return;
        need(14);
        put(DP_R - 96, y, s[0], s[2] ? 9.5 : 8.8, !!s[2], 'right', s[2] ? DP_INK : DP_GREY);
        put(DP_R - 5, y, s[1], s[2] ? 9.5 : 8.8, !!s[2], 'right', DP_INK);
        y -= s[2] ? 15 : 13;
      });
      fresh = false;
    }

    /* ================= page 1: what this is, and what is in it ========= */
    page();
    put(DP_L, y, 'A copy of everything we hold about you', 17, true, 'left', DP_NAVY);
    y -= 25;
    fresh = false;
    para('This is everything the website of ' + shop + ' holds about your account' + (who ? ', ' + who : '') +
         ', as it was when you pressed Download on ' + dpWhen(made) + '. It is yours, to keep or to print.', 10, DP_INK);
    y -= 3;
    para('Card numbers are never in it: they are never kept by us, only by the payment service. ' +
         'Every time in it is ' + dpZoneName() + '.', 10, DP_INK);
    if (dpLossy(d)) {
      y -= 3;
      para('Emoji and letters these fonts cannot show are printed as "?". The data file (JSON), on the same page of ' +
           'your account, has them as you wrote them.', 9, DP_GREY);
    }

    /* The list of sections, in two columns, with the page each starts on
       (filled in once every page is laid out). */
    y -= 14;
    var rowsEach = Math.ceil(DP_SECTIONS.length / 2);
    var listH = 34 + rowsEach * 15.5 + 6;
    box(DP_L, y - listH, DP_W, listH, DP_PALE);
    box(DP_L, y - listH, 3, listH, DP_GOLD);
    put(DP_L + 16, y - 20, 'In this document', 10.5, true, 'left', DP_NAVY);
    var pageOps = {};
    var colW = (DP_W - 16) / 2;
    DP_SECTIONS.forEach(function (t, i) {
      var col = i < rowsEach ? 0 : 1, row = col ? i - rowsEach : i;
      var x0 = DP_L + 16 + col * colW, yy = y - 40 - row * 15.5;
      put(x0, yy, (i + 1) + '.  ' + t, 9.5, false, 'left', DP_INK);
      pageOps[t] = put(x0 + colW - 22, yy, '', 9.5, false, 'right', DP_GREY);
    });
    y -= listH + 6;

    /* ================= 1. the account ================================== */
    section('Your account');
    kv([['Email address', acct.email],
        ['Account opened', dpWhen(acct.created_at)],
        ['Email address confirmed', dpWhen(acct.email_confirmed_at) || 'Not yet'],
        ['Last signed in', dpWhen(acct.last_sign_in_at)],
        ['Name given when you signed up', acct.name_given_at_sign_up],
        ['Consent given at sign-up', acct.consent_given_at ? dpWhen(acct.consent_given_at) +
          ': to the use of your details to open and run your account, as the Privacy Policy says' : ''],
        ['First visit to My account', dpWhen(acct.first_portal_visit_at)],
        /* BUILD 102 · while passkeys are on (passkeysForData). */
        ['Passkeys', typeof d.passkeys === 'string' ? d.passkeys
          : !Array.isArray(d.passkeys) ? '' : !d.passkeys.length ? 'None. You sign in with your email and password.'
          : d.passkeys.map(function (k) {
            return String((k && k.name) || 'Passkey') + ': added ' + (dpDay(k && k.created_at) || 'on a day not recorded') +
              (k && k.last_used_at ? ', last used ' + dpWhen(k.last_used_at) : ', not used to sign in yet');
          })]]);

    /* ================= 2. the details ================================== */
    section('Your details');
    if (!d.details) quiet('Nothing beyond your email address.');
    else {
      kv([['Name', det.name], ['Phone number', det.phone],
          ['Kept since', dpWhen(det.created_at)], ['Last changed', dpWhen(det.updated_at)],
          ['Wishlist kept with your account', (Array.isArray(det.wishlist) ? det.wishlist : []).map(dpPiece).filter(Boolean)]]);
      if (!det.name && !det.phone && !(det.wishlist || []).length) quiet('No name, phone number or wishlist saved.');
    }

    /* ================= 3. addresses ==================================== */
    section('Your addresses');
    var addrs = Array.isArray(d.addresses) ? d.addresses : [];
    if (!addrs.length) quiet('No saved addresses.');
    else {
      table([{ h: 'Saved as', w: 74 }, { h: 'For', w: 96 }, { h: 'Phone', w: 84 }, { h: 'Address', w: DP_W - 74 - 96 - 84 - 58 },
             { h: 'Default', w: 58 }],
        addrs.map(function (a) {
          return [a.label, a.recipient, a.phone, [a.address, a.city].filter(Boolean).join(', '), a.is_default ? 'Yes' : ''];
        }));
    }

    /* BUILD 103 · one line for each tracking step (the download's shape:
       at, parcel, step, note, courier, tracking, from, corrects, corrected),
       in the words the order's page uses (assets/progress.js). */
    function trackingPrinted(list) {
      var PG = window.VBP_PROGRESS || null;
      return list.map(function (t) {
        if (!t || typeof t !== 'object') return '';
        var ev = { kind: t.step, shipment: t.parcel, note: t.note, courier: t.courier, tracking: t.tracking };
        var words = PG && typeof PG.stepText === 'function' ? PG.stepText(ev) : String(t.note || t.step || '');
        return (t.at ? dpWhen(t.at) + ': ' : '') + words +
          (t.from === 'the courier' ? ' (from the courier)' : '') + (t.corrected ? ' (corrected)' : '');
      }).filter(Boolean);
    }

    /* BUILD 104 · one line for each message the shop sent about the order
       (the download's told_to_you: about, how, state, at, why), in the
       words the order's page uses for its steps. */
    var TOLD_WORDS = { on_its_way: 'On its way', delivery_details: 'The delivery details', reminder: 'A reminder',
                       delivered: 'Delivered', collected: 'Collected', courier: 'The delivery details',
                       update: 'News from the shop', correction: 'A correction' };
    var TOLD_STATE = { not_sent_yet: 'not sent yet', not_sent: 'not sent', being_sent: 'being sent' };
    function toldPrinted(list) {
      var PG = window.VBP_PROGRESS || null;
      return (Array.isArray(list) ? list : []).map(function (m) {
        if (!m || typeof m !== 'object') return '';
        var about = TOLD_WORDS[m.about] ||
          (PG && typeof PG.stepWord === 'function' ? PG.stepWord(m.about) : '') || String(m.about || '');
        if (Number(m.parcel) > 1) about = 'Parcel ' + Math.floor(Number(m.parcel)) + ': ' + about;
        var how = m.how === 'phone' ? 'on your phone' : 'by email';
        var state = m.state === 'sent'
          ? (m.phones && Number(m.phones.of) > 1 ? ' (it reached ' + (Number(m.phones.reached) || 0) + ' of your ' + Number(m.phones.of) + ' phones)' : '')
          : ', ' + (TOLD_STATE[m.state] || 'not sent') + (m.why ? ': ' + m.why : '');
        return (m.at ? dpWhen(m.at) + ': ' : '') + about + ', ' + how + state;
      }).filter(Boolean);
    }

    /* ================= 4. orders ======================================= */
    section('Your orders');
    var orders = Array.isArray(d.orders) ? d.orders : [];
    if (!orders.length) quiet('No orders on this account.');
    orders.forEach(function (o) {
      var collect = o.fulfilment === 'collection';
      sub('Order ' + (o.ref || ''), dpWhen(o.created_at));
      var ups = (Array.isArray(o.ship_updates) ? o.ship_updates : []).map(function (u) {
        return (u && u.at ? dpWhen(u.at) + ': ' : '') + (u && u.text ? String(u.text) : '');
      }).filter(Boolean);
      /* BUILD 103 · the order's tracking history, every step, when it has
         one: in place of the updates, which carry the same lines. */
      if (Array.isArray(o.tracking) && o.tracking.length) ups = trackingPrinted(o.tracking);
      kv([['Where it stands', stage(o).word],
          ['How it reaches you', collect ? 'Collected from the shop' : 'Delivery'],
          ['Name', o.name], ['Phone', o.phone], ['Email', o.email],
          ['Delivery address', collect ? '' : o.address],
          ['Delivery instructions', o.delivery_instructions],
          ['Your note', o.notes],
          ['How it was ordered', o.payment_method === 'online'
            ? 'On the website, paying online' + (o.pay_channel ? ' (' + channelWord(o.pay_channel) + ')' : '')
            : 'On WhatsApp, paying at the shop or as agreed'],
          ['Paid', o.paid_at ? [dpMoney(o.paid_amount != null ? o.paid_amount : o.total), dpWhen(o.paid_at)].filter(Boolean).join(', ') : ''],
          ['Receipt', o.pos_receipt_no ? o.pos_receipt_no + (o.pos_completed_at ? ', ' + dpWhen(o.pos_completed_at) : '') : ''],
          ['From the shop', o.ship_note],
          ['Courier', o.ship_courier], ['Tracking number', o.ship_tracking],
          ['Tracking page', safeTrackLink(o.ship_tracking_url)],
          ['Sent out', dpWhen(o.dispatched_at)],
          ['Ready to collect', dpWhen(o.ready_at)],
          [collect ? 'Collected' : 'Delivered', o.delivered_at
            ? dpWhen(o.delivered_at) + (BY_WHOM[o.delivered_by] ? ', ' + BY_WHOM[o.delivered_by] : '') : ''],
          ['Delivery updates', ups],
          ['Messages to you', toldPrinted(o.told_to_you)],
          ['Refunded', o.refund_at || o.refund_amount ? [dpMoney(o.refund_amount), o.refund_state === 'full' ? 'the whole order' : '',
                                                        o.refund_ref ? 'reference ' + o.refund_ref : '', dpWhen(o.refund_at)]
                                                        .filter(Boolean).join(', ') : ''],
          ['Agreed at checkout', o.agreed_at ? dpWhen(o.agreed_at) + (o.agreed_ip ? ', from internet address ' + o.agreed_ip : '') : ''],
          ['What you agreed to', o.agreed_text]]);
      var items = Array.isArray(o.items) ? o.items : [];
      if (items.length) {
        y -= 4;
        table([{ h: 'Piece', w: DP_W - 84 - 40 - 84 - 88 }, { h: 'Code', w: 84 }, { h: 'Qty', w: 40, right: true },
               { h: 'Price', w: 84, right: true }, { h: 'Amount', w: 88, right: true }],
          items.map(function (it) {
            var q = Number(it.qty) || 0;
            return [it.name, it.sku, it.qty == null ? '' : String(it.qty), dpMoney(it.price),
                    it.price == null ? '' : dpMoney(Math.round(Number(it.price) * q * 100) / 100)];
          }));
      }
      var split = o.goods_total != null && o.delivery_fee != null;
      sums([split ? ['Pieces', dpMoney(o.goods_total)] : null,
            split ? [collect ? 'Collection' : 'Delivery', dpMoney(o.delivery_fee)] : null,
            Number(o.tax_total) ? ['Of which tax', dpMoney(o.tax_total)] : null,
            ['Total', dpMoney(o.total), true]]);
    });

    /* ================= 5. payments ===================================== */
    section('Payments');
    var pays = Array.isArray(d.payments) ? d.payments : [];
    if (!pays.length) quiet('No payments made on the website. A payment made at the shop is on the receipt of its order.');
    else {
      table([{ h: 'Started', w: 114 }, { h: 'Order', w: 70 }, { h: 'Reference', w: 116 }, { h: 'Way', w: 72 },
             { h: 'Status', w: DP_W - 114 - 70 - 116 - 72 - 68 }, { h: 'Amount', w: 68, right: true }],
        pays.map(function (p) {
          return [dpWhen(p.created_at), p.order_ref, p.tx_ref, p.channel ? channelWord(p.channel) : '',
                  (PAY_STATUS[p.status] || p.status || '') + (p.mode === 'test' ? ' (a test: no money taken)' : ''),
                  dpMoney(p.amount)];
        }));
    }

    /* ================= 6. refunds ====================================== */
    section('Refunds');
    var refs = Array.isArray(d.refunds) ? d.refunds : [];
    if (!refs.length) quiet('No refunds sent through the website. A refund the shop recorded on an order is with that order.');
    else {
      table([{ h: 'Asked for', w: 114 }, { h: 'Order', w: 70 }, { h: 'Amount', w: 76, right: true },
             { h: 'Of', w: 92 }, { h: 'Where it stands', w: DP_W - 114 - 70 - 76 - 92 }],
        refs.map(function (r) {
          return [dpWhen(r.requested_at), r.order_ref, dpMoney(r.amount), r.whole ? 'The whole order' : 'Part of the order',
                  (REFUND_WORDS[r.state] || 'Being sent') + (r.completed_at ? ', ' + dpDay(r.completed_at) : '')];
        }));
    }

    /* ================= 7. requests ===================================== */
    section('What you asked of the shop');
    var reqs = Array.isArray(d.requests) ? d.requests : [];
    if (!reqs.length) quiet('No requests to cancel, return or exchange, and no problems reported.');
    reqs.forEach(function (rq) {
      sub((KIND_WORDS[rq.kind] || 'Request') + (rq.order_ref ? ' \u00b7 order ' + rq.order_ref : ''), rq.ref || '');
      kv([['Where it stands', (REQUEST_STATES[rq.status] || REQUEST_STATES.requested).word],
          ['Why', REASON_WORDS[rq.reason] || rq.reason],
          ['Pieces', piecesOf(rq)],
          ['Instead', rq.wants],
          ['In your words', rq.detail],
          ['The shop\u2019s answer', rq.answer],
          ['Asked', dpWhen(rq.created_at)], ['Answered', dpWhen(rq.decided_at)], ['Done', dpWhen(rq.done_at)]]);
    });

    /* ================= 8. shopping ===================================== */
    section('Shopping');
    var sh = d.shopping || {}, prefs = sh.preferences || {};
    var alerts = Array.isArray(sh.alerts) ? sh.alerts : [];
    var reviews = Array.isArray(sh.reviews_as_a_buyer) ? sh.reviews_as_a_buyer : [];
    var anyShop = false;
    if (dpList(prefs.sizes) || dpList(prefs.categories)) {
      anyShop = true;
      kv([['Your sizes', dpList(prefs.sizes)], ['Categories you like', dpList(prefs.categories)]]);
    }
    if (alerts.length) {
      anyShop = true;
      sub('Alerts');
      table([{ h: 'Piece', w: DP_W - 150 - 100 - 110 }, { h: 'Email me', w: 150 }, { h: 'Set', w: 100 }, { h: 'Sent', w: 110 }],
        alerts.map(function (a) {
          return [a.name ? a.name + (a.sku ? ' (' + a.sku + ')' : '') : a.sku,
                  a.kind === 'back' ? 'When it is back in stock'
                    : 'If the price drops' + (a.kind === 'price' && a.price_at ? ' below ' + dpMoney(a.price_at) : ''),
                  dpDay(a.created_at),
                  a.sent_at ? dpDay(a.sent_at) + (a.sent_price != null ? ', at ' + dpMoney(a.sent_price) : '') : 'Not yet'];
        }));
    }
    if (sh.gift_list) {
      anyShop = true;
      sub('Your gift list');
      kv([['Title', sh.gift_list.title], ['Note', sh.gift_list.note],
          ['Shared', 'With anybody you gave its private link to'],
          ['Made', dpWhen(sh.gift_list.created_at)], ['Last changed', dpWhen(sh.gift_list.updated_at)]]);
    }
    if (reviews.length) {
      anyShop = true;
      sub('Reviews you wrote as a buyer');
      table([{ h: 'Piece', w: 96 }, { h: 'Stars', w: 40, right: true }, { h: 'What you wrote', w: DP_W - 96 - 40 - 76 - 96 },
             { h: 'On the website', w: 76 }, { h: 'Written', w: 96 }],
        reviews.map(function (r) {
          return [dpPiece(r.sku), r.rating == null ? '' : String(r.rating), r.comment,
                  r.approved ? 'Yes' : 'Not yet', dpDay(r.created_at)];
        }));
    }
    if (!anyShop) quiet('No sizes or categories saved, no alerts, no gift list and no reviews.');

    /* ================= 9. the newsletter =============================== */
    section('The newsletter');
    if (!d.newsletter) quiet('Your address is not on the newsletter list.');
    else {
      kv([['Address', d.newsletter.email], ['Joined', dpWhen(d.newsletter.joined_at)],
          ['Left', d.newsletter.left_at ? dpWhen(d.newsletter.left_at) : 'Still on the list']]);
    }

    /* ================= 9b. order updates (build 104) ==================== */
    section('Order updates');
    var ou = d.order_updates || null;
    if (!ou) quiet('No choices about order updates are kept.');
    else {
      kv([['Emails about your orders', ou.emails === 'main_steps_only' ? 'Only the main steps' : 'Every step'],
          ['Chosen', ou.chosen_at ? dpWhen(ou.chosen_at) : 'Not chosen: every step, as the shop sends at first']]);
      var ouPhones = Array.isArray(ou.phones) ? ou.phones : [];
      if (!ouPhones.length) quiet('No phone is turned on for order updates.');
      else {
        y -= 4;
        table([{ h: 'Phone', w: DP_W - 150 - 150 }, { h: 'Turned on', w: 150 }, { h: 'A message last reached it', w: 150 }],
          ouPhones.map(function (ph) {
            return [ph && ph.name, dpWhen(ph && ph.turned_on_at), ph && ph.last_reached_at ? dpWhen(ph.last_reached_at) : 'Not yet'];
          }));
      }
    }

    /* ================= 10. chats ======================================= */
    section('Chats with us');
    var chats = Array.isArray(d.chats) ? d.chats : [];
    if (!chats.length) quiet('No chats with us while signed in.');
    chats.forEach(function (c) {
      sub('Chat started ' + dpWhen(c.created_at), c.status === 'closed' ? 'Closed' : 'Open');
      kv([['Name given', c.name], ['Phone given', c.phone], ['Email given', c.email]]);
      (Array.isArray(c.messages) ? c.messages : []).forEach(function (m) {
        need(12 + 13);
        var from = m.sender === 'shop' ? shop : (SENDER[m.sender] || 'You');
        put(DP_L, y, from + '  \u00b7  ' + dpWhen(m.created_at), 8, true, 'left', m.sender === 'customer' ? DP_NAVY : DP_GREY);
        y -= 11.5;
        fresh = false;
        para(m.body || '', 9.5, DP_INK, false, DP_L + 12, 12.6);
        y -= 4;
      });
    });

    /* ================= 11. rewards ===================================== */
    section('Rewards');
    var rw = d.rewards || {}, link = rw.link || null;
    var asks = Array.isArray(rw.requests) ? rw.requests : [], holds = Array.isArray(rw.points_promised_on_orders) ? rw.points_promised_on_orders : [];
    if (link) {
      kv([['Customer number', link.cust_no],
          ['Linked', dpWhen(link.linked_at) + (link.how === 'team' ? ', by the shop' : ', by you, with a code')],
          ['Your points', rw.points
            ? rw.points.points + ' points' + (rw.points.worth != null ? ', worth ' + dpMoney(rw.points.worth) : '') +
              ', as the business platform had them on ' + dpWhen(rw.points.asOf)
            : 'Not in this copy: the business platform, which keeps the points, did not give them just now']]);
    } else if (!asks.length && !holds.length) {
      quiet('Your account is not linked to the rewards.');
    }
    if (asks.length) {
      sub('Asked about the rewards');
      table([{ h: 'Asked for', w: 132 }, { h: 'Customer number', w: 96 }, { h: 'Where it stands', w: DP_W - 132 - 96 - 90 - 90 },
             { h: 'Asked', w: 90 }, { h: 'Answered', w: 90 }],
        asks.map(function (a) {
          return [RW_KIND[a.kind] || a.kind, a.cust_no, RW_STATE[a.status] || a.status, dpDay(a.created_at), dpDay(a.decided_at)];
        }));
    }
    if (holds.length) {
      sub('Points kept for your orders');
      table([{ h: 'Order', w: 96 }, { h: 'Points', w: 64, right: true }, { h: 'Worth', w: 84, right: true },
             { h: 'Where it stands', w: DP_W - 96 - 64 - 84 - 90 - 90 }, { h: 'Kept', w: 90 }, { h: 'Settled', w: 90 }],
        holds.map(function (h) {
          return [h.order_ref, h.points == null ? '' : String(h.points), dpMoney(h.value), HOLD_STATE[h.status] || h.status,
                  dpDay(h.created_at), dpDay(h.decided_at)];
        }));
    }

    /* ================= 12. this device ================================= */
    section('Kept on this device only');
    var dev = d.thisDevice || {};
    var wl = (Array.isArray(dev.wishlist) ? dev.wishlist : []).map(dpPiece).filter(Boolean);
    var rv = (Array.isArray(dev.recentlyViewed) ? dev.recentlyViewed : []).map(dpPiece).filter(Boolean);
    para('Kept by this browser, on this phone or computer, for itself: not by the website.', 9.5, DP_GREY);
    y -= 3;
    if (!wl.length && !rv.length) quiet('Nothing.');
    kv([['Wishlist', wl], ['Pieces you looked at recently', rv]]);

    /* ================= 13. not kept ==================================== */
    section('Not kept against your account');
    (Array.isArray(d.not_kept_against_your_account) ? d.not_kept_against_your_account : []).forEach(function (t) {
      need(13);
      put(DP_L + 2, y, '\u2022', 9.5, false, 'left', DP_GOLD);
      para(t, 9.5, DP_INK, false, DP_L + 14);
      y -= 2;
    });
    y -= 10;
    para('Something here wrong, or a question about it? Message us' +
         (opts.privacy ? ', or read our Privacy Policy: ' + opts.privacy : '.'), 9.5, DP_GREY);

    /* The page numbers in the list, and the foot of every page. */
    DP_SECTIONS.forEach(function (t) { if (CONTENTS[t]) pageOps[t].t = winText('page ' + CONTENTS[t]); });
    var n = pages.length;
    pages.forEach(function (p, i) {
      ops = p;
      rule(50, DP_L, DP_R, 0.5, DP_LINE);
      put(DP_L, 36, 'Made for ' + (who || email || 'you') + ' on ' + dpDay(made) + ' \u00b7 ' + shop, 7.8, false, 'left', DP_GREY);
      put(DP_R, 36, 'Page ' + (i + 1) + ' of ' + n, 7.8, false, 'right', DP_GREY);
    });
    return pages;
  }

  /* The file itself: as the invoice's, with colours and filled boxes. */
  function dataPdf(d, opts) {
    var pages = dataPages(d, opts);
    var objs = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      null,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
    ];
    var kids = [];
    pages.forEach(function (ops) {
      var body = '';
      ops.forEach(function (op) {
        if (op.k === 'f') {
          body += op.colour + ' rg ' + op.x.toFixed(2) + ' ' + op.y.toFixed(2) + ' ' + op.w.toFixed(2) + ' ' + op.h.toFixed(2) + ' re f\n';
          return;
        }
        if (op.k === 'r') {
          body += op.colour + ' RG ' + op.w + ' w ' + op.x1.toFixed(2) + ' ' + op.y.toFixed(2) + ' m ' +
                  op.x2.toFixed(2) + ' ' + op.y.toFixed(2) + ' l S\n';
          return;
        }
        if (!op.t) return;
        var w = textWidth(op.t, op.bold, op.size);
        var x = op.align === 'right' ? op.x - w : op.align === 'center' ? op.x - w / 2 : op.x;
        body += op.colour + ' rg BT /' + (op.bold ? 'F2' : 'F1') + ' ' + op.size + ' Tf 1 0 0 1 ' + x.toFixed(2) + ' ' +
                op.y.toFixed(2) + ' Tm (' + pdfEsc(op.t) + ') Tj ET\n';
      });
      var pageNo = objs.length + 1;
      objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + A4_W + ' ' + A4_H + '] ' +
                '/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (pageNo + 1) + ' 0 R >>');
      objs.push('<< /Length ' + body.length + ' >>\nstream\n' + body + 'endstream');
      kids.push(pageNo + ' 0 R');
    });
    objs[1] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + pages.length + ' >>';
    var title = winText('Your personal data, ' + String((opts && opts.shop) || 'Vaultique Boutique Point'));
    objs.push('<< /Title (' + pdfEsc(title) + ') /Producer (Vaultique Boutique Point) >>');
    var info = objs.length;
    var out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', offs = [];
    objs.forEach(function (ob, i) {
      offs.push(out.length);
      out += (i + 1) + ' 0 obj\n' + ob + '\nendobj\n';
    });
    var xref = out.length;
    out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offs.forEach(function (off) { out += ('000000000' + off).slice(-10) + ' 00000 n \n'; });
    out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
    var bytes = new Uint8Array(out.length);
    for (var i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xFF;
    return bytes;
  }
  function dataFileName(ext, made) {
    return brandName() + '-my-data-' + (dpStamp(made || new Date().toISOString()) || new Date().toISOString().slice(0, 10)) + '.' + ext;
  }

  /* ---- the page ------------------------------------------------------
     Signed out it is a sign-in form; signed in it is everything an
     account holds. Rendered here rather than in app.js so a shop with
     accounts off carries none of it. */

  var esc = function (v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  var renderHooks = {};    // set by the storefront: money, and the wishlist

  /* BUILD 86 · render(host, page, detail, soft). The page is the account
     page asked for (/account/<page>/<detail>, the customer portal below).
     Soft is the shop saying "something about the account changed": the
     page is drawn again only if who is signed in, or the page, did. Until
     build 86 every change drew it again, a new sign-in token every hour
     included, which emptied whatever the customer was typing and swallowed
     "Saved" before it could be seen. */
  function render(host, sec, arg, soft) {
    if (!host) return;
    if (arguments.length > 1) view = { sec: String(sec || ''), arg: String(arg || '') };
    var key = [enabled() ? 1 : 0, api.user ? api.user.id : '-', api.user && api.user.emailConfirmed ? 1 : 0,
               api.recovering ? 1 : 0, view.sec, view.arg].join('|');
    if (soft && key === drawn && host.firstChild) return;
    drawn = key;
    /* BUILD 102 · a fresh check left open on the page being replaced ends
       with it (passkeys, below). */
    if (freshOpen) freshOpen();
    dropChecks();
    host.innerHTML = '';
    /* BUILD 98 · how wide the page may be on a computer: the dashboard
       the width of the site, a list (orders, refunds) a little less, and
       everything else the reading width it always had (styles.css). */
    if (host.classList) host.classList.remove('ac-dash', 'ac-wide');
    if (!enabled()) {
      host.appendChild(el('p', 'ac-none', 'Accounts are not available at the moment.'));
      return;
    }
    if (!signedIn()) {
      showNotice(host); drawSignedOut(host);
      /* Build 100: in the app, a guest's Account tab also has help and
         installing the app (PLAN-CUSTOMER-APP 6.1). */
      if (appOn()) { var rows = appRows('guest'); if (rows) host.appendChild(rows); }
      return;
    }
    drawSignedIn(host);
  }
  /* A word that outlives the next few drawings of the page (a sign-in, a
     change of address), then goes. */
  var notice = { text: '', until: 0 };
  function noteFor(text) { notice = { text: text, until: Date.now() + 8000 }; }
  function showNotice(host) {
    if (notice.text && Date.now() < notice.until) host.appendChild(el('p', 'ac-msg ok pt-flash', notice.text));
  }

  function say(node, msg, kind) {
    node.textContent = msg || '';
    /* Build 102: a message's own name (pk-msg, ac-fresh-msg) is kept; only
       its state (ok, err, busy) changes. */
    var own = String(node.className || '').split(/\s+/).filter(function (c) {
      return c && c !== 'ac-msg' && c !== 'ok' && c !== 'err' && c !== 'busy';
    });
    node.className = ['ac-msg'].concat(own, kind ? [kind] : []).join(' ');
  }

  function field(wrap, id, label, type, value, autocomplete) {
    var l = el('label', 'rv-lbl', label);
    l.setAttribute('for', id);
    var i = document.createElement('input');
    i.type = type; i.id = id;
    if (value) i.value = value;
    if (autocomplete) i.autocomplete = autocomplete;
    wrap.appendChild(l);
    /* A password nobody can see is a password typed twice as often and
       wrong half the time, especially on a phone keyboard. Every field
       that hides what is typed gets a way to look at it. */
    if (type === 'password') wrap.appendChild(reveal(i));
    else wrap.appendChild(i);
    return i;
  }

  /* The input, wrapped, with an eye beside it. Returns the wrapper; the
     caller keeps the input it passed in, so nothing else has to change. */
  function reveal(input) {
    var box = el('div', 'pw-box');
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye';
    box.appendChild(input);
    box.appendChild(btn);

    function paint() {
      var shown = input.type === 'text';
      btn.innerHTML = shown ? EYE_OFF : EYE_ON;
      /* Named for what pressing it does, not for the state it is in:
         a screen reader saying "Hide password" on a hidden password is
         the kind of help that is worse than none. */
      btn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
      btn.setAttribute('title', shown ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', shown ? 'true' : 'false');
    }
    btn.addEventListener('click', function () {
      /* Where the cursor was, kept: turning the eye on mid-word should
         not send you back to the start of what you were typing. */
      var at = input.selectionStart, to = input.selectionEnd;
      input.type = input.type === 'password' ? 'text' : 'password';
      paint();
      try { input.focus(); input.setSelectionRange(at, to); } catch (e) { input.focus(); }
    });
    paint();
    return box;
  }
  var EYE_ON =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M1.5 12S5 5.5 12 5.5 22.5 12 22.5 12 19 18.5 12 18.5 1.5 12 1.5 12z"/>' +
    '<circle cx="12" cy="12" r="3.2"/></svg>';
  var EYE_OFF =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M1.5 12S5 5.5 12 5.5c1.6 0 3 .34 4.2.87M22.5 12s-3.5 6.5-10.5 6.5c-1.6 0-3-.34-4.2-.87"/>' +
    '<path d="M9.9 9.9a3.2 3.2 0 004.2 4.2"/><path d="M3 3l18 18"/></svg>';

  function drawSignedOut(host) {
    var card = el('div', 'ac-card');
    var tabs = el('div', 'ac-tabs');
    var tIn = el('button', 'ac-tab active', 'Sign in');
    var tUp = el('button', 'ac-tab', 'Create an account');
    tIn.type = 'button'; tUp.type = 'button';
    tabs.appendChild(tIn);
    if (canRegister()) tabs.appendChild(tUp);
    card.appendChild(tabs);

    var body = el('div', 'ac-body');
    card.appendChild(body);
    host.appendChild(card);

    function signInForm() {
      body.innerHTML = '';
      /* BUILD 102 · "Continue with passkey" first, while passkeys are on
         (passkeyStart); nothing at all otherwise. */
      var pk = passkeyStart(host);
      if (pk) body.appendChild(pk);
      var email = field(body, 'ac_email', 'Email address', 'email', '', 'email');
      var pw = field(body, 'ac_pw', 'Password', 'password', '', 'current-password');
      var msg = el('p', 'ac-msg');
      var go = el('button', 'btn btn-gold', 'Sign in');
      go.type = 'button';
      var forgot = el('button', 'ac-link', 'Forgotten your password?');
      forgot.type = 'button';

      var row = el('div', 'ac-actions');
      row.appendChild(go);
      if (!api.settings || api.settings.passwordReset !== false) row.appendChild(forgot);
      body.appendChild(row); body.appendChild(msg);

      go.addEventListener('click', function () {
        say(msg, 'Signing in…', 'busy');
        signIn(email.value, pw.value).then(function () {
          render(host);
        }, function (e) {
          say(msg, friendly(e), 'err');
          if (/email not confirmed/i.test(String((e && e.message) || '')) && !body.querySelector('.ac-resend')) {
            row.appendChild(resendButton(function () { return email.value; }, msg));
          }
        });
      });
      forgot.addEventListener('click', function () {
        if (!email.value.trim()) { say(msg, 'Enter your email address first.', 'err'); email.focus(); return; }
        say(msg, 'Sending…', 'busy');
        resetPassword(email.value).then(function () {
          say(msg, 'If that address has an account, a link to set a new password is on its ' +
                   'way. Check your inbox, and the spam folder.', 'ok');
        }, function (e) { say(msg, friendly(e), 'err'); });
      });
      body.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); go.click(); }
      });
    }

    function signUpForm() {
      body.innerHTML = '';
      var name = field(body, 'ac_name', 'Your name', 'text', '', 'name');
      var email = field(body, 'ac_email2', 'Email address', 'email', '', 'email');
      var pw = field(body, 'ac_pw2', 'Choose a password', 'password', '', 'new-password');
      var rule = el('p', 'ac-rule', passwordRule());
      body.appendChild(rule);
      /* The newsletter, offered once, here, where the address is already
         typed. It starts unticked on purpose: a list somebody joined
         without noticing is a list they report as spam. */
      var nl = renderHooks.newsletter || {};
      var joinBox = null;
      if (nl.enabled !== false && nl.offerAtSignup) {
        var joinLbl = el('label', 'ac-check');
        joinBox = document.createElement('input');
        joinBox.type = 'checkbox';
        joinLbl.appendChild(joinBox);
        joinLbl.appendChild(document.createTextNode(
          ' ' + (nl.signupLabel || 'Email me new arrivals and private offers')));
        body.appendChild(joinLbl);
      }

      /* CONSENT, ALWAYS. The same kind of box as at checkout: no account is
         made until it is ticked. The wording is Settings > Customer
         Accounts'; "Privacy Policy" in it links to the privacy policy, in a
         new tab so nothing typed here is lost. */
      var consent = consentBox();
      body.appendChild(consent.label);

      var msg = el('p', 'ac-msg');
      var go = el('button', 'btn btn-gold', 'Create account');
      go.type = 'button';
      var row = el('div', 'ac-actions'); row.appendChild(go);
      body.appendChild(row); body.appendChild(msg);

      /* Told as they type, rather than after they submit. */
      pw.addEventListener('input', function () {
        var bad = pw.value ? passwordProblem(pw.value) : '';
        rule.textContent = bad || (pw.value ? 'That will do.' : passwordRule());
        rule.className = 'ac-rule' + (pw.value ? (bad ? ' bad' : ' ok') : '');
      });

      go.addEventListener('click', function () {
        if (!name.value.trim()) { say(msg, 'Please give us a name to call you by.', 'err'); return; }
        if (!consent.input.checked) {
          say(msg, 'Please tick the box to confirm your details and give your consent.', 'err');
          consent.label.classList.remove('is-wrong'); void consent.label.offsetWidth; consent.label.classList.add('is-wrong');
          consent.input.focus();
          return;
        }
        say(msg, 'Creating your account…', 'busy');
        signUp(email.value, pw.value, name.value).then(function (r) {
          /* After the account, never instead of it. Joining a list must
             not be able to hold up or fail the thing they came to do, so
             it is fired and forgotten. */
          if (joinBox && joinBox.checked && typeof renderHooks.subscribe === 'function') {
            try { renderHooks.subscribe(email.value.trim()); } catch (e) {}
          }
          if (r && r.confirm) {
            body.innerHTML = '';
            body.appendChild(el('h3', 'serif', 'Almost there'));
            /* The same words whether or not the address already had an
               account (account-signup.js, build 77): the email it gets
               says which. */
            body.appendChild(el('p', 'ac-lead',
              'We have sent an email to ' + email.value.trim() +
              '. Follow the link in it to finish, then sign in.'));
            body.appendChild(el('p', 'ac-quiet', 'Not there after a few minutes? Check the spam or junk folder.'));
            var again = el('p', 'ac-msg');
            if (r.note) say(again, r.note, 'err');
            var ar = el('div', 'ac-actions');
            var sentTo = email.value;
            ar.appendChild(resendButton(function () { return sentTo; }, again));
            body.appendChild(ar); body.appendChild(again);
            return;
          }
          render(host);
        }, function (e) {
          say(msg, friendly(e), 'err');
          if (e && e.waiting && !row.querySelector('.ac-resend')) {
            row.appendChild(resendButton(function () { return email.value; }, msg));
          }
        });
      });
    }

    tIn.addEventListener('click', function () {
      tIn.classList.add('active'); tUp.classList.remove('active'); signInForm();
    });
    tUp.addEventListener('click', function () {
      tUp.classList.add('active'); tIn.classList.remove('active'); signUpForm();
    });
    signInForm();
  }

  var SIGNUP_CONSENT = 'I confirm that the information provided is accurate and consent to Vaultique Boutique processing my personal information for the purposes of creating and managing my account, including processing or storage by authorised service providers outside Zambia, in accordance with the Privacy Policy.';
  function consentBox() {
    var words = String((api.settings && api.settings.signupConsentText) || '').trim() || SIGNUP_CONSENT;
    var label = el('label', 'od-consent ac-consent');
    var input = document.createElement('input');
    input.type = 'checkbox'; input.id = 'ac_consent';
    label.appendChild(input);
    var span = document.createElement('span');
    var at = words.indexOf('Privacy Policy');
    var href = typeof renderHooks.privacyHref === 'function' ? renderHooks.privacyHref() : '/policies/privacy-policy';
    if (at > -1) {
      span.appendChild(document.createTextNode(words.slice(0, at)));
      var a = document.createElement('a');
      a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Privacy Policy';
      span.appendChild(a);
      span.appendChild(document.createTextNode(words.slice(at + 'Privacy Policy'.length)));
    } else {
      span.textContent = words;
    }
    label.appendChild(span);
    input.addEventListener('change', function () { if (input.checked) label.classList.remove('is-wrong'); });
    return { label: label, input: input };
  }

  function passwordRule() {
    var s = api.settings || {};
    var min = Number(s.passwordMinLength);
    if (!isFinite(min) || min < 6) min = 8;
    var bits = ['at least ' + min + ' characters'];
    if (s.passwordNeedsNumber) bits.push('a number');
    if (s.passwordNeedsSymbol) bits.push('a symbol');
    return 'Use ' + bits.join(', ') + '.';
  }

  /* Supabase's own wording is written for developers. */
  function friendly(e) {
    var m = String((e && e.message) || e || '').toLowerCase();
    if (/invalid login/.test(m)) return 'That email and password do not match.';
    if (/email not confirmed/.test(m)) return 'Please confirm your email address first: click the link we emailed you.';
    if (/error sending|sending confirmation|smtp|email.*(fail|could not)/.test(m)) return 'We could not send the email just now. Please try again in a few minutes, or contact us.';
    if (/already registered|already exists/.test(m)) return 'There is already an account with that address. Try signing in.';
    if (/rate limit|too many/.test(m)) return 'Too many attempts. Please wait a minute and try again.';
    if (/network|fetch/.test(m)) return 'We could not reach the server. Check your connection.';
    return (e && e.message) || 'Something went wrong. Please try again.';
  }

  /* ---- BUILD 86 · the customer portal ----------------------------------
     The owner, 21 November 2026: "I would make Vaultique's customer account
     a complete customer relationship portal rather than simply a place to
     view orders", "Customer dashboard should be as shown in the
     screenshots, just use Vaultique Boutique Point navy blue for the top
     color", and "every new customer-account feature must connect to the
     Business Platform where appropriate".

     Signed in, /account is the dashboard: a navy top with the customer's
     own figures (orders, wishlist, points), then three groups, each item a
     page of its own at /account/<page>, so the phone's back button goes
     back to the dashboard. Everything the account page had before is on
     one of them, with the classes it had, so nothing a customer could do
     is gone.

     What is whose. The orders, refunds and points are the business
     platform's: the orders and refunds are read from what the platform's
     till, Online Orders and Online Refund wrote here, and the points are
     asked of the platform each time (assets/rewards.js). Nothing on these
     pages keeps a figure of its own. The few records that only the shop may
     read (the newsletter list, refunds on their way, the data file) are
     asked of the website's own function, netlify/functions/
     account-portal.js, which reads them for the signed-in customer only. */

  var view = { sec: '', arg: '' };   // the page, from the address: /account/<sec>/<arg>
  var drawn = '';                    // who and which page the account view shows now

  var BASE_PATH = function () { return (window.VBP_BASE || '/'); };
  function pagePath(sec, arg) {
    return 'account' + (sec ? '/' + sec : '') + (arg ? '/' + encodeURIComponent(arg) : '');
  }
  /* To another page of the account. Through the shop's own router when it
     is there, so the page is not loaded again; otherwise the address. */
  function nav(sec, arg) {
    var to = pagePath(sec, arg);
    if (typeof renderHooks.go === 'function') { renderHooks.go(to); return; }
    location.href = BASE_PATH() + to;
  }
  /* A link to an account page: a real address (it can be opened in a new
     tab), which the shop's router answers without loading the page again. */
  function pageLink(cls, sec, arg) {
    var a = el('a', cls);
    a.href = BASE_PATH() + pagePath(sec, arg);
    a.addEventListener('click', function (e) {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      if (typeof renderHooks.go !== 'function') return;
      e.preventDefault();
      renderHooks.go(pagePath(sec, arg));
    });
    return a;
  }

  /* The icons: drawn with lines, in the colour of the text around them. */
  var ICONS = {
    box: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
    turn: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/>',
    heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"/>',
    eye: '<path d="M1.5 12S5 5.5 12 5.5 22.5 12 22.5 12 19 18.5 12 18.5 1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
    pin: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/>',
    award: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14.2L7 22l5-3 5 3-1.5-7.8"/>',
    chat: '<path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L3 20.5l1.6-4.9A8.5 8.5 0 1 1 21 11.5z"/>',
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    // build 90
    bag: '<path d="M6 7h12l1 14H5L6 7z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
    gift: '<rect x="3" y="8" width="18" height="4"/><path d="M5 12v9h14v-9"/><path d="M12 8v13"/><path d="M12 8S10.5 3 8 4.5 9.5 8 12 8z"/><path d="M12 8s1.5-5 4-3.5S14.5 8 12 8z"/>',
    sliders: '<path d="M4 6h10"/><path d="M18 6h2"/><circle cx="16" cy="6" r="2"/><path d="M4 12h4"/><path d="M12 12h8"/><circle cx="10" cy="12" r="2"/><path d="M4 18h12"/><path d="M20 18h0"/><circle cx="18" cy="18" r="2"/>'
  };
  function icon(name, cls) {
    var s = el('span', cls || 'pt-ic');
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<svg viewBox="0 0 24 24" focusable="false">' + (ICONS[name] || '') + '</svg>';
    return s;
  }

  /* ---- what is on, as the shop has set it ------------------------------ */
  function always() { return true; }
  function wishlistOn() { return typeof renderHooks.wishlistOn === 'function' ? !!renderHooks.wishlistOn() : true; }
  function rewardsOn() { return !!(window.VBP_REWARDS && window.VBP_REWARDS.enabled); }
  function addressesAllowed() { return !api.settings || api.settings.savedAddresses !== false; }
  function passwordOn() { return !api.settings || api.settings.passwordReset !== false; }
  function closingOn() { return !api.settings || api.settings.accountDeletion !== false; }
  function newsletterOn() { var n = renderHooks.newsletter || {}; return n.enabled !== false; }

  /* The dashboard's three groups, as the owner's screenshots have them.
     Gift cards and My wallet are left out (decision D9): the platform has
     both switched off. Build 90: Recently purchased, Product alerts and
     the Gift list (supabase-shopping.sql). */
  var SHOPPING = [
    { sec: 'orders', ic: 'box', t: 'My orders', s: 'Order history and tracking', on: historyOn },
    { sec: 'refunds', ic: 'turn', t: 'Returns & refunds', s: 'Manage order issues', on: historyOn },
    { shop: 'wishlist', ic: 'heart', t: 'My wishlist', s: 'Saved products', on: wishlistOn },
    { sec: 'recent', ic: 'eye', t: 'Recently viewed', s: 'Continue shopping', on: always },
    { sec: 'purchased', ic: 'bag', t: 'Recently purchased', s: 'Buy again', on: historyOn },
    { sec: 'alerts', ic: 'bell', t: 'Product alerts', s: 'Back in stock, price drops', on: alertsPageOn },
    { sec: 'giftlist', ic: 'gift', t: 'Gift list', s: 'Share your wishlist', on: giftOn }
  ];
  var MINE = [
    { sec: 'details', ic: 'user', t: 'Personal details', on: always },
    { sec: 'addresses', ic: 'pin', t: 'Address book', on: addressesAllowed },
    { sec: 'rewards', ic: 'award', t: 'Rewards & membership', on: rewardsOn },
    { sec: 'support', ic: 'chat', t: 'Customer support', on: always },
    { sec: 'notifications', ic: 'bell', t: 'Notifications', on: always },
    { sec: 'preferences', ic: 'sliders', t: 'Shopping preferences', on: prefsOn }
  ];
  var SAFE = [
    { sec: 'password', t: 'Password and authentication', on: passwordOn },
    { sec: 'passkeys', t: 'Passkeys', on: passkeysOn },     // build 102, while passkeys are on
    { sec: 'sessions', t: 'Active devices and sessions', on: always },
    { sec: 'privacy', t: 'Privacy and marketing preferences', on: always },
    { sec: 'data', t: 'Download my personal data', on: always },
    { sec: 'close', t: 'Close my account', on: closingOn }
  ];

  function drawSignedIn(host) {
    if (api.recovering) {
      var head = el('div', 'ac-head');
      head.appendChild(el('h1', 'serif', 'Your account'));
      host.appendChild(head);
      host.appendChild(recoveryCard(host));
      return;
    }
    var page = PAGES[view.sec];
    if (!view.sec || !page || !page.on()) { drawDashboard(host); return; }
    drawPage(host, page);
  }

  /* ---- the dashboard --------------------------------------------------- */
  function brandWord() {
    var n = typeof renderHooks.shopName === 'function' ? String(renderHooks.shopName() || '') : '';
    return (n.trim().split(/\s+/)[0] || 'Vaultique').toUpperCase();
  }
  function two(n) { n = Math.max(0, Math.round(Number(n) || 0)); return n < 10 ? '0' + n : String(n); }

  /* ---- BUILD 98 · the greeting ------------------------------------------
     The owner, 9 December 2026: "You can't say welcome back on first sign
     up or login. The wording should be live and happen accordingly."

     Until build 98 the dashboard said "Welcome back" to everybody, the
     customer who had just made their account included. Now:

       * "Welcome back" only to an account that has been here before. The
         account itself carries the time of its first visit to the portal
         (portal_since, in its Supabase details), so a phone and a laptop
         agree, and a second customer on the same phone is not greeted
         with the first one's history.
       * "Welcome" for the whole of the first visit: this tab remembers it
         was the first, so the greeting does not change its mind on a
         refresh, or on coming back to the dashboard from My orders.
       * With the customer's first name when the shop knows it.

     Accounts made before build 98 carry no time yet. One confirmed more
     than a day ago has signed in before (confirming the email signs a
     customer in, and an account that needs no confirming is signed in when
     it is made), so it is greeted as returning, and given its time now. */
  var FIRST_VISIT_KEY = 'vbp_portal_first_';
  var firstHere = {};
  var timeAsked = {};
  function firstVisit(uid, mark) {
    if (mark) firstHere[uid] = true;
    try {
      if (mark) sessionStorage.setItem(FIRST_VISIT_KEY + uid, '1');
      else if (sessionStorage.getItem(FIRST_VISIT_KEY + uid) === '1') return true;
    } catch (e) { /* a private window: this page's own memory only */ }
    return !!firstHere[uid];
  }
  /* Signed out: the first visit is over. Signing in again in the same tab
     is coming back. */
  function forgetFirstVisit(uid) {
    if (!uid) return;
    delete firstHere[uid];
    try { sessionStorage.removeItem(FIRST_VISIT_KEY + uid); } catch (e) {}
  }
  /* Kept on the account (user_metadata), once. The answer changes nothing
     on this page: the greeting was decided before it was asked. */
  function keepPortalSince(uid) {
    if (!sb || !sb.auth || typeof sb.auth.updateUser !== 'function' || timeAsked[uid]) return;
    timeAsked[uid] = true;
    try {
      Promise.resolve(sb.auth.updateUser({ data: { portal_since: new Date().toISOString() } }))
        .then(function () {}, function () {});
    } catch (e) {}
  }
  function firstName() {
    var n = String((api.profile && api.profile.name) || (api.user && api.user.metaName) || '').trim();
    var f = n.split(/\s+/)[0] || '';
    return f.length > 24 ? '' : f;
  }
  var A_DAY = 86400000;
  function greeting() {
    var u = api.user || {};
    var seen = !!u.portalSince;
    var before = false;
    if (!seen) {
      var since = Date.parse(u.confirmedAt || u.createdAt || '');
      before = !!since && Date.now() - since > A_DAY;
    }
    var first = (!seen && !before) || firstVisit(u.id);
    if (!seen && !before) firstVisit(u.id, true);
    if (!seen) keepPortalSince(u.id);
    var name = firstName();
    return { first: first, text: (first ? 'Welcome' : 'Welcome back') + (name ? ', ' + name : '') };
  }

  function drawDashboard(host) {
    if (host.classList) host.classList.add('ac-dash');
    var box = el('div', 'pt');
    var hero = el('div', 'pt-hero');
    var top = el('div', 'pt-top');
    top.appendChild(el('span', 'pt-brand', brandWord()));
    top.appendChild(el('span', 'pt-badge', 'Customer portal'));
    hero.appendChild(top);
    var hello = greeting();
    var h1 = el('h1', 'pt-welcome', hello.text);
    h1.setAttribute('data-first', hello.first ? 'yes' : 'no');
    hero.appendChild(h1);
    hero.appendChild(el('p', 'pt-sub', hello.first
      ? 'Your account is ready: your shopping, rewards and account at a glance.'
      : 'Your shopping, rewards and account at a glance.'));

    /* The three figures, each the customer's own and each from where it
       lives: the orders from the shop's records, the wishlist from this
       account, the points from the business platform. */
    var tiles = el('div', 'pt-tiles');
    function tile(cls, sec, shop, label) {
      var a = shop ? el('a', 'pt-tile ' + cls) : pageLink('pt-tile ' + cls, sec);
      if (shop) {
        a.href = BASE_PATH() + shop;
        a.addEventListener('click', function (e) {
          if (typeof renderHooks.go !== 'function' || e.ctrlKey || e.metaKey) return;
          e.preventDefault(); renderHooks.go(shop);
        });
      }
      var n = el('b', 'pt-n', '··');
      a.appendChild(n);
      a.appendChild(el('span', 'pt-l', label));
      tiles.appendChild(a);
      return { n: n, a: a };
    }
    if (historyOn()) {
      var tOrders = tile('pt-t-orders', 'orders', '', 'Orders');
      myOrders().then(function (rows) { tOrders.n.textContent = two(rows.length); },
                      function () { tOrders.n.textContent = '–'; });
    }
    if (wishlistOn()) {
      var tWish = tile('pt-t-wish', '', 'wishlist', 'Wishlist');
      tWish.n.textContent = two(wishlistNow().length);
    }
    if (rewardsOn()) {
      var tPts = tile('pt-t-points', 'rewards', '', 'Points');
      window.VBP_REWARDS.status(false).then(function (s) {
        if (s && s.linked && !s.unavailable && !s.missing) {
          tPts.n.textContent = window.VBP_REWARDS.points(s.points);
        } else if (s && !s.linked) {
          tPts.n.textContent = 'Join';
          tPts.a.querySelector('.pt-l').textContent = 'Rewards';
        } else {
          tPts.n.textContent = '–';
        }
      }, function () { tPts.n.textContent = '–'; });
    }
    tiles.className = 'pt-tiles pt-tiles-' + tiles.children.length;
    if (tiles.children.length) hero.appendChild(tiles);
    box.appendChild(hero);

    var body = el('div', 'pt-body');
    showNotice(body);
    if (needsVerifiedEmail() && !api.user.emailConfirmed) {
      body.appendChild(el('div', 'ac-warn',
        'Your email address is not confirmed yet, so you cannot check out. ' +
        'Check your inbox for the link we sent to ' + api.user.email + '.'));
    }

    /* BUILD 98 · the three groups each in a section of their own, and the
       sections and the foot in one block (pt-cols). On a phone that block
       is drawn exactly as before, one group under the next; on a computer
       it is three columns, so the dashboard fits the screen (styles.css,
       "the portal on a computer"). */
    var cols = el('div', 'pt-cols');
    body.appendChild(cols);
    var groups = 0;
    function group(title, kind) {
      if (groups++) cols.appendChild(el('hr', 'pt-rule'));
      var sec = el('section', 'pt-sec pt-sec-' + kind);
      sec.appendChild(el('h2', 'pt-h', title));
      cols.appendChild(sec);
      return sec;
    }

    var shopping = SHOPPING.filter(function (x) { return x.on(); });
    if (shopping.length) {
      var secShop = group('My shopping', 'shop');
      var grid = el('div', 'pt-grid');
      shopping.forEach(function (x) {
        var a = x.shop ? el('a', 'pt-card') : pageLink('pt-card', x.sec);
        if (x.shop) {
          a.href = BASE_PATH() + x.shop;
          a.addEventListener('click', function (e) {
            if (typeof renderHooks.go !== 'function' || e.ctrlKey || e.metaKey) return;
            e.preventDefault(); renderHooks.go(x.shop);
          });
        }
        a.setAttribute('data-page', x.sec || x.shop);
        a.appendChild(icon(x.ic));
        a.appendChild(el('span', 'pt-t', x.t));
        a.appendChild(el('span', 'pt-s', x.s));
        grid.appendChild(a);
      });
      secShop.appendChild(grid);
    }

    var mine = MINE.filter(function (x) { return x.on(); });
    /* The owner, 21 November: "Where it's written My Vaultique, write My Vault". */
    var secVault = group('My Vault', 'vault');
    var rows = el('div', 'pt-rows');
    mine.forEach(function (x) {
      var a = pageLink('pt-row', x.sec);
      a.setAttribute('data-page', x.sec);
      a.appendChild(icon(x.ic));
      a.appendChild(el('span', 'pt-t', x.t));
      rows.appendChild(a);
    });
    secVault.appendChild(rows);

    var secSafe = group('Security and privacy', 'safe');
    var ul = el('ul', 'pt-list');
    SAFE.filter(function (x) { return x.on(); }).forEach(function (x) {
      var li = el('li');
      var a = pageLink('pt-li', x.sec);
      a.setAttribute('data-page', x.sec);
      a.textContent = x.t;
      li.appendChild(a);
      ul.appendChild(li);
    });
    secSafe.appendChild(ul);

    var foot = el('div', 'pt-foot');
    /* BUILD 99 · the customer app on this phone, while Settings > Shop app
       is on: "Installed on this phone", or an offer to install it, where
       the browser can tell (assets/shop-app.js). Nothing otherwise. */
    if (window.VBP_APP && typeof window.VBP_APP.accountLine === 'function') {
      try {
        var appLine = window.VBP_APP.accountLine();
        if (appLine) foot.appendChild(appLine);
      } catch (e) { /* the dashboard draws without it */ }
    }
    /* The address in a span of its own, so a computer can give it a line
       of its own (styles.css, "the portal on a computer"). */
    var who = el('span', 'pt-who', 'Signed in as ');
    who.appendChild(el('span', 'pt-who-mail', api.user.email));
    foot.appendChild(who);
    var out = el('button', 'btn btn-outline btn-sm pt-out', 'Sign out');
    out.type = 'button';
    out.addEventListener('click', function () {
      out.disabled = true;
      signOut('local').then(function () { nav(''); render(host); });
    });
    foot.appendChild(out);
    cols.appendChild(foot);

    box.appendChild(body);
    host.appendChild(box);
  }
  /* The wishlist as it is once this device's and the account's are put
     together (mergeWishlist): drawn before the shop has merged them, the
     dashboard would count only this device's. */
  function wishlistNow() {
    var local = typeof renderHooks.wishlist === 'function' ? (renderHooks.wishlist() || []) : [];
    var out = Array.isArray(local) ? local.slice() : [];
    var mine = (wishlistFollows() && api.profile && Array.isArray(api.profile.wishlist)) ? api.profile.wishlist : [];
    mine.forEach(function (sku) { if (out.indexOf(sku) < 0) out.push(sku); });
    return out;
  }
  function brandName() {
    var n = typeof renderHooks.shopName === 'function' ? String(renderHooks.shopName() || '') : '';
    return n.trim().split(/\s+/)[0] || 'Vaultique';
  }

  /* ---- a page of the account -------------------------------------------- */
  var PAGES = {
    orders: { title: 'My orders', on: historyOn, draw: drawOrdersPage },
    refunds: { title: 'Returns & refunds', on: historyOn, draw: drawRefunds },
    recent: { title: 'Recently viewed', on: always, draw: drawRecent },
    purchased: { title: 'Recently purchased', on: historyOn, draw: drawPurchased },     // build 90
    alerts: { title: 'Product alerts', on: alertsPageOn, draw: drawAlerts },
    giftlist: { title: 'Gift list', on: giftOn, draw: drawGiftList },
    preferences: { title: 'Shopping preferences', on: prefsOn, draw: drawPreferences },
    details: { title: 'Personal details', on: always, draw: function (host) { host.appendChild(detailsCard(host)); } },
    addresses: { title: 'Address book', on: addressesAllowed, draw: function (host) { host.appendChild(addressCard()); } },
    rewards: { title: 'Rewards & membership', on: rewardsOn, draw: drawRewards },
    support: { title: 'Customer support', on: always, draw: drawSupport },
    notifications: { title: 'Notifications', on: always, draw: drawNotifications },
    password: { title: 'Password and authentication', on: passwordOn, draw: drawPassword },
    passkeys: { title: 'Passkeys', on: passkeysOn, draw: drawPasskeys },               // build 102
    sessions: { title: 'Active devices and sessions', on: always, draw: drawSessions },
    privacy: { title: 'Privacy and marketing preferences', on: always, draw: drawPrivacy },
    data: { title: 'Download my personal data', on: always, draw: drawData },
    close: { title: 'Close my account', on: closingOn, draw: function (host) { host.appendChild(dangerCard(host)); } }
  };

  /* BUILD 98 · the pages that are lists of cards may use more of a
     computer's screen (two columns, styles.css); an order's own page and
     the forms keep a reading width. */
  var WIDE_PAGES = { orders: 1, refunds: 1, recent: 1, purchased: 1, alerts: 1 };

  function drawPage(host, page) {
    var bar = el('div', 'pt-bar');
    var detail = view.sec === 'orders' && view.arg;
    if (host.classList && WIDE_PAGES[view.sec] && !detail) host.classList.add('ac-wide');
    var back = pageLink('pt-back', detail ? 'orders' : '');
    back.appendChild(icon('back', 'pt-back-ic'));
    back.appendChild(document.createTextNode(detail ? 'My orders' : 'My account'));
    bar.appendChild(back);
    host.appendChild(bar);
    host.appendChild(el('h1', 'pt-title serif', detail ? 'Order ' + view.arg : page.title));
    page.draw(host);
  }

  /* The website's own function for the records only the shop may read,
     asked as the signed-in customer (netlify/functions/account-portal.js). */
  var PORTAL_FN = '/.netlify/functions/account-portal';
  function portalAsk(action, data) {
    if (!sb || !api.user) return Promise.reject(new Error('Please sign in first.'));
    return Promise.resolve(sb.auth.getSession()).then(function (r) {
      var s = r && r.data && r.data.session;
      var token = (s && s.access_token) || api.token;
      if (!token) throw new Error('Please sign in again.');
      return fetch(PORTAL_FN, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(Object.assign({ action: action }, data || {}))
      });
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (b) {
        if (!b || typeof b !== 'object') throw new Error('That could not be read just now. Please try again shortly.');
        if (!res.ok) throw new Error(b.error || 'That could not be done just now. Please try again shortly.');
        return b;
      });
    }, function (e) {
      if (e && e.message && !/fetch|network|load failed/i.test(e.message)) throw e;
      throw new Error('Check your connection and try again.');
    });
  }

  function money(v) { return renderHooks.money ? renderHooks.money(Number(v) || 0) : 'K' + (Number(v) || 0).toFixed(2); }
  function day(iso) { return iso ? (renderHooks.date ? renderHooks.date(iso) : new Date(iso).toLocaleDateString()) : ''; }

  /* ---- an order's state, in the owner's words ---------------------------
     "The account should distinguish between requested, confirmed, paid,
     fulfilled and completed orders." One word for the badge, from what the
     shop's records say, and the same words everywhere an order is shown. */
  function rungUp(o) { return !!(o.pos_completed_at || o.pos_receipt_no || o.pos_sale_id); }
  function paidOnline(o) { return o.payment_method === 'online' && o.payment_status === 'paid'; }
  function stage(o) {
    var s = o.status || 'pending', collect = o.fulfilment === 'collection';
    if (s === 'cancelled') return { key: 'cancelled', word: 'Cancelled' };
    if (s === 'completed') return { key: 'completed', word: 'Completed' };
    if (s === 'delivered') return { key: 'delivered', word: collect ? 'Collected' : 'Delivered' };
    if (s === 'dispatched') return { key: 'dispatched', word: 'On its way' };
    if (s === 'ready') return { key: 'ready', word: 'Ready for collection' };
    if (s === 'confirmed' && rungUp(o)) return { key: 'preparing', word: 'Preparing' };
    if (paidOnline(o)) return { key: 'paid', word: 'Paid' };
    if (s === 'confirmed') return { key: 'confirmed', word: 'Confirmed' };
    if (o.payment_method === 'online' && (o.payment_status === 'failed' || o.payment_status === 'expired')) {
      return { key: 'unpaid', word: 'Payment not completed' };
    }
    /* Build 91: money came in and the shop is checking it (it did not match
       the order, or the shop's checks held it). Never "awaiting payment",
       which would invite paying again. */
    if (o.payment_method === 'online' && o.payment_status === 'review') return { key: 'checking', word: 'Payment being checked' };
    if (o.payment_method === 'online') return { key: 'awaiting', word: 'Awaiting payment' };
    return { key: 'requested', word: 'Requested' };
  }
  /* What the word means, in a line. */
  function stageNote(o, st) {
    var collect = o.fulfilment === 'collection';
    switch (st.key) {
      case 'requested': return 'You sent this order. We confirm it with you on WhatsApp before anything is paid.';
      case 'awaiting': return 'The payment was started but has not been confirmed yet.';
      case 'checking': return 'We have received a payment for this order and are checking it. We will contact you; please do not pay again.';
      case 'unpaid': return 'The payment was not completed, so nothing was charged. You can order again at any time.';
      case 'paid': return 'Paid online. We are getting it ready.';
      case 'confirmed': return 'We have confirmed your order.';
      case 'preparing': return 'Paid, and we are getting it ready' + (collect ? ' for you to collect.' : ' to send.');
      case 'dispatched': return 'On its way to you.';
      case 'ready': return 'Ready for you to collect at the shop.';
      case 'delivered': return collect ? 'You have collected it.' : 'Delivered.';
      case 'completed': return 'Completed at the shop.';
      case 'cancelled': return 'This order was cancelled.';
    }
    return '';
  }
  /* The five steps, each done or not, with its date. */
  function journey(o) {
    var s = o.status || 'pending', collect = o.fulfilment === 'collection';
    var rung = rungUp(o), cancelled = s === 'cancelled';
    var paid = !cancelled && (paidOnline(o) || rung || !!o.paid_at);
    var confirmed = !cancelled && (s !== 'pending' || rung || paidOnline(o));
    var fulfilled = s === 'delivered' || s === 'completed';
    var done = fulfilled;
    var steps = [
      { key: 'requested', label: 'Requested', at: o.created_at, done: true },
      { key: 'confirmed', label: 'Confirmed', at: o.pos_completed_at || (paidOnline(o) ? o.paid_at : null), done: confirmed },
      { key: 'paid', label: 'Paid', at: o.paid_at || o.pos_completed_at, done: paid },
      { key: 'fulfilled', label: collect ? 'Collected' : 'Delivered', at: o.delivered_at || (s === 'completed' ? o.pos_completed_at : null), done: fulfilled },
      { key: 'completed', label: 'Completed', at: o.delivered_at || (s === 'completed' ? o.pos_completed_at : null), done: done }
    ];
    if (cancelled) steps = [steps[0], { key: 'cancelled', label: 'Cancelled', at: o.updated_at || null, done: true, stop: true }];
    var last = -1;
    steps.forEach(function (x, i) { if (x.done) last = i; });
    if (last > -1) steps[last].now = true;
    return steps;
  }
  function journeyRail(o) {
    var steps = journey(o);
    var ol = el('ol', 'oj oj-' + steps.length);
    ol.setAttribute('aria-label', 'Where your order is');
    steps.forEach(function (x) {
      var li = el('li', 'oj-step' + (x.done ? ' done' : '') + (x.now ? ' now' : '') + (x.stop ? ' stop' : ''));
      li.setAttribute('data-step', x.key);
      li.appendChild(el('b', null, x.label));
      if (x.done && x.at) li.appendChild(el('span', 'oj-at', day(x.at)));
      ol.appendChild(li);
    });
    return ol;
  }

  /* ---- BUILD 100 · the order's timeline ---------------------------------
     The order's own page shows every step it has passed or has still to
     pass, each with its date and the step reached marked
     (assets/progress.js, timeline). The rail of five above (journeyRail)
     is what a page without that file still shows. */
  /* The earlier of two times (either may be missing). */
  function earlier(a, b) {
    var x = Date.parse(a || ''), y = Date.parse(b || '');
    if (isNaN(x)) return isNaN(y) ? null : b;
    if (isNaN(y)) return a;
    return y < x ? b : a;
  }
  function timelineOf(o) {
    var s = o.status || 'pending';
    return {
      status: s,
      fulfilment: o.fulfilment === 'collection' ? 'collection' : 'delivery',
      createdAt: o.created_at || null,
      paid: paidOnline(o) || rungUp(o) || !!o.paid_at,
      paidAt: o.paid_at || o.pos_completed_at || null,
      online: o.payment_method === 'online',
      rungUp: rungUp(o),
      /* No order records when it was confirmed. A payment, online or at
         the till, is taken only for a confirmed order (paying online
         confirms it), so the first of those is the time shown. */
      confirmedAt: earlier(o.paid_at, o.pos_completed_at),
      dispatchedAt: o.dispatched_at || null,
      readyAt: o.ready_at || null,
      deliveredAt: o.delivered_at || null,
      deliveredBy: o.delivered_by || null,
      completedAt: s === 'completed' && !o.delivered_at ? (o.pos_completed_at || null) : null,
      cancelledAt: s === 'cancelled' ? (o.updated_at || null) : null,
      note: o.ship_note || null
    };
  }
  function orderTimeline(host, o, st) {
    var PG = window.VBP_PROGRESS || null;
    if (PG && typeof PG.timeline === 'function') {
      PG.timeline(host, timelineOf(o), { say: stageNote(o, st || stage(o)) });
      return;
    }
    host.appendChild(journeyRail(o));
  }

  /* ---- BUILD 100 · the app's Orders tab and Account rows ------------------
     PLAN-CUSTOMER-APP, section 6.1. /orders is the Orders tab: signed in,
     the customer's orders (the account's own Orders page); a guest, or a
     shop without accounts, is told how to open an order from the link in
     its emails, and, where there are accounts, offered signing in to see
     them all. A guest's order links are not remembered on the phone: each
     is the key to its order, and a phone can be shared. */
  function appOn() {
    return document.documentElement.classList.contains('vbp-app-on');
  }
  function renderOrdersTab(host, soft) {
    if (!host) return;
    if (enabled() && signedIn() && historyOn()) { render(host, 'orders', '', !!soft); return; }
    /* soft: drawn again only if what it depends on has changed (the page
       is asked again whenever the account's state is heard of). */
    var key = 'orders-tab|' + (enabled() ? 1 : 0) + '|' + (signedIn() ? 1 : 0) + '|' + (historyOn() ? 1 : 0);
    if (soft && key === drawn && host.firstChild) return;
    drawn = key;                     // an account page is drawn afresh after this
    host.innerHTML = '';
    if (host.classList) host.classList.remove('ac-dash', 'ac-wide');
    var c = card('Your orders');
    c.classList.add('ac-orders-tab');
    c.appendChild(el('p', 'ac-lead', 'Each order has a private page of its own, showing where it is, step by step. ' +
      'The link to it is in the emails we send about your order, after the words “Your order:”. ' +
      'Open that link on this phone to see it.'));
    if (enabled() && !signedIn()) {
      c.appendChild(el('p', 'ac-quiet', 'With an account, the orders you place while signed in are all listed here, ' +
        'with receipts and invoices.'));
      var acts = el('div', 'ac-actions');
      var go = pageLink('btn btn-gold ac-orders-signin', '');
      go.textContent = 'Sign in to see all your orders';
      acts.appendChild(go);
      c.appendChild(acts);
    } else if (enabled() && signedIn()) {
      c.appendChild(el('p', 'ac-quiet', 'This shop does not list orders on accounts.'));
    }
    var ask = askLink('Hello, I have a question about my order.', 'Ask us about an order');
    if (ask) { var a2 = el('div', 'ac-actions'); a2.appendChild(ask); c.appendChild(a2); }
    host.appendChild(c);
  }

  /* The Account tab of a shop without accounts, in the app. */
  function renderAppAccount(host) {
    if (!host) return;
    drawn = '';
    host.innerHTML = '';
    if (host.classList) host.classList.remove('ac-dash', 'ac-wide');
    var head = el('div', 'ac-head');
    head.appendChild(el('h1', 'serif', 'Account'));
    host.appendChild(head);
    var rows = appRows('none');
    if (rows) host.appendChild(rows);
  }

  /* Rows of the app's Account screen (example 4's idea): each a whole row
     to press, at least 56 pixels tall, with a line under its name.
     kind 'guest': help, and installing the app (the sign-in card is above);
     kind 'none' (no accounts): the orders as well. */
  function appRows(kind) {
    var box = el('div', 'ac-card ac-applist');
    var ul = el('ul', 'ac-rows');
    function row(node, ic, title, sub) {
      node.className = 'ac-row';        // the ask-us link's button look is not wanted in a row
      node.innerHTML = '';
      node.appendChild(icon(ic, 'ac-row-ic'));
      var w = el('span', 'ac-row-w');
      w.appendChild(el('span', 'ac-row-t', title));
      if (sub) w.appendChild(el('span', 'ac-row-s', sub));
      node.appendChild(w);
      var chev = el('span', 'ac-row-go');
      chev.setAttribute('aria-hidden', 'true');
      chev.textContent = '›';
      node.appendChild(chev);
      var li = el('li');
      li.appendChild(node);
      ul.appendChild(li);
    }
    if (kind === 'none') {
      var orders = el('a');
      orders.href = BASE_PATH() + 'orders';
      orders.addEventListener('click', function (e) {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1 || typeof renderHooks.go !== 'function') return;
        e.preventDefault();
        renderHooks.go('orders');
      });
      row(orders, 'box', 'Your orders', 'Where an order is, from the link in its emails');
    }
    var help = askLink('Hello, ', 'Help and chat');
    if (!help) {
      help = el('a');
      help.href = BASE_PATH() + 'faq';
    }
    row(help, 'chat', 'Help and chat', 'Ask us anything: the live chat, or WhatsApp when it is closed');
    var line = window.VBP_APP && typeof window.VBP_APP.accountLine === 'function' ? window.VBP_APP.accountLine() : null;
    if (line) {
      var li = el('li', 'ac-row-app');
      li.appendChild(line);
      ul.appendChild(li);
    }
    box.appendChild(ul);
    return box;
  }

  /* ---- My orders --------------------------------------------------------- */
  function drawOrdersPage(host) {
    if (view.arg) { orderDetail(host, view.arg); return; }
    host.appendChild(ordersCard());
  }

  function ordersCard() {
    var c = card('Your orders');
    var list = el('div', 'ac-list');
    list.appendChild(el('p', 'ac-quiet', 'Loading…'));
    c.appendChild(list);
    /* What the words on an order mean, so the five are told apart. */
    var key = el('p', 'ac-quiet ac-key');
    key.textContent = 'Requested: you sent it, and we have not confirmed it yet (an order sent on WhatsApp is ' +
      'confirmed with you there). Confirmed: we have it in hand. Paid: paid online or at the shop. ' +
      'Delivered or Collected: it is with you. Completed: nothing is left to do.';
    c.appendChild(key);

    var PG = window.VBP_PROGRESS || null;
    function fill(said) {
    myOrders().then(function (rows) {
      list.innerHTML = '';
      if (!rows.length) {
        list.appendChild(el('p', 'ac-quiet', 'Nothing yet. Orders you place will appear here.'));
        return;
      }
      rows.forEach(function (o) {
        var row = el('div', 'ac-order');
        row.setAttribute('data-ref', o.ref || '');
        var top = el('div', 'ac-order-top');
        top.appendChild(el('span', 'ac-ref', o.ref || ''));
        /* BUILD 86 · one word for where it is, the same as on its own page. */
        var stg = stage(o);
        top.appendChild(el('span', 'ac-status is-' + stg.key, stg.word));
        row.appendChild(top);

        var when = el('div', 'ac-quiet');
        when.textContent = day(o.created_at) +
          (o.fulfilment === 'collection' ? ' · for collection' : ' · for delivery');
        row.appendChild(when);

        /* BUILD 78 · rung up at the shop, with goods still to go: the steps
           and, while it is on its way, the customer's two buttons. */
        var pg = PG && ('dispatched_at' in o) ? PG.fromRow(o) : null;
        if (pg && pg.rungUp && o.status !== 'completed' && o.status !== 'cancelled') {
          PG.draw(row, pg, {
            money: renderHooks.money,
            message: said && said.ref === o.ref ? said.words : '',
            onConfirm: function () { return confirmDelivery(o.id); },
            onExtend: function () { return askMoreTime(o.id); },
            after: function (r, words) { fill({ ref: o.ref, words: words }); }
          });
        }

        (o.order_items || []).forEach(function (it) {
          var line = el('div', 'ac-item');
          line.textContent = (it.qty > 1 ? it.qty + ' × ' : '') + (it.name || it.sku || '');
          if (it.price != null && renderHooks.money) {
            line.textContent += ' — ' + renderHooks.money(it.price);
          }
          row.appendChild(line);
        });
        if (o.total != null && renderHooks.money) {
          row.appendChild(el('div', 'ac-total', 'Total ' + renderHooks.money(o.total)));
        }
        /* BUILD 76 · rung up at the shop: the receipt, to keep. BUILD 78 ·
           "Completed at the shop" only when it was: goods still to go are not. */
        if (o.pos_receipt_no || o.pos_receipt) {
          row.appendChild(el('div', 'ac-quiet ac-receipt-no',
            (o.status === 'completed' ? 'Completed at the shop' : 'Rung up at the shop') +
            (o.pos_receipt_no ? ' · Receipt ' + o.pos_receipt_no : '')));
        }
        var acts = el('div', 'ac-order-acts');
        if (o.pos_receipt) {
          var dl = el('button', 'btn btn-outline btn-sm ac-receipt', 'Download receipt');
          dl.type = 'button';
          dl.addEventListener('click', function () { downloadReceipt(o); });
          acts.appendChild(dl);
        }
        /* BUILD 89 · the invoice, when the till gave the sale an invoice number. */
        if (o.pos_receipt && invoiceNo(o)) {
          var di = el('button', 'btn btn-outline btn-sm ac-invoice', 'Download invoice');
          di.type = 'button';
          di.addEventListener('click', function () { downloadInvoice(o); });
          acts.appendChild(di);
        }
        /* BUILD 86 · everything about it, on a page of its own. */
        if (o.ref) {
          var open = pageLink('btn btn-gold btn-sm ac-view', 'orders', o.ref);
          open.textContent = 'View order';
          acts.appendChild(open);
        }
        row.appendChild(acts);
        list.appendChild(row);
      });
    });
    }
    fill(null);
    return c;
  }

  /* ---- one order, in full ------------------------------------------------- */
  function orderDetail(host, ref) {
    var c = el('div', 'ac-card acd');
    c.appendChild(el('p', 'ac-quiet', 'Loading…'));
    host.appendChild(c);
    var PG = window.VBP_PROGRESS || null;

    function draw(said) {
      myOrders().then(function (rows) {
        var o = null;
        for (var i = 0; i < rows.length; i++) {
          if (String(rows[i].ref || '').toUpperCase() === String(ref).toUpperCase()) { o = rows[i]; break; }
        }
        c.innerHTML = '';
        if (!o) {
          c.appendChild(el('p', 'ac-lead', 'This order is not on your account.'));
          var back = pageLink('btn btn-outline btn-sm', 'orders');
          back.textContent = 'See my orders';
          c.appendChild(back);
          return;
        }
        c.setAttribute('data-ref', o.ref || '');
        var st = stage(o);
        var top = el('div', 'ac-order-top');
        top.appendChild(el('span', 'ac-ref', o.ref || ''));
        top.appendChild(el('span', 'ac-status is-' + st.key, st.word));
        c.appendChild(top);
        c.appendChild(el('p', 'ac-lead acd-note', stageNote(o, st)));
        orderTimeline(c, o, st);

        /* Rung up, the goods still to go: the same steps and buttons as the
           list and the private link (assets/progress.js), while there is
           something still to happen. Its refund line is left to Refunds,
           below, which has every refund. */
        var pg = PG && ('dispatched_at' in o) ? PG.fromRow(o) : null;
        if (pg && pg.rungUp && ['confirmed', 'dispatched', 'ready'].indexOf(o.status) > -1) {
          PG.draw(c, Object.assign({}, pg, { refund: null, ship: null }), {
            money: renderHooks.money,
            steps: !PG.timeline,     // build 100: the timeline above has them
            message: said || '',
            onConfirm: function () { return confirmDelivery(o.id); },
            onExtend: function () { return askMoreTime(o.id); },
            after: function (r, words) { draw(words); }
          });
        }

        /* What was ordered, and what it came to. */
        c.appendChild(el('h3', 'acd-h', 'What you ordered'));
        var items = el('div', 'acd-items');
        (o.order_items || []).forEach(function (it) {
          var line = el('div', 'acd-line');
          line.appendChild(el('span', 'acd-what', (it.qty > 1 ? it.qty + ' × ' : '') + (it.name || it.sku || '')));
          line.appendChild(el('span', 'acd-amt', it.price != null ? money(Number(it.price) * (Number(it.qty) || 1)) : ''));
          items.appendChild(line);
        });
        c.appendChild(items);
        var sums = el('div', 'acd-sums');
        function sum(label, v, strong) {
          if (v == null || v === '') return;
          var line = el('div', 'acd-line' + (strong ? ' acd-total' : ''));
          line.appendChild(el('span', 'acd-what', label));
          line.appendChild(el('span', 'acd-amt', money(v)));
          sums.appendChild(line);
        }
        if (o.goods_total != null && o.delivery_fee != null) {
          sum('Pieces', o.goods_total);
          sum(o.fulfilment === 'collection' ? 'Collection' : 'Delivery', o.delivery_fee);
        }
        sum('Total', o.total, true);
        if (paidOnline(o) && o.paid_amount != null) sum('Paid online', o.paid_amount);
        c.appendChild(sums);

        /* How it was ordered, and where it goes. */
        c.appendChild(el('h3', 'acd-h', 'Ordering and delivery'));
        var kv = el('dl', 'acd-kv');
        function pair(k, v) { if (!v) return; kv.appendChild(el('dt', null, k)); kv.appendChild(el('dd', null, v)); }
        pair('Placed', day(o.created_at));
        pair('How', o.payment_method === 'online'
          ? 'On the website, paying online' + (o.pay_channel ? ' (' + channelWord(o.pay_channel) + ')' : '')
          : 'On WhatsApp, paying at the shop or as agreed with us');
        pair(o.fulfilment === 'collection' ? 'Collection' : 'Delivery to',
             o.fulfilment === 'collection' ? 'At the shop' : (o.address || ''));
        if (o.ship_note) pair('From the shop', o.ship_note);
        /* BUILD 89 · the courier and the tracking number, as the shop
           recorded them, with the courier's own page when it has one. */
        if (o.ship_courier) pair('Courier', o.ship_courier);
        if (o.ship_tracking) pair('Tracking number', o.ship_tracking);
        if (o.delivered_at) {
          pair(o.fulfilment === 'collection' ? 'Collected' : 'Delivered',
               day(o.delivered_at) + (BY_WHOM[o.delivered_by] ? ', ' + BY_WHOM[o.delivered_by] : ''));
        }
        if (o.pos_receipt_no) pair('Receipt', o.pos_receipt_no);
        if (invoiceNo(o)) pair('Invoice', invoiceNo(o));
        c.appendChild(kv);
        shipExtras(c, o);
        instructionsBlock(c, o, insSaid, function (words) { insSaid = words || ''; draw(''); });
        insSaid = '';

        /* Refunds on this order: the platform's, as Flutterwave or the till
           recorded them, and any still on its way. */
        var rf = el('div', 'acd-refunds');
        c.appendChild(rf);
        refundLines(o, rf);

        var acts = el('div', 'ac-actions');
        if (o.pos_receipt) {
          var dl = el('button', 'btn btn-outline btn-sm ac-receipt', 'Download receipt');
          dl.type = 'button';
          dl.addEventListener('click', function () { downloadReceipt(o); });
          acts.appendChild(dl);
        }
        if (o.pos_receipt && invoiceNo(o)) {
          var di = el('button', 'btn btn-outline btn-sm ac-invoice', 'Download invoice');
          di.type = 'button';
          di.addEventListener('click', function () { downloadInvoice(o); });
          acts.appendChild(di);
        }
        var ask = askLink('Hello, I have a question about my order ' + o.ref + '.', 'Ask about this order');
        if (ask) acts.appendChild(ask);
        orderAgainButton(o, acts, c);            // build 90
        c.appendChild(acts);

        /* BUILD 87 · its requests, and the buttons to ask the shop. */
        requestsBlock(c, o, function (words) { reqSaid = words || ''; draw(''); }, reqSaid);
        reqSaid = '';
      });
    }
    var reqSaid = '', insSaid = '';
    draw('');
  }

  /* BUILD 89 · the courier's own tracking page and the shop's updates, under
     the order's details. A link only to an https page (the database lets in
     nothing else either). */
  function safeTrackLink(u) {
    return /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?(\/[^\s<>"'`\\]*)?$/.test(String(u || '')) ? String(u) : '';
  }
  function shipExtras(host, o) {
    var link = safeTrackLink(o.ship_tracking_url);
    if (link) {
      var a = el('a', 'btn btn-outline btn-sm ac-track', 'Track your delivery');
      a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer';
      var p = el('p', 'acd-track');
      p.appendChild(a);
      host.appendChild(p);
    }
    /* BUILD 103 · the tracking history, when the order has one, in place of
       the updates, which carry the same lines (assets/progress.js says what
       is left out so that no step shows twice). */
    var PG = window.VBP_PROGRESS || null;
    if (PG && typeof PG.historyLines === 'function' && Array.isArray(o.tracking_steps) && o.tracking_steps.length) {
      var hl = PG.historyList(PG.historyLines(o.tracking_steps, {
        dispatchedAt: o.dispatched_at, deliveredAt: o.delivered_at, note: o.ship_note
      }), 'acd-updates acd-history', 'acd-up');
      if (hl) {
        host.appendChild(el('h3', 'acd-h', 'Delivery updates'));
        host.appendChild(hl);
      }
      return;
    }
    var ups = Array.isArray(o.ship_updates) ? o.ship_updates.slice().reverse() : [];
    if (!ups.length) return;
    host.appendChild(el('h3', 'acd-h', 'Delivery updates'));
    var list = el('ul', 'acd-updates');
    ups.forEach(function (u) {
      var li = el('li');
      li.appendChild(el('span', 'acd-up-at', u && u.at ? day(u.at) : ''));
      li.appendChild(el('span', 'acd-up-txt', u && u.text ? String(u.text) : ''));
      list.appendChild(li);
    });
    host.appendChild(list);
  }

  /* BUILD 89 · delivery instructions: the customer's words for the courier,
     given at checkout, changed here until the order is on its way (the
     database decides: order_set_instructions). The shop is told by email. */
  var INS_WHY = {
    on_its_way: 'Your order is already on its way, so the instructions can no longer be changed here. Please contact us.',
    cancelled: 'This order has been cancelled.',
    collection: 'This order is being collected, so it needs no delivery instructions.',
    too_long: 'Please keep the instructions to 300 characters.',
    busy: 'The instructions have been changed several times just now. Please try again in a while.',
    signin: 'Please sign in again.',
    not_found: 'This order is not on your account.',
    offline: 'That did not reach us. Please check your connection and try again.'
  };
  function instructionsBlock(host, o, said, after) {
    if (o.fulfilment === 'collection' || !('delivery_instructions' in o)) return;
    var open = ['pending', 'confirmed'].indexOf(o.status || 'pending') > -1 && !o.dispatched_at;
    if (!o.delivery_instructions && !open) return;
    var box = el('div', 'acd-ins');
    box.appendChild(el('h3', 'acd-h', 'Delivery instructions'));
    var shown = el('p', 'acd-ins-txt' + (o.delivery_instructions ? '' : ' ac-quiet'),
                   o.delivery_instructions || 'None given. Add a landmark, the gate, or the best time to deliver.');
    box.appendChild(shown);
    var msg = el('p', 'acd-ins-msg', said || '');
    if (said) msg.className += ' ok';
    if (open && sb && signedIn()) {
      var edit = el('button', 'btn btn-outline btn-sm acd-ins-edit', o.delivery_instructions ? 'Change instructions' : 'Add instructions');
      edit.type = 'button';
      edit.addEventListener('click', function () {
        edit.classList.add('hide');
        var form = el('div', 'acd-ins-form');
        var ta = el('textarea');
        ta.id = 'acd_instructions';
        ta.rows = 3; ta.maxLength = 300;
        ta.value = o.delivery_instructions || '';
        ta.setAttribute('aria-label', 'Delivery instructions');
        ta.placeholder = 'For the courier: a landmark, the gate, the best time to deliver';
        var save = el('button', 'btn btn-gold btn-sm acd-ins-save', 'Save');
        save.type = 'button';
        var cancel = el('button', 'btn btn-outline btn-sm acd-ins-cancel', 'Cancel');
        cancel.type = 'button';
        var row = el('div', 'ac-actions');
        row.appendChild(save); row.appendChild(cancel);
        form.appendChild(ta); form.appendChild(row);
        box.insertBefore(form, msg);
        ta.focus();
        cancel.addEventListener('click', function () { form.remove(); edit.classList.remove('hide'); msg.textContent = ''; });
        save.addEventListener('click', function () {
          save.disabled = true; cancel.disabled = true;
          msg.textContent = 'Saving…'; msg.className = 'acd-ins-msg';
          Promise.resolve(sb.rpc('order_set_instructions', { p_id: o.id, p_text: ta.value }))
            .then(function (r) { return r && !r.error && r.data && typeof r.data === 'object' ? r.data : { ok: false, why: 'offline' }; },
                  function () { return { ok: false, why: 'offline' }; })
            .then(function (r) {
              if (r.ok) { after(r.instructions ? 'Saved ✓ We have let the shop know.' : 'Removed ✓ We have let the shop know.'); return; }
              save.disabled = false; cancel.disabled = false;
              msg.textContent = INS_WHY[r.why] || INS_WHY.offline;
              msg.className = 'acd-ins-msg err';
              if (r.why === 'on_its_way' || r.why === 'cancelled') after('');
            });
        });
      });
      box.appendChild(edit);
    }
    box.appendChild(msg);
    host.appendChild(box);
  }

  var BY_WHOM = { customer: 'confirmed by you', shop: 'marked by the shop', auto: 'marked when the days ran out' };
  function channelWord(ch) {
    ch = String(ch || '').toLowerCase();
    if (/mobile|mpesa|airtel|mtn|zamtel/.test(ch)) return 'mobile money';
    if (/card/.test(ch)) return 'card';
    if (/bank|account|transfer/.test(ch)) return 'bank';
    return ch;
  }

  /* The ask-us button the rest of the shop uses: the live chat when it is
     open, WhatsApp when it is not (assets/app.js, enquireLink). */
  function askLink(text, label) {
    var a = el('a', 'btn btn-outline btn-sm ac-ask');
    if (typeof renderHooks.enquire === 'function') {
      try { renderHooks.enquire(a, text, label); } catch (e) { return null; }
      return a;
    }
    return null;
  }

  /* ---- Returns & refunds -------------------------------------------------- */
  var REFUND_WORDS = {
    'new': 'Being sent', sending: 'Being sent', unknown: 'Being sent',
    pending: 'On its way to you',
    completed: 'Refunded',
    failed: 'Not sent: we will contact you', refused: 'Not sent: we will contact you'
  };
  function refundRow(r) {
    var row = el('div', 'ac-refund');
    row.setAttribute('data-state', r.state || '');
    var top = el('div', 'ac-order-top');
    top.appendChild(el('span', 'ac-ref', r.order_ref || ''));
    top.appendChild(el('span', 'ac-status is-' + (r.state === 'completed' ? 'delivered' : (r.state === 'failed' || r.state === 'refused') ? 'unpaid' : 'awaiting'),
      REFUND_WORDS[r.state] || 'Being sent'));
    row.appendChild(top);
    row.appendChild(el('div', 'ac-item', (r.whole ? 'The whole order: ' : 'Part of the order: ') + money(r.amount)));
    var when = r.completed_at ? 'Refunded on ' + day(r.completed_at)
      : r.accepted_at ? 'Accepted by the payment service on ' + day(r.accepted_at) + '. Banks and mobile money can take a few days.'
      : r.requested_at ? 'Asked for on ' + day(r.requested_at) : '';
    if (when) row.appendChild(el('div', 'ac-quiet', when));
    return row;
  }
  /* A refund the platform recorded on the order itself (website 78, 81). */
  function orderRefundRow(o) {
    return refundRow({ order_ref: o.ref, state: 'completed', amount: o.refund_amount,
                       whole: o.refund_state === 'full', completed_at: o.refund_at });
  }
  var refundsAsked = null;
  function refundsOnTheWay() {
    if (!refundsAsked) {
      refundsAsked = portalAsk('refunds').then(function (b) { return Array.isArray(b.refunds) ? b.refunds : null; },
                                               function () { return null; });
      setTimeout(function () { refundsAsked = null; }, 30000);
    }
    return refundsAsked;
  }
  function refundLines(o, host) {
    refundsOnTheWay().then(function (list) {
      var mine = (list || []).filter(function (r) { return r.order_ref === o.ref; });
      /* Build 89: nothing at all when neither Flutterwave's list nor the order
         itself has a refund. Before, every order without one showed a
         "Refunds" heading over an empty "Refunded K0" line. */
      if (!mine.length && !o.refund_state) return;
      host.appendChild(el('h3', 'acd-h', 'Refunds'));
      if (mine.length) mine.forEach(function (r) { host.appendChild(refundRow(r)); });
      else host.appendChild(orderRefundRow(o));
      if (o.refund_ref) host.appendChild(el('p', 'ac-quiet', 'Reference ' + o.refund_ref));
    });
  }

  function drawRefunds(host) {
    var c = card('Refunds');
    var list = el('div', 'ac-list');
    list.appendChild(el('p', 'ac-quiet', 'Loading…'));
    c.appendChild(list);
    host.appendChild(c);
    Promise.all([myOrders(), refundsOnTheWay()]).then(function (got) {
      var orders = got[0] || [], sent = got[1];
      list.innerHTML = '';
      var shown = {};
      (sent || []).forEach(function (r) { shown[r.order_ref] = true; list.appendChild(refundRow(r)); });
      orders.forEach(function (o) { if (o.refund_state && !shown[o.ref]) list.appendChild(orderRefundRow(o)); });
      if (!list.children.length) {
        list.appendChild(el('p', 'ac-quiet', 'No refunds. When we refund an order, it shows here, and we email you.'));
      }
      if (sent === null) {
        list.appendChild(el('p', 'ac-quiet', 'Refunds still on their way could not be read just now.'));
      }
    });

    requestsCard(host);
  }

  /* ---- BUILD 87 · asking the shop: cancel, return, exchange, a problem ----
     The owner, 21 November 2026: "Every new customer-account feature must
     connect to the Business Platform where appropriate. For example, an
     approved refund must reflect in the website, Flutterwave and the
     Business Platform."

     So here a customer only ASKS. The request is kept by the website's
     database (supabase-customer-requests.sql); the shop accepts or
     declines it in the business platform's Online Orders (platform 512),
     or by hand in Admin > Orders; a refund that follows is the platform's
     Online Refund, as every refund is; and the customer is emailed each
     answer (netlify/functions/order-progress.js). These pages show what
     the shop decided, read back each time: nothing here keeps a state of
     its own.

     Switched off until Settings > Customer Accounts says so. Off, the
     database refuses a request whatever a browser sends, and the pages
     keep "Message us", as before. Photos go in the chat, which already
     takes them, with the request's number. */
  function requestsOn() { return historyOn() && api.settings.customerRequests === true; }

  var REASON_WORDS = {
    changed_mind: 'I changed my mind',
    ordered_by_mistake: 'I ordered it by mistake',
    too_slow: 'It is taking too long',
    wrong_size: 'The size or fit is wrong',
    not_as_shown: 'It is not as shown on the website',
    damaged: 'It arrived damaged',
    quality: 'A problem with its quality',
    wrong_item: 'It is not what I ordered',
    missing: 'Something is missing',
    other: 'Something else'
  };
  var KIND_WORDS = { cancel: 'Cancel the order', 'return': 'Return', exchange: 'Exchange', problem: 'A problem' };
  var REQUEST_STATES = {
    requested: { key: 'awaiting', word: 'With the shop' },
    accepted: { key: 'confirmed', word: 'Accepted' },
    declined: { key: 'unpaid', word: 'Not accepted' },
    done: { key: 'delivered', word: 'Done' },
    withdrawn: { key: 'requested', word: 'Withdrawn' }
  };
  /* Why a request cannot be sent, in the customer's words. */
  function requestWhy(kind, why) {
    switch (why) {
      case 'off': return 'Requests are not open just now. Please message us instead.';
      case 'signin': return 'Please sign in again.';
      case 'not_found': return 'This order is not on your account.';
      case 'cancelled': return 'This order is cancelled.';
      case 'say_more': return 'Please tell us a little more, in the box.';
      case 'say_instead': return 'Please say what you would like instead.';
      case 'which_pieces': return 'Please tick the pieces.';
      case 'unreadable': return 'Please choose a reason.';
      case 'answered': return 'The shop has already answered this request.';
      case 'too_late':
        if (kind === 'cancel') return 'This order is already being prepared or on its way, so it can no longer be cancelled here. Please message us.';
        if (kind === 'problem') return 'It is more than 30 days since this order arrived. Please message us.';
        return 'The days for a return or an exchange have passed. Please message us if something is wrong.';
      case 'not_yet':
        return kind === 'problem' ? 'You can report a problem once the order is on its way.'
                                  : 'You can ask once the order has arrived.';
    }
    return 'That could not be sent just now. Please try again shortly.';
  }
  function rpcAnswer(r) {
    if (r && r.error) throw r.error;
    return (r && r.data) || null;
  }
  /* Every request of the signed-in customer, newest first; none before the
     SQL has been run, or when they cannot be read just now. */
  function myRequests() {
    if (!sb || !signedIn()) return Promise.resolve([]);
    return Promise.resolve(sb.rpc('requests_mine')).then(function (r) {
      var d = r && !r.error ? r.data : null;
      return Array.isArray(d) ? d : [];
    }, function () { return []; });
  }
  /* What may be asked of one order now, as the database says. */
  function requestChoices(orderId) {
    if (!sb || !signedIn() || !requestsOn() || !orderId) return Promise.resolve(null);
    return Promise.resolve(sb.rpc('request_choices', { p_order: orderId })).then(function (r) {
      var d = r && !r.error ? r.data : null;
      return d && d.ok && d.choices ? d.choices : null;
    }, function () { return null; });
  }
  function requestOpen(rq) { return rq.status === 'requested' || rq.status === 'accepted'; }
  function piecesOf(rq) {
    return (Array.isArray(rq.items) ? rq.items : []).map(function (i) {
      return (Number(i.qty) > 1 ? i.qty + ' × ' : '') + (i.name || i.sku || '');
    }).filter(Boolean).join(', ');
  }

  /* One request: what was asked, and where it stands. */
  function requestRow(rq, opts) {
    opts = opts || {};
    var row = el('div', 'ac-refund rq-row');
    row.setAttribute('data-rq', rq.ref || '');
    row.setAttribute('data-state', rq.status || '');
    var st = REQUEST_STATES[rq.status] || REQUEST_STATES.requested;
    var top = el('div', 'ac-order-top');
    var title = el('span', 'ac-ref', KIND_WORDS[rq.kind] || 'Request');
    if (opts.withOrder && rq.orderRef) {
      title.appendChild(document.createTextNode(' · '));
      title.appendChild(el('span', 'rq-oref', rq.orderRef));   // the number kept on one line
    }
    top.appendChild(title);
    top.appendChild(el('span', 'ac-status is-' + st.key, st.word));
    row.appendChild(top);
    row.appendChild(el('div', 'ac-item', REASON_WORDS[rq.reason] || ''));
    if (piecesOf(rq)) row.appendChild(el('div', 'ac-quiet', piecesOf(rq)));
    if (rq.wants) row.appendChild(el('div', 'ac-quiet', 'Instead: ' + rq.wants));
    if (rq.detail) row.appendChild(el('div', 'ac-quiet rq-said', '“' + rq.detail + '”'));
    if (rq.answer) row.appendChild(el('div', 'rq-answer', 'From the shop: ' + rq.answer));
    var when = rq.status === 'done' && rq.doneAt ? 'Done on ' + day(rq.doneAt)
      : rq.decidedAt && rq.status !== 'withdrawn' ? 'Answered on ' + day(rq.decidedAt)
      : 'Asked on ' + day(rq.createdAt);
    row.appendChild(el('div', 'ac-quiet', when + ' · ' + (rq.ref || '')));

    var acts = el('div', 'ac-actions');
    var msg = el('p', 'ac-msg');
    if (rq.status === 'requested' && sb) {
      var wd = el('button', 'ac-link rq-withdraw', 'Withdraw');
      wd.type = 'button';
      var armed = false, timer = null;
      var disarm = function () { armed = false; wd.disabled = false; wd.textContent = 'Withdraw'; };
      wd.addEventListener('click', function () {
        if (!armed) {
          armed = true;
          wd.textContent = 'Withdraw it? Tap again';
          timer = setTimeout(disarm, 5000);
          return;
        }
        clearTimeout(timer);
        wd.disabled = true;
        say(msg, 'Withdrawing…', 'busy');
        Promise.resolve(sb.rpc('request_withdraw', { p_id: rq.id })).then(rpcAnswer).then(function (d) {
          if (!d || !d.ok) {
            disarm();
            say(msg, requestWhy(rq.kind, d && d.why), 'err');
            if (d && d.why === 'answered' && opts.after) opts.after(requestWhy(rq.kind, 'answered'));
            return;
          }
          if (opts.after) opts.after('Withdrawn. You can ask again while the order allows it.');
        }, function (e) { disarm(); say(msg, friendly(e), 'err'); });
      });
      acts.appendChild(wd);
    }
    if (requestOpen(rq) && rq.kind !== 'cancel') {
      var ph = askLink('Hello, here are photos for my request ' + rq.ref + ' (order ' + (rq.orderRef || '') + ').', 'Send photos');
      if (ph) { ph.classList.add('rq-photos-btn'); acts.appendChild(ph); }
    }
    if (opts.withOrder && rq.orderRef) {
      var open = pageLink('ac-link', 'orders', rq.orderRef);
      open.textContent = 'Open the order';
      acts.appendChild(open);
    }
    if (acts.children.length) { row.appendChild(acts); row.appendChild(msg); }
    return row;
  }

  /* The form for one kind of request, or for a return or an exchange. */
  function requestForm(host, o, kinds, ch, done, close) {
    var f = el('div', 'ac-inline rq-form');
    f.setAttribute('data-kinds', kinds.join(' '));
    var kind = kinds[0];
    var id = 'rq_' + String(o.ref || 'o').replace(/[^A-Za-z0-9]/g, '');
    f.appendChild(el('p', 'ac-lead rq-lead', kind === 'cancel'
      ? 'We will email you our answer. If we accept and you paid online, your money comes back the way you paid.'
      : kind === 'problem' ? 'Tell us what is wrong. We will email you our answer.'
      : 'Tell us which pieces and why. We will email you our answer, and arrange it with you.'));

    if (kinds.length > 1) {
      f.appendChild(el('span', 'rv-lbl', 'What would you like?'));
      var choice = el('div', 'rq-kinds');
      kinds.forEach(function (k, i) {
        var l = el('label', 'ac-check');
        var r = document.createElement('input');
        r.type = 'radio'; r.name = id + '_kind'; r.value = k; r.checked = i === 0;
        r.addEventListener('change', function () { if (r.checked) { kind = k; paint(); } });
        l.appendChild(r);
        l.appendChild(document.createTextNode(' ' + (k === 'return' ? 'Return it' : 'Exchange it for something else')));
        choice.appendChild(l);
      });
      f.appendChild(choice);
    }

    var pcsLbl = el('span', 'rv-lbl', 'Which pieces?');
    var pcsWrap = el('div', 'rq-pieces');
    f.appendChild(pcsLbl);
    f.appendChild(pcsWrap);
    var lines = o.order_items || [];
    var picks = lines.map(function (it) {
      var line = el('div', 'rq-piece');
      var l = el('label', 'ac-check');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = lines.length === 1;
      l.appendChild(cb);
      l.appendChild(document.createTextNode(' ' + (it.name || it.sku || '')));
      line.appendChild(l);
      var n = Math.max(1, Math.floor(Number(it.qty) || 1)), qty = null;
      if (n > 1) {
        qty = document.createElement('select');
        qty.className = 'rq-qty';
        qty.setAttribute('aria-label', 'How many of ' + (it.name || it.sku || 'this piece'));
        for (var q = 1; q <= n; q++) {
          var op = document.createElement('option');
          op.value = String(q); op.textContent = q + ' of ' + n;
          qty.appendChild(op);
        }
        qty.value = String(n);
        line.appendChild(qty);
      }
      pcsWrap.appendChild(line);
      return { sku: it.sku, cb: cb, qty: qty };
    });

    var rl = el('label', 'rv-lbl', 'Why?');
    rl.setAttribute('for', id + '_reason');
    var reason = document.createElement('select');
    reason.id = id + '_reason';
    f.appendChild(rl);
    f.appendChild(reason);

    var wl = el('label', 'rv-lbl', 'What would you like instead?');
    wl.setAttribute('for', id + '_wants');
    var wants = document.createElement('input');
    wants.type = 'text'; wants.id = id + '_wants'; wants.maxLength = 300;
    wants.placeholder = 'The same in another size, or another piece';
    f.appendChild(wl);
    f.appendChild(wants);

    var dl = el('label', 'rv-lbl', 'Tell us more');
    dl.setAttribute('for', id + '_detail');
    var detail = el('textarea');
    detail.id = id + '_detail'; detail.rows = 3; detail.maxLength = 1000;
    f.appendChild(dl);
    f.appendChild(detail);

    var photos = el('p', 'ac-quiet rq-photos', 'Photos help. Once this is sent, press Send photos beside it.');
    f.appendChild(photos);

    var acts = el('div', 'ac-actions');
    var send = el('button', 'btn btn-gold btn-sm rq-send', 'Send to the shop');
    send.type = 'button';
    var back = el('button', 'ac-link', 'Not now');
    back.type = 'button';
    back.addEventListener('click', close);
    acts.appendChild(send);
    acts.appendChild(back);
    f.appendChild(acts);
    var msg = el('p', 'ac-msg');
    f.appendChild(msg);
    /* What was missing is no longer said once they change something. */
    var unsay = function () { if (/\berr\b/.test(msg.className)) say(msg, ''); };
    f.addEventListener('input', unsay);
    f.addEventListener('change', unsay);

    function paint() {
      var reasons = (ch[kind] && ch[kind].reasons) || [];
      var was = reason.value;
      reason.innerHTML = '';
      var none = document.createElement('option');
      none.value = ''; none.textContent = 'Choose…';
      reason.appendChild(none);
      reasons.forEach(function (k) {
        var op = document.createElement('option');
        op.value = k; op.textContent = REASON_WORDS[k] || k;
        reason.appendChild(op);
      });
      if (reasons.indexOf(was) > -1) reason.value = was;
      var pieces = kind !== 'cancel' && picks.length > 0;
      pcsLbl.textContent = kind === 'problem' ? 'Which pieces, if any?' : 'Which pieces?';
      pcsLbl.style.display = pcsWrap.style.display = pieces ? '' : 'none';
      wl.style.display = wants.style.display = kind === 'exchange' ? '' : 'none';
      photos.style.display = kind === 'cancel' ? 'none' : '';
      dl.textContent = reason.value === 'other' ? 'Tell us more' : 'Tell us more (if you like)';
      send.textContent = kind === 'cancel' ? 'Ask to cancel' : 'Send to the shop';
    }
    reason.addEventListener('change', paint);
    paint();

    send.addEventListener('click', function () {
      var items = [];
      picks.forEach(function (p) {
        if (p.cb.checked && p.sku) items.push({ sku: p.sku, qty: p.qty ? Number(p.qty.value) : 1 });
      });
      if (!reason.value) { say(msg, requestWhy(kind, 'unreadable'), 'err'); reason.focus(); return; }
      if ((kind === 'return' || kind === 'exchange') && !items.length) { say(msg, requestWhy(kind, 'which_pieces'), 'err'); return; }
      if (kind === 'exchange' && !wants.value.trim()) { say(msg, requestWhy(kind, 'say_instead'), 'err'); wants.focus(); return; }
      if (reason.value === 'other' && !detail.value.trim()) { say(msg, requestWhy(kind, 'say_more'), 'err'); detail.focus(); return; }
      send.disabled = true;
      say(msg, 'Sending…', 'busy');
      Promise.resolve(sb.rpc('request_open', {
        p_order: o.id, p_kind: kind, p_reason: reason.value,
        p_detail: detail.value.trim() || null,
        p_items: kind === 'cancel' ? [] : items,
        p_wants: kind === 'exchange' ? wants.value.trim() : null
      })).then(rpcAnswer).then(function (d) {
        send.disabled = false;
        if (!d || !d.ok) { say(msg, requestWhy(kind, d && d.why), 'err'); return; }
        var ref = (d.request && d.request.ref) || '';
        done(d.again ? 'You had asked already: your request ' + ref + ' stands, below.'
                     : 'Sent: request ' + ref + '. The shop will email you its answer, and it shows here.');
      }, function (e) { send.disabled = false; say(msg, friendly(e), 'err'); });
    });

    host.appendChild(f);
    return f;
  }

  /* On an order's own page: its requests, and the buttons to ask. */
  function requestsBlock(c, o, after, said) {
    if (!sb || !signedIn() || !o || !o.id) return;
    var box = el('div', 'acd-requests');
    c.appendChild(box);
    Promise.all([myRequests(), requestChoices(o.id)]).then(function (got) {
      box.setAttribute('data-ready', 'yes');
      var mine = got[0].filter(function (rq) { return rq.orderRef === o.ref; });
      var ch = got[1];
      var openKind = {};
      mine.forEach(function (rq) { if (requestOpen(rq)) openKind[rq.kind] = true; });
      var can = function (k) { return !!(ch && ch[k] && ch[k].can && !openKind[k]); };
      var offers = [];
      if (can('cancel')) offers.push({ label: 'Cancel this order', kinds: ['cancel'] });
      var re = ['return', 'exchange'].filter(can);
      if (re.length) offers.push({ label: re.length === 2 ? 'Return or exchange' : re[0] === 'return' ? 'Return a piece' : 'Exchange a piece', kinds: re });
      if (can('problem')) offers.push({ label: 'Report a problem', kinds: ['problem'] });
      var late = !!(ch && ch['return'] && ch['return'].why === 'too_late' && !openKind['return'] && !openKind.exchange);
      if (!mine.length && !offers.length && !late && !said) return;

      box.appendChild(el('h3', 'acd-h', 'Requests'));
      if (said) box.appendChild(el('p', 'ac-msg ok rq-said-now', said));
      mine.forEach(function (rq) { box.appendChild(requestRow(rq, { after: after })); });
      if (late) box.appendChild(el('p', 'ac-quiet rq-late', requestWhy('return', 'too_late')));
      if (!offers.length) return;
      var row = el('div', 'ac-actions rq-offers');
      var formHost = el('div', 'rq-form-host');
      offers.forEach(function (of) {
        var b = el('button', 'btn btn-outline btn-sm rq-ask', of.label);
        b.type = 'button';
        b.setAttribute('data-kinds', of.kinds.join(' '));
        b.addEventListener('click', function () {
          row.style.display = 'none';
          formHost.innerHTML = '';
          var f = requestForm(formHost, o, of.kinds, ch, after, function () {
            formHost.innerHTML = '';
            row.style.display = '';
          });
          var first = f.querySelector('select, input');
          if (first && first.focus) {
            try { first.focus(); } catch (e) { /* nothing to do */ }
          }
        });
        row.appendChild(b);
      });
      box.appendChild(row);
      box.appendChild(formHost);
    });
  }

  /* Returns & refunds: every request, newest first, and how to ask. */
  function requestsCard(host) {
    var on = requestsOn();
    var r = card('Returns and exchanges');
    var list = el('div', 'ac-list rq-list');
    r.appendChild(list);
    r.appendChild(el('p', 'ac-lead', on
      ? 'To cancel an order, return or exchange a piece, or tell us about a problem, open the order in My orders.'
      : 'Would you like to return or exchange a piece, or is something wrong with an order? ' +
        'Message us with your order number and we will arrange it with you.'));
    var acts = el('div', 'ac-actions');
    if (on) {
      var mo = pageLink('btn btn-gold btn-sm rq-orders', 'orders');
      mo.textContent = 'My orders';
      acts.appendChild(mo);
    }
    var ask = askLink('Hello, I would like to return or exchange a piece from my order ', 'Message us');
    if (ask) acts.appendChild(ask);
    r.appendChild(acts);
    host.appendChild(r);
    function fill(said) {
      myRequests().then(function (rows) {
        list.innerHTML = '';
        if (said) list.appendChild(el('p', 'ac-msg ok', said));
        rows.forEach(function (rq) { list.appendChild(requestRow(rq, { withOrder: true, after: fill })); });
        list.style.display = list.children.length ? '' : 'none';
        list.setAttribute('data-ready', 'yes');
      });
    }
    list.style.display = 'none';
    fill('');
  }

  /* ---- Recently viewed ---------------------------------------------------- */
  function drawRecent(host) {
    var cards = typeof renderHooks.recentCards === 'function' ? renderHooks.recentCards() : [];
    if (!cards || !cards.length) {
      var c = card('Nothing yet');
      c.appendChild(el('p', 'ac-quiet', 'Pieces you look at on this device show here, so you can find them again.'));
      var shop = el('a', 'btn btn-gold btn-sm');
      shop.textContent = 'Go to the shop';
      shop.href = BASE_PATH() + 'shop';
      shop.addEventListener('click', function (e) {
        if (typeof renderHooks.go !== 'function') return;
        e.preventDefault(); renderHooks.go('shop');
      });
      c.appendChild(shop);
      host.appendChild(c);
      return;
    }
    host.appendChild(el('p', 'ac-quiet pt-lead', 'Pieces you looked at on this device, the latest first.'));
    var grid = el('div', 'grid pt-recent');
    cards.forEach(function (n) { grid.appendChild(n); });
    host.appendChild(grid);
  }

  /* ---- BUILD 90 · shopping (supabase-shopping.sql; the portal's plan,
     website 90): Recently purchased, Order again, Product alerts, the Gift
     list and Shopping preferences. Each on unless Settings > Customer
     Accounts switches it off. ------------------------------------------- */
  function orderAgainOn() {
    return historyOn() && (!api.settings || api.settings.orderAgain !== false) && typeof renderHooks.reorder === 'function';
  }
  function alertsPageOn() { return !api.settings || api.settings.productAlerts !== false; }
  function giftOn() { return wishlistOn() && wishlistFollows() && (!api.settings || api.settings.giftLists !== false); }
  function prefsOn() { return !api.settings || api.settings.shoppingPrefs !== false; }
  function notReady(err) {
    return /PGRST202|PGRST205|Could not find the (function|table)|does not exist/i.test(String((err && (err.message || err.code)) || ''));
  }
  function shopLink(label, route) {
    var a = el('a', 'btn btn-gold btn-sm', label);
    a.href = BASE_PATH() + (route || 'shop');
    a.addEventListener('click', function (e) {
      if (typeof renderHooks.go !== 'function') return;
      e.preventDefault(); renderHooks.go(route || 'shop');
    });
    return a;
  }

  /* Order again: each piece back in the cart, as many as before, at today's
     prices, never more than the shop has (app.js, reorderPieces). */
  function orderAgainButton(o, acts, host) {
    if (!orderAgainOn() || !o || !Array.isArray(o.order_items) || !o.order_items.length) return;
    var b = el('button', 'btn btn-gold btn-sm ac-again', 'Order again');
    b.type = 'button';
    b.addEventListener('click', function () {
      var r = renderHooks.reorder(o.order_items.map(function (i) { return { sku: i.sku, name: i.name, qty: i.qty }; })) ||
              { added: [], gone: [], fewer: [] };
      var msg = host.querySelector('.ac-again-msg');
      if (!msg) { msg = el('div', 'ac-again-msg'); msg.setAttribute('role', 'status'); host.appendChild(msg); }
      msg.innerHTML = '';
      if (r.added.length) msg.appendChild(el('p', '', 'In your cart, at today’s prices: ' + r.added.join(', ') + '.'));
      if (r.fewer.length) msg.appendChild(el('p', '', 'Fewer than last time, as that is all the shop has: ' + r.fewer.join(', ') + '.'));
      if (r.gone.length) msg.appendChild(el('p', '', 'Not on sale just now: ' + r.gone.join(', ') + '.'));
      if (!r.added.length && !r.gone.length && !r.fewer.length) msg.appendChild(el('p', '', 'There is nothing to add.'));
      if (r.added.length && typeof renderHooks.openCart === 'function') {
        var v = el('button', 'btn btn-outline btn-sm', 'View cart');
        v.type = 'button';
        v.addEventListener('click', function () { renderHooks.openCart(); });
        msg.appendChild(v);
      }
    });
    acts.insertBefore(b, acts.firstChild);
  }

  /* Recently purchased: the pieces of their own orders, the latest first,
     each once; those still in the shop as the shop's own cards. */
  function drawPurchased(host) {
    var box = el('div', 'ac-purchased');
    box.appendChild(el('p', 'ac-quiet', 'Loading…'));
    host.appendChild(box);
    myOrders().then(function (orders) {
      box.innerHTML = '';
      var seen = {}, items = [];
      (orders || []).forEach(function (o) {
        if (o.status === 'cancelled') return;
        (o.order_items || []).forEach(function (i) {
          if (!i || !i.sku || seen[i.sku]) return;
          seen[i.sku] = 1;
          items.push({ sku: i.sku, name: i.name, ref: o.ref, at: o.created_at });
        });
      });
      if (!items.length) {
        var c = card('Nothing yet');
        c.appendChild(el('p', 'ac-quiet', 'Pieces you buy show here, the latest first, so you can find them and buy them again.'));
        c.appendChild(shopLink('Go to the shop'));
        box.appendChild(c);
        return;
      }
      var still = items.filter(function (it) {
        var p = typeof renderHooks.product === 'function' ? renderHooks.product(it.sku) : null;
        return p && p.onShelf;
      });
      var gone = items.filter(function (it) { return still.indexOf(it) < 0; });
      box.appendChild(el('p', 'ac-quiet pt-lead', 'Pieces you have bought, the latest first. Buy one again from here, at today’s price.'));
      var cards = typeof renderHooks.cards === 'function' ? renderHooks.cards(still.map(function (it) { return it.sku; })) : [];
      if (cards && cards.length) {
        var grid = el('div', 'grid pt-recent');
        cards.forEach(function (n) { grid.appendChild(n); });
        box.appendChild(grid);
      }
      if (gone.length) {
        var g = card('No longer in the shop');
        var ul = el('ul', 'ac-gone');
        gone.forEach(function (it) { ul.appendChild(el('li', '', (it.name || it.sku) + ' · order ' + it.ref)); });
        g.appendChild(ul);
        box.appendChild(g);
      }
    });
  }

  /* Product alerts: theirs, waiting or sent, each with Stop. */
  var KIND_SAID = { back: 'When it is back in stock', price: 'If the price drops' };
  function drawAlerts(host) {
    var box = el('div', 'ac-alerts');
    box.appendChild(el('p', 'ac-quiet', 'Loading…'));
    host.appendChild(box);
    if (!sb) { box.innerHTML = ''; box.appendChild(el('p', 'ac-quiet', 'Please sign in again.')); return; }
    Promise.resolve(sb.from('product_alerts').select('id,sku,kind,name,price_at,created_at,sent_at,sent_price')
                      .order('created_at', { ascending: false })).then(function (r) {
      box.innerHTML = '';
      box.appendChild(el('p', 'ac-quiet pt-lead', 'We email you once when a piece is back in stock, or when it costs less than when ' +
        'you asked. On a piece’s page: Email me when it’s back, or Email me if the price drops.'));
      if (r && r.error) {
        box.appendChild(el('p', 'ac-quiet', notReady(r.error) ? 'Product alerts are not ready yet.' : 'Your alerts could not be read just now.'));
        return;
      }
      var rows = (r && r.data) || [];
      if (!rows.length) {
        var c = card('No alerts');
        c.appendChild(el('p', 'ac-quiet', 'You have not asked to be told about any piece yet.'));
        c.appendChild(shopLink('Go to the shop'));
        box.appendChild(c);
        return;
      }
      var list = el('div', 'ac-list');
      rows.forEach(function (a) {
        var p = typeof renderHooks.product === 'function' ? renderHooks.product(a.sku) : null;
        var row = el('div', 'ac-alert');
        var main = el('div', 'ac-alert-main');
        var name = el('a', 'ac-alert-name', (p && p.name) || a.name || a.sku);
        name.href = BASE_PATH() + 'product/' + encodeURIComponent(a.sku);
        name.addEventListener('click', function (e) {
          if (typeof renderHooks.go !== 'function') return;
          e.preventDefault(); renderHooks.go('product/' + encodeURIComponent(a.sku));
        });
        main.appendChild(name);
        main.appendChild(el('span', 'ac-alert-what', (KIND_SAID[a.kind] || '') +
          (a.kind === 'price' && a.price_at ? ' below ' + money(a.price_at) : '')));
        main.appendChild(el('span', 'ac-alert-state' + (a.sent_at ? ' is-sent' : ''),
          a.sent_at ? 'Emailed ' + day(a.sent_at) + (a.sent_price ? ', at ' + money(a.sent_price) : '') : 'Waiting'));
        row.appendChild(main);
        var stop = el('button', 'btn btn-outline btn-sm', a.sent_at ? 'Remove' : 'Stop');
        stop.type = 'button';
        stop.addEventListener('click', function () {
          stop.disabled = true;
          Promise.resolve(sb.from('product_alerts').delete().eq('id', a.id)).then(function (x) {
            if (x && x.error) { stop.disabled = false; stop.textContent = 'Try again'; return; }
            row.parentNode.removeChild(row);
            if (window.VBP_SHOPPING) window.VBP_SHOPPING.forgetAlerts();
            if (!list.children.length) {
              list.parentNode.removeChild(list);
              var none = card('No alerts');
              none.appendChild(el('p', 'ac-quiet', 'You have not asked to be told about any piece yet.'));
              none.appendChild(shopLink('Go to the shop'));
              box.appendChild(none);
            }
          }, function () { stop.disabled = false; stop.textContent = 'Try again'; });
        });
        row.appendChild(stop);
        list.appendChild(row);
      });
      box.appendChild(list);
    }, function () { box.innerHTML = ''; box.appendChild(el('p', 'ac-quiet', 'Your alerts could not be read just now.')); });
  }

  /* The Gift list: their wishlist behind a link of its own. */
  function giftUrl(token) {
    var origin = (window.location && window.location.origin) || '';
    return origin + BASE_PATH() + 'gift/' + encodeURIComponent(token);
  }
  function drawGiftList(host) {
    var box = el('div', 'ac-gift');
    host.appendChild(box);
    var c = card('Share your wishlist');
    c.appendChild(el('p', 'ac-lead', 'Share your wishlist as a gift list: whoever has the link sees the pieces and your first ' +
      'name, nothing else. Stop sharing at any time, and the link stops working.'));
    var n = wishlistNow().length;
    c.appendChild(el('p', 'ac-quiet', n ? 'On your wishlist now: ' + n + (n === 1 ? ' piece.' : ' pieces.')
                                        : 'Your wishlist is empty: add pieces with the heart first, and they appear on the list.'));
    var body = el('div', 'ac-gift-body');
    body.appendChild(el('p', 'ac-quiet', 'Loading…'));
    c.appendChild(body);
    box.appendChild(c);
    if (!sb) { body.innerHTML = ''; body.appendChild(el('p', 'ac-quiet', 'Please sign in again.')); return; }
    Promise.resolve(sb.from('gift_lists').select('token,title,note').eq('customer_id', api.user.id).maybeSingle())
      .then(function (r) {
        if (r && r.error) {
          body.innerHTML = '';
          body.appendChild(el('p', 'ac-quiet', notReady(r.error) ? 'Gift lists are not ready yet.' : 'This could not be read just now.'));
          return;
        }
        paint((r && r.data) || null, '');
      }, function () { body.innerHTML = ''; body.appendChild(el('p', 'ac-quiet', 'This could not be read just now.')); });

    function paint(g, said) {
      body.innerHTML = '';
      var tl = el('label', 'rv-lbl', 'A title for the list');
      tl.setAttribute('for', 'gl_title');
      var t = el('input', 'ac-in');
      t.type = 'text'; t.id = 'gl_title'; t.maxLength = 80;
      t.placeholder = (firstName() ? firstName() + '’s' : 'My') + ' gift list';
      t.value = (g && g.title) || '';
      var nl = el('label', 'rv-lbl', 'A note (optional)');
      nl.setAttribute('for', 'gl_note');
      var nt = el('textarea', 'ac-in');
      nt.id = 'gl_note'; nt.maxLength = 300; nt.rows = 2;
      nt.placeholder = 'For my birthday in March';
      nt.value = (g && g.note) || '';
      body.appendChild(tl); body.appendChild(t); body.appendChild(nl); body.appendChild(nt);
      var acts = el('div', 'ac-actions');
      var msg = el('p', 'ac-msg');
      msg.setAttribute('role', 'status');
      if (said) msg.textContent = said;
      var share = el('button', 'btn btn-gold btn-sm', g ? 'Save' : 'Share my wishlist');
      share.type = 'button';
      share.addEventListener('click', function () {
        share.disabled = true;
        Promise.resolve(sb.rpc('gift_list_share', { p_title: t.value, p_note: nt.value })).then(function (r) {
          var d = r && !r.error ? r.data : null;
          share.disabled = false;
          if (!d || !d.ok) { msg.textContent = (r && r.error && notReady(r.error)) ? 'Gift lists are not ready yet.' : 'That could not be saved just now.'; return; }
          paint({ token: d.token, title: d.title, note: d.note }, g ? 'Saved ✓' : 'Shared ✓ Send the link to whoever you like.');
        }, function () { share.disabled = false; msg.textContent = 'That could not be saved just now.'; });
      });
      acts.appendChild(share);
      if (g && g.token) {
        var link = el('input', 'ac-in ac-gift-link');
        link.type = 'text'; link.readOnly = true; link.value = giftUrl(g.token);
        link.setAttribute('aria-label', 'The link to your gift list');
        body.insertBefore(link, tl);
        body.insertBefore(el('p', 'ac-quiet', 'Your gift list’s link:'), link);
        var copy = el('button', 'btn btn-outline btn-sm', 'Copy the link');
        copy.type = 'button';
        copy.addEventListener('click', function () {
          var done = function () { msg.textContent = 'Copied ✓'; };
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link.value).then(done, function () { link.select(); });
          else { link.select(); try { document.execCommand('copy'); done(); } catch (e) { /* selected for them */ } }
        });
        acts.appendChild(copy);
        if (navigator.share) {
          var sh = el('button', 'btn btn-outline btn-sm', 'Share');
          sh.type = 'button';
          sh.addEventListener('click', function () {
            navigator.share({ title: t.value || t.placeholder, url: link.value }).catch(function () {});
          });
          acts.appendChild(sh);
        }
        var stop = el('button', 'btn btn-outline btn-sm ac-gift-stop', 'Stop sharing');
        stop.type = 'button';
        stop.addEventListener('click', function () {
          if (!stop._sure) { stop._sure = true; stop.textContent = 'Stop: the link will stop working'; return; }
          stop.disabled = true;
          Promise.resolve(sb.rpc('gift_list_stop')).then(function (r) {
            stop.disabled = false;
            if (r && r.error) { msg.textContent = 'That could not be stopped just now.'; return; }
            paint(null, 'Stopped. The link no longer works.');
          }, function () { stop.disabled = false; msg.textContent = 'That could not be stopped just now.'; });
        });
        acts.appendChild(stop);
      }
      body.appendChild(acts);
      body.appendChild(msg);
    }
  }
  function firstName() {
    var n = String((api.profile && api.profile.name) || '').trim();
    return n ? n.split(/\s+/)[0] : '';
  }

  /* Shopping preferences: sizes and categories, kept on the account. */
  function drawPreferences(host) {
    var pr = (api.profile && api.profile.preferences && typeof api.profile.preferences === 'object') ? api.profile.preferences : {};
    var sizes = Array.isArray(pr.sizes) ? pr.sizes.slice() : [];
    var cats = Array.isArray(pr.categories) ? pr.categories.slice() : [];
    var allSizes = typeof renderHooks.sizes === 'function' ? renderHooks.sizes() : [];
    var allCats = typeof renderHooks.categories === 'function' ? renderHooks.categories() : [];
    sizes.forEach(function (s) { if (allSizes.indexOf(s) < 0) allSizes.push(s); });
    cats.forEach(function (s) { if (allCats.indexOf(s) < 0) allCats.push(s); });

    function chooser(title, lead, all, chosen, empty) {
      var c = card(title);
      c.appendChild(el('p', 'ac-lead', lead));
      if (!all.length) { c.appendChild(el('p', 'ac-quiet', empty)); host.appendChild(c); return; }
      var row = el('div', 'ac-chips');
      all.forEach(function (v) {
        var b = el('button', 'ac-chip' + (chosen.indexOf(v) > -1 ? ' on' : ''), v);
        b.type = 'button';
        b.setAttribute('aria-pressed', chosen.indexOf(v) > -1 ? 'true' : 'false');
        b.addEventListener('click', function () {
          var i = chosen.indexOf(v);
          if (i > -1) chosen.splice(i, 1); else if (chosen.length < 20) chosen.push(v);
          b.classList.toggle('on', chosen.indexOf(v) > -1);
          b.setAttribute('aria-pressed', chosen.indexOf(v) > -1 ? 'true' : 'false');
          msg.textContent = '';
        });
        row.appendChild(b);
      });
      c.appendChild(row);
      host.appendChild(c);
    }
    chooser('Your sizes', 'Marked on a piece’s sizes, and in the shop "My sizes" shows the pieces in them.',
            allSizes, sizes, 'The shop has no sized pieces just now.');
    chooser('Your categories', 'Shown first in the shop.', allCats, cats, 'The shop’s categories are not loaded yet.');
    var acts = el('div', 'ac-actions');
    var save = el('button', 'btn btn-gold btn-sm', 'Save');
    save.type = 'button';
    var msg = el('p', 'ac-msg');
    msg.setAttribute('role', 'status');
    save.addEventListener('click', function () {
      save.disabled = true;
      msg.textContent = 'Saving…';
      saveProfile({ preferences: { sizes: sizes, categories: cats } }).then(function () {
        save.disabled = false;
        msg.textContent = 'Saved ✓';
      }, function (e) {
        save.disabled = false;
        msg.textContent = /preferences|column/i.test(String((e && e.message) || '')) ? 'Shopping preferences are not ready yet.'
                                                                                   : 'That could not be saved just now.';
      });
    });
    acts.appendChild(save);
    host.appendChild(acts);
    host.appendChild(msg);
  }

  /* ---- Rewards & membership: the platform's, asked each time ------------- */
  function drawRewards(host) {
    host.appendChild(window.VBP_REWARDS.card());
  }

  /* ---- Customer support --------------------------------------------------- */
  function drawSupport(host) {
    var c = card('Message us');
    c.appendChild(el('p', 'ac-lead', 'Our team answers in the live chat, or on WhatsApp when the chat is closed.'));
    var acts = el('div', 'ac-actions');
    var ask = askLink('Hello, ', 'Message us');
    if (ask) acts.appendChild(ask);
    c.appendChild(acts);
    host.appendChild(c);

    if (!historyOn()) return;
    var o = card('About an order');
    var list = el('div', 'ac-list');
    o.appendChild(list);
    host.appendChild(o);
    myOrders().then(function (rows) {
      if (!rows.length) { list.appendChild(el('p', 'ac-quiet', 'Orders you place will be listed here, to ask about.')); return; }
      rows.slice(0, 5).forEach(function (x) {
        var row = el('div', 'ac-addr');
        var b = el('div');
        b.appendChild(el('div', 'ac-addr-l', x.ref || ''));
        b.appendChild(el('div', null, day(x.created_at) + ' · ' + stage(x).word));
        row.appendChild(b);
        var a = askLink('Hello, I have a question about my order ' + x.ref + '.', 'Ask about it');
        if (a) row.appendChild(a);
        list.appendChild(row);
      });
    });
  }

  /* ---- Notifications ------------------------------------------------------ */
  /* ---- BUILD 104 · Order updates (supabase-tracking-messages.sql) -------
     PLAN-CUSTOMER-APP 7, step 104: each step of a delivery, by email and on
     the phones the customer chooses. Here the customer chooses their
     emails (every step, or only the main ones) and which phones are told.
     Before that file, or while it cannot be read, the card says exactly
     what it always said.
     A phone here is this browser: its notification address, the one the
     chat's "notify me" also uses, given to the shop for this account.
     "Stop" forgets it for the orders and only for them: the browser's own
     subscription is never cancelled here (the chat, or the shop's own
     alerts on the owner's phone, may be using it). The same rules as the
     chat's (assets/chat.js): the shop's key, a subscription made with a
     key since retired replaced. A browser is told about the account that
     last turned it on, and forgotten when that account signs out of it. */
  var OU_MAIN = 'not \u201cat the courier\u2019s hub\u201d, \u201cout for delivery\u201d or short updates';
  function ouRpc(fn, args) {
    if (!sb || typeof sb.rpc !== 'function') return Promise.reject(new Error('Accounts are not available.'));
    return Promise.resolve(sb.rpc(fn, args || {})).then(function (r) {
      if (r && r.error) throw r.error;
      return (r && r.data) || {};
    });
  }
  function ouPushWorks() {
    try {
      return !!(navigator.serviceWorker && window.PushManager && window.Notification) && window.isSecureContext !== false;
    } catch (e) { return false; }
  }
  /* An iPhone or iPad tells a website's notifications only once the site
     is on the Home Screen and opened from there. */
  function ouNeedsHome() {
    try {
      var ua = navigator.userAgent || '';
      var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      var home = navigator.standalone === true ||
                 !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
      return ios && !home;
    } catch (e) { return false; }
  }
  function ouKeyBytes(b64) {
    var pad = '='.repeat((4 - b64.length % 4) % 4);
    var raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function ouMadeWith(sub, key) {
    try {
      var had = sub && sub.options && sub.options.applicationServerKey;
      if (!had) return true;
      var a = new Uint8Array(had), b = ouKeyBytes(key);
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    } catch (e) { return true; }
  }
  /* "Chrome on Android": how the customer tells their phones apart. */
  function ouLabel() {
    var ua = navigator.userAgent || '';
    var b = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
          : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
    var o = /Android/.test(ua) ? 'Android' : /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad'
          : /Windows/.test(ua) ? 'Windows' : /Macintosh|Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook'
          : /Linux/.test(ua) ? 'Linux' : '';
    return (b + (o ? ' on ' + o : '')).slice(0, 60);
  }
  /* This browser's notification address, if it has one (asks nothing). */
  function ouThisSub() {
    if (!ouPushWorks()) return Promise.resolve(null);
    return Promise.resolve(navigator.serviceWorker.getRegistration('/')).then(function (reg) {
      return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
    }).then(function (sub) { return sub || null; }, function () { return null; });
  }
  function ouAsk() {
    return new Promise(function (resolve) {
      try {
        var r = Notification.requestPermission(function (p) { resolve(p); });
        if (r && r.then) r.then(resolve, function () { resolve('default'); });
      } catch (e) { resolve('default'); }
    });
  }
  /* Tell this browser: the browser's permission, its subscription (made
     with the shop's key), and the address given to the shop. Resolves
     'on', 'blocked', 'off' (not allowed this time) or throws. */
  function ouTurnOn(key) {
    return ouAsk().then(function (p) {
      if (p !== 'granted') return p === 'denied' ? 'blocked' : 'off';
      return navigator.serviceWorker.register('/sw.js', { scope: '/' }).then(function () {
        return navigator.serviceWorker.ready;
      }).then(function (reg) {
        var fresh = function () {
          return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ouKeyBytes(key) });
        };
        return reg.pushManager.getSubscription().then(function (sub) {
          if (sub && ouMadeWith(sub, key)) return sub;
          return sub ? Promise.resolve(sub.unsubscribe()).catch(function () {}).then(fresh) : fresh();
        });
      }).then(function (sub) {
        var j = (sub && sub.toJSON) ? sub.toJSON() : {};
        var k = j.keys || {};
        return ouRpc('order_updates_device_on', { p_endpoint: sub.endpoint, p_p256dh: k.p256dh || '', p_auth: k.auth || '',
                                                  p_label: ouLabel() });
      }).then(function (r) {
        if (r && r.ok === true) return 'on';
        throw new Error((r && r.why) || 'no');
      });
    });
  }
  /* Signing out of this browser: it is no longer told about this account's
     orders (or, signing out everywhere, no phone is). Never holds the
     signing out up for long, and never stops it. */
  function ouForget(all) {
    if (!sb || !api.user) return Promise.resolve();
    var go = all ? ouRpc('order_updates_device_off', { p_endpoint: null, p_all: true })
                 : ouThisSub().then(function (sub) {
                     return sub && sub.endpoint ? ouRpc('order_updates_device_off', { p_endpoint: sub.endpoint, p_all: false }) : null;
                   });
    return Promise.race([
      Promise.resolve(go).then(function () {}, function () {}),
      new Promise(function (resolve) { setTimeout(resolve, 2500); })
    ]);
  }

  /* said: a line to show once the card is drawn again (what was just done). */
  function orderUpdates(c, said) {
    var endpoint = null;
    ouThisSub().then(function (sub) {
      endpoint = sub && sub.endpoint ? sub.endpoint : null;
      return ouRpc('order_updates_mine', { p_endpoint: endpoint });
    }).then(function (d) {
      if (d && d.ok === true && c.isConnected !== false) drawOrderUpdates(c, d, endpoint, said);
    }, function () { /* before the file: as it always was */ });
  }
  function drawOrderUpdates(c, d, endpoint, said) {
    c.innerHTML = '';
    c.classList.add('ou-card');
    c.appendChild(el('h2', 'serif', 'Order updates'));
    c.appendChild(el('p', 'ac-lead', 'We tell you as your order moves along: when it is on its way, the courier\u2019s details, ' +
      'each step of the delivery (at the courier\u2019s hub, out for delivery, if the courier could not deliver it or there is a ' +
      'problem), before it is marked delivered, and once it is delivered or collected. A payment and a refund are always emailed.'));

    /* By email. */
    c.appendChild(el('span', 'rv-lbl', 'By email, to the address given with each order'));
    var choice = el('div', 'ou-mail');
    var mailMsg = el('p', 'ac-msg ou-mail-msg');
    var now = d.emails === 'main' ? 'main' : 'every';
    var radios = [];
    ['every', 'main'].forEach(function (v) {
      var l = el('label', 'ac-check ou-opt');
      var r = document.createElement('input');
      r.type = 'radio'; r.name = 'ou_mail'; r.value = v; r.checked = now === v;
      r.className = 'ou-mail-' + v;
      radios.push(r);
      l.appendChild(r);
      l.appendChild(document.createTextNode(' ' + (v === 'every' ? 'Every step' : 'Only the main ones')));
      if (v === 'main') l.appendChild(el('span', 'ac-quiet ou-note', ' (' + OU_MAIN + ')'));
      r.addEventListener('change', function () {
        if (!r.checked) return;
        radios.forEach(function (x) { x.disabled = true; });
        say(mailMsg, 'Saving\u2026', 'busy');
        ouRpc('order_updates_emails', { p_choice: v }).then(function (a) {
          if (!a || a.ok !== true) throw new Error('no');
          now = v;
          say(mailMsg, v === 'every' ? 'Saved. Every step, by email.' : 'Saved. Only the main steps, by email.', 'ok');
        }).catch(function () {
          radios.forEach(function (x) { x.checked = x.value === now; });
          say(mailMsg, 'That did not save. Check your connection and try again.', 'err');
        }).then(function () { radios.forEach(function (x) { x.disabled = false; }); });
      });
      choice.appendChild(l);
    });
    c.appendChild(choice);
    c.appendChild(mailMsg);

    /* On this phone. */
    var devices = Array.isArray(d.devices) ? d.devices : [];
    if (d.offered && typeof d.key === 'string' && d.key.length > 20) {
      c.appendChild(el('h3', 'ou-h', 'On this phone'));
      var line = el('p', 'ac-quiet ou-here');
      var acts = el('div', 'ac-actions');
      var phoneMsg = el('p', 'ac-msg ou-phone-msg');
      var paint = function (state) {
        acts.innerHTML = '';
        var b = null;
        if (state === 'on') {
          line.textContent = 'This phone is told each step, for every order of yours.';
          b = el('button', 'btn btn-outline btn-sm ou-stop', 'Stop on this phone');
        } else if (state === 'home') {
          line.textContent = 'On an iPhone or iPad, add the shop to your Home Screen first: in Safari, press Share, then ' +
            '\u201cAdd to Home Screen\u201d. Open the shop from there, sign in, and come back to this page.';
        } else if (state === 'none') {
          line.textContent = 'This browser cannot show notifications from the shop. Your emails still come.';
        } else {
          line.textContent = state === 'blocked'
            ? 'Notifications are blocked for this site in your browser\u2019s settings. Allow them there, then press the button again.'
            : 'Tell this phone each step of your deliveries, with a notification, even when the shop is closed.';
          b = el('button', 'btn btn-gold btn-sm ou-on', 'Tell me on this phone');
        }
        if (b) {
          b.type = 'button';
          b.addEventListener('click', function () {
            b.disabled = true; say(phoneMsg, 'One moment\u2026', 'busy');
            var job = state === 'on'
              ? ouRpc('order_updates_device_off', { p_endpoint: endpoint, p_all: false }).then(function () { return 'off'; })
              : ouTurnOn(d.key);
            job.then(function (st) {
              var done = st === 'on' ? 'Done. This phone will be told.'
                : st === 'off' && state === 'on' ? 'Done. This phone will not be told any more.' : '';
              say(phoneMsg, done, done ? 'ok' : null);
              if (st === 'on' || state === 'on') orderUpdates(c, done); else paint(st);
            }).catch(function () {
              b.disabled = false;
              say(phoneMsg, 'That did not work just now. Please try again.', 'err');
            });
          });
          acts.appendChild(b);
        }
      };
      var blocked = false;
      try { blocked = ouPushWorks() && Notification.permission === 'denied'; } catch (e) { blocked = false; }
      paint(d.here ? 'on' : !ouPushWorks() ? (ouNeedsHome() ? 'home' : 'none') : blocked ? 'blocked' : 'off');
      c.appendChild(line); c.appendChild(acts); c.appendChild(phoneMsg);
    }

    /* The phones told. */
    if (devices.length) {
      c.appendChild(el('h3', 'ou-h', devices.length === 1 ? 'The phone we tell' : 'The phones we tell'));
      var ul = el('ul', 'ou-devs');
      devices.forEach(function (x) {
        var li = el('li', x.here ? 'is-here' : null);
        li.appendChild(el('span', 'ou-dev', x.label || 'A phone or computer'));
        var bits = ['since ' + day(x.added)];
        if (x.last_ok) bits.push('last told ' + day(x.last_ok));
        if (x.here) bits.push('this one');
        li.appendChild(el('span', 'ac-quiet', ' \u00b7 ' + bits.join(' \u00b7 ')));
        ul.appendChild(li);
      });
      c.appendChild(ul);
      var allMsg = el('p', 'ac-msg ou-all-msg');
      var all = el('button', 'btn btn-outline btn-sm ou-stop-all', devices.length === 1 ? 'Stop telling it' : 'Stop on all of them');
      all.type = 'button';
      all.addEventListener('click', function () {
        all.disabled = true; say(allMsg, 'One moment\u2026', 'busy');
        ouRpc('order_updates_device_off', { p_endpoint: null, p_all: true }).then(function () {
          orderUpdates(c, 'Done. No phone is told about your orders now.');
        }).catch(function () {
          all.disabled = false;
          say(allMsg, 'That did not work just now. Please try again.', 'err');
        });
      });
      var ra = el('div', 'ac-actions'); ra.appendChild(all);
      c.appendChild(ra); c.appendChild(allMsg);
    }
    if (said) {
      var told = c.querySelector('.ou-phone-msg');
      if (!told) { told = el('p', 'ac-msg ou-phone-msg'); c.appendChild(told); }
      say(told, said, 'ok');
    }
  }

  function drawNotifications(host) {
    var e = card('Emails about your orders');
    e.appendChild(el('p', 'ac-lead', 'We email the address given with each order: when you pay online, when it is on its ' +
      'way, before it is marked delivered, once it is delivered or collected, and when a refund is made.'));
    host.appendChild(e);
    orderUpdates(e);         // build 104: the customer's choice, once supabase-tracking-messages.sql is there

    /* Build 90: the emails a customer asked for on a piece's page. */
    if (alertsPageOn()) {
      var pa = card('Product alerts');
      pa.appendChild(el('p', 'ac-lead', 'Once each, when a piece you asked about is back in stock or costs less than when you asked.'));
      var see = pageLink('ac-link', 'alerts');
      see.textContent = 'See or stop your alerts';
      pa.appendChild(see);
      host.appendChild(pa);
    }

    var ch = card('Chat replies');
    ch.appendChild(el('p', 'ac-lead', 'In the chat window, the bell lets this device tell you when we reply.'));
    var acts = el('div', 'ac-actions');
    var open = askLink('', 'Open the chat');
    if (open) acts.appendChild(open);
    ch.appendChild(acts);
    host.appendChild(ch);

    if (newsletterOn()) {
      var n = card('Emails from ' + brandName());
      var line = el('p', 'ac-lead', 'Reading…');
      n.appendChild(line);
      var change = pageLink('ac-link', 'privacy');
      change.textContent = 'Change this';
      n.appendChild(change);
      host.appendChild(n);
      portalAsk('newsletter').then(function (b) {
        line.textContent = b.state === 'on'
          ? 'You receive our emails about new arrivals and offers, at ' + (b.email || api.user.email) + '.'
          : 'You do not receive our emails about new arrivals and offers.';
      }, function (er) { line.textContent = er.message; });
    }
  }

  /* ---- Password and authentication --------------------------------------- */
  function changePasswordChecked(current, next) {
    if (!sb || !api.user) return Promise.reject(new Error('Please sign in first.'));
    if (!current) return Promise.reject(new Error('Type the password you use now first.'));
    var bad = passwordProblem(next);
    if (bad) return Promise.reject(new Error(bad));
    if (current === next) return Promise.reject(new Error('Choose a password different from the one you use now.'));
    /* The password they use now is checked by signing in with it again,
       so a phone left signed in cannot have its password changed by
       whoever picks it up. */
    return Promise.resolve(sb.auth.signInWithPassword({ email: api.user.email, password: current })).then(function (r) {
      if (r && r.error) {
        if (/invalid login/i.test(String(r.error.message || ''))) throw new Error('That is not the password you use now.');
        throw r.error;
      }
      return sb.auth.updateUser({ password: next });
    }).then(function (r) {
      if (r && r.error) throw r.error;
      return true;
    });
  }

  /* BUILD 102 · the same change, with a passkey as the check instead of the
     password used now: for a customer who signs in with passkeys and has
     forgotten it, or never had one. The check's own sign-in (the same
     person: confirmIdentity) is taken over by this page, and the password
     changed with it, because Supabase ends every OTHER sign-in when a
     password changes, and this one must not be among them. */
  function changePasswordByPasskey(next) {
    if (!sb || !api.user) return Promise.reject(new Error('Please sign in first.'));
    var bad = passwordProblem(next);
    if (bad) return Promise.reject(new Error(bad));
    return confirmIdentity('passkey').then(function (check) {
      check.forget();
      return Promise.resolve(sb.auth.setSession({
        access_token: check.session.access_token, refresh_token: check.session.refresh_token
      })).then(function (r) {
        if (r && r.error) throw r.error;
        return sb.auth.updateUser({ password: next });
      });
    }).then(function (r) {
      if (r && r.error) throw r.error;
      return true;
    });
  }

  function drawPassword(host) {
    var c = card('Change your password');
    c.appendChild(el('p', 'ac-quiet', 'Signed in as ' + api.user.email));
    var now = field(c, 'ac_curpw', 'The password you use now', 'password', '', 'current-password');
    /* BUILD 102 · while passkeys are on, a passkey may stand in for the
       password used now (changePasswordByPasskey). */
    var byPasskey = false;
    if (passkeysOn() && passkeysWork()) {
      var nowLbl = c.querySelector('label[for="ac_curpw"]');
      var nowBox = now.parentNode;
      var alt = el('button', 'ac-link pk-pw-alt', 'Use a passkey instead of the password you use now');
      alt.type = 'button';
      var altRow = el('p', 'ac-quiet pk-pw-alt-row');
      altRow.appendChild(alt);
      c.appendChild(altRow);
      alt.addEventListener('click', function () {
        byPasskey = !byPasskey;
        if (nowLbl) nowLbl.style.display = byPasskey ? 'none' : '';
        if (nowBox) nowBox.style.display = byPasskey ? 'none' : '';
        if (byPasskey) now.value = '';
        alt.textContent = byPasskey ? 'Use the password you use now instead' : 'Use a passkey instead of the password you use now';
        go.textContent = byPasskey ? 'Confirm with passkey and change' : 'Change password';
      });
    }
    var pw1 = field(c, 'ac_newpw', 'New password', 'password', '', 'new-password');
    var pw2 = field(c, 'ac_newpw2', 'Type the new one again', 'password', '', 'new-password');
    var rule = el('p', 'ac-rule', passwordRule());
    c.appendChild(rule);
    var msg = el('p', 'ac-msg');
    var go = el('button', 'btn btn-gold btn-sm', 'Change password');
    go.type = 'button';
    var row = el('div', 'ac-actions'); row.appendChild(go);
    c.appendChild(row); c.appendChild(msg);
    pw1.addEventListener('input', function () {
      var bad = pw1.value ? passwordProblem(pw1.value) : '';
      rule.textContent = bad || (pw1.value ? 'That will do.' : passwordRule());
      rule.className = 'ac-rule' + (pw1.value ? (bad ? ' bad' : ' ok') : '');
    });
    go.addEventListener('click', function () {
      if (pw1.value !== pw2.value) { say(msg, 'The two new passwords are not the same.', 'err'); pw2.focus(); return; }
      say(msg, byPasskey ? 'Waiting for your passkey…' : 'Changing…', 'busy'); go.disabled = true;
      (byPasskey ? changePasswordByPasskey(pw1.value) : changePasswordChecked(now.value, pw1.value)).then(function () {
        now.value = pw1.value = pw2.value = '';
        go.disabled = false;
        say(msg, 'Your password is changed ✓', 'ok');
      }, function (e) { go.disabled = false; say(msg, e && e.said ? e.message : friendly(e), 'err'); });
    });
    c.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
    host.appendChild(c);

    var f = card('Forgotten the password you use now?');
    f.appendChild(el('p', 'ac-quiet', 'We email a link to ' + api.user.email + ' to choose a new one.'));
    var fm = el('p', 'ac-msg');
    var send = el('button', 'btn btn-outline btn-sm', 'Email me a link');
    send.type = 'button';
    send.addEventListener('click', function () {
      say(fm, 'Sending…', 'busy'); send.disabled = true;
      resetPassword(api.user.email).then(function () {
        say(fm, 'Sent. Check your inbox, and the spam folder.', 'ok');
      }, function (e) { send.disabled = false; say(fm, friendly(e), 'err'); });
    });
    var fr = el('div', 'ac-actions'); fr.appendChild(send);
    f.appendChild(fr); f.appendChild(fm);
    host.appendChild(f);
  }

  /* ---- BUILD 102 · passkeys -------------------------------------------------
     PLAN-CUSTOMER-APP-6.md, section 7; the owner's part is in the notes,
     WEBSITE-102.

     A passkey signs a customer in with the lock their phone already has: a
     fingerprint, a face, or the screen lock. The phone decides which, so no
     word here promises one. Supabase keeps the passkeys and does the
     cryptography; this page only asks, through the library the shop already
     loads (assets/vendor/supabase-js-2.120.0.js: auth.signInWithPasskey,
     auth.registerPasskey, and auth.passkey's list, update and delete).
     Nothing secret about a passkey ever reaches the shop: the phone keeps
     the private half, and Supabase the public half.

     OFF until the owner switches it on, in Settings > Customer Accounts,
     after switching passkeys on in Supabase. Off, the sign-in and the
     account pages are exactly as they were. On, passkeys are offered only on
     the shop's own address ("The address passkeys belong to", in the same
     place), because a passkey made for vaultiqueboutique.com works nowhere
     else: a Netlify preview address offers none.

     THE PASSWORD STAYS. The shop's sign-up always asks for one, so it is the
     way in on a device without the passkey. Removing the last passkey is
     allowed, but only with the password itself as the check: an account
     without a working password keeps its last passkey until it has one.

     THE FRESH CHECK. Adding or removing a passkey, changing the password and
     closing the account each wait until the customer proves again who they
     are, with a passkey or the password. The check is a sign-in of its own,
     on a second Supabase client that keeps nothing (renderHooks.checkClient,
     in app.js), so the sign-in this page runs on is never replaced by
     somebody else's. If whoever passes the check is not the person signed in
     here, nothing is done, and that other sign-in is ended at once. */
  var PK_DOMAIN = 'vaultiqueboutique.com';
  var PK_ID = /^[0-9A-Za-z][0-9A-Za-z_-]{7,79}$/;     // Supabase's own ids for passkeys (uuids)
  var PK_NAME_MAX = 60;

  function passkeyDomain() {
    var d = String((api.settings && api.settings.passkeyDomain) || '').trim().toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/[\/?#].*$/, '').replace(/:\d+$/, '')
      .replace(/^\.+|\.+$/g, '');
    return d || PK_DOMAIN;
  }
  /* This page is on the passkeys' own address, or one under it (www.). */
  function onPasskeyAddress() {
    var host = '';
    try { host = String(location.hostname || '').toLowerCase(); } catch (e) { host = ''; }
    var d = passkeyDomain();
    return !!host && (host === d || host.slice(-(d.length + 1)) === '.' + d);
  }
  function passkeysOn() {
    return enabled() && api.settings.passkeys === true && onPasskeyAddress();
  }
  /* Whether this browser can make and use passkeys at all: the test the
     Supabase library makes itself before it tries. */
  function passkeysWork() {
    try {
      return !!(window.PublicKeyCredential && navigator.credentials &&
                typeof navigator.credentials.create === 'function' &&
                typeof navigator.credentials.get === 'function');
    } catch (e) { return false; }
  }
  function passkeyLib(client) {
    var a = client && client.auth;
    return !!(a && typeof a.signInWithPasskey === 'function' && typeof a.registerPasskey === 'function' &&
              a.passkey && typeof a.passkey.list === 'function' && typeof a.passkey.update === 'function' &&
              typeof a.passkey.delete === 'function');
  }

  /* What sort of device this is: for the words ("this phone's fingerprint,
     face or screen lock") and for a new passkey's name. */
  function agent() { try { return String(navigator.userAgent || ''); } catch (e) { return ''; } }
  function touchMac(ua) {
    try { return /Macintosh/.test(ua) && Number(navigator.maxTouchPoints) > 1; } catch (e) { return false; }
  }
  function deviceWord() {
    var ua = agent();
    if (/iPad|Tablet/i.test(ua) || touchMac(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) return 'tablet';
    if (/iPhone|iPod|Android|Mobile/.test(ua)) return 'phone';
    return 'computer';
  }
  function deviceName() {
    var ua = agent(), kind, browser = '';
    if (/iPad/.test(ua) || touchMac(ua)) kind = 'iPad';
    else if (/iPhone|iPod/.test(ua)) kind = 'iPhone';
    else if (/Android/.test(ua)) kind = /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
    else if (/CrOS/.test(ua)) kind = 'Chromebook';
    else if (/Windows/.test(ua)) kind = 'Windows computer';
    else if (/Macintosh|Mac OS X/.test(ua)) kind = 'Mac';
    else if (/Linux/.test(ua)) kind = 'Linux computer';
    else return 'Passkey';
    if (/EdgA?\/|EdgiOS\//.test(ua)) browser = 'Edge';
    else if (/SamsungBrowser\//.test(ua)) browser = 'Samsung Internet';
    else if (/OPR\/|OPiOS\//.test(ua)) browser = 'Opera';
    else if (/Firefox\/|FxiOS\//.test(ua)) browser = 'Firefox';
    else if (/CriOS\/|Chrome\//.test(ua)) browser = 'Chrome';
    else if (/Safari\//.test(ua)) browser = 'Safari';
    return kind + (browser ? ' (' + browser + ')' : '');
  }
  /* A passkey's name as shown, and as saved: one line, no invisible marks. */
  function passkeyName(n) {
    return String(n == null ? '' : n)
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]+/g, ' ')
      .replace(/\s+/g, ' ').trim().slice(0, PK_NAME_MAX).trim();
  }

  /* An error already in the customer's words. */
  function said(text) { var e = new Error(text); e.said = true; return e; }

  /* What went wrong with a passkey, in the customer's words. doing: 'in'
     (signing in), 'check' (the fresh check), 'add', 'remove', 'rename' or
     'list'. The library names a browser's refusal with codes of its own
     (ERROR_...), and Supabase's with error_code. */
  function passkeyWords(e, doing) {
    var name = String((e && e.name) || ''), code = String((e && e.code) || '');
    var cause = String((e && e.cause && e.cause.name) || '');
    var m = String((e && e.message) || e || '').toLowerCase();
    var status = Number(e && e.status) || 0;
    var word = deviceWord();
    var instead = doing === 'in' ? 'sign in with your email and password below.' : 'use your password instead.';
    if (/does not support webauthn/.test(m)) {
      return 'This browser cannot use passkeys. ' + (doing === 'in' ? 'Sign in with your email and password below.'
        : 'On a ' + word + ', try the browser it came with, or use your password.');
    }
    if (code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || name === 'InvalidStateError' || cause === 'InvalidStateError') {
      return 'This ' + word + ' already has a passkey for your account, so there was nothing to add. It is in the list below.';
    }
    if (code === 'webauthn_challenge_expired' || /challenge[^.]*expired|expired[^.]*challenge/.test(m)) {
      return 'That took too long, so it was not accepted. Please try again.';
    }
    if (code === 'ERROR_CEREMONY_ABORTED' || name === 'AbortError' || name === 'NotAllowedError' ||
        cause === 'NotAllowedError' || cause === 'AbortError') {
      if (doing === 'add') return 'No passkey was made: the request was closed, or it timed out. Press the button to try again.';
      return 'The passkey was not used: the request was closed, or this ' + word + ' has no passkey for ' +
        (doing === 'in' ? 'this shop' : 'your account') + '. Try again, or ' + instead;
    }
    if (code === 'ERROR_INVALID_RP_ID' || code === 'ERROR_INVALID_DOMAIN' || name === 'SecurityError' || cause === 'SecurityError') {
      return 'Passkeys for this shop work only at ' + passkeyDomain() + '. Open the shop there, or ' + instead;
    }
    if (status === 429 || code === 'over_request_rate_limit' || /rate limit|too many/.test(m)) {
      return 'Too many attempts. Please wait a minute and try again.';
    }
    if (name === 'AuthRetryableFetchError' || /failed to fetch|network|load failed/.test(m)) {
      return 'We could not reach the server. Check your connection and try again.';
    }
    /* Switched on here but not (or no longer) in Supabase. */
    if (/(passkey|webauthn)[a-z_]*_(disabled|not_enabled)|provider_disabled/.test(code.toLowerCase()) ||
        /passkeys? (are |is )?(disabled|not enabled)|webauthn (is )?(disabled|not enabled)/.test(m)) {
      return 'Passkeys are not available just now. ' + (doing === 'in' ? 'Sign in with your email and password below.'
        : 'Your password works as always.');
    }
    if (doing === 'in' || doing === 'check') {
      if ((status >= 400 && status < 500) || /passkey|credential|webauthn|not found/.test(m)) {
        return 'That passkey was not accepted. If it was removed from your account, delete it from this ' + word +
          '\u2019s passkeys too, and ' + instead;
      }
      return doing === 'in' ? 'Signing in with a passkey did not work just now. Try again, or sign in with your email and password below.'
                            : 'The passkey check did not work just now. Try again, or use your password instead.';
    }
    if (doing === 'add') return 'The passkey could not be added just now. Please try again.';
    if (doing === 'remove') {
      return status === 404 ? 'That passkey had already been removed.'
                            : 'The passkey could not be removed just now, so nothing was changed. Please try again.';
    }
    if (doing === 'rename') return 'The new name could not be saved just now. Please try again.';
    return 'Your passkeys could not be read just now. Please try again shortly.';
  }

  /* ---- signing in with one ---------------------------------------------- */
  function signInPasskey() {
    var off = said('Passkeys are not available just now. Sign in with your email and password below.');
    if (!sb || !passkeysOn()) return Promise.reject(off);
    if (!passkeysWork()) return Promise.reject(said(passkeyWords(new Error('Browser does not support WebAuthn'), 'in')));
    if (!passkeyLib(sb)) return Promise.reject(off);
    return Promise.resolve(sb.auth.signInWithPasskey()).then(function (r) {
      if (r && r.error) throw r.error;
      var s = r && r.data && r.data.session;
      var u = (r && r.data && r.data.user) || (s && s.user);
      if (!s || !s.access_token || !u || !u.id) throw new Error('No session came back.');
      api.user = readUser(u);
      return loadProfile().then(function () { tell(); return api; });
    }).then(null, function (e) {
      throw e && e.said ? e : said(passkeyWords(e, 'in'));
    });
  }

  /* "Continue with passkey", at the top of the sign-in, while passkeys are
     on and the browser can use them. The email and password below it stay
     exactly as they were. */
  function passkeyStart(host) {
    if (!passkeysOn() || !passkeysWork()) return null;
    var box = el('div', 'pk-start');
    var b = el('button', 'btn btn-gold pk-continue', 'Continue with passkey');
    b.type = 'button';
    box.appendChild(b);
    box.appendChild(el('p', 'ac-quiet pk-start-note', 'With this ' + deviceWord() +
      '\u2019s fingerprint, face or screen lock. No email or password to type.'));
    var m = el('p', 'ac-msg pk-start-msg');
    box.appendChild(m);
    box.appendChild(el('p', 'ac-or pk-or', 'or continue with email and password'));
    /* Enter on this button presses this button, not the password form's. */
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter') e.stopPropagation(); });
    b.addEventListener('click', function () {
      b.disabled = true; say(m, 'Waiting for your passkey\u2026', 'busy');
      signInPasskey().then(function () { render(host); }, function (e) {
        b.disabled = false; say(m, e.message, 'err');
      });
    });
    return box;
  }

  /* ---- the fresh check -------------------------------------------------- */
  var openChecks = [];    // checks passed and not yet used up: ended when the page is drawn again
  function dropChecks() {
    var all = openChecks; openChecks = [];
    all.forEach(function (c) { try { c.done(); } catch (e) {} });
  }
  function checkClient() {
    var c = null;
    try { c = typeof renderHooks.checkClient === 'function' ? renderHooks.checkClient() : null; } catch (e) { c = null; }
    return c && c.auth ? c : null;
  }
  /* The check itself: a sign-in of its own, by passkey or by the password,
     which must be the person signed in here. Resolves { client, session,
     token, done(), forget() }: done() ends the check's sign-in; forget()
     lets it go without ending it (the password change takes it over). */
  function confirmIdentity(how, password) {
    if (!sb || !api.user) return Promise.reject(said('Please sign in first.'));
    var c = checkClient();
    if (!c) return Promise.reject(said('That check cannot be made just now. Reload the page and try again.'));
    var ask;
    if (how === 'passkey') {
      if (!passkeysWork()) return Promise.reject(said(passkeyWords(new Error('Browser does not support WebAuthn'), 'check')));
      if (!passkeyLib(c)) return Promise.reject(said('Passkeys are not available just now. Use your password instead.'));
      ask = c.auth.signInWithPasskey();
    } else {
      if (!password) return Promise.reject(said('Type your password first.'));
      ask = c.auth.signInWithPassword({ email: api.user.email, password: password });
    }
    return Promise.resolve(ask).then(function (r) {
      if (r && r.error) throw r.error;
      var s = r && r.data && r.data.session;
      var u = (r && r.data && r.data.user) || (s && s.user);
      if (!s || !s.access_token || !u || !u.id) throw new Error('No session came back.');
      var ended = false;
      var check = {
        client: c, session: s, token: s.access_token,
        done: function () {
          if (ended) return Promise.resolve();
          ended = true;
          openChecks = openChecks.filter(function (x) { return x !== check; });
          return Promise.resolve(c.auth.signOut({ scope: 'local' })).then(function () {}, function () {});
        },
        forget: function () {
          ended = true;
          openChecks = openChecks.filter(function (x) { return x !== check; });
        }
      };
      if (u.id !== api.user.id) {
        /* Somebody else's passkey: that sign-in ends here, and nothing is done. */
        return check.done().then(function () {
          var e = said(how === 'passkey'
            ? 'That passkey is for a different account, so nothing was changed. Use a passkey for ' + api.user.email +
              ', or your password.'
            : 'That check was for a different account, so nothing was changed.');
          e.otherAccount = true;
          throw e;
        });
      }
      openChecks.push(check);
      return check;
    }).then(null, function (e) {
      if (e && e.said) throw e;
      if (how === 'passkey') throw said(passkeyWords(e, 'check'));
      var m = String((e && (e.message || e.code)) || '');
      if (/invalid login|invalid_credentials/i.test(m)) throw said('That is not your password.');
      throw said(friendly(e));
    });
  }

  /* The check, drawn where the action was asked for: "First, confirm it is
     you", by passkey (where there are passkeys) or the password.
     opts: { why, passwordOnly, wrongPassword }. Resolves with the check, or
     rejects with { cancelled: true }; the panel goes either way. One at a
     time: a second closes the first. */
  var freshOpen = null;
  function freshPanel(where, opts) {
    opts = opts || {};
    if (freshOpen) freshOpen();
    return new Promise(function (resolve, reject) {
      var box = el('div', 'ac-fresh');
      box.setAttribute('role', 'group');
      box.setAttribute('aria-label', 'Confirm it is you');
      box.appendChild(el('p', 'ac-fresh-t', 'First, confirm it is you'));
      if (opts.why) box.appendChild(el('p', 'ac-quiet ac-fresh-why', opts.why));
      var withPk = !opts.passwordOnly && passkeysOn() && passkeysWork();
      var pkBtn = null;
      if (withPk) {
        var r0 = el('div', 'ac-actions');
        pkBtn = el('button', 'btn btn-gold btn-sm ac-fresh-pk', 'Use my passkey');
        pkBtn.type = 'button';
        r0.appendChild(pkBtn);
        box.appendChild(r0);
        box.appendChild(el('p', 'ac-or', 'or with your password'));
      }
      var pw = field(box, 'ac_fresh_pw', 'Your password', 'password', '', 'current-password');
      var r1 = el('div', 'ac-actions');
      var go = el('button', 'btn btn-sm ' + (withPk ? 'btn-outline' : 'btn-gold') + ' ac-fresh-go', 'Confirm');
      go.type = 'button';
      var cancel = el('button', 'ac-link ac-fresh-cancel', 'Cancel');
      cancel.type = 'button';
      r1.appendChild(go); r1.appendChild(cancel);
      var msg = el('p', 'ac-msg ac-fresh-msg');
      box.appendChild(r1); box.appendChild(msg);
      where.appendChild(box);

      var busy = false, over = false;
      function lock(on) { busy = on; go.disabled = on; if (pkBtn) pkBtn.disabled = on; }
      function close() {
        over = true;
        if (freshOpen === shut) freshOpen = null;
        if (box.parentNode) box.parentNode.removeChild(box);
      }
      function shut() {
        if (over) return;
        close();
        var e = new Error('Cancelled.'); e.cancelled = true;
        reject(e);
      }
      freshOpen = shut;
      function attempt(how) {
        if (busy || over) return;
        if (how === 'password' && !pw.value) { say(msg, 'Type your password first.', 'err'); pw.focus(); return; }
        lock(true);
        say(msg, how === 'passkey' ? 'Waiting for your passkey\u2026' : 'Checking\u2026', 'busy');
        confirmIdentity(how, pw.value).then(function (check) {
          pw.value = '';
          if (over) { check.done(); return; }
          close();
          resolve(check);
        }, function (e) {
          lock(false);
          var text = e && e.message ? e.message : 'That did not work. Please try again.';
          if (how === 'password' && opts.wrongPassword && /^That is not your password\.$/.test(text)) {
            text += ' ' + opts.wrongPassword;
          }
          say(msg, text, 'err');
        });
      }
      if (pkBtn) pkBtn.addEventListener('click', function () { attempt('passkey'); });
      go.addEventListener('click', function () { attempt('password'); });
      /* Enter in the password confirms the check, and goes no further: the
         card around it may have its own Enter. */
      box.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter') return;
        e.stopPropagation();
        if (e.target === pw) { e.preventDefault(); attempt('password'); }
      });
      cancel.addEventListener('click', shut);
      try { (pkBtn || pw).focus(); } catch (e) {}
    });
  }

  /* ---- the customer's passkeys ------------------------------------------ */
  function listPasskeys() {
    if (!sb || !api.user || !passkeyLib(sb)) return Promise.reject(said(passkeyWords(null, 'list')));
    return Promise.resolve(sb.auth.passkey.list()).then(function (r) {
      if (r && r.error) throw r.error;
      var rows = Array.isArray(r && r.data) ? r.data : [];
      return rows.filter(function (k) { return k && typeof k.id === 'string' && PK_ID.test(k.id); })
        .map(function (k) {
          return { id: k.id, name: passkeyName(k.friendly_name), createdAt: String(k.created_at || ''),
                   lastUsedAt: String(k.last_used_at || '') };
        })
        .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0; });
    }).then(null, function (e) { throw e && e.said ? e : said(passkeyWords(e, 'list')); });
  }
  function renamePasskey(id, name) {
    var n = passkeyName(name);
    if (!n) return Promise.reject(said('Give it a name, such as \u201cMy phone\u201d.'));
    if (!PK_ID.test(String(id || '')) || !sb || !passkeyLib(sb)) return Promise.reject(said(passkeyWords(null, 'rename')));
    return Promise.resolve(sb.auth.passkey.update({ passkeyId: id, friendlyName: n })).then(function (r) {
      if (r && r.error) throw r.error;
      return n;
    }).then(null, function (e) { throw e && e.said ? e : said(passkeyWords(e, 'rename')); });
  }
  /* A new passkey, made with the check's own sign-in, and named for this
     device. The phone's prompt must follow a press of a button (Safari asks
     for that), so this is called from one: never straight after the check. */
  function addPasskey(check) {
    if (!passkeyLib(check.client)) return Promise.reject(said(passkeyWords(null, 'add')));
    return Promise.resolve(check.client.auth.registerPasskey()).then(function (r) {
      if (r && r.error) throw r.error;
      var made = (r && r.data) || {};
      var name = deviceName();
      var naming = typeof made.id === 'string' && PK_ID.test(made.id)
        ? Promise.resolve(check.client.auth.passkey.update({ passkeyId: made.id, friendlyName: name }))
            .then(function (x) { return x && x.error ? passkeyName(made.friendly_name) : name; }, function () { return passkeyName(made.friendly_name); })
        : Promise.resolve(passkeyName(made.friendly_name));
      return naming.then(function (n) {
        return check.done().then(function () { return { id: made.id || '', name: n || 'Passkey' }; });
      });
    }).then(null, function (e) { throw e && e.said ? e : said(passkeyWords(e, 'add')); });
  }
  function removePasskey(check, id) {
    if (!PK_ID.test(String(id || '')) || !passkeyLib(check.client)) return Promise.reject(said(passkeyWords(null, 'remove')));
    return Promise.resolve(check.client.auth.passkey.delete({ passkeyId: id })).then(function (r) {
      return check.done().then(function () { if (r && r.error) throw r.error; return true; });
    }, function (e) {
      return check.done().then(function () { throw e; });
    }).then(null, function (e) { throw e && e.said ? e : said(passkeyWords(e, 'remove')); });
  }

  /* My account > Passkeys. */
  function drawPasskeys(host) {
    var word = deviceWord();
    var add = card('Sign in with this ' + word + '\u2019s fingerprint, face or screen lock');
    add.classList.add('pk-card');
    add.appendChild(el('p', 'ac-lead', 'With a passkey you sign in here without typing your password: your ' + word +
      ' asks for its own lock instead, the one you open it with. Your fingerprint or face never leaves the ' + word +
      ', and is never sent to us.'));
    add.appendChild(el('p', 'ac-quiet', 'Your password keeps working, always. It is how you sign in on a device that ' +
      'does not have your passkey.'));
    var row = el('div', 'ac-actions');
    var addBtn = el('button', 'btn btn-gold btn-sm pk-add', 'Add a passkey on this ' + word);
    addBtn.type = 'button';
    if (passkeysWork()) row.appendChild(addBtn);
    else {
      add.appendChild(el('p', 'ac-warn pk-unsupported', 'This browser cannot make or use passkeys. On a phone, open ' +
        'the shop in the browser it came with (Chrome on Android, Safari on an iPhone) and add one there. You can ' +
        'still sign in with your password, and remove passkeys below.'));
    }
    add.appendChild(row);
    var step = el('div', 'pk-step');
    add.appendChild(step);
    var msg = el('p', 'ac-msg pk-msg');
    add.appendChild(msg);
    host.appendChild(add);

    var box = card('Your passkeys');
    box.classList.add('pk-list-card');
    var list = el('div', 'pk-list');
    list.appendChild(el('p', 'ac-quiet', 'Reading\u2026'));
    box.appendChild(list);
    var lmsg = el('p', 'ac-msg pk-lmsg');
    box.appendChild(lmsg);
    box.appendChild(el('p', 'ac-quiet pk-foot', 'Removing a passkey here stops it opening your account. Your ' + word +
      ' may still list it among its passkeys, or in its password manager; you can delete it there too.'));
    host.appendChild(box);

    var keys = null;     // null until read
    function load() {
      return listPasskeys().then(function (rows) { keys = rows; paint(); }, function (e) {
        keys = null;
        list.innerHTML = '';
        list.appendChild(el('p', 'ac-msg err pk-list-err', e.message));
      });
    }

    function paint() {
      list.innerHTML = '';
      if (!keys.length) {
        list.appendChild(el('p', 'ac-quiet pk-none', 'You have no passkeys yet, so you sign in with your email and password.'));
        return;
      }
      keys.forEach(function (k) {
        var item = el('div', 'pk-item');
        item.setAttribute('data-id', k.id);
        var top = el('div', 'pk-top');
        top.appendChild(el('span', 'pk-name', k.name || 'Passkey'));
        var acts = el('div', 'pk-acts');
        var rn = el('button', 'ac-link pk-rename', 'Rename');
        rn.type = 'button';
        var rm = el('button', 'ac-link pk-remove', 'Remove');
        rm.type = 'button';
        acts.appendChild(rn); acts.appendChild(rm);
        top.appendChild(acts);
        item.appendChild(top);
        var when = 'Added ' + (dpDay(k.createdAt) || 'on a day not recorded');
        when += k.lastUsedAt ? ' \u00b7 Last used ' + dpWhen(k.lastUsedAt) : ' \u00b7 Not used to sign in yet';
        item.appendChild(el('p', 'ac-quiet pk-when', when));
        var im = el('p', 'ac-msg pk-item-msg');
        item.appendChild(im);
        list.appendChild(item);

        rn.addEventListener('click', function () {
          if (item.querySelector('.pk-edit')) return;
          var ed = el('div', 'pk-edit');
          var inp = document.createElement('input');
          inp.type = 'text'; inp.className = 'pk-name-in'; inp.maxLength = PK_NAME_MAX;
          inp.value = k.name; inp.setAttribute('aria-label', 'A name for this passkey');
          var sv = el('button', 'btn btn-gold btn-sm pk-save', 'Save');
          sv.type = 'button';
          var no = el('button', 'ac-link pk-cancel', 'Cancel');
          no.type = 'button';
          ed.appendChild(inp); ed.appendChild(sv); ed.appendChild(no);
          item.insertBefore(ed, im);
          try { inp.focus(); inp.select(); } catch (e) {}
          function save() {
            sv.disabled = true; say(im, 'Saving\u2026', 'busy');
            renamePasskey(k.id, inp.value).then(function (n) {
              k.name = n;
              paint();
              say(lmsg, 'Renamed \u2713', 'ok');
            }, function (e) { sv.disabled = false; say(im, e.message, 'err'); });
          }
          sv.addEventListener('click', save);
          no.addEventListener('click', function () { ed.remove(); say(im, ''); });
          inp.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') { e.preventDefault(); no.click(); }
          });
        });

        rm.addEventListener('click', function () {
          var last = keys.length === 1;
          rm.disabled = true; say(lmsg, ''); say(im, '');
          freshPanel(item, {
            passwordOnly: last,
            why: last
              ? 'This is your only passkey. Removing it is fine: you then sign in with your email and password, as ' +
                'before. So that you can never be locked out, it is your password itself that confirms it.'
              : 'Removing a passkey needs a fresh check that it is you.',
            wrongPassword: last ? 'No password yet, or forgotten it? Set one first, with Email me a link on the ' +
              'Password page: this passkey stays until you have.' : ''
          }).then(function (check) {
            say(im, 'Removing\u2026', 'busy');
            return removePasskey(check, k.id).then(function () {
              say(lmsg, 'Removed \u2713 ' + (last ? 'You sign in with your email and password now.' :
                'It no longer opens your account.'), 'ok');
              return load();
            });
          }).then(null, function (e) {
            rm.disabled = false;
            if (e && e.cancelled) return;
            say(im, e.message, 'err');
          });
        });
      });
    }

    addBtn.addEventListener('click', function () {
      addBtn.disabled = true; say(msg, '');
      var first = keys !== null && !keys.length;
      freshPanel(step, {
        passwordOnly: first,
        why: 'Adding a passkey needs a fresh check that it is you' + (first ? ': your password.' : '.')
      }).then(function (check) {
        /* The second press: the phone's own prompt follows it. */
        var p = el('div', 'ac-fresh pk-make');
        p.appendChild(el('p', 'ac-fresh-t', 'Confirmed \u2713'));
        p.appendChild(el('p', 'ac-quiet', 'Now press the button, and do what your ' + word + ' asks: its fingerprint, ' +
          'face or screen lock.'));
        var r2 = el('div', 'ac-actions');
        var make = el('button', 'btn btn-gold btn-sm pk-make-go', 'Make the passkey');
        make.type = 'button';
        var stop = el('button', 'ac-link pk-make-cancel', 'Cancel');
        stop.type = 'button';
        r2.appendChild(make); r2.appendChild(stop);
        p.appendChild(r2);
        var pm = el('p', 'ac-msg pk-make-msg');
        p.appendChild(pm);
        step.appendChild(p);
        try { make.focus(); } catch (e) {}
        stop.addEventListener('click', function () {
          check.done();
          if (p.parentNode) p.parentNode.removeChild(p);
          addBtn.disabled = false;
        });
        make.addEventListener('click', function () {
          make.disabled = true; say(pm, 'Do what your ' + word + ' asks\u2026', 'busy');
          addPasskey(check).then(function (k) {
            if (p.parentNode) p.parentNode.removeChild(p);
            addBtn.disabled = false;
            say(msg, 'Added \u2713 \u201c' + k.name + '\u201d. Next time, press Continue with passkey when you sign in.', 'ok');
            load();
          }, function (e) {
            make.disabled = false;
            say(pm, e.message, 'err');
          });
        });
      }, function (e) {
        addBtn.disabled = false;
        if (!(e && e.cancelled)) say(msg, e.message, 'err');
      });
    });

    load();
  }

  /* What Download my personal data says of them: names and days, never more
     (Supabase keeps only the public half of each, and that is no use to
     anybody). Only while passkeys are on. */
  function passkeysForData() {
    if (!enabled() || !api.settings || api.settings.passkeys !== true || !sb || !passkeyLib(sb)) {
      return Promise.resolve(undefined);
    }
    return listPasskeys().then(function (rows) {
      return rows.map(function (k) { return { name: k.name || 'Passkey', created_at: k.createdAt, last_used_at: k.lastUsedAt || null }; });
    }, function () { return 'They could not be read just now. They are listed in My account, Passkeys.'; });
  }

  /* ---- Active devices and sessions --------------------------------------- */
  function drawSessions(host) {
    var c = card('This device');
    c.appendChild(el('p', 'ac-lead', 'You are signed in here as ' + api.user.email + '.'));
    var m1 = el('p', 'ac-msg');
    var here = el('button', 'btn btn-outline btn-sm pt-out-here', 'Sign out of this device');
    here.type = 'button';
    here.addEventListener('click', function () {
      here.disabled = true;
      signOut('local').then(function () { nav(''); render(host); });
    });
    var r1 = el('div', 'ac-actions'); r1.appendChild(here);
    c.appendChild(r1); c.appendChild(m1);
    host.appendChild(c);

    var o = card('Your other devices');
    o.appendChild(el('p', 'ac-lead', 'Signed in on a phone or computer that is not yours, or one you no longer have? ' +
      'Sign it out from here. Each device asks for your password again.'));
    o.appendChild(el('p', 'ac-quiet', 'A device that is open on the shop right now can stay signed in for up to an hour.'));
    var m2 = el('p', 'ac-msg');
    var others = el('button', 'btn btn-gold btn-sm pt-out-others', 'Sign out of my other devices');
    others.type = 'button';
    others.addEventListener('click', function () {
      others.disabled = true; say(m2, 'Signing them out…', 'busy');
      signOut('others').then(function (r) {
        others.disabled = false;
        say(m2, r && r.ok ? 'Done. Every other device is signed out; you are still signed in here.'
                          : 'That did not go through. Check your connection and try again.', r && r.ok ? 'ok' : 'err');
      });
    });
    var all = el('button', 'btn btn-outline btn-sm pt-out-all', 'Sign out everywhere');
    all.type = 'button';
    all.addEventListener('click', function () {
      all.disabled = true; say(m2, 'Signing out everywhere…', 'busy');
      signOut('global').then(function (r) {
        noteFor(r && r.ok ? 'You are signed out of every device.'
          : 'You are signed out here. Your other devices could not be reached just now: sign in, then try again.');
        nav(''); render(host);
      });
    });
    var r2 = el('div', 'ac-actions'); r2.appendChild(others); r2.appendChild(all);
    o.appendChild(r2); o.appendChild(m2);
    host.appendChild(o);
  }

  /* ---- Privacy and marketing preferences --------------------------------- */
  function drawPrivacy(host) {
    if (newsletterOn()) {
      var c = card('Emails about new arrivals and offers');
      var line = el('p', 'ac-lead', 'Reading…');
      c.appendChild(line);
      var msg = el('p', 'ac-msg');
      var acts = el('div', 'ac-actions');
      c.appendChild(acts); c.appendChild(msg);
      host.appendChild(c);
      var paint = function (b) {
        acts.innerHTML = '';
        var on = b.state === 'on';
        line.textContent = on ? 'You receive them, at ' + (b.email || api.user.email) + '.'
                              : 'You do not receive them.';
        var btn = el('button', 'btn btn-sm ' + (on ? 'btn-outline pt-nl-off' : 'btn-gold pt-nl-on'),
                     on ? 'Stop sending me these' : 'Send me these');
        btn.type = 'button';
        btn.addEventListener('click', function () {
          btn.disabled = true; say(msg, 'One moment…', 'busy');
          portalAsk('newsletter-set', { on: !on }).then(function (r) {
            if (r.state === 'confirm') {
              say(msg, 'You left this list before, so we have emailed you a link to confirm. Open it to start receiving them again.', 'ok');
              btn.disabled = false;
              return;
            }
            say(msg, r.state === 'on' ? 'Done: you will receive them.' : 'Done: we will not send them any more.', 'ok');
            paint(r);
          }, function (e) { btn.disabled = false; say(msg, e.message, 'err'); });
        });
        acts.appendChild(btn);
      };
      portalAsk('newsletter').then(paint, function (e) { line.textContent = e.message; });
    }

    var p = card('Your information');
    p.appendChild(el('p', 'ac-lead', 'How we look after what you give us, and why we keep it, is in our Privacy Policy. ' +
      'You can download everything we hold about you, or close your account, at any time.'));
    var row = el('div', 'ac-actions');
    var pol = el('a', 'btn btn-outline btn-sm');
    pol.textContent = 'Read the Privacy Policy';
    pol.href = typeof renderHooks.privacyHref === 'function' ? renderHooks.privacyHref() : '/policies/privacy-policy';
    pol.target = '_blank'; pol.rel = 'noopener';
    row.appendChild(pol);
    var dl = pageLink('btn btn-outline btn-sm', 'data');
    dl.textContent = 'Download my data';
    row.appendChild(dl);
    p.appendChild(row);
    host.appendChild(p);
  }

  /* ---- Download my personal data ----------------------------------------- */
  /* BUILD 102 · a document on A4 (dataPdf, above), and the data file
     (JSON) beside it, as before, for taking it to another service. */
  function drawData(host) {
    var c = card('A copy of everything we hold about you');
    c.appendChild(el('p', 'ac-lead', 'A document on A4 paper, to keep or to print: your account, details, addresses, ' +
      'orders, payments, refunds, requests, newsletter choice, order updates, chats with us and your rewards link, with your points ' +
      'as our business platform has them now.'));
    c.appendChild(el('p', 'ac-quiet', 'Card numbers are never in it: they are never kept by us, only by the payment service.'));
    var msg = el('p', 'ac-msg');
    var go = el('button', 'btn btn-gold btn-sm pt-data', 'Download my data (PDF)');
    go.type = 'button';
    var raw = el('button', 'ac-link pt-data-json', 'The same as a data file (JSON)');
    raw.type = 'button';
    function fetchThen(make) {
      go.disabled = raw.disabled = true; say(msg, 'Gathering it…', 'busy');
      myData().then(function (d) {
        make(d, new Date().toISOString());
        go.disabled = raw.disabled = false;
        say(msg, 'Downloaded ✓', 'ok');
      }, function (e) { go.disabled = raw.disabled = false; say(msg, e.message, 'err'); });
    }
    go.addEventListener('click', function () {
      fetchThen(function (d, made) {
        var href = typeof renderHooks.privacyHref === 'function' ? String(renderHooks.privacyHref() || '') : '';
        var privacy = /^\//.test(href) && typeof location !== 'undefined' && location.origin ? location.origin + href : '';
        var shopName = typeof renderHooks.shopName === 'function' ? renderHooks.shopName() : '';
        saveFile(dataPdf(d, { shop: shopName, made: made, privacy: privacy }), 'application/pdf', dataFileName('pdf', made));
      });
    });
    raw.addEventListener('click', function () {
      fetchThen(function (d, made) { saveFile(JSON.stringify(d, null, 2), 'application/json', dataFileName('json', made)); });
    });
    var row = el('div', 'ac-actions'); row.appendChild(go);
    c.appendChild(row);
    var alt = el('p', 'ac-quiet pt-data-alt');
    alt.appendChild(raw);
    alt.appendChild(document.createTextNode(': a plain text format other services can read, should you want to take ' +
      'your data elsewhere.'));
    c.appendChild(alt);
    c.appendChild(msg);
    host.appendChild(c);
  }
  /* The website's records, from the function; the points, from the
     platform, as the account page shows them; and what this device keeps
     for itself (the wishlist and the pieces looked at). */
  function myData() {
    return portalAsk('data').then(function (d) {
      var R = window.VBP_REWARDS;
      var pts = rewardsOn() ? R.status(true).then(function (s) { return s; }, function () { return null; }) : Promise.resolve(null);
      return pts.then(function (s) {
        if (s && s.linked && !s.unavailable && !s.missing) {
          d.rewards = d.rewards || {};
          d.rewards.points = { points: s.points, worth: s.worth, asOf: new Date().toISOString(),
                               from: 'the business platform, which keeps the points' };
        }
        d.thisDevice = {
          wishlist: typeof renderHooks.wishlist === 'function' ? (renderHooks.wishlist() || []).slice() : [],
          recentlyViewed: typeof renderHooks.recentSkus === 'function' ? (renderHooks.recentSkus() || []).slice() : []
        };
        /* BUILD 102 · the passkeys, while they are on (passkeysForData). */
        return passkeysForData().then(function (pk) {
          if (pk !== undefined) d.passkeys = pk;
          return d;
        });
      });
    });
  }
  function saveFile(text, type, name) {
    var blob = new Blob([text], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name.replace(/[^0-9A-Za-z._-]+/g, '-'); a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
  }

  /* The one thing to do after following a reset link. */
  function recoveryCard(host) {
    var c = card('Choose a new password');
    c.appendChild(el('p', 'ac-quiet', 'You asked to reset the password for ' + api.user.email + '.'));
    var pw1 = field(c, 'ac_reset1', 'New password', 'password', '', 'new-password');
    var pw2 = field(c, 'ac_reset2', 'Type it again', 'password', '', 'new-password');
    var rule = el('p', 'ac-rule', passwordRule());
    c.appendChild(rule);
    var msg = el('p', 'ac-msg');
    var go = el('button', 'btn btn-gold', 'Save new password');
    go.type = 'button';
    var row = el('div', 'ac-actions'); row.appendChild(go);
    c.appendChild(row); c.appendChild(msg);
    go.addEventListener('click', function () {
      if (pw1.value !== pw2.value) { say(msg, 'Those two are not the same.', 'err'); pw2.focus(); return; }
      say(msg, 'Saving…', 'busy');
      go.disabled = true;
      changePassword(pw1.value).then(function () {
        api.recovering = false;
        try { history.replaceState(null, '', location.pathname); } catch (e) {}
        /* BUILD 86 · said on the dashboard, which is drawn next. */
        noteFor('Your new password is saved ✓');
        render(host);
      }, function (e) { go.disabled = false; say(msg, friendly(e), 'err'); });
    });
    c.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
    return c;
  }

  function card(title) {
    var c = el('div', 'ac-card');
    c.appendChild(el('h2', 'serif', title));
    return c;
  }

  function detailsCard(host) {
    var c = card('Your details');
    var msg = el('p', 'ac-msg');
    var name = field(c, 'ac_pname', 'Name', 'text', (api.profile && api.profile.name) || '', 'name');
    var phone = field(c, 'ac_pphone', 'Phone', 'tel', (api.profile && api.profile.phone) || '', 'tel');
    var mail = el('p', 'ac-quiet', 'Signed in as ' + api.user.email);
    c.appendChild(mail);

    var save = el('button', 'btn btn-gold btn-sm', 'Save');
    save.type = 'button';
    save.addEventListener('click', function () {
      say(msg, 'Saving…', 'busy');
      saveProfile({ name: name.value.trim(), phone: phone.value.trim() })
        .then(function () { say(msg, 'Saved ✓', 'ok'); },
              function (e) { say(msg, friendly(e), 'err'); });
    });

    var row = el('div', 'ac-actions');
    row.appendChild(save);
    /* BUILD 86 · the password has a page of its own, which asks for the one
       in use first. */
    if (passwordOn()) {
      var pwBtn = pageLink('ac-link', 'password');
      pwBtn.textContent = 'Change password';
      row.appendChild(pwBtn);
    }
    c.appendChild(row); c.appendChild(msg);
    return c;
  }

  function addressCard() {
    var c = card('Saved addresses');
    var msg = el('p', 'ac-msg');
    var list = el('div', 'ac-list');
    c.appendChild(list);

    function draw() {
      list.innerHTML = '';
      if (!api.addresses.length) {
        list.appendChild(el('p', 'ac-quiet', 'None saved yet. Add one and the checkout fills itself in.'));
      }
      api.addresses.forEach(function (a) {
        var row = el('div', 'ac-addr');
        var lines = [a.label, a.recipient, a.address, a.city, a.phone].filter(Boolean);
        var body = el('div');
        lines.forEach(function (t, i) {
          var d = el('div', i === 0 ? 'ac-addr-l' : '');
          d.textContent = t;
          body.appendChild(d);
        });
        if (a.is_default) body.appendChild(el('span', 'ac-tag', 'Default'));
        row.appendChild(body);

        var del = el('button', 'ac-link', 'Remove');
        del.type = 'button';
        del.addEventListener('click', function () {
          say(msg, 'Removing…', 'busy');
          deleteAddress(a.id).then(function () { say(msg, ''); draw(); },
                                   function (e) { say(msg, friendly(e), 'err'); });
        });
        row.appendChild(del);
        list.appendChild(row);
      });
      add.style.display = api.addresses.length >= addressLimit() ? 'none' : '';
      limitNote.textContent = api.addresses.length >= addressLimit()
        ? 'You have saved the most we can keep (' + addressLimit() + ').' : '';
    }

    var form = el('div', 'ac-inline hide');
    var label = field(form, 'ac_alabel', 'Name for it', 'text', '');
    label.placeholder = 'Home';
    var recip = field(form, 'ac_arecip', 'Recipient', 'text', '', 'name');
    var addr = el('textarea'); addr.id = 'ac_aaddr'; addr.rows = 2;
    var al = el('label', 'rv-lbl', 'Address'); al.setAttribute('for', 'ac_aaddr');
    form.appendChild(al); form.appendChild(addr);
    var city = field(form, 'ac_acity', 'City', 'text', '');
    var phone = field(form, 'ac_aphone', 'Phone', 'tel', '', 'tel');
    var defLbl = el('label', 'ac-check');
    var def = document.createElement('input'); def.type = 'checkbox';
    defLbl.appendChild(def); defLbl.appendChild(document.createTextNode(' Use this one by default'));
    form.appendChild(defLbl);

    var save = el('button', 'btn btn-gold btn-sm', 'Save address');
    save.type = 'button';
    save.addEventListener('click', function () {
      if (!addr.value.trim()) { say(msg, 'An address needs an address.', 'err'); addr.focus(); return; }
      say(msg, 'Saving…', 'busy');
      saveAddress({ label: label.value.trim(), recipient: recip.value.trim(),
                    address: addr.value.trim(), city: city.value.trim(),
                    phone: phone.value.trim(), is_default: def.checked })
        .then(function () {
          say(msg, 'Saved ✓', 'ok');
          form.classList.add('hide'); add.style.display = '';
          label.value = recip.value = city.value = phone.value = ''; addr.value = ''; def.checked = false;
          draw();
        }, function (e) { say(msg, friendly(e), 'err'); });
    });
    form.appendChild(save);

    var add = el('button', 'btn btn-outline btn-sm', 'Add an address');
    add.type = 'button';
    add.addEventListener('click', function () {
      form.classList.remove('hide'); add.style.display = 'none'; label.focus();
    });
    var limitNote = el('p', 'ac-quiet');

    c.appendChild(form); c.appendChild(add); c.appendChild(limitNote); c.appendChild(msg);
    draw();
    return c;
  }

  function dangerCard(host) {
    var c = card('Close your account');
    var msg = el('p', 'ac-msg');
    c.appendChild(el('p', 'ac-quiet',
      (api.settings && api.settings.deletionNote) ||
      'Your account and saved addresses are removed.'));
    var go = el('button', 'btn btn-outline btn-sm ac-danger', 'Close my account');
    go.type = 'button';
    go.addEventListener('click', function () {
      if (go.dataset.armed !== '1') {
        go.dataset.armed = '1';
        go.textContent = 'Yes, close it permanently';
        say(msg, 'This cannot be undone. Press again to confirm, or reload to cancel.', 'err');
        return;
      }
      /* BUILD 102 · then the fresh check, and only then the closing. */
      go.disabled = true; say(msg, '');
      freshPanel(slot, { why: 'Closing your account needs a fresh check that it is you.' }).then(function (check) {
        say(msg, 'Closing…', 'busy');
        return deleteAccount(check.token).then(function () {
          check.forget();               // the login is gone, and the check's sign-in with it
          nav(''); render(host);
        }, function (e) {
          check.done();
          go.disabled = false;
          say(msg, friendly(e), 'err');
        });
      }, function (e) {
        go.disabled = false;
        if (!(e && e.cancelled)) say(msg, e.message, 'err');
      });
    });
    var slot = el('div', 'ac-fresh-slot');
    c.appendChild(go); c.appendChild(slot); c.appendChild(msg);
    return c;
  }

  /* The signed-in customer's own access token. Nothing is minted here:
     it is the session Supabase already holds, and it is null whenever
     nobody is signed in. It exists so another part of the site — the
     chat — can make a request AS the customer rather than as the anon
     key, which is what lets the database recognise them. */
  function accessToken() { return api.token || null; }

  window.VBP_ACCOUNT = {
    render: render,
    renderOrdersTab: renderOrdersTab,     // build 100: the app's Orders tab, /orders
    renderAppAccount: renderAppAccount,   // build 100: the app's Account tab without accounts
    accessToken: accessToken,
    hooks: renderHooks,
    state: api,
    configure: configure,
    start: start,
    onChange: function (fn) { listeners.push(fn); },

    enabled: enabled,
    canRegister: canRegister,
    guestsMayBuy: guestsMayBuy,
    signedIn: signedIn,
    mayCheckout: mayCheckout,
    whyNotCheckout: whyNotCheckout,
    passwordProblem: passwordProblem,

    signUp: signUp,
    signIn: signIn,
    signOut: signOut,
    resetPassword: resetPassword,
    changePassword: changePassword,
    saveProfile: saveProfile,

    addressesOn: addressesOn,
    addressLimit: addressLimit,
    saveAddress: saveAddress,
    deleteAddress: deleteAddress,
    defaultAddress: defaultAddress,

    wishlistFollows: wishlistFollows,
    mergeWishlist: mergeWishlist,
    pushWishlist: pushWishlist,

    historyOn: historyOn,
    recordOrder: recordOrder,
    myOrders: myOrders,
    receiptPdf: receiptPdf,
    receiptLines: receiptLines,
    receiptFileName: receiptFileName,
    invoicePdf: invoicePdf,           // build 89
    invoicePages: invoicePages,
    invoiceFileName: invoiceFileName,
    textWidth: textWidth,
    dataPdf: dataPdf,                 // build 102: Download my personal data, on A4
    dataPages: dataPages,
    dataFileName: dataFileName,

    deleteAccount: deleteAccount,
    /* BUILD 102 · passkeys (tests/passkeys.browser.cjs) */
    passkeysOn: passkeysOn,
    passkeysWork: passkeysWork,
    passkeyWords: passkeyWords,
    deviceName: deviceName,
    signInPasskey: signInPasskey,
    listPasskeys: listPasskeys,
    confirmDelivery: confirmDelivery,
    askMoreTime: askMoreTime,

    /* BUILD 86 · the customer portal */
    stage: stage,
    journey: journey,
    pages: function () { return Object.keys(PAGES); }
  };
})();
