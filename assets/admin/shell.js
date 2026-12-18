/* =====================================================================
   Vaultique Boutique Point — the admin's shell, routing and older tabs
   ---------------------------------------------------------------------
   Moved out of admin.html unchanged in build 75, where it sat as one
   inline <script>. As its own file it can be cached, and the page needs
   no exception in its Content-Security-Policy for code written into it.
   It still runs at the same moment: last, after every other admin
   script and supabase-js, exactly where the inline block was.
   ===================================================================== */
(function () {
  'use strict';
  var cfg = window.VBP_CONFIG || {};
  var BUCKET = cfg.IMAGE_BUCKET || 'product-images';
  var $ = function (id) { return document.getElementById(id); };
  function show(id, on) { var e = $(id); if (e) e.classList[on ? 'remove' : 'add']('hide'); }

  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) { show('needConfig', true); return; }
  if (!window.supabase || !window.supabase.createClient) { show('needConfig', true); return; }

  /* The session is kept wherever Settings > Security says: localStorage
     when the owner asked to stay signed in, sessionStorage when they did
     not, so closing the browser really does sign them out. */
  var SEC = (window.VBP_ADMIN || {}).security || null;
  /* Back from a "reset your password" email. Read before the client is
     made, because the client tidies its own part of the address away as
     it signs them in. ?reset=1 is ours (see sendReset); type=recovery is
     Supabase's, for a link sent from anywhere else. */
  var recovering = /[?&]reset=1(&|$)/.test(location.search) ||
                   /(^#|&)type=recovery(&|$)/.test(location.hash);
  /* The admin's sign-in has a place of its own in the browser.
     Without a name of its own, supabase-js kept it where the shop front
     keeps a customer's: one place per Supabase project, and both pages
     use the same project from the same address. Signing in to the shop
     as a customer, in another tab, then quietly turned the open admin
     into that customer -- Admin > Rewards answered the owner "not
     permitted" -- and the next reload signed both of them out. Apart,
     neither can touch the other. (tests/admin-session.browser.cjs) */
  var ADMIN_SESSION = 'vbp-admin-auth';
  var sb = SEC
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY,
        { auth: { storage: SEC.sessionStore(), persistSession: true, storageKey: ADMIN_SESSION } })
    : window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY,
        { auth: { storageKey: ADMIN_SESSION } });
  // The settings store and form kit reach the database through here.
  window.VBP_ADMIN = window.VBP_ADMIN || {};
  window.VBP_ADMIN.sb = sb;
  var metaMap = {};       // sku -> meta row
  /* The same rows as they last stood in the database. Every control on a
     product card edits metaMap in place and then saves, so by the time
     the save runs there is nothing left to compare against — which is why
     the log used to record "presentation: updated" and no more. This is
     the copy that makes a real before-and-after possible. */
  var metaSaved = {};     // sku -> meta row, as last written
  var pricing = {};       // Settings > Pricing, for the price watch and the boxes below
  var generalSettings = {};  // Settings > General, for the currency behind them
  var products = [];      // POS products

  // ---------- auth ----------
  /* Settings > Security, read before anyone signs in. site_settings is
     readable without a session, so the sign-in panel can honour the
     owner's choices before there is an owner to ask. */
  var secSettings = null;
  var idle = null;
  var TIMED_OUT = 'vbp_timed_out';

  function securitySettings() {
    if (secSettings) return Promise.resolve(secSettings);
    var reg = window.VBP_ADMIN || {};
    if (!reg.store) return Promise.resolve({});
    return reg.store.load('security')
      .then(function (v) { secSettings = v || {}; return secSettings; })
      .catch(function () { secSettings = {}; return secSettings; });
  }

  function waitWord(seconds) {
    if (seconds >= 90) return 'about ' + Math.ceil(seconds / 60) + ' minutes';
    return seconds + ' seconds';
  }

  securitySettings().then(function (s) {
    if (s.offerRememberMe !== false) {
      show('rememberRow', true);
      var box = $('rememberMe');
      if (box && SEC) box.checked = SEC.remembering();
    } else if (SEC) {
      /* The shop has turned the option off, so the session must not
         outlive the browser regardless of what was chosen before. */
      SEC.remember(false);
    }
  });

  /* Say why, rather than dropping the owner on a login screen with no
     explanation. */
  try {
    if (sessionStorage.getItem(TIMED_OUT) === '1') {
      sessionStorage.removeItem(TIMED_OUT);
      var tmsg = $('loginMsg');
      tmsg.textContent = 'You were signed out because the admin was left idle.';
      tmsg.className = 'msg';
    }
  } catch (e) {}

  try {
    sb.auth.onAuthStateChange(function (event) {
      if (event === 'PASSWORD_RECOVERY') recovering = true;
    });
  } catch (e) {}

  sb.auth.getSession().then(function (res) {
    if (res.data && res.data.session) return afterPassword();
    show('login', true);
    /* A reset link that has run out, or was already used, lands here
       with no session. Say so, rather than showing a bare sign-in. */
    if (recovering) {
      var m = $('loginMsg');
      m.textContent = 'That reset link has expired or was already used. Ask for a new one below.';
      m.className = 'msg err';
      recovering = false;
      try { history.replaceState(null, '', location.pathname); } catch (e) {}
    }
  });

  /* The password is only the first half.

     Supabase hands back a session the moment the password is right, and
     that session sits at assurance level 1. An account with an
     authenticator set up needs level 2, which only a code can reach. If
     nothing checked, enrolling would change nothing about signing in -
     the whole feature would be decoration. This is that check, and it
     runs on a returning session as well as a fresh sign in, so closing
     the tab and coming back cannot walk around it. */
  /* Whether this account belongs in here at all.

     Signing in proves who somebody is. It does not say they are the
     shop. A customer who registered on the storefront is a row in
     auth.users like any other, and their email and password opened this
     page. Every rule in the database still refused them everything, so
     nothing of the shop's was ever readable — but they arrived in the
     back office and watched it throw errors, which is a boundary that
     was simply not there.

     Asked of the admins table, because that table is the one every other
     rule asks. Its own read rule is is_admin(), so the answer comes back
     as a row for an administrator and no rows for anybody else, and no
     separate permission is needed to ask the question. is_admin() itself
     is tried second, in case a project's grants differ.

     A question that could not be reached is not an answer. A network
     that failed says nothing about who this is, and shutting an owner
     out of their own shop over it would be the worse mistake by far, so
     that case leaves the session alone and asks them to try again. */
  function adminVerdict() {
    return Promise.resolve(sb.from('admins').select('id').limit(1))
      .then(function (r) {
        /* BUILD 78 · A row is an answer; no row, on its own, is not. A shop
           whose admins table has no read rule hands every administrator an
           empty list, and build 77 shut a shop's own owner out over exactly
           that. So an empty list is taken to is_admin(), the test every
           other rule in the database asks, and only its no is a no. */
        if (r && !r.error && r.data && r.data.length) return 'yes';
        return viaFunction();
      }, viaFunction);
  }
  function viaFunction() {
    return Promise.resolve(sb.rpc('is_admin'))
      .then(function (r) {
        if (r && !r.error && typeof r.data === 'boolean') return r.data ? 'yes' : 'no';
        return 'unknown';
      }, function () { return 'unknown'; });
  }

  /* Their account is real and was working here until somebody switched
     it off. "You are not an administrator" is true and is not the answer
     to what they are asking. */
  function refuseSwitchedOff() {
    show('mfa', false); show('newpw', false); show('topbar', false); show('admin', false);
    return Promise.resolve(sb.auth.signOut({ scope: 'local' })).catch(function () {}).then(function () {
      show('login', true);
      var msg = $('loginMsg');
      if (msg) {
        msg.textContent = 'This account has been switched off. ' +
                          'Ask the shop owner to switch it back on.';
        msg.className = 'msg err';
      }
    });
  }

  function refuseSignedOut() {
    show('mfa', false); show('newpw', false); show('topbar', false); show('admin', false);
    return Promise.resolve(sb.auth.signOut({ scope: 'local' })).catch(function () {}).then(function () {
      show('login', true);
      var msg = $('loginMsg');
      if (msg) {
        msg.textContent = 'This account was signed out of the admin on every device, by the owner or ' +
                          'from Settings > Security. Sign in again.';
        msg.className = 'msg err';
      }
    });
  }

  function refuseAdmin(verdict) {
    show('mfa', false); show('topbar', false); show('admin', false);
    var msg = $('loginMsg');
    function say(text) {
      show('login', true);
      if (msg) { msg.textContent = text; msg.className = 'msg err'; }
    }
    if (verdict !== 'no') {
      /* Left signed in on purpose: nothing has been decided about this
         account, and the session is not the thing at fault. */
      say('Could not check whether this account may use the admin. ' +
          'Check your connection and try again.');
      return Promise.resolve();
    }
    /* BUILD 78 · which login, by name: "not an administrator" alone left an
       owner signed in with the wrong one guessing at passwords. */
    return Promise.resolve(sb.auth.getSession()).catch(function () { return null; }).then(function (res) {
      var who = (res && res.data && res.data.session && res.data.session.user &&
                 res.data.session.user.email) || '';
      return Promise.resolve(sb.auth.signOut({ scope: 'local' })).catch(function () {}).then(function () {
        say((who ? 'The login ' + who + ' is' : 'This login is') +
            ' not an administrator of this shop, so the admin stays closed to it. ' +
            'A customer account signs in on the shop itself, not here.');
      });
    });
  }

  /* What this person may do.
     ---------------------------------------------------------------
     Everybody who works here signs in on this page. What they get is
     decided by their role, and a role is a set of ticks the owner keeps
     in Settings > Users & Roles. One question answers all of it.

     The page hiding a tab is a courtesy; the database refusing the
     table is the rule. Answering chats and deleting a conversation are
     asked of the database too, so those two cannot be got round by a
     page rewritten in a browser. */
  var perms = null;                  // null until my_access() has answered
  var iAmOwner = false;
  var mustChangePassword = false;

  function may(what) {
    /* Rewards go with Orders: the points promised are on orders. */
    if (what === 'rewards') what = 'orders';
    /* Infrastructure Health goes with Settings (build 95): the database
       lets the same people read it (supabase-monitor.sql). */
    if (what === 'health') what = 'settings';
    if (iAmOwner) return true;
    if (!perms) return true;         // question never answered: nothing is hidden
    return perms[what] === true;
  }

  /* A shop that has not run phase 10 has no such function. That error is
     not "you may do nothing" — it is "nobody has said" — so it leaves
     perms null and the admin opens exactly as it did before. */
  function loadAccess() {
    return Promise.resolve(sb.rpc('my_access')).then(function (r) {
      if (!r || r.error || !r.data) return null;
      return r.data;
    }, function () { return null; });
  }

  /* What the database says about this sign-in before anything else can
     (build 76, supabase-hardening.sql): is this somebody on the staff,
     switched off or not, and do they owe a two-factor code, or have to
     set two-factor up first? It answers with the password alone, which
     is exactly when the question matters: after that file, the rest of
     the database says nothing at all to a sign-in that still owes a
     code, and the checks below would read that silence as "not an
     administrator".

     A database from before build 76 has no such question. Then the
     answer is null and everything carries on exactly as it did. */
  function gate() {
    return Promise.resolve(sb.rpc('admin_gate')).then(function (r) {
      if (!r || r.error || !r.data) return null;
      return typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
    }, function () { return null; });
  }

  function afterPassword() {
    show('login', false);
    return gate().then(function (g) {
      if (!g) return afterGate();
      if (!g.staff) return refuseAdmin('no');
      if (!g.active) return refuseSwitchedOff();
      /* BUILD 93 · this sign-in began before the account was signed out of
         the admin everywhere (supabase-accounts.sql): the database refuses
         it, so this device is signed out too, and told why. */
      if (g.signedOut) return refuseSignedOut();
      if (g.enrolled && g.aal !== 'aal2') {
        show('mfa', true);
        var box = $('mfaCode');
        if (box) { box.value = ''; box.focus(); }
        return;
      }
      if (g.required && !g.enrolled) return askSetup();
      return afterGate();
    });
  }

  function afterGate() {
    return adminVerdict().then(function (verdict) {
      if (verdict !== 'yes') return refuseAdmin(verdict);
      return loadAccess().then(function (me) {
        /* Switched off is not the same as never allowed, and saying the
           wrong one of those sends somebody to the wrong person for
           help. */
        if (me && me.is_admin && me.active === false) return refuseSwitchedOff();
        if (me) {
          iAmOwner = !!me.is_owner;
          perms = me.permissions || null;
        }
        /* Asked of everybody, because the owner can make an account and
           hand over a password — and a password somebody else knows is
           nobody's. This branch used to go straight past it, so a new
           administrator was never asked at all and the flag sat on their
           row for ever, asking on every OTHER device they signed in on. */
        mustChangePassword = !!(me && me.must_change_password);
        return continueAsAdmin();
      });
    });
  }

  function continueAsAdmin() {
    /* The password they were handed is known to whoever handed it over,
       so it is good for exactly this one arrival. Asked before the admin
       is built, not after: there is nothing to see until it is done. */
    if (mustChangePassword && !recovering) { askForNewPassword(); return; }
    /* Back from a reset email: the authenticator code first, if the
       account has one, so an email inbox alone is never enough to take
       over an account that has two factor switched on. Then the new
       password. Then in. */
    if (!SEC) { if (recovering) { askForNewPassword(); return; } enterAdmin(); return; }
    return SEC.codeOwed(sb).then(function (owed) {
      if (!owed) {
        show('mfa', false);
        if (recovering) { askForNewPassword(); return; }
        enterAdmin(); return;
      }
      show('mfa', true);
      var box = $('mfaCode');
      if (box) { box.value = ''; box.focus(); }
    });
  }

  function askForNewPassword() {
    show('mfa', false); show('topbar', false); show('admin', false);
    $('pwHead').textContent = recovering ? 'Choose a new password' : 'Choose your own password';
    $('pwLead').textContent = recovering
      ? 'You asked to reset your password. Choose a new one to finish signing in.'
      : 'You signed in with a password somebody gave you. Pick one only you know before ' +
        'you start answering.';
    show('newpw', true);
    var a = $('pw1'), b = $('pw2'), msg = $('pwMsg');
    if (a) { a.value = ''; a.focus(); }
    if (b) b.value = '';
    if (msg) { msg.textContent = ''; msg.className = 'msg'; }
  }

  function saveNewPassword() {
    var a = $('pw1'), b = $('pw2'), msg = $('pwMsg'), btn = $('pwBtn');
    function say(text, kind) { msg.textContent = text; msg.className = 'msg' + (kind ? ' ' + kind : ''); }
    var pw = a.value || '';
    if (pw.length < 8) { say('At least eight characters, please.', 'err'); a.focus(); return; }
    if (pw !== (b.value || '')) { say('Those two are not the same.', 'err'); b.focus(); return; }

    btn.disabled = true;
    say('Saving…', 'busy');
    Promise.resolve(sb.auth.updateUser({ password: pw }))
      .then(function (r) {
        if (r && r.error) throw r.error;
        /* Told afterwards, never before: the flag says "they have chosen
           one", and saying so before they had would be a lie the next
           sign-in would act on. */
        /* And the answer is looked at. This used to fire and move on
           without reading it, so a clear that failed looked exactly like
           one that worked — the password really had changed, the flag
           really had not, and every other device the person owned went
           on asking them to change it again. */
        return Promise.resolve(sb.rpc('admin_password_changed'))
          .then(function (r) { return !(r && r.error); }, function () { return false; })
          .then(function (done) {
            /* The password is changed either way — that part is
               Supabase's and it succeeded. Only the "stop asking me"
               flag is in doubt, so they are let through and told, rather
               than held at a door they have already opened. */
            if (!done) {
              say('Your password is changed. This device may still ask again — ' +
                  'tell the shop owner the flag could not be cleared.', 'err');
            }
          });
      })
      .then(function () {
        mustChangePassword = false;
        if (recovering) {
          recovering = false;
          try { history.replaceState(null, '', location.pathname); } catch (e) {}
        }
        btn.disabled = false;
        show('newpw', false);
        return continueAsAdmin();
      })
      .catch(function (e) {
        btn.disabled = false;
        say('That could not be saved: ' + ((e && e.message) || e), 'err');
      });
  }

  /* An eye beside anything that hides what is typed.

     A password nobody can see is a password typed twice as often and
     wrong half the time, and the shop signs in from a phone. The input
     is wrapped rather than replaced, so it keeps its id, its
     autocomplete and every listener already on it. */
  var EYE_ON =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M1.5 12S5 5.5 12 5.5 22.5 12 22.5 12 19 18.5 12 18.5 1.5 12 1.5 12z"/>' +
    '<circle cx="12" cy="12" r="3.2"/></svg>';
  var EYE_OFF =
    '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
    '<path d="M1.5 12S5 5.5 12 5.5c1.6 0 3 .34 4.2.87M22.5 12s-3.5 6.5-10.5 6.5c-1.6 0-3-.34-4.2-.87"/>' +
    '<path d="M9.9 9.9a3.2 3.2 0 004.2 4.2"/><path d="M3 3l18 18"/></svg>';

  function revealPassword(input) {
    if (!input || !input.parentNode || input.parentNode.classList.contains('pw-box')) return;
    var box = document.createElement('div');
    box.className = 'pw-box';
    input.parentNode.insertBefore(box, input);
    box.appendChild(input);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pw-eye';
    box.appendChild(btn);

    function paint() {
      var shown = input.type === 'text';
      btn.innerHTML = shown ? EYE_OFF : EYE_ON;
      /* Named for what pressing it does, not for the state it is in. */
      btn.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
      btn.setAttribute('title', shown ? 'Hide password' : 'Show password');
      btn.setAttribute('aria-pressed', shown ? 'true' : 'false');
    }
    btn.addEventListener('click', function () {
      var at = input.selectionStart, to = input.selectionEnd;
      input.type = input.type === 'password' ? 'text' : 'password';
      paint();
      try { input.focus(); input.setSelectionRange(at, to); } catch (e) { input.focus(); }
    });
    paint();
  }
  revealPassword($('password'));
  revealPassword($('pw1'));
  revealPassword($('pw2'));

  $('pwBtn').addEventListener('click', saveNewPassword);
  $('pw2').addEventListener('keydown', function (e) { if (e.key === 'Enter') saveNewPassword(); });
  $('pwCancel').addEventListener('click', function () {
    Promise.resolve(sb.auth.signOut({ scope: 'local' })).catch(function () {}).then(function () {
      show('newpw', false); show('login', true);
    });
  });

  /* Forgot your password. Supabase sends the email, through whatever
     mail service the project is set up with (SETUP.md: Password reset).
     The answer is the same whether or not the address has an account,
     so this page cannot be used to find out who works here. */
  $('forgotBtn').addEventListener('click', sendReset);
  function sendReset() {
    var msg = $('loginMsg');
    var email = $('email').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      msg.textContent = 'Type your email address above, then press "Forgot your password?".';
      msg.className = 'msg err';
      $('email').focus();
      return;
    }
    var btn = $('forgotBtn');
    btn.disabled = true;
    msg.textContent = 'Sending…'; msg.className = 'msg';
    Promise.resolve(sb.auth.resetPasswordForEmail(email, {
      redirectTo: location.origin + location.pathname + '?reset=1'
    })).then(function (r) {
      var e = r && r.error;
      if (e && (e.status === 429 || /rate|seconds|too many/i.test(e.message || ''))) {
        msg.textContent = 'A reset email was sent a moment ago. Please wait a minute before asking again.';
        msg.className = 'msg err';
        return;
      }
      /* The mail service itself failing says nothing about who has an
         account, and pretending the email went would leave the owner
         waiting for one that never comes. */
      if (e && (e.status >= 500 || /sending|smtp|email/i.test(e.message || ''))) {
        msg.textContent = 'The email could not be sent. The mail settings in Supabase may need ' +
                          'checking (SETUP.md: Password reset).';
        msg.className = 'msg err';
        return;
      }
      msg.textContent = 'If ' + email + ' belongs to an admin account, a link to set a new ' +
                        'password is on its way. Check your inbox, and the spam folder.';
      msg.className = 'msg';
    }, function () {
      msg.textContent = 'That could not be sent. Check your connection and try again.';
      msg.className = 'msg err';
    }).then(function () {
      setTimeout(function () { btn.disabled = false; }, 30000);
    });
  }

  /* BUILD 93 · wrong passwords for one account, counted by the website
     across every device (netlify/functions/staff-signin.js): after five
     in fifteen minutes everybody trying that account is asked to wait,
     and the owner is told. Remembered here until the wait is over. This
     slows a guesser using this page; Supabase's own limit is the floor
     for anybody skipping it. */
  var HELD = 'vbp_admin_held';
  function heldFor(email) {
    try {
      var m = JSON.parse(localStorage.getItem(HELD) || '{}') || {};
      var left = Math.ceil(((m[String(email || '').trim().toLowerCase()] || 0) - Date.now()) / 1000);
      return left > 0 ? left : 0;
    } catch (e) { return 0; }
  }
  function hold(email, secs) {
    try {
      var m = JSON.parse(localStorage.getItem(HELD) || '{}') || {};
      m[String(email || '').trim().toLowerCase()] = Date.now() + secs * 1000;
      localStorage.setItem(HELD, JSON.stringify(m));
    } catch (e) {}
  }
  function reportFailure(email) {
    return fetch('/.netlify/functions/staff-signin', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'failed', email: email })
    }).then(function (r) { return r.ok ? r.json() : {}; })
      .then(function (j) { return Number(j && j.wait) || 0; }, function () { return 0; });
  }
  /* This sign-in, written down with where it is (the staff sign-in watch).
     Quietly: the record is never worth keeping anybody out of the admin. */
  function staffCheckIn() {
    Promise.resolve(sb.auth.getSession()).then(function (r) {
      var t = r && r.data && r.data.session && r.data.session.access_token;
      if (!t) return;
      return fetch('/.netlify/functions/staff-signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t },
        body: JSON.stringify({ event: 'signin' })
      });
    }).catch(function () {});
  }

  $('loginBtn').addEventListener('click', doLogin);
  $('password').addEventListener('keydown', function (e) { if (e.key === 'Enter') doLogin(); });

  function doLogin() {
    var msg = $('loginMsg');
    var email = $('email').value.trim();

    return securitySettings().then(function (s) {
      /* Recorded before signing in, because the session is written the
         moment the password is accepted and the store reads this to
         decide where it goes. */
      var box = $('rememberMe');
      if (SEC) {
        /* With the option switched off for the shop, the session must not
           outlive the browser whatever the box happens to say. */
        SEC.remember(s.offerRememberMe === false ? false : (box ? box.checked : true));
      }

      var wait = SEC ? SEC.lockedFor(email, s) : 0;
      if (wait > 0) {
        msg.textContent = 'Too many wrong passwords on this device. Try again in ' +
                          waitWord(wait) + '.';
        msg.className = 'msg err';
        return;
      }
      var held = heldFor(email);
      if (held > 0) {
        msg.textContent = 'Too many wrong passwords for this account. Try again in ' +
                          waitWord(held) + ', or use "Forgot your password?".';
        msg.className = 'msg err';
        return;
      }

      msg.textContent = 'Signing in…'; msg.className = 'msg';
      return sb.auth.signInWithPassword({ email: email, password: $('password').value })
        .then(function (r) {
          if (r.error) {
            if (SEC) SEC.noteFailure(email, s);
            var again = SEC ? SEC.lockedFor(email, s) : 0;
            msg.textContent = again > 0
              ? 'Too many wrong passwords on this device. Try again in ' + waitWord(again) + '.'
              : r.error.message;
            msg.className = 'msg err';
            return reportFailure(email).then(function (w) {
              if (w > 0) {
                hold(email, w);
                msg.textContent = 'Too many wrong passwords for this account. Try again in ' +
                                  waitWord(w) + ', or use "Forgot your password?".';
                msg.className = 'msg err';
              }
            });
          }
          if (SEC) SEC.clearFailures(email);
          msg.textContent = '';
          $('password').value = '';
          return afterPassword();
        });
    });
  }

  $('mfaBtn').addEventListener('click', doCode);
  $('mfaCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') doCode(); });
  $('mfaCancel').addEventListener('click', function () {
    sb.auth.signOut({ scope: 'local' }).then(function () { location.reload(); });
  });

  function doCode() {
    var msg = $('mfaMsg');
    var typed = String($('mfaCode').value || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(typed)) {
      msg.textContent = 'The code is six digits.'; msg.className = 'msg err'; return;
    }
    msg.textContent = 'Checking…'; msg.className = 'msg';
    SEC.submitCode(sb, typed).then(function () {
      msg.textContent = '';
      $('mfaCode').value = '';
      show('mfa', false);
      /* Back through the whole of the sign-in, now at level aal2: the
         database answers everything it would not answer a moment ago,
         and anything else owed (a new password, say) is still asked. */
      return afterPassword();
    }).catch(function (e) {
      msg.textContent = (e && e.message) || 'That code was not accepted.';
      msg.className = 'msg err';
    });
  }

  /* Setting up two-factor at the door, for an account that must have it
     and does not yet (the owner, or a role that can open Settings,
     Orders or Subscribers). The same steps as Settings > Security, but
     here they are the way in: the database refuses this account until a
     code has been confirmed. */
  var setupFactor = null;
  function askSetup() {
    show('mfaSetup', true);
    var msg = $('mfaSetupMsg'), qr = $('mfaSetupQr'), secret = $('mfaSetupSecret');
    msg.textContent = 'Getting it ready…'; msg.className = 'msg';
    qr.classList.add('hide'); secret.textContent = '…';
    /* A setup somebody walked away from is still on the account,
       unconfirmed. It protects nothing and would block a fresh one with
       the same name, so it is cleared first. */
    return Promise.resolve(sb.auth.mfa.listFactors()).then(function (r) {
      var all = (r && r.data && r.data.all) || [];
      return Promise.all(all.filter(function (f) { return f && f.status !== 'verified'; })
        .map(function (f) { return sb.auth.mfa.unenroll({ factorId: f.id }).catch(function () {}); }));
    }).then(function () {
      return sb.auth.mfa.enroll({ factorType: 'totp',
        friendlyName: 'Vaultique admin ' + new Date().toISOString().slice(0, 10) });
    }).then(function (r) {
      if (r.error) throw r.error;
      setupFactor = r.data.id;
      var totp = r.data.totp || {};
      if (totp.qr_code) { qr.src = totp.qr_code; qr.classList.remove('hide'); }
      secret.textContent = totp.secret || '';
      msg.textContent = '';
      var box = $('mfaSetupCode');
      if (box) { box.value = ''; box.focus(); }
    }).catch(function (e) {
      var why = String((e && e.message) || e || '');
      /* The one cause the person can fix, said plainly: the project has
         app codes switched off, in Supabase rather than here. */
      msg.textContent = /disabled|not enabled|not_enabled/i.test(why)
        ? 'Two-factor with an app is switched off for this website in Supabase. In the website\'s ' +
          'Supabase: Authentication > Multi-Factor (or Sign In / Providers) > TOTP (App ' +
          'Authenticator) > Enabled. Then sign out and in again.'
        : 'Two-factor could not be set up just now: ' + why + '. Sign out and in again to try again.';
      msg.className = 'msg err';
    });
  }

  $('mfaSetupBtn').addEventListener('click', doSetup);
  $('mfaSetupCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') doSetup(); });
  $('mfaSetupCancel').addEventListener('click', function () {
    if (setupFactor) sb.auth.mfa.unenroll({ factorId: setupFactor }).catch(function () {});
    sb.auth.signOut({ scope: 'local' }).then(function () { location.reload(); });
  });

  function doSetup() {
    var msg = $('mfaSetupMsg');
    var typed = String($('mfaSetupCode').value || '').replace(/\s/g, '');
    if (!setupFactor) return;
    if (!/^\d{6}$/.test(typed)) { msg.textContent = 'The code is six digits.'; msg.className = 'msg err'; return; }
    var btn = $('mfaSetupBtn');
    btn.disabled = true;
    msg.textContent = 'Checking…'; msg.className = 'msg';
    Promise.resolve(sb.auth.mfa.challenge({ factorId: setupFactor })).then(function (c) {
      if (c.error) throw c.error;
      return sb.auth.mfa.verify({ factorId: setupFactor, challengeId: c.data.id, code: typed });
    }).then(function (r) {
      if (r.error) throw r.error;
      setupFactor = null;
      btn.disabled = false;
      msg.textContent = '';
      $('mfaSetupCode').value = '';
      show('mfaSetup', false);
      /* The confirmed code lifted this sign-in to aal2, so the database
         now answers. Through the rest of the sign-in from here. */
      return afterPassword();
    }).catch(function (e) {
      btn.disabled = false;
      msg.textContent = (e && e.message) || 'That code was not accepted.';
      msg.className = 'msg err';
    });
  }

  $('logoutBtn').addEventListener('click', function () { sb.auth.signOut({ scope: 'local' }).then(function () { location.reload(); }); });

  /* Sign out after a stretch of no activity, if the shop asked for it.
     Real, in the sense that matters here: the session in this browser is
     genuinely ended, not merely hidden behind a screen. */
  function startIdleTimer() {
    if (!SEC) return;
    securitySettings().then(function (s) {
      var mins = Number(s.sessionTimeout);
      if (idle) { idle.stop(); idle = null; }
      if (!mins) return;
      idle = SEC.idleTimer(mins, function () {
        try { sessionStorage.setItem(TIMED_OUT, '1'); } catch (e) {}
        sb.auth.signOut({ scope: 'local' }).then(function () { location.reload(); });
      });
    });
  }

  var adminReady = false;
  /* The picture on the browser tab, and only that.

     It used to point at a file that ships with the folder, which is the
     logo the site was built with — so a shop that uploaded a new one in
     Settings > Branding was still looking at the old one across the top
     of its own admin, in the last place anybody would think to look for
     a stale file. So it is swapped here once the branding is known.

     THE HOME SCREEN ICON IS NOT SWAPPED WITH IT, though it used to be.
     apple-touch-icon is the installed app's icon on an iPhone — Safari's
     half of the job manifest.webmanifest does on Android — and pointing
     it at a website logo had the same three faults it had in the
     manifest: the logo is a wide mark on a transparent background drawn
     for a header rather than a square tile, iOS crops and mats it to
     whatever it likes, and it is read once at install and never again,
     so the swap was never reaching an installed app anyway. The website
     logo is the website's; the app keeps the tile drawn for it.

     Quiet throughout. An icon is not worth an error, and a shop that has
     uploaded nothing keeps the mark that ships with the folder. */
  function useTheShopsLogo() {
    var store = window.VBP_ADMIN && window.VBP_ADMIN.store;
    if (!store) return;
    store.load('branding').then(function (b) {
      var src = (b && (b.logoMobile || b.logoMain)) || '';
      if (!src) return;
      var icon = document.querySelector('link[rel="icon"]');
      if (icon) icon.href = src;
    }, function () {});
  }

  function enterAdmin() {
    show('topbar', true); show('admin', true);
    adminReady = true;
    staffCheckIn();
    /* A colleague mentioning this person in a chat's notes, wherever in
       the admin they are (assets/admin/chat-alerts.js). */
    try { if (window.VBP_CHAT_ALERTS && window.VBP_CHAT_ALERTS.watchMentions) window.VBP_CHAT_ALERTS.watchMentions(sb); } catch (e) {}
    /* A customer writing, wherever in the admin they are: the chime, the
       count in the tab title and a note in the corner. Only for somebody
       who may answer chats. */
    try { if (may('chats') && window.VBP_CHAT_ALERTS && window.VBP_CHAT_ALERTS.watchChats) window.VBP_CHAT_ALERTS.watchChats(sb); } catch (e) {}
    /* This device belongs to the shop, so its trips through the shop
       front are not customer visits and Website Analytics ignores them
       from here on. See isTheShop() in assets/analytics.js. Left rather
       than cleared on logout: a till that is signed out at closing time
       is still the shop's till in the morning. */
    try { localStorage.setItem('vbp_staff', '1'); } catch (e) {}
    useTheShopsLogo();
    if (!narrowTabs()) { startIdleTimer(); return; }
    /* Only if they can open it. The rules refuse product_meta to a role
       without it, and asking would spend a request to be told no. */
    if (may('products')) loadProducts();
    applyRoute();
    /* Note the build that is running, so System & Maintenance can say
       when it went live. Costs one read per new build and nothing after
       that, and a failure here is silent by design: the deployment
       history is never worth keeping an owner out of their shop for. */
    var sys = (window.VBP_ADMIN || {}).system;
    if (may('settings') && sys && sys.record) { try { sys.record(); } catch (e) {} }
    startIdleTimer();
  }

  // ---------- navigation ----------
  // Routes are hash based: #/policies, #/settings, #/settings/general.
  // With no hash the admin opens on Products & Photos, as it always has.
  var TABS = ['dashboard', 'analytics', 'products', 'orders', 'rewards', 'chats', 'reviews', 'subscribers', 'policies', 'settings', 'activity', 'risk', 'health'];
  var pageCtx = null;
  var setIndexBuilt = false;

  function ctx() {
    if (!pageCtx) {
      var reg = window.VBP_ADMIN || {};
      pageCtx = { sb: sb, cfg: cfg, esc: escapeHtml, navigate: navigate, ui: reg.ui,
                  store: reg.store, ask: ask, tell: tell };
    }
    return pageCtx;
  }

  /* A page holding unsaved edits gets to interrupt before we leave it.

     This used to be window.confirm(), which is the one place the admin
     still spoke in the browser's voice — and the only kind of question
     that can be answered without waiting. ask() cannot: it resolves
     later. So leaving is no longer something to permit or refuse on the
     spot; it is something to do once the answer arrives. */
  function dirtyForm() {
    var f = (window.VBP_ADMIN || {}).activeForm;
    return (f && f.isDirty && f.isDirty()) ? f : null;
  }
  function askLeave(f) {
    return ask('Your changes on this page have not been saved.', {
      title: 'Leave without saving?',
      okText: 'Leave', cancelText: 'Stay here', danger: true
    }).then(function (yes) { if (yes) f.release(); return yes; });
  }
  /* Run `go` now, or after the owner says the unsaved work can go. */
  function guarded(go) {
    var f = dirtyForm();
    if (!f) { go(); return; }
    askLeave(f).then(function (yes) { if (yes) go(); });
  }
  function navigate(tab, sub) {
    guarded(function () {
      var want = '#/' + tab + (sub ? '/' + sub : '');
      if (location.hash === want) applyRoute(); else location.hash = want;
    });
  }
  function applyRoute() {
    var parts = (location.hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
    openTab(parts[0] || 'products', parts[1] || '');
  }
  // Back and forward do not go through navigate(), so they are guarded
  // here instead. Declining puts the old address back, and the flag stops
  // that second hashchange from asking all over again.
  var lastHash = location.hash;
  var reverting = false;
  window.addEventListener('hashchange', function () {
    if (reverting) { reverting = false; lastHash = location.hash; return; }
    if (!adminReady) { lastHash = location.hash; return; }
    var f = dirtyForm();
    if (!f) { lastHash = location.hash; applyRoute(); return; }
    /* The address bar has already moved and the question takes a moment,
       so put it back while we ask, and move again if the answer is yes. */
    var want = location.hash;
    reverting = true;
    location.hash = lastHash;
    askLeave(f).then(function (yes) {
      if (yes) location.hash = want;      // no dirty form now, so this passes
    });
  });
  window.addEventListener('beforeunload', function (e) {
    var f = (window.VBP_ADMIN || {}).activeForm;
    if (f && f.isDirty()) { e.preventDefault(); e.returnValue = ''; }
  });

  function openTab(which, sub) {
    if (TABS.indexOf(which) < 0) { which = firstTab(); sub = ''; }
    if (!may(which)) { which = firstTab(); sub = ''; }
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (x) {
      x.classList[x.getAttribute('data-tab') === which ? 'add' : 'remove']('active');
    });
    TABS.forEach(function (t) { show('tab-' + t, t === which); });
    /* Live Chats polls while it is open and stops itself when its host
       is emptied. Hiding a tab does not empty it, so the shell does it
       here: otherwise the timers would run on behind another page and
       the operator would still read as being at the desk after they had
       left it. Every other page is rebuilt on open, so nothing is lost. */
    if (which !== 'chats') { var chatHost = $('tab-chats'); if (chatHost) chatHost.innerHTML = ''; }
    if (which === 'orders') loadOrders();
    if (which === 'reviews') loadReviews();
    if (which === 'subscribers') loadSubscribers();
    if (which === 'policies') loadPolicies();
    if (which === 'dashboard') renderPage('dashboard', 'tab-dashboard');
    if (which === 'analytics') renderPage('analytics', 'tab-analytics');
    if (which === 'rewards') renderPage('rewards', 'tab-rewards');
    if (which === 'activity') renderPage('activity', 'tab-activity');
    if (which === 'risk') renderPage('risk', 'tab-risk');             // build 91
    if (which === 'health') renderPage('health', 'tab-health');       // build 95
    if (which === 'chats') renderPage('chats', 'tab-chats');
    if (which === 'settings') renderSettings(sub);
  }

  Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
    t.addEventListener('click', function () { navigate(t.getAttribute('data-tab'), ''); });
  });

  /* BUILD 95 · An alert from the shop's monitor tapped while this panel is
     already open: sw.js brings the window forward and names the page to
     open (Infrastructure Health). Only a tab this person has. */
  if (navigator.serviceWorker && navigator.serviceWorker.addEventListener) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e && e.data;
      if (!d || d.type !== 'admin-open' || !adminReady) return;
      var m = /#\/([a-z-]+)/.exec(String(d.url || ''));
      if (m && TABS.indexOf(m[1]) > -1 && may(m[1])) navigate(m[1], '');
    });
  }

  /* Somebody who only answers chats is shown only that. The tabs are
     removed rather than hidden: a hidden tab is one CSS rule away from
     being pressed, and the address bar is one word away from opening
     what is behind it. openTab refuses the rest as well, and the
     database refuses the tables underneath — three answers to the same
     question, because the first two are conveniences and only the last
     is a rule. */
  /* Take away the tabs this role was not given. Removed rather than
     hidden, so there is nothing to unhide and nothing to explain: an
     agent sees the chats and that is the whole of the page to them.

     The owner keeps everything, whatever the ticks say, so no edit in
     Settings can lock the shop out of its own admin. */
  function narrowTabs() {
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      if (!may(t.getAttribute('data-tab'))) t.remove();
    });
    /* A role with nothing ticked. Say so, rather than open a page they
       will be refused by the database a moment later. */
    if (!document.querySelector('.tab')) {
      var host = $('tab-products');
      if (host) {
        host.innerHTML = '';
        var p = document.createElement('p');
        p.className = 'count';
        p.textContent = 'This account has not been given anything to open yet. ' +
                        'Ask the shop owner to tick something for your role.';
        host.appendChild(p);
        show('tab-products', true);
      }
      return false;
    }
    return true;
  }

  /* The first tab they actually have, so an address they cannot open
     lands somewhere real instead of on an empty page. */
  function firstTab() {
    for (var i = 0; i < TABS.length; i++) if (may(TABS[i])) return TABS[i];
    return 'products';
  }

  // ---------- page shell ----------
  function pageHead(title, summary) {
    var d = document.createElement('div'); d.className = 'page-head';
    var h = document.createElement('h2'); h.textContent = title; d.appendChild(h);
    if (summary) { var p = document.createElement('p'); p.textContent = summary; d.appendChild(p); }
    return d;
  }
  function crumbBack(label, tab) {
    var d = document.createElement('div'); d.className = 'crumb';
    var b = document.createElement('button'); b.type = 'button'; b.textContent = '\u2039 ' + label;
    b.addEventListener('click', function () { navigate(tab, ''); });
    d.appendChild(b);
    return d;
  }
  // Hands each page module an empty body to build itself into.
  function renderInto(host, def) {
    // The outgoing page is gone; whatever it registered goes with it.
    if (window.VBP_ADMIN) window.VBP_ADMIN.activeForm = null;
    var body = document.createElement('div'); body.className = 'page-body';
    host.appendChild(body);
    try { if (def && typeof def.render === 'function') def.render(body, ctx()); }
    catch (e) {
      body.innerHTML = '<p class="count">This section could not be opened: ' +
        escapeHtml(e && e.message ? e.message : e) + '</p>';
    }
  }
  function renderPage(key, hostId) {
    var host = $(hostId); if (!host) return;
    var def = ((window.VBP_ADMIN || {}).pages || {})[key];
    host.innerHTML = '';
    if (!def) { host.innerHTML = '<p class="count">This page did not load. Check that its script file is present.</p>'; return; }
    host.appendChild(pageHead(def.title, def.summary));
    renderInto(host, def);
  }

  // ---------- settings ----------
  function buildSettingsIndex() {
    var host = $('setGrid'); if (!host) return;
    var list = (window.VBP_ADMIN && window.VBP_ADMIN.settings) || [];
    host.innerHTML = '';
    if (!list.length) {
      host.innerHTML = '<p class="count">No settings sections loaded. Check that the scripts in assets/admin/settings/ are present.</p>';
      return;
    }
    list.forEach(function (def) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'set-item';
      var t = document.createElement('div'); t.className = 't'; t.textContent = def.title; b.appendChild(t);
      if (def.summary) { var s = document.createElement('div'); s.className = 'd'; s.textContent = def.summary; b.appendChild(s); }
      b.addEventListener('click', function () { navigate('settings', def.key); });
      host.appendChild(b);
    });
    setIndexBuilt = true;
  }
  function renderSettings(key) {
    var reg = window.VBP_ADMIN || {};
    var def = (key && reg.setting) ? reg.setting(key) : null;
    if (!def) {
      if (key) { navigate('settings', ''); return; }   // unknown section, fall back to the menu
      if (!setIndexBuilt) buildSettingsIndex();
      show('setPage', false); show('setIndex', true);
      return;
    }
    show('setIndex', false); show('setPage', true);
    var host = $('setPage'); host.innerHTML = '';
    host.appendChild(crumbBack('Settings', 'settings'));
    host.appendChild(pageHead(def.title, def.summary));
    renderInto(host, def);
  }

  // ---------- helpers ----------
  function placeholder() {
    return "data:image/svg+xml;charset=utf-8," +
      "<svg xmlns='http://www.w3.org/2000/svg' width='120' height='150'><rect width='100%' height='100%' fill='%230B1F3A'/>" +
      "<text x='50%' y='54%' fill='%23C8A24A' font-family='Georgia' font-size='30' text-anchor='middle'>VB</text></svg>";
  }
  function extOf(name) { var p = (name || '').split('.'); return (p.length > 1 ? p.pop() : 'jpg').toLowerCase(); }
  /* Every photo is shrunk to screen size first (assets/image-shrink.js),
     so visitors download a few hundred KB rather than the phone's original.
     A path is never reused -- each upload gets a new one -- so the file can
     be kept by browsers for a year: a changed photo is a new address. */
  function uploadImage(file, prefix) {
    var S = window.VBP_SHRINK;
    var ready = (S && typeof S.shrink === 'function') ? S.shrink(file) : Promise.resolve(null);
    return ready.then(function (small) {
      var body = small || file;
      var path = prefix + '-' + Date.now() + '.' + (small ? 'jpg' : extOf(file.name));
      return sb.storage.from(BUCKET).upload(path, body,
        { upsert: true, cacheControl: '31536000', contentType: body.type || undefined })
        .then(function (r) { return { r: r, path: path }; });
    })
      .then(function (x) {
        var r = x.r, path = x.path;
        if (r.error) throw r.error;
        return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
      });
  }
  /* The path inside the bucket, recovered from the public address the row
     actually holds. Anything that is not ours — an address typed in from
     somewhere else, or another bucket — comes back null, and null is
     never deleted. */
  function storagePathOf(url, bucket) {
    var marker = '/storage/v1/object/public/' + (bucket || BUCKET) + '/';
    var s = String(url || '');
    var at = s.indexOf(marker);
    if (at < 0) return null;
    var path = s.slice(at + marker.length).split('?')[0].split('#')[0];
    try { path = decodeURIComponent(path); } catch (e) {}
    return path || null;
  }

  /* Taking the photo out of the bucket, not merely out of the row.
     uploadImage writes a fresh path every time, so a photo replaced or
     removed used to stay there being paid for, with nothing left
     pointing at it.

     Always AFTER the row has been saved, never before. If this fails the
     shop has one file it is not using, which System & Maintenance lists;
     if it ran first and the save then failed, the shop would have a
     product showing a photo that is already gone. The first is an
     expense and the second is a broken shop.

     A failure is not put in front of the owner: there is nothing they
     could do about it, and nothing of theirs has been lost. */
  function dropFromStorage(urls, bucket) {
    var paths = (Array.isArray(urls) ? urls : [urls])
      .map(function (u) { return storagePathOf(u, bucket); })
      .filter(function (x) { return !!x; });
    if (!paths.length) return Promise.resolve();
    return Promise.resolve(sb.storage.from(bucket || BUCKET).remove(paths))
      .catch(function () {});
  }

  // The settings form kit uses this for its image fields, so photos land in
  // the same bucket, with the same naming, as everything else. Its
  // counterpart goes with it: a section that uploads through here should
  // be able to clear up after itself through here too.
  window.VBP_ADMIN.uploadImage = uploadImage;
  window.VBP_ADMIN.dropFromStorage = dropFromStorage;
  window.VBP_ADMIN.storagePathOf = storagePathOf;

  /* Settings sections live in their own files and cannot reach in here, so
     the dialog is shared the same way the uploader is. One way of asking
     across the whole admin, in the shop's voice rather than the browser's. */
  window.VBP_ADMIN.ask = ask;
  window.VBP_ADMIN.tell = tell;

  /* The activity log. Fetched each time rather than held, because it is
     allowed not to be there: a shop that has not run the newest setup
     file yet must still be able to work. */
  var AUDIT = function () { return (window.VBP_ADMIN || {}).audit; };

  /* What each column is called where a person reads it. The settings log
     shows form field names because that is what the owner sees on the
     form; these are database columns, which nobody sees anywhere. */
  var META_LABELS = {
    image_url: 'main photo', gallery: 'photos', videos: 'videos',
    featured: 'featured', is_new: 'new', best_seller: 'best seller',
    hidden: 'hidden from the site', description: 'description',
    price_override: 'website price', on_request: 'price on request'
  };
  /* Bookkeeping the price watch does on its own. It is the machine
     remembering a till price, not a person changing anything, and a log
     full of it would bury the lines that matter. */
  var META_QUIET = { sku: true, updated_at: true, ref_price: true, ref_price_at: true };

  function copyMeta(m) { try { return JSON.parse(JSON.stringify(m || {})); } catch (e) { return {}; } }
  function snapshotMeta() {
    metaSaved = {};
    for (var k in metaMap) {
      if (Object.prototype.hasOwnProperty.call(metaMap, k)) metaSaved[k] = copyMeta(metaMap[k]);
    }
  }
  /* Named, and in the shop's words. "Hiding a product, featuring it and
     overriding its price" used to be one indistinguishable line. */
  function metaChanges(before, after) {
    var a = AUDIT();
    if (!a || !a.diff) return null;
    var lines = a.diff(before || {}, after || {}, 'product')
      .filter(function (c) { return !META_QUIET[c.field]; });
    if (!lines.length) return null;
    lines.forEach(function (c) { c.field = META_LABELS[c.field] || c.field; });
    return lines;
  }

  function saveMeta(sku) {
    var m = metaMap[sku] || { sku: sku };
    m.sku = sku; m.updated_at = new Date().toISOString();
    metaMap[sku] = m;
    var changes = metaChanges(metaSaved[sku], m);
    var known = !!(products || []).length;
    return sb.from('product_meta').upsert(m, { onConflict: 'sku' }).then(function (r) {
      if (r.error) throw r.error;
      metaSaved[sku] = copyMeta(m);
      var a = AUDIT();
      /* No line at all when nothing moved. A save that changed nothing is
         not a change, and recording it as one makes the log harder to
         read for no gain. */
      if (a && changes) a.record({ action: 'changed', module: 'Products & Photos',
                                   record: sku, changes: changes });
      return r;
    });
  }

  // ---------- products ----------
  function loadProducts() {
    Promise.all([
      fetch('/api/products', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : { products: [] }; }).catch(function () { return { products: [] }; }),
      sb.from('product_meta').select('*'),
      window.VBP_ADMIN.store.load('pricing').catch(function () { return {}; }),
      window.VBP_ADMIN.store.load('general').catch(function () { return {}; }),
      window.VBP_ADMIN.store.load('homepage').catch(function () { return {}; })
    ]).then(function (res) {
      homeSettings = res[4] || {};
      products = (res[0] && res[0].products) || [];
      metaMap = {};
      var rows = (res[1] && res[1].data) || [];
      rows.forEach(function (m) { if (m && m.sku) metaMap[m.sku] = m; });
      /* supabase-new-arrivals.sql adds new_since; until it is run, never
         send it, or every save would be refused. */
      metaHasNewSince = rows.some(function (m) { return m && Object.prototype.hasOwnProperty.call(m, 'new_since'); });
      pricing = res[2] || {};
      generalSettings = res[3] || {};
      return watchPrices();
    }).then(function () {
      /* After the watch, not before: the remembered till price it writes
         is the machine's own bookkeeping, and taking the snapshot first
         would put it in the log under the next thing a person changed. */
      snapshotMeta();
      renderProducts();
    });
  }

  /* ---------- the price watch ------------------------------------------
     Sale prices come from the POS. The POS sends one number per piece and
     no history, so on its own the website can show a reduced price but
     cannot know it was ever higher — no strike through, no percentage,
     nothing to say a piece is on sale.

     So the admin remembers. Against each piece it keeps the highest price
     it has recently seen. When the POS comes in lower, that remembered
     figure is the "was". When the POS comes in higher, the memory moves up
     with it and the piece is simply not on sale.

     This runs whenever the Products tab loads. A shop that never opens the
     admin still shows correct prices; it just does not advertise the
     reduction, which is the safe way round. */
  function watchPrices() {
    var changes = [];
    products.forEach(function (p) {
      var now = Number(p.price);
      if (!isFinite(now) || now <= 0) return;

      var m = metaMap[p.sku] || { sku: p.sku };
      var ref = Number(m.ref_price);

      /* Nothing recorded yet, or the till has gone above what we remember:
         this is the piece's ordinary price, and there is no sale. */
      if (!isFinite(ref) || ref <= 0 || now >= ref) {
        if (ref === now) return;                 // already exactly right
        m.ref_price = now;
        m.ref_price_at = new Date().toISOString();
        m.sku = p.sku;
        metaMap[p.sku] = m;
        changes.push(m);
      }
      /* Below what we remember: leave the memory alone. It is the "was". */
    });
    if (!changes.length) return Promise.resolve();
    changes.forEach(function (m) { m.updated_at = new Date().toISOString(); });
    return sb.from('product_meta').upsert(changes, { onConflict: 'sku' })
      .then(function () {}, function () {});     // a failed watch must never block the tab
  }

  /* What the storefront would show for this piece, worked out with the
     same code the storefront uses, so the admin cannot disagree with it. */
  function priceViewOf(p) {
    var m = metaMap[p.sku] || {};
    var item = {
      price: Number(p.price) || 0,
      category: p.category,
      priceOnRequest: !!m.on_request,
      priceOverride: m.price_override,
      /* Same order as the storefront: the till's own former price first,
         the remembered one only where the till keeps none. */
      wasPrice: Number(p.wasPrice) > 0 ? Number(p.wasPrice)
              : (freshRef(m) ? Number(m.ref_price) : 0)
    };
    var F = window.VBP_FORMAT;
    if (!F || !F.priceView) return { nowText: String(item.price), wasText: '', offText: '' };
    return F.priceView(item, pricing, F.moneyStyle(generalSettings, pricing));
  }
  /* A reduction the shop has stopped calling recent. Mirrors the rule the
     storefront applies, so both stop advertising a sale on the same day. */
  function freshRef(m) {
    if (pricing.trackReductions === false) return false;
    var days = Number(pricing.reductionDays);
    if (!isFinite(days) || days <= 0) return true;
    if (!m.ref_price_at) return true;
    var t = new Date(m.ref_price_at).getTime();
    if (isNaN(t)) return true;
    return (Date.now() - t) <= days * 86400000;
  }
  function renderProducts() {
    var term = ($('prodSearch').value || '').toLowerCase().trim();
    var list = products.filter(function (p) {
      return !term || (p.name && p.name.toLowerCase().indexOf(term) > -1) || (p.sku && p.sku.toLowerCase().indexOf(term) > -1);
    });
    $('prodCount').textContent = products.length + ' products from POS';
    var host = $('prodList'); host.innerHTML = '';
    if (!products.length) { host.innerHTML = '<p class="count">No products returned from the POS. Open this admin on your live site (the product feed must be reachable).</p>'; return; }
    list.forEach(function (p) { host.appendChild(productRow(p)); });
  }
  function gallery(sku) { var m = metaMap[sku]; var g = m && m.gallery; return Array.isArray(g) ? g : []; }
  function videosOf(sku) { var m = metaMap[sku]; var v = m && m.videos; return Array.isArray(v) ? v : []; }
  var MAX_PHOTOS = 10, MAX_VIDEOS = 2;

  function productRow(p) {
    var m = metaMap[p.sku] || { sku: p.sku };
    var wrap = document.createElement('div'); wrap.className = 'prod';

    var thumb = document.createElement('div'); thumb.className = 'thumb';
    var img = document.createElement('img'); img.src = m.image_url || placeholder(); img.alt = p.name;
    thumb.appendChild(img); wrap.appendChild(thumb);

    var body = document.createElement('div');
    body.innerHTML = '<div class="nm">' + escapeHtml(p.name) + '</div><div class="sku">' + escapeHtml(p.sku) +
      /* The POS price, written the shop's way rather than with a K typed
         in: a shop trading in dollars should not see kwacha in its own
         product list. */
      ' · ' + escapeHtml(fmtMoney(p.price)) + '</div>';

    // main photo upload
    var mainWrap = document.createElement('div'); mainWrap.className = 'row';
    var mainLbl = document.createElement('label'); mainLbl.textContent = 'Main photo'; mainLbl.style.margin = '0 8px 0 0';
    var mainIn = document.createElement('input'); mainIn.type = 'file'; mainIn.accept = 'image/*'; mainIn.className = 'file';
    var mainDel = document.createElement('button'); mainDel.className = 'btn btn-out btn-sm'; mainDel.textContent = 'Remove'; mainDel.style.display = m.image_url ? '' : 'none';
    var mainStat = document.createElement('span'); mainStat.className = 'stat';
    mainIn.addEventListener('change', function () {
      if (!mainIn.files[0]) return;
      mainStat.textContent = 'Uploading…'; mainStat.className = 'stat busy';
      var replaced = m.image_url;          // the one about to stop being used
      uploadImage(mainIn.files[0], p.sku + '/main').then(function (url) {
        m.image_url = url; metaMap[p.sku] = m; img.src = url; mainDel.style.display = '';
        return saveMeta(p.sku);
      }).then(function () {
        mainStat.textContent = 'Saved ✓'; mainStat.className = 'stat ok';
        if (replaced && replaced !== m.image_url) dropFromStorage(replaced);
      })
        .catch(function (e) { mainStat.textContent = 'Error: ' + (e.message || e); mainStat.className = 'stat err'; });
    });
    mainDel.addEventListener('click', function () {
      ask('Remove the main photo for ' + p.name + '?',
          { danger: true, okText: 'Remove',
            note: 'The other photos stay. You can upload a new one at any time.' })
      .then(function (yes) {
      if (!yes) return;
      var removed = m.image_url;
      m.image_url = ''; metaMap[p.sku] = m; img.src = placeholder();
      mainStat.textContent = 'Removing…'; mainStat.className = 'stat busy';
      saveMeta(p.sku).then(function () {
        mainStat.textContent = 'Removed'; mainStat.className = 'stat ok';
        mainDel.style.display = 'none'; mainIn.value = '';
        dropFromStorage(removed);
      })
        .catch(function (e) { mainStat.textContent = 'Error: ' + (e.message || e); mainStat.className = 'stat err'; });
      });
    });
    mainWrap.appendChild(mainLbl); mainWrap.appendChild(mainIn); mainWrap.appendChild(mainDel); mainWrap.appendChild(mainStat);
    body.appendChild(mainWrap);

    // gallery
    var galWrap = document.createElement('div');
    var galRow = document.createElement('div'); galRow.className = 'gal';
    function drawGallery() {
      galRow.innerHTML = '';
      gallery(p.sku).forEach(function (u, idx) {
        var g = document.createElement('div'); g.className = 'g';
        /* Made as an element, not written as text: an address with a quote
           in it can then only ever be an address (build 78, W-19). */
        var im = document.createElement('img'); im.src = u; im.alt = ''; g.appendChild(im);
        var x = document.createElement('button'); x.textContent = '×'; x.title = 'Remove';
        x.addEventListener('click', function () {
          var arr = gallery(p.sku); var removed = arr[idx];
          arr.splice(idx, 1); m.gallery = arr; metaMap[p.sku] = m;
          saveMeta(p.sku).then(function () {
            drawGallery();
            dropFromStorage(removed);
          });
        });
        g.appendChild(x); galRow.appendChild(g);
      });
    }
    drawGallery();
    var galCount = document.createElement('div'); galCount.className = 'hint'; galCount.style.margin = '6px 0 2px';
    function updateCount() {
      var total = 1 + gallery(p.sku).length; // main + extras
      galCount.textContent = 'Photos: ' + total + ' / ' + MAX_PHOTOS + (total >= MAX_PHOTOS ? ' (maximum reached)' : '');
    }
    updateCount();
    var addLbl = document.createElement('label'); addLbl.textContent = 'Add extra photo'; addLbl.style.margin = '8px 8px 0 0';
    var addIn = document.createElement('input'); addIn.type = 'file'; addIn.accept = 'image/*'; addIn.className = 'file';
    var addStat = document.createElement('span'); addStat.className = 'stat';
    addIn.addEventListener('change', function () {
      if (!addIn.files[0]) return;
      if ((1 + gallery(p.sku).length) >= MAX_PHOTOS) { addStat.textContent = 'You already have ' + MAX_PHOTOS + ' photos.'; addStat.className = 'stat err'; addIn.value = ''; return; }
      addStat.textContent = 'Uploading…'; addStat.className = 'stat busy';
      uploadImage(addIn.files[0], p.sku + '/g').then(function (url) {
        var arr = gallery(p.sku); arr.push(url); m.gallery = arr; metaMap[p.sku] = m;
        return saveMeta(p.sku);
      }).then(function () { addStat.textContent = 'Saved ✓'; addStat.className = 'stat ok'; addIn.value = ''; drawGallery(); updateCount(); })
        .catch(function (e) { addStat.textContent = 'Error: ' + (e.message || e); addStat.className = 'stat err'; });
    });
    // redraw gallery should also refresh the count
    var _origDraw = drawGallery;
    drawGallery = function () { _origDraw(); updateCount(); };
    galWrap.appendChild(galRow);
    galWrap.appendChild(galCount);
    var addRow = document.createElement('div'); addRow.className = 'row';
    addRow.appendChild(addLbl); addRow.appendChild(addIn); addRow.appendChild(addStat);
    galWrap.appendChild(addRow);
    body.appendChild(galWrap);

    // videos (up to 2)
    var vidWrap = document.createElement('div'); vidWrap.style.marginTop = '10px';
    var vidRow = document.createElement('div'); vidRow.className = 'gal';
    function drawVideos() {
      vidRow.innerHTML = '';
      videosOf(p.sku).forEach(function (u, idx) {
        var g = document.createElement('div'); g.className = 'g'; g.style.width = '74px'; g.style.height = '58px';
        var vd = document.createElement('video'); vd.src = u; vd.muted = true;
        vd.style.cssText = 'width:100%;height:100%;object-fit:cover'; g.appendChild(vd);
        var x = document.createElement('button'); x.textContent = '×'; x.title = 'Remove';
        x.addEventListener('click', function () {
          var arr = videosOf(p.sku); var removed = arr[idx];
          arr.splice(idx, 1); m.videos = arr; metaMap[p.sku] = m;
          saveMeta(p.sku).then(function () {
            drawVideos();
            dropFromStorage(removed);
          });
        });
        g.appendChild(x); vidRow.appendChild(g);
      });
    }
    drawVideos();
    var vLbl = document.createElement('label'); vLbl.textContent = 'Add video (max ' + MAX_VIDEOS + ')'; vLbl.style.margin = '8px 8px 0 0';
    var vIn = document.createElement('input'); vIn.type = 'file'; vIn.accept = 'video/*'; vIn.className = 'file';
    var vStat = document.createElement('span'); vStat.className = 'stat';
    vIn.addEventListener('change', function () {
      if (!vIn.files[0]) return;
      if (videosOf(p.sku).length >= MAX_VIDEOS) { vStat.textContent = 'Limit is ' + MAX_VIDEOS + ' videos.'; vStat.className = 'stat err'; vIn.value = ''; return; }
      vStat.textContent = 'Uploading… (videos can take a moment)'; vStat.className = 'stat busy';
      uploadImage(vIn.files[0], p.sku + '/v').then(function (url) {
        var arr = videosOf(p.sku); arr.push(url); m.videos = arr; metaMap[p.sku] = m;
        return saveMeta(p.sku);
      }).then(function () { vStat.textContent = 'Saved ✓'; vStat.className = 'stat ok'; vIn.value = ''; drawVideos(); })
        .catch(function (e) { vStat.textContent = 'Error: ' + (e.message || e); vStat.className = 'stat err'; });
    });
    var vHint = document.createElement('div'); vHint.className = 'hint'; vHint.style.marginTop = '6px';
    vHint.textContent = 'Short, compressed clips work best (keep each video small for fast loading).';
    vidWrap.appendChild(vidRow);
    var vAddRow = document.createElement('div'); vAddRow.className = 'row';
    vAddRow.appendChild(vLbl); vAddRow.appendChild(vIn); vAddRow.appendChild(vStat);
    vidWrap.appendChild(vAddRow); vidWrap.appendChild(vHint);
    body.appendChild(vidWrap);

    // flags
    var flags = document.createElement('div'); flags.className = 'row';
    flags.appendChild(checkbox('Featured', !!m.featured, function (v) { m.featured = v; metaMap[p.sku] = m; saveMeta(p.sku); }));
    flags.appendChild(checkbox('New', !!m.is_new, function (v) {
      m.is_new = v;
      /* A fresh tick starts the count again; the database keeps the date. */
      if (metaHasNewSince) m.new_since = v ? new Date().toISOString() : null;
      metaMap[p.sku] = m; saveMeta(p.sku); newNote.textContent = newSays(m);
    }));
    var newNote = document.createElement('span'); newNote.className = 'hint'; newNote.style.margin = '0 8px 0 -4px';
    newNote.textContent = newSays(m);
    flags.appendChild(newNote);
    /* The POS knows what sells; the feed deliberately does not carry it, so
       Best Seller is a choice made here rather than a number decided there. */
    flags.appendChild(checkbox('Best seller', !!m.best_seller, function (v) { m.best_seller = v; metaMap[p.sku] = m; saveMeta(p.sku); }));
    flags.appendChild(checkbox('Hide from site', !!m.hidden, function (v) { m.hidden = v; metaMap[p.sku] = m; saveMeta(p.sku); }));
    var flagStat = document.createElement('span'); flagStat.className = 'stat';
    flags.appendChild(flagStat);
    body.appendChild(flags);

    // pricing
    body.appendChild(priceBox(p, m));

    // what the platform sent with this piece
    /* The shop types these on Product Setup and could not see, from here,
       whether any of them had arrived. Read-only on purpose: the platform is
       where a piece is described, and two places to edit the same sentence
       is how they come to disagree. */
    if (p.details && p.details.length) {
      var xWrap = document.createElement('div'); xWrap.className = 'field';
      var xLbl = document.createElement('label'); xLbl.textContent = 'Details from the platform';
      var xList = document.createElement('div'); xList.className = 'plat-details';
      p.details.forEach(function (d) {
        var row = document.createElement('div');
        var b = document.createElement('b'); b.textContent = d.label + ': ';
        row.appendChild(b);
        row.appendChild(document.createTextNode(d.value));
        xList.appendChild(row);
      });
      var xHint = document.createElement('div'); xHint.className = 'hint';
      xHint.textContent = 'Typed on Product Setup in the platform, and shown on the product page. To change one, change it there.';
      xWrap.appendChild(xLbl); xWrap.appendChild(xList); xWrap.appendChild(xHint);
      body.appendChild(xWrap);
    }

    // description
    var dWrap = document.createElement('div'); dWrap.className = 'field';
    var dLbl = document.createElement('label'); dLbl.textContent = 'Custom description (optional)';
    var dTa = document.createElement('textarea'); dTa.value = m.description || '';
    /* The platform has a description box of its own and what is typed there
       now reaches the website. Putting it in as the placeholder means the
       shop can read what this piece will say without typing anything, and
       can see that typing here replaces it. */
    if (p.description) {
      dTa.placeholder = p.description;
      var dHint = document.createElement('div'); dHint.className = 'hint';
      dHint.textContent = 'Left empty, the product page uses the description from the platform — the grey text in the box.';
    }
    var dStat = document.createElement('span'); dStat.className = 'stat';
    var dBtn = document.createElement('button'); dBtn.className = 'btn btn-out btn-sm'; dBtn.textContent = 'Save description'; dBtn.style.marginTop = '6px';
    dBtn.addEventListener('click', function () {
      m.description = dTa.value; metaMap[p.sku] = m; dStat.textContent = 'Saving…'; dStat.className = 'stat busy';
      saveMeta(p.sku).then(function () { dStat.textContent = 'Saved ✓'; dStat.className = 'stat ok'; })
        .catch(function (e) { dStat.textContent = 'Error'; dStat.className = 'stat err'; });
    });
    dWrap.appendChild(dLbl); dWrap.appendChild(dTa);
    if (dHint) dWrap.appendChild(dHint);
    dWrap.appendChild(dBtn); dWrap.appendChild(dStat);
    body.appendChild(dWrap);

    wrap.appendChild(body);
    return wrap;
  }
  /* What this piece costs on the website, and the two things the shop can
     say about it that the POS cannot. The price itself is never edited
     here: it belongs to the till. */
  function priceBox(p, m) {
    var box = document.createElement('div'); box.className = 'px-box';
    var stat = document.createElement('span'); stat.className = 'stat';

    var line = document.createElement('div'); line.className = 'px-now';
    var hint = document.createElement('div'); hint.className = 'hint';

    function redraw() {
      var v = priceViewOf(p);
      var html = '<b>' + escapeHtml(v.nowText) + '</b>';
      if (v.wasText) html += '<span class="px-was">' + escapeHtml(v.wasText) + '</span>';
      if (v.offText) html += '<span class="px-off">' + escapeHtml(v.offText) + '</span>';
      line.innerHTML = 'On the website: ' + html;

      var cur = metaMap[p.sku] || {};
      var ref = Number(cur.ref_price);
      var bits = [];
      if (v.onRequest) {
        bits.push('No figure is shown. The POS has it at ' + fmtMoney(p.price) +
                  ', and the WhatsApp button asks rather than buys.');
      } else if (v.overridden) {
        bits.push('Overridden — the POS says ' + fmtMoney(p.price) + '.');
      } else if (v.wasText) {
        bits.push('Reduced in the POS from ' + fmtMoney(ref) +
                  (cur.ref_price_at ? ' on ' + shortDate(cur.ref_price_at) : '') + '.');
      } else if (isFinite(ref) && ref > 0 && ref > Number(p.price)) {
        bits.push('Was ' + fmtMoney(ref) + ', but that is too old or too small a drop to ' +
                  'advertise. Settings > Pricing decides both.');
      } else {
        bits.push('The POS price, shown as it is.');
      }
      hint.textContent = bits.join(' ');
      clearBtn.style.display = (isFinite(ref) && ref > Number(p.price)) ? '' : 'none';
    }

    /* Clearing the memory is how a correction stops looking like a sale. */
    var clearBtn = document.createElement('button');
    clearBtn.className = 'btn btn-out btn-sm'; clearBtn.textContent = 'Not a sale';
    clearBtn.title = 'Forget the older price. Use this when the price was corrected rather than reduced.';
    clearBtn.addEventListener('click', function () {
      var cur = metaMap[p.sku] || { sku: p.sku };
      cur.ref_price = Number(p.price) || 0;
      cur.ref_price_at = new Date().toISOString();
      metaMap[p.sku] = cur;
      stat.textContent = 'Saving…'; stat.className = 'stat busy';
      saveMeta(p.sku).then(function () {
        stat.textContent = 'Saved ✓'; stat.className = 'stat ok'; redraw();
      }).catch(function () { stat.textContent = 'Error'; stat.className = 'stat err'; });
    });

    box.appendChild(line); box.appendChild(hint);

    var row = document.createElement('div'); row.className = 'row';
    row.appendChild(checkbox('Price on request', !!m.on_request, function (v) {
      m.on_request = v; metaMap[p.sku] = m;
      saveMeta(p.sku).then(redraw);
    }));
    row.appendChild(clearBtn);

    /* The override box appears only where overrides are switched on, so a
       shop running straight off the POS never sees a place to diverge. */
    if (pricing.overridesEnabled) {
      var oLbl = document.createElement('label');
      oLbl.textContent = 'Website price'; oLbl.style.cssText = 'margin:0 6px 0 0;text-transform:none;letter-spacing:0';
      var oIn = document.createElement('input');
      oIn.type = 'text'; oIn.className = 'px-in'; oIn.inputMode = 'decimal';
      oIn.placeholder = String(Number(p.price) || 0);
      oIn.value = (m.price_override === null || m.price_override === undefined) ? '' : String(m.price_override);
      oIn.addEventListener('change', function () {
        var raw = String(oIn.value || '').trim().replace(/,/g, '');
        if (raw === '') { m.price_override = null; }
        else {
          var n = Number(raw);
          if (!isFinite(n) || n <= 0) {
            stat.textContent = 'Enter an amount above zero, or leave it empty.';
            stat.className = 'stat err';
            return;
          }
          m.price_override = n;
        }
        metaMap[p.sku] = m;
        stat.textContent = 'Saving…'; stat.className = 'stat busy';
        saveMeta(p.sku).then(function () {
          stat.textContent = 'Saved ✓'; stat.className = 'stat ok'; redraw();
        }).catch(function () { stat.textContent = 'Error'; stat.className = 'stat err'; });
      });
      row.appendChild(oLbl); row.appendChild(oIn);
    }

    row.appendChild(stat);
    box.appendChild(row);
    redraw();
    return box;
  }
  function fmtMoney(n) {
    var F = window.VBP_FORMAT;
    if (!F) return String(n);
    return F.money(n, F.moneyStyle(generalSettings, pricing));
  }
  function shortDate(iso) {
    var F = window.VBP_FORMAT;
    if (F) { var t = F.date(iso, generalSettings.dateFormat); if (t) return t; }
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString();
  }
  /* "New since 4 Oct, until 3 Nov": how long Settings > Homepage keeps it
     under New Arrivals. */
  var homeSettings = {};
  var metaHasNewSince = false;
  function newSays(m) {
    if (!m || !m.is_new) return '';
    if (!m.new_since) return '';
    var v = homeSettings.newArrivalDays;
    var days = (v === undefined || v === null || v === '') ? 30 : Number(v);
    var since = new Date(m.new_since);
    if (isNaN(since.getTime())) return '';
    var d = function (t) { return t.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
    if (!(days > 0)) return '(since ' + d(since) + ')';
    var until = new Date(since.getTime() + days * 86400000);
    return until < new Date() ? '(no longer shown as new: untick and tick to show it again)'
                              : '(until ' + d(until) + ')';
  }
  function checkbox(label, val, on) {
    var l = document.createElement('label'); l.className = 'chk'; l.style.textTransform = 'none'; l.style.letterSpacing = '0'; l.style.margin = '0';
    var c = document.createElement('input'); c.type = 'checkbox'; c.checked = val;
    c.addEventListener('change', function () { on(c.checked); });
    l.appendChild(c); l.appendChild(document.createTextNode(label));
    return l;
  }
  $('prodSearch').addEventListener('input', renderProducts);

  /* Site Content has been retired. Everything it held now lives in
     Settings: the homepage in Settings > Homepage, contact details in
     Contact & Social, payment methods in Payments, the tagline and hours
     in General. The site_content row is left exactly as it is, so the
     storefront keeps reading it as a fallback for a shop that has not
     opened those sections yet. */

  // ---------- orders ----------
  /* What these rows are: a customer pressed Continue and the site wrote
     down what they asked for. Nothing here is an agreement. The shop
     confirms or cancels each one as the WhatsApp conversation settles it,
     and the customer sees that status on their account page — which is
     the only thing that makes the list worth showing them at all. */
  /* Taken from the message engine rather than written out again, so a
     status can never exist here with no message, or the other way
     round. The legacy value is kept on the end: orders marked before
     this list grew still have to read correctly rather than being
     quietly rewritten to something they never were. */
  var NOTIFY = window.VBP_NOTIFY || { FLOW: ['pending', 'confirmed', 'cancelled'], LEGACY: [], CHOICES: {} };
  var STATUSES = NOTIFY.FLOW.concat(NOTIFY.LEGACY);
  var notifySettings = null;

  function loadOrders() {
    var host = $('ordList');
    host.innerHTML = '<p class="count">Loading…</p>';
    /* Totals here are written in the shop's own money. Those settings are
       normally fetched by the Products tab, so Orders fetches them too
       rather than showing kwacha to a shop that trades in dollars. */
    Promise.all([
      window.VBP_ADMIN.store.load('general').catch(function () { return {}; }),
      window.VBP_ADMIN.store.load('pricing').catch(function () { return {}; }),
      window.VBP_ADMIN.store.load('notifications').catch(function () { return {}; })
    ]).then(function (r) {
      generalSettings = r[0] || generalSettings;
      pricing = r[1] || pricing;
      notifySettings = r[2] || {};
      drawOrders();
    });
  }
  /* Orders are read a page at a time, newest first, with a button for the
     rest. It used to be one read of 200 with nothing after it: a shop
     that took its two hundred and first order could not open it, could
     not confirm it, and was given no sign that it existed. Which is worse
     than it sounds, because the count underneath said "200 orders" as
     though that were all of them. */
  var ORD_PAGE = 50;
  var ordRows = [];         // everything fetched so far, for the filter in force
  var ordEnd = false;
  var ordBusy = false;

  function ordCountText(want) {
    var n = ordRows.length;
    if (!n) return '';
    return n + (want ? ' ' + want : '') + ' order' + (n === 1 ? '' : 's') +
           (ordEnd ? '' : ' so far');
  }

  /* BUILD 103 · the filter changed while a read was still on its way: that
     read's answer is put aside and the list read again for the new choice
     (until now the change was lost, and the list kept the old filter's). */
  var ordAgain = false;
  function drawOrders(more) {
    var host = $('ordList');
    var want = $('ordFilter').value;
    if (ordBusy) { if (!more) ordAgain = true; return; }
    if (more && ordEnd) return;
    if (!more) { ordRows = []; ordEnd = false; host.innerHTML = '<p class="count">Loading…</p>'; }
    ordBusy = true;
    $('ordMore').disabled = true;

    var from = ordRows.length;
    var q = sb.from('orders')
      .select('*, order_items(sku, name, price, qty)')
      .order('created_at', { ascending: false })
      .range(from, from + ORD_PAGE - 1);
    if (want) q = q.eq('status', want);

    q.then(function (r) {
      ordBusy = false;
      $('ordMore').disabled = false;
      if (ordAgain) { ordAgain = false; drawOrders(false); return; }
      if (r.error) { host.innerHTML = '<p class="count">Error: ' + escapeHtml(r.error.message) + '</p>'; return; }
      var batch = r.data || [];
      if (batch.length < ORD_PAGE) ordEnd = true;
      ordRows = ordRows.concat(batch);
      $('ordCount').textContent = ordCountText(want);
      if (!ordRows.length) {
        host.innerHTML = '<p class="count">Nothing here. Orders appear once customers ' +
          'start checking out, and only while Order history is on in Settings &gt; Customer Accounts.</p>';
        $('ordMoreRow').classList.add('hide');
        return;
      }
      if (!more) host.innerHTML = '';
      var cards = {};
      batch.forEach(function (o) { var c = orderRow(o); cards[o.id] = c; host.appendChild(c); });
      requestsFor(batch, cards);     // build 87
      trackingFor(batch, cards);     // build 103
      $('ordMoreRow').classList[ordEnd ? 'add' : 'remove']('hide');
    }, function (e) {
      ordBusy = false;
      $('ordMore').disabled = false;
      if (ordAgain) { ordAgain = false; drawOrders(false); return; }
      host.innerHTML = '<p class="count">Error: ' + escapeHtml((e && e.message) || String(e)) + '</p>';
    });
  }
  $('ordFilter').addEventListener('change', function () { drawOrders(false); });
  $('ordMore').addEventListener('click', function () { drawOrders(true); });

  /* Online payment, set only by the payment service (supabase-payments.sql
     stops anybody else writing it). WhatsApp orders carry none and show none. */
  function payBadge(o) {
    if (o.payment_method !== 'online') return '';
    var how = o.pay_channel === 'card' ? 'card' : (o.pay_channel ? 'mobile money' : '');
    var map = {
      paid:     ['pay-paid', 'Paid \u2713' + (how ? ' \u00b7 ' + how : '')],
      awaiting: ['pay-wait', 'Awaiting payment'],
      failed:   ['pay-fail', 'Payment failed'],
      expired:  ['pay-fail', 'Payment not completed'],
      review:   ['pay-fail', 'Payment needs attention']      // build 77
    };
    var b = map[o.payment_status] || ['pay-wait', 'Online payment'];
    /* Build 76: an order sent to pay while Settings > Payments was in Test
       mode says so, so a test card's "payment" is never taken for money. */
    var test = o.pay_mode === 'test' ? '<div class="pay-badge pay-test">TEST \u00b7 no money moved</div>' : '';
    return '<div class="pay-badge ' + b[0] + '">' + escapeHtml(b[1]) + '</div>' + test;
  }
  /* BUILD 91 · The fraud check's level for the order (supabase-risk.sql),
     when it is above Low: the word, never the colour alone. The cases and
     their reasons are in Fraud & Risk. */
  function riskBadge(o) {
    var w = { medium: 'Medium', high: 'High', critical: 'Critical' }[o.risk_level];
    if (!w) return '';
    return '<div class="pay-badge rk-badge rk-badge-' + o.risk_level + '">Fraud check: ' + w + '</div>';
  }
  /* BUILD 77 · Under an order paid online: what needs attention, and the
     payment's history (supabase-payment-history.sql: written by the
     database as things happen, read by administrators only). */
  function payAt(iso) {
    var t = new Date(iso);
    if (isNaN(t.getTime())) return '';
    return shortDate(iso) + ' ' + ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
  }
  function payGot(n) {
    /* What came in, in the order's currency when it is the same one. */
    if (!n) return '';
    var cur = String(n.currency || '').toUpperCase();
    var want = String(n.expectedCurrency || '').toUpperCase();
    return (!cur || cur === want) ? fmtMoney(Number(n.amount)) : cur + ' ' + n.amount;
  }
  function payEventWords(e) {
    var n = e.note || {};
    var to = e.to_state || '', from = e.from_state || '';
    if (e.what === 'payment') {
      if (!from && to === 'started') {
        return 'Payment started' + (n.amount != null ? ' · ' + fmtMoney(Number(n.amount)) : '') +
               (n.mode === 'test' ? ' (test mode)' : '');
      }
      if (to === 'paid') {
        return 'Paid' + (n.amount != null ? ' · ' + fmtMoney(Number(n.amount)) : '') +
               (n.flw_ref ? ' · Flutterwave ' + n.flw_ref : '') +
               (n.lenco_ref ? ' · Lenco ' + n.lenco_ref : '');           // build 88
      }
      if (to === 'failed') {
        /* Build 88: Lenco's own reason, word for word, for the shop. */
        if (n.provider === 'lenco') {
          var why = n.why ? ' · ' + n.why : '';
          if (n.reason === 'failed') return 'Lenco: the payment failed' + why;
          if (n.reason === 'refused') return 'Lenco refused the request' + why;
          if (n.reason === 'unsupported') return 'Lenco asked for a step this checkout does not take' + why;
          if (n.reason === 'order moved on') return 'Not started: the order had moved on';
          return 'Lenco: not completed' + why;
        }
        if (n.reason === 'failed') return 'Flutterwave: the payment failed';
        if (n.reason === 'cancelled') return 'Flutterwave: the payment was cancelled';
        return 'Stopped before the payment page';
      }
      if (to === 'expired') return 'Not completed within three hours';
      if (to === 'review') {
        if (n.duplicate) return 'Paid twice: this second payment is not counted, refund it' +
                                (n.lenco_ref ? ' · Lenco ' + n.lenco_ref : '');   // build 88
        if (n.risk_hold) {                                                        // build 91
          var lv = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }[n.risk_hold.level] || '';
          return 'Paid, and held by the fraud check' + (lv ? ' (' + lv + (n.risk_hold.score != null ? ', ' + n.risk_hold.score + ' points)' : ')') : '') +
                 ': approve or reject it in Fraud & Risk';
        }
        return 'Needs attention: received ' + payGot(n) +
               (n.expected != null ? ', the order is ' + fmtMoney(Number(n.expected)) : '');
      }
      return 'Payment: ' + (from || '—') + ' → ' + to;
    }
    if (e.what === 'refund') {
      /* BUILD 81 · an online refund the platform sent through the website
         (supabase-online-refund.sql), each step as Flutterwave answered. */
      var amt = n.amount != null ? ' \u00b7 ' + fmtMoney(Number(n.amount)) : '';
      var fref = n.flwRef || n.flwRefundId;
      var said = n.message ? ' \u00b7 ' + n.message : '';
      var rw = {
        'new': 'Refund asked for' + amt + (n.test ? ' (test mode)' : '') +
               (n.by ? ' \u00b7 by ' + n.by + (n.role ? ' (' + n.role + ')' : '') : '') +
               (n.reason ? ' \u00b7 ' + n.reason : '') + (n.platformRef ? ' \u00b7 ' + n.platformRef : ''),
        sending: 'Refund sent to Flutterwave' + amt,
        pending: 'Refund accepted by Flutterwave' + amt + (fref ? ' \u00b7 ' + fref : '') + ' \u00b7 on its way to the customer',
        completed: 'Refund completed' + amt + (fref ? ' \u00b7 ' + fref : ''),
        failed: 'Refund failed at Flutterwave' + amt + said,
        refused: 'Refund refused by Flutterwave' + amt + said + ' \u00b7 nothing was refunded',
        unknown: 'Refund: no answer from Flutterwave yet' + amt + ' \u00b7 asking it what happened'
      };
      return rw[to] || ('Refund: ' + (from || '\u2014') + ' \u2192 ' + (to || '\u2014'));
    }
    if (e.what === 'order-payment') {
      var pw = { awaiting: 'Order sent to pay online', paid: 'Order marked paid',
                 failed: 'Order: payment failed', expired: 'Order: payment not completed',
                 review: 'Order: payment needs attention' };
      return pw[to] || ('Order payment: ' + (from || '—') + ' → ' + (to || '—'));
    }
    if (to === 'cancelled') return 'Order cancelled';
    if (from === 'cancelled' && to === 'pending') return 'Order brought back';
    var name = function (v) { return (NOTIFY.CHOICES && NOTIFY.CHOICES[v]) || v || '—'; };
    return 'Order: ' + name(from) + ' → ' + name(to);
  }
  function payParts(o, d) {
    if (o.payment_status === 'review') {
      var attn = document.createElement('div');
      attn.className = 'hint pay-attn';
      /* Build 91: an order the fraud check marked High or Critical may be
         held rather than mismatched, so it waits for the payment's row. */
      attn.textContent = (o.risk_level === 'high' || o.risk_level === 'critical')
        ? 'A payment for this order needs attention. Nothing has been marked paid.'
        : 'A payment came in that does not match this order. Nothing has been ' +
          'marked paid. Check it in your payment gateway\u2019s dashboard, then contact the customer.';
      d.appendChild(attn);
      Promise.resolve(sb.from('payments').select('amount,currency,channel,detail,provider')
        .eq('order_id', o.id).eq('status', 'review').limit(1)).then(function (r) {
        var p = r && !r.error && r.data && r.data[0];
        if (!p || !p.detail) return;
        var how = p.channel === 'card' ? ' by card' : (p.channel ? ' by mobile money' : '');
        var where = p.provider === 'lenco' ? 'Lenco account' : 'Flutterwave dashboard';    // build 88
        /* BUILD 91 · paid exactly as asked, and held by the fraud check. */
        if (p.detail.risk_hold) {
          attn.textContent = 'Paid ' + fmtMoney(Number(p.amount)) + how + ', and held by the fraud check. It is not marked ' +
            'paid, so the till leaves it alone. Approve it in Fraud & Risk and it is marked paid once ' +
            (p.provider === 'lenco' ? 'Lenco' : 'Flutterwave') + ' confirms it again; reject it and refund the customer from your ' + where + '.';
          return;
        }
        attn.textContent = 'A payment came in that does not match this order: received ' +
          payGot(p.detail) + how + ', the order is ' + fmtMoney(Number(p.amount)) +
          '. Nothing has been marked paid. Check it in your ' + where + ', then contact the customer.';
      }, function () {});
    }

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pay-hist-btn';
    btn.textContent = 'Payment history';
    var box = document.createElement('div');
    box.className = 'pay-hist hide';
    var loaded = false;
    btn.addEventListener('click', function () {
      var open = box.classList.contains('hide');
      box.classList[open ? 'remove' : 'add']('hide');
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (!open || loaded) return;
      loaded = true;
      box.textContent = 'Loading…';
      Promise.resolve(sb.from('payment_events').select('at,what,from_state,to_state,note')
        .eq('order_id', o.id).order('at', { ascending: true }).limit(100)).then(function (r) {
        if (r && r.error) {
          box.textContent = 'No payment history yet. It starts once supabase-payment-history.sql has been run.';
          return;
        }
        var rows = (r && r.data) || [];
        if (!rows.length) { box.textContent = 'No payment history recorded for this order.'; return; }
        box.innerHTML = '';
        rows.forEach(function (e) {
          var line = document.createElement('div');
          line.className = 'pay-hist-line';
          var when = document.createElement('span');
          when.className = 'pay-hist-at';
          when.textContent = payAt(e.at);
          var what = document.createElement('span');
          what.textContent = payEventWords(e);
          line.appendChild(when);
          line.appendChild(what);
          box.appendChild(line);
        });
      }, function () {
        box.textContent = 'The payment history could not be read just now.';
        loaded = false;
      });
    });
    d.appendChild(btn);
    d.appendChild(box);
  }

  /* BUILD 78 · where an order rung up at the shop is now, in a sentence
     (supabase-order-progress.sql; the platform moves it on). */
  function shortAt(iso) {
    var t = new Date(iso);
    if (isNaN(t.getTime())) return '';
    return shortDate(iso) + ' ' + ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
  }
  function progressSays(o) {
    var collect = o.fulfilment === 'collection';
    if (o.status === 'delivered' && o.delivered_at) {
      var by = { customer: 'confirmed by the customer', shop: 'marked by the shop',
                 auto: 'marked automatically, the days having run out' }[o.delivered_by] || '';
      return (collect ? 'Collected' : 'Delivered') + ' on ' + shortAt(o.delivered_at) + (by ? ', ' + by : '');
    }
    if (o.status === 'dispatched' && o.dispatched_at) {
      return 'On its way since ' + shortAt(o.dispatched_at) + (o.ship_note ? ' (' + o.ship_note + ')' : '') +
        (o.ship_courier || o.ship_tracking ? ' \u00b7 ' + [o.ship_courier, o.ship_tracking].filter(Boolean).join(', tracking ') : '') +
        (o.tracking_hold_at ? ' \u00b7 held since ' + shortAt(o.tracking_hold_at) +       // build 103
                              ': not marked delivered automatically until a later tracking step'
          : o.auto_deliver_at ? ' \u00b7 marked delivered automatically on ' + shortAt(o.auto_deliver_at) +
                                ' unless the customer confirms first' : '') +
        (Number(o.extend_used) ? ' \u00b7 more time asked ' + o.extend_used + ' of ' +
                                 (o.extend_max == null ? 2 : o.extend_max) : '');
    }
    if (o.status === 'ready' && o.ready_at) {
      return 'Ready for collection since ' + shortAt(o.ready_at) + (o.ship_note ? ' (' + o.ship_note + ')' : '');
    }
    if (o.pos_sale_id && o.status === 'confirmed') return 'Preparing: rung up at the shop, the goods still to go';
    return '';
  }
  function refundSays(o) {
    if (!o.refund_state) return '';
    return (o.refund_state === 'part' ? 'Part refunded ' : 'Refunded ') + fmtMoney(o.refund_amount) +
      (o.refund_at ? ' on ' + shortAt(o.refund_at) : '') + (o.refund_ref ? ' \u00b7 ' + o.refund_ref : '') +
      (o.refund_note ? ' \u00b7 ' + o.refund_note : '');
  }

  /* BUILD 89 · THE COURIER AND THE TRACKING NUMBER (supabase-delivery.sql).
     The business platform records them when it sends an order (platform
     512, through its door); until then, and whenever it suits, an
     administrator with the orders permission records them here, with the
     courier's own tracking page and short updates for the customer. The
     customer sees them on their order and the private link, and is emailed
     them once the order is on its way. Only on an order for delivery the
     shop has confirmed, is sending or has delivered. Before the SQL nothing
     shows. */
  function shipFor(o) {
    if (!('ship_courier' in o) || o.fulfilment === 'collection' ||
        ['confirmed', 'dispatched', 'delivered'].indexOf(o.status || '') < 0) return null;
    var box = document.createElement('div');
    box.className = 'ord-ship';
    box.style.marginTop = '8px';
    function paint() {
      box.innerHTML = '';
      var line = document.createElement('div');
      line.className = 'hint ord-ship-line';
      var bits = [o.ship_courier, o.ship_tracking ? 'tracking ' + o.ship_tracking : ''].filter(Boolean);
      /* Build 103: a link only to a plain https page, as the customer's
         pages and the database allow (until now any address was linked). */
      line.innerHTML = '<b>Courier and tracking:</b> ' + escapeHtml(bits.join(', ') || 'not recorded yet') +
        (/^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?(\/[^\s<>"'`\\]*)?$/.test(String(o.ship_tracking_url || ''))
          ? ' \u00b7 <a href="' + escapeHtml(o.ship_tracking_url) + '" target="_blank" rel="noopener noreferrer">tracking page</a>' : '');
      box.appendChild(line);
      var ups = Array.isArray(o.ship_updates) ? o.ship_updates.slice(-3).reverse() : [];
      ups.forEach(function (u) {
        var e = document.createElement('div');
        e.className = 'hint ord-ship-up';
        e.textContent = (u && u.at ? shortAt(u.at) + ' \u00b7 ' : '') + (u && u.text ? u.text : '');
        box.appendChild(e);
      });
      var row = document.createElement('div');
      row.className = 'row';
      row.style.marginTop = '6px';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-out btn-sm ord-ship-edit';
      btn.textContent = bits.length ? 'Change courier and tracking' : 'Add courier and tracking';
      var stat = document.createElement('span');
      stat.className = 'stat';
      btn.addEventListener('click', function () { form(stat); });
      row.appendChild(btn);
      row.appendChild(stat);
      box.appendChild(row);
    }
    function form(stat) {
      var f = document.createElement('div');
      f.className = 'ord-ship-form';
      var fields = [['courier', 'Courier', o.ship_courier, 60, 'Yango, Zampost, the shop\'s own driver'],
                    ['tracking', 'Tracking number', o.ship_tracking, 60, 'As the courier gives it'],
                    ['url', 'Tracking page (optional)', o.ship_tracking_url, 300, 'https://…'],
                    ['update', 'Add an update for the customer (optional)', '', 200, 'Left Lusaka this morning']];
      var inputs = {};
      fields.forEach(function (x) {
        var l = document.createElement('label');
        l.className = 'hint';
        l.style.display = 'block';
        l.style.marginTop = '6px';
        l.textContent = x[1];
        var i = document.createElement('input');
        i.type = 'text';
        if (x[0] === 'url') { i.inputMode = 'url'; i.autocapitalize = 'off'; i.spellcheck = false; }
        i.maxLength = x[3];
        i.value = x[2] || '';
        i.placeholder = x[4];
        i.className = 'ord-ship-' + x[0];
        i.style.width = '100%';
        l.appendChild(i);
        f.appendChild(l);
        inputs[x[0]] = i;
      });
      var row = document.createElement('div');
      row.className = 'row';
      row.style.marginTop = '8px';
      var save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn btn-gold btn-sm ord-ship-save';
      save.textContent = 'Save';
      var cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn btn-out btn-sm';
      cancel.textContent = 'Cancel';
      row.appendChild(save); row.appendChild(cancel);
      f.appendChild(row);
      box.appendChild(f);
      inputs.courier.focus();
      cancel.addEventListener('click', function () { paint(); });
      save.addEventListener('click', function () {
        var url = inputs.url.value.trim();
        if (url && !/^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?(\/[^\s<>"'`\\]*)?$/.test(url)) {
          tell('The tracking page must be the courier\'s own web address, starting https://', { title: 'Not saved' });
          return;
        }
        save.disabled = true;
        stat.textContent = 'Saving…'; stat.className = 'stat busy';
        Promise.resolve(sb.rpc('order_shipping_admin', {
          p_id: o.id, p_courier: inputs.courier.value, p_tracking: inputs.tracking.value,
          p_url: url, p_update: inputs.update.value.trim() || null
        })).then(function (r) {
          var dd = r && !r.error ? r.data : null;
          if (!dd || !dd.ok) {
            save.disabled = false;
            stat.textContent = 'Not saved'; stat.className = 'stat err';
            var why = dd && dd.why;
            tell(why === 'not_allowed' ? 'Your role may not record deliveries: it needs the Orders permission.'
               : why === 'bad_link' ? 'The tracking page must be the courier\'s own web address, starting https://'
               : why === 'bad_tracking' ? 'The tracking number can have letters, numbers, spaces and - / . # only.'
               : why === 'too_long' ? 'One of the boxes is too long.'
               : why === 'not_confirmed' ? 'Confirm the order first.'
               : why === 'cancelled' ? 'This order has been cancelled.'
               : (r && r.error && r.error.message) || 'That could not be saved just now.', { title: 'Not saved' });
            return;
          }
          var was = [o.ship_courier, o.ship_tracking].filter(Boolean).join(' ') || 'none';
          var dv = dd.delivery || {};
          o.ship_courier = dv.courier || null;
          o.ship_tracking = dv.tracking || null;
          o.ship_tracking_url = dv.trackingUrl || null;
          o.ship_updates = Array.isArray(dv.updates) ? dv.updates : o.ship_updates;
          var a = AUDIT();
          if (a) a.record({ action: 'changed', module: 'Orders', record: o.ref || 'an order',
                            changes: [{ field: 'courier and tracking', from: was,
                                        to: [o.ship_courier, o.ship_tracking].filter(Boolean).join(' ') || 'none' }] });
          paint();
          var st = box.querySelector('.stat');
          if (st) { st.textContent = 'Saved ✓'; st.className = 'stat ok'; }
        }, function (e) {
          save.disabled = false;
          stat.textContent = 'Not saved'; stat.className = 'stat err';
          tell((e && e.message) || 'That could not be saved just now.', { title: 'Not saved' });
        });
      });
    }
    paint();
    return box;
  }

  /* ---------------------------------------------------------------------
     BUILD 103 · AN ORDER'S TRACKING HISTORY (supabase-tracking.sql).
     Once that file has been run (each order then has tracking_hold_at),
     the courier box above becomes the order's tracking: every step the
     till, the shop's staff and, later, a courier recorded, newest first,
     each with who recorded it; a step added here (the courier and the
     tracking number; handed to the courier, at the courier's hub, out for
     delivery; could not deliver, a problem, delivered; an update for the
     customer), for the order's parcel or another; and a correction to any
     step, which is a step of its own: nothing written is ever changed.
     The database decides (order_tracking_admin): who may, which step fits
     the order as it is, and what it does to the order. Handed to the
     courier, on an order the till has rung up, sends it On its way as the
     till's Dispatched does; Delivered, once every parcel's newest step is
     Delivered, marks it delivered by the shop; could not deliver, or a
     problem, holds it (no reminder, and not marked delivered by itself)
     until a later step moves that parcel on. Before the file, the courier
     box is exactly as it was (shipFor, above). */
  var TRACK_KINDS = [
    ['courier', 'Courier and tracking number'],
    ['dispatched', 'Handed to the courier'],
    ['at_hub', 'At the courier\'s hub'],
    ['out_for_delivery', 'Out for delivery'],
    ['attempt_failed', 'The courier could not deliver it this time'],
    ['problem', 'A problem with the delivery'],
    ['delivered', 'Delivered'],
    ['update', 'An update for the customer']
  ];
  /* The words of a step as the customer reads them: the same as the
     database writes on the order (tracking_line) and the customer's pages
     show (assets/progress.js, stepText). tests/tracking.test.cjs keeps the
     three the same. */
  var TRACK_WORDS = {
    dispatched: 'Handed to the courier',
    at_hub: 'At the courier\'s hub',
    out_for_delivery: 'Out for delivery',
    attempt_failed: 'The courier could not deliver it this time',
    problem: 'A problem with the delivery',
    delivered: 'Delivered by the courier'
  };
  function trackText(e) {
    e = e || {};
    var n = Math.floor(Number(e.shipment)) || 1, note = e.note ? String(e.note) : '';
    var pre = n > 1 ? 'Parcel ' + n + ': ' : '';
    if (e.kind === 'correction') return pre + 'Correction: ' + note;
    if (e.kind === 'update') return pre + note;
    var base = e.kind === 'courier'
      ? ([e.courier, e.tracking].filter(Boolean).join(' \u00b7 ') || 'Tracking details')
      : (TRACK_WORDS[e.kind] || '');
    return pre + base + (note ? ': ' + note : '');
  }
  var TRACK_FROM = { platform: 'from the till', courier: 'from the courier', website: 'by the website',
                     earlier: 'kept from before the history began' };
  /* BUILD 104 · WHAT THE CUSTOMER WAS TOLD (supabase-tracking-messages.sql,
     order_messages): each message about the order, by email and on the
     customer's phones, and how it went, as the 15-minute check wrote it
     down (netlify/functions/_order-messages.js). Read with the history;
     before that file there is nothing, and nothing shows. */
  var MSG_KIND = { onway: 'On its way', details: 'Delivery details', reminder: 'Has it arrived? (the reminder)',
                   delivered: 'Delivered', collected: 'Collected' };
  var MSG_WHY = {
    email_not_set_up: 'email is not set up (Settings \u203a Notifications)',
    not_sent: 'the mail server did not take it',
    not_taken: 'no phone\u2019s notification service took it',
    phones_gone: 'the customer\u2019s phone can no longer be reached',
    phones_unread: 'the customer\u2019s phones could not be read just then',
    shop_off: 'switched off in Settings \u203a Emails',
    customer_main: 'the customer chose only the main steps by email',
    corrected_first: 'it was corrected before it could be told',
    not_told: 'the step it corrects was not told this way',
    moved_on: 'the order had moved on before it could be told',
    no_phones: 'the customer has no phone turned on any more',
    not_set_up: 'phone messages are not set up (Live Chats \u203a Notify me here, once)'
  };
  function msgSays(m) {
    var why = MSG_WHY[m.why] || '';
    var n = Number(m.tries) || 1;
    if (m.state === 'sent') {
      return m.channel === 'push' && Number(m.devices_of) > 1 ? 'sent to ' + m.devices + ' of ' + m.devices_of + ' phones' : 'sent';
    }
    if (m.state === 'sending') {
      return Date.now() - Date.parse(m.updated_at || m.created_at || '') < 5 * 60000 ? 'being sent'
        : 'stopped while it was being sent; not sent again, as it may have gone';
    }
    if (m.state === 'failed') {
      if (m.channel === 'email') {
        return 'not sent yet' + (why ? ': ' + why : '') + ' (tried ' + n + (n === 1 ? ' time' : ' times') +
          '; tried again every 15 minutes, for two days)';
      }
      var again = n < 3 && (m.why === 'not_taken' || m.why === 'phones_unread');
      return (again ? 'not sent yet' : 'not sent') + (why ? ': ' + why : '') + (again ? ' (tried ' + n + ' of 3 times)' : '');
    }
    return 'not sent' + (why ? ': ' + why : '');
  }
  function msgLabel(key, events) {
    var kind = String(key).split(':')[0];
    if (kind === 'ev') {
      var e = (events || []).filter(function (x) { return 'ev:' + x.id === key; })[0];
      return e ? trackText(e) : 'A step of the history';
    }
    return MSG_KIND[kind] || key;
  }
  /* The list, newest first, one line for each step told: its email and
     its phone message. */
  function msgList(msgs, events) {
    if (!Array.isArray(msgs) || !msgs.length) return null;
    var by = {}, keys = [];
    msgs.forEach(function (m) {
      if (!m || !m.step) return;
      if (!by[m.step]) { by[m.step] = {}; keys.push(m.step); }
      by[m.step][m.channel] = m;
    });
    var wrap = document.createElement('div');
    wrap.className = 'ord-msgs';
    var h = document.createElement('div');
    h.className = 'hint ord-msgs-h';
    h.innerHTML = '<b>Told to the customer</b>';
    wrap.appendChild(h);
    var ul = document.createElement('ul');
    ul.className = 'ord-trk-list ord-msgs-list';
    ul.setAttribute('aria-label', 'Messages to the customer, newest first');
    keys.slice().reverse().forEach(function (k) {
      var em = by[k].email, ph = by[k].push, first = em || ph;
      var li = document.createElement('li');
      if ((em && em.state !== 'sent') || (ph && ph.state !== 'sent')) li.className = 'is-not';
      var at = document.createElement('span');
      at.className = 'ord-trk-at';
      at.textContent = shortAt((em && em.state === 'sent' ? em.updated_at : '') || first.created_at);
      var what = document.createElement('span');
      what.className = 'ord-trk-txt';
      what.textContent = msgLabel(k, events);
      var how = document.createElement('span');
      how.className = 'ord-msgs-how';
      how.textContent = [em ? 'Email: ' + msgSays(em) : '', ph ? 'Phone: ' + msgSays(ph) : ''].filter(Boolean).join(' \u00b7 ');
      li.appendChild(at); li.appendChild(what); li.appendChild(how);
      ul.appendChild(li);
    });
    wrap.appendChild(ul);
    return wrap;
  }
  var TRACK_WHY = {
    not_allowed: 'Your role may not record deliveries: it needs the Orders permission.',
    unreadable: 'That could not be read. Reload the page and try again.',
    not_found: 'This order could not be found. Reload the page.',
    not_delivery: 'This order is collected at the shop, so it has no courier steps.',
    cancelled: 'This order has been cancelled.',
    handed_over: 'This order was handed over at the shop, so it has no courier steps.',
    not_confirmed: 'Confirm the order first.',
    no_entry: 'The step to correct could not be found. Reload the page.',
    not_correctable: 'A correction cannot itself be corrected: correct the step it was about once more.',
    bad_shipment: 'Parcels are numbered in turn: choose one of the parcels offered.',
    not_on_its_way: 'The order is not On its way yet: record Handed to the courier for parcel 1 first.',
    too_long: 'One of the boxes is too long.',
    note_needed: 'This step needs a few words: say what happened.',
    later_than_now: 'The time cannot be later than now.',
    before_the_order: 'That time is before the order was placed.',
    not_rung_up: 'Ring the order up at the till first: an order goes On its way once it has been rung up.',
    bad_tracking: 'The tracking number can have letters, numbers, spaces and - / . # only.',
    bad_link: 'The tracking page must be the courier\'s own web address, starting https://',
    nothing: 'Give the courier, the tracking number or the tracking page.'
  };
  var TRACK_LINK = /^https:\/\/[A-Za-z0-9.-]+(:[0-9]{1,5})?(\/[^\s<>"'`\\]*)?$/;
  /* A key of the page's own for each step it sends: pressed twice, or sent
     again after a lost answer, the database keeps it once. */
  function trackKey() {
    var a = new Uint8Array(12), c = window.crypto || window.msCrypto;
    if (c && c.getRandomValues) c.getRandomValues(a);
    else for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    return 'adm-' + Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('') +
      '-' + Date.now().toString(36);
  }
  /* What a step will do to the order, said before it is saved. */
  function trackHint(o, kind, parcel) {
    var s = o.status || 'pending', moving = ['dispatched', 'at_hub', 'out_for_delivery', 'attempt_failed', 'problem', 'delivered'];
    var notYet = 'The order is not On its way yet: record Handed to the courier for parcel 1 first.';
    if (parcel > 1 && s === 'confirmed') return 'A second parcel can be recorded once the order is On its way.';
    if (kind === 'courier') {
      return parcel > 1 ? 'Shown to the customer with parcel ' + parcel + '\'s other steps.'
        : 'Kept on the order as its courier and tracking number. The customer sees them on their order and, once it is on its way, is emailed them.';
    }
    if (kind === 'update') return 'Shown to the customer on their order, as written.';
    if (kind === 'dispatched' && parcel === 1 && s === 'confirmed') {
      return o.pos_sale_id
        ? 'This also sends the order On its way, as the till\'s Dispatched does: the customer is emailed, and it is marked delivered automatically 7 days from now unless they confirm first (they may ask for 3 more days, twice).'
        : 'The till has not rung this order up yet. Ring it up first, then record this.';
    }
    if (moving.indexOf(kind) > -1 && s === 'confirmed') return notYet;
    if (kind === 'attempt_failed' || kind === 'problem') {
      return 'This holds the order: no reminder goes, and it is not marked delivered automatically, until a later step for this parcel (at the hub, out for delivery, delivered) or a correction of this one. When the hold lifts, the customer has at least 3 more days.';
    }
    if (kind === 'delivered') {
      if (s === 'delivered') return 'The order is already marked delivered: this is kept as a step of its history.';
      return o.pos_sale_id
        ? 'Once every parcel\'s newest step is Delivered, the order is marked delivered by the shop, and the customer is emailed.'
        : 'This order was never rung up at the till, so its status stays as it is: change it below once it has been delivered.';
    }
    return s === 'confirmed' ? notYet : 'Shown to the customer on their order. If the order is held for this parcel, this lifts the hold.';
  }
  /* The order read again after a step, and its card drawn afresh in place,
     with the words of what happened. */
  var TRACK_SAID = {};
  function refreshOrder(o, card, said) {
    TRACK_SAID[o.id] = said || '';
    Promise.resolve(sb.from('orders').select('*, order_items(sku, name, price, qty)').eq('id', o.id))
      .then(function (r) {
        var row = r && !r.error ? (r.data || []).filter(function (x) { return x && x.id === o.id; })[0] : null;
        if (!row || !card || !card.parentNode) return;
        for (var i = 0; i < ordRows.length; i++) if (ordRows[i] && ordRows[i].id === row.id) ordRows[i] = row;
        var fresh = orderRow(row), cards = {};
        cards[row.id] = fresh;
        card.parentNode.replaceChild(fresh, card);
        requestsFor([row], cards);
        trackingFor([row], cards);
      }, function () {});
  }
  function trackFor(o) {
    if (o.fulfilment === 'collection' || ['confirmed', 'dispatched', 'delivered'].indexOf(o.status || '') < 0) return null;
    var box = document.createElement('div');
    box.className = 'ord-ship ord-track';
    box.style.marginTop = '8px';
    var events = null, failed = false, showAll = false, said = '';
    var msgs = null;          // build 104: what the customer was told (null: not known)
    function parcels() {
      var m = 1;
      (events || []).forEach(function (e) { var n = Number(e.shipment) || 1; if (n > m) m = n; });
      return m;
    }
    function paint() {
      box.innerHTML = '';
      var line = document.createElement('div');
      line.className = 'hint ord-ship-line';
      var bits = [o.ship_courier, o.ship_tracking ? 'tracking ' + o.ship_tracking : ''].filter(Boolean);
      line.innerHTML = '<b>Courier and tracking:</b> ' + escapeHtml(bits.join(', ') || 'not recorded yet') +
        (TRACK_LINK.test(String(o.ship_tracking_url || ''))
          ? ' \u00b7 <a href="' + escapeHtml(o.ship_tracking_url) + '" target="_blank" rel="noopener noreferrer">tracking page</a>' : '');
      box.appendChild(line);
      if (o.tracking_hold_at) {
        var hold = document.createElement('div');
        hold.className = 'ord-trk-hold';
        hold.textContent = 'Held since ' + shortAt(o.tracking_hold_at) + ': the newest step says the courier could not deliver it, ' +
          'or there is a problem. No reminder goes, and it is not marked delivered automatically, until a later step.';
        box.appendChild(hold);
      }
      var stat = document.createElement('span');
      stat.className = 'stat';
      var hist = document.createElement('div');
      hist.className = 'ord-trk-hist';
      var quiet = document.createElement('div');
      quiet.className = 'hint';
      if (failed) quiet.textContent = 'The tracking history could not be read just now.';
      else if (!events) quiet.textContent = 'Reading the tracking history\u2026';
      else if (!events.length) quiet.textContent = 'No tracking steps recorded yet.';
      if (quiet.textContent) hist.appendChild(quiet);
      else {
        var fixed = {};
        events.forEach(function (e) { if (e.kind === 'correction' && e.corrects) fixed[e.corrects] = true; });
        var newest = events.slice().reverse();
        var shown = showAll ? newest : newest.slice(0, 6);
        var ul = document.createElement('ul');
        ul.className = 'ord-trk-list';
        ul.setAttribute('aria-label', 'Tracking steps, newest first');
        shown.forEach(function (e) {
          var li = document.createElement('li');
          if (fixed[e.id]) li.className = 'is-corrected';
          else if (e.kind === 'correction') li.className = 'is-correction';
          var at = document.createElement('span');
          at.className = 'ord-trk-at';
          at.textContent = shortAt(e.happened_at);
          var tx = document.createElement('span');
          tx.className = 'ord-trk-txt';
          tx.textContent = trackText(e) + (fixed[e.id] ? ' (corrected)' : '');
          var by = document.createElement('span');
          by.className = 'ord-trk-by';
          by.textContent = e.source === 'staff' ? 'by ' + (e.staff_name || 'a member of staff') : (TRACK_FROM[e.source] || '');
          li.appendChild(at); li.appendChild(tx); li.appendChild(by);
          if (e.kind === 'courier' && TRACK_LINK.test(String(e.tracking_url || ''))) {
            var a = document.createElement('a');
            a.className = 'ord-trk-link';
            a.href = e.tracking_url; a.target = '_blank'; a.rel = 'noopener noreferrer';
            a.textContent = 'tracking page';
            li.appendChild(a);
          }
          if (e.kind !== 'correction') {
            var fx = document.createElement('button');
            fx.type = 'button';
            fx.className = 'btn btn-out btn-sm ord-trk-fix';
            fx.textContent = 'Correct';
            fx.setAttribute('aria-label', 'Correct the step: ' + trackText(e));
            fx.addEventListener('click', function () { correctForm(e, stat); });
            li.appendChild(fx);
          }
          ul.appendChild(li);
        });
        hist.appendChild(ul);
        if (newest.length > shown.length) {
          var more = document.createElement('button');
          more.type = 'button';
          more.className = 'btn btn-out btn-sm ord-trk-all';
          more.textContent = 'Show all ' + newest.length + ' steps';
          more.addEventListener('click', function () { showAll = true; paint(); });
          hist.appendChild(more);
        }
      }
      box.appendChild(hist);
      var told = msgList(msgs, events);
      if (told) box.appendChild(told);
      var row = document.createElement('div');
      row.className = 'row';
      row.style.marginTop = '6px';
      var add = document.createElement('button');
      add.type = 'button';
      add.className = 'btn btn-out btn-sm ord-trk-add';
      add.textContent = 'Add a tracking step';
      add.disabled = !events && !failed;
      add.addEventListener('click', function () { addForm(stat); });
      row.appendChild(add);
      row.appendChild(stat);
      if (said) { stat.textContent = said; stat.className = 'stat ok'; }
      box.appendChild(row);
    }
    function field(f, label, el, cls) {
      var l = document.createElement('label');
      l.className = 'hint ord-trk-field' + (cls ? ' ' + cls : '');
      var w = document.createElement('span');
      w.textContent = label;
      l.appendChild(w);
      el.style.width = '100%';
      l.appendChild(el);
      f.appendChild(l);
      return w;
    }
    function textIn(cls, max, value, placeholder) {
      var i = document.createElement('input');
      i.type = 'text';
      i.className = cls;
      i.maxLength = max;
      i.value = value || '';
      i.placeholder = placeholder || '';
      return i;
    }
    function buttons(f, label, cls) {
      var row = document.createElement('div');
      row.className = 'row';
      row.style.marginTop = '8px';
      var save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn btn-gold btn-sm ' + cls;
      save.textContent = label;
      var cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn btn-out btn-sm ord-trk-cancel';
      cancel.textContent = 'Cancel';
      cancel.addEventListener('click', function () { paint(); });
      row.appendChild(save); row.appendChild(cancel);
      f.appendChild(row);
      return save;
    }
    function send(args, stat, save) {
      save.disabled = true;
      stat.textContent = 'Saving\u2026'; stat.className = 'stat busy';
      Promise.resolve(sb.rpc('order_tracking_admin', args)).then(function (r) {
        var dd = r && !r.error ? r.data : null;
        if (!dd || !dd.ok) {
          save.disabled = false;
          stat.textContent = 'Not saved'; stat.className = 'stat err';
          tell(TRACK_WHY[dd && dd.why] || (r && r.error && r.error.message) || 'That could not be saved just now.',
               { title: 'Not saved' });
          return;
        }
        var ev = dd.event || null;
        var a = AUDIT();
        if (a && ev && !dd.again) {
          a.record({ action: 'added', module: 'Orders', record: o.ref || 'an order',
                     changes: [{ field: 'tracking step', from: '', to: trackText(ev) }] });
        }
        var words = dd.again ? 'Already recorded \u2713'
          : dd.moved === 'dispatched' ? 'Saved \u2713 On its way: the customer is emailed within 15 minutes.'
          : dd.moved === 'delivered' ? 'Saved \u2713 Marked delivered by the shop.'
          : dd.stays === 'other_parcels' ? 'Saved \u2713 It stays On its way until every parcel\'s newest step is Delivered.'
          : dd.stays === 'not_rung_up' ? 'Saved \u2713 Never rung up at the till, so its status is as it was.'
          : 'Saved \u2713';
        var card = box.closest ? box.closest('.card') : null;
        if (card) refreshOrder(o, card, words);
        else { said = words; paint(); }
      }, function (e) {
        save.disabled = false;
        stat.textContent = 'Not saved'; stat.className = 'stat err';
        tell((e && e.message) || 'That could not be saved just now.', { title: 'Not saved' });
      });
    }
    function addForm(stat) {
      var open = box.querySelector('.ord-trk-form');
      if (open) { var first = open.querySelector('select'); if (first) first.focus(); return; }
      var key = trackKey(), max = parcels();
      var f = document.createElement('div');
      f.className = 'ord-ship-form ord-trk-form';
      var kind = document.createElement('select');
      kind.className = 'ord-trk-kind';
      TRACK_KINDS.forEach(function (k) {
        var op = document.createElement('option');
        op.value = k[0]; op.textContent = k[1];
        kind.appendChild(op);
      });
      kind.value = o.status === 'confirmed' ? 'dispatched' : 'at_hub';
      field(f, 'Step', kind);
      var parcel = document.createElement('select');
      parcel.className = 'ord-trk-parcel';
      for (var n = 1; n <= Math.min(9, max + 1); n++) {
        var op = document.createElement('option');
        op.value = String(n);
        op.textContent = n <= max ? 'Parcel ' + n : 'A new parcel (parcel ' + n + ')';
        parcel.appendChild(op);
      }
      field(f, 'Parcel', parcel);
      var when = document.createElement('input');
      when.type = 'datetime-local';
      when.className = 'ord-trk-when';
      field(f, 'When (leave empty for now)', when);
      var cb = document.createElement('div');
      cb.className = 'ord-trk-courier';
      var cIn = textIn('ord-trk-c', 60, '', 'Yango, Zampost, the shop\'s own driver');
      var tIn = textIn('ord-trk-t', 60, '', 'As the courier gives it');
      var uIn = textIn('ord-trk-u', 300, '', 'https://\u2026');
      uIn.inputMode = 'url'; uIn.autocapitalize = 'off'; uIn.spellcheck = false;
      field(cb, 'Courier', cIn);
      field(cb, 'Tracking number', tIn);
      field(cb, 'Tracking page (optional)', uIn);
      f.appendChild(cb);
      var note = textIn('ord-trk-note', 200, '', '');
      var noteWord = field(f, 'A note for the customer (optional)', note);
      var says = document.createElement('p');
      says.className = 'hint ord-trk-says';
      f.appendChild(says);
      /* The courier boxes start from what the parcel has now. */
      function fill() {
        var n = Number(parcel.value) || 1, c = { courier: '', tracking: '', url: '' };
        if (n === 1) c = { courier: o.ship_courier, tracking: o.ship_tracking, url: o.ship_tracking_url };
        else {
          var fixed = {};
          (events || []).forEach(function (e) { if (e.kind === 'correction' && e.corrects) fixed[e.corrects] = true; });
          (events || []).forEach(function (e) {
            if (e.kind === 'courier' && (Number(e.shipment) || 1) === n && !fixed[e.id]) {
              c = { courier: e.courier, tracking: e.tracking, url: e.tracking_url };
            }
          });
        }
        cIn.value = c.courier || ''; tIn.value = c.tracking || ''; uIn.value = c.url || '';
      }
      function sync() {
        var k = kind.value, n = Number(parcel.value) || 1;
        cb.hidden = k !== 'courier';
        noteWord.textContent = k === 'update' ? 'The update for the customer'
          : k === 'problem' ? 'What the problem is'
          : 'A note for the customer (optional)';
        note.placeholder = k === 'update' ? 'Left Lusaka this morning'
          : k === 'problem' ? 'The parcel was damaged on the way' : '';
        says.textContent = trackHint(o, k, n);
      }
      kind.addEventListener('change', sync);
      parcel.addEventListener('change', function () { fill(); sync(); });
      fill(); sync();
      var save = buttons(f, 'Save', 'ord-trk-save');
      box.appendChild(f);
      kind.focus();
      save.addEventListener('click', function () {
        var k = kind.value, at = null;
        if (when.value) {
          var t = new Date(when.value);
          if (isNaN(t.getTime())) { tell('That time could not be read.', { title: 'Not saved' }); return; }
          at = t.toISOString();
        }
        var url = uIn.value.trim();
        if (k === 'courier' && url && !TRACK_LINK.test(url)) { tell(TRACK_WHY.bad_link, { title: 'Not saved' }); return; }
        if ((k === 'update' || k === 'problem') && !note.value.trim()) { tell(TRACK_WHY.note_needed, { title: 'Not saved' }); return; }
        send({ p_id: o.id, p_kind: k, p_note: note.value.trim() || null, p_at: at, p_shipment: Number(parcel.value) || 1,
               p_courier: k === 'courier' ? cIn.value.trim() || null : null,
               p_tracking: k === 'courier' ? tIn.value.trim() || null : null,
               p_url: k === 'courier' ? url || null : null, p_corrects: null, p_key: key }, stat, save);
      });
    }
    function correctForm(e, stat) {
      var open = box.querySelector('.ord-trk-form');
      if (open) open.parentNode.removeChild(open);
      var key = trackKey();
      var f = document.createElement('div');
      f.className = 'ord-ship-form ord-trk-form ord-trk-correct';
      var what = document.createElement('p');
      what.className = 'hint';
      what.textContent = 'Correcting: ' + shortAt(e.happened_at) + ' \u00b7 ' + trackText(e) +
        '. The step stays in the history, marked corrected, and the customer sees the correction under it.';
      f.appendChild(what);
      var note = textIn('ord-trk-note', 200, '', 'Not out for delivery yet: the van broke down');
      field(f, 'What was wrong, and what is right', note);
      var save = buttons(f, 'Save the correction', 'ord-trk-save');
      box.appendChild(f);
      note.focus();
      save.addEventListener('click', function () {
        if (!note.value.trim()) { tell(TRACK_WHY.note_needed, { title: 'Not saved' }); return; }
        send({ p_id: o.id, p_kind: 'correction', p_note: note.value.trim(), p_at: null,
               p_shipment: Number(e.shipment) || 1, p_courier: null, p_tracking: null, p_url: null,
               p_corrects: e.id, p_key: key }, stat, save);
      });
    }
    box.vbpFill = function (list, told) {
      if (list === null) failed = true;
      else events = list;
      msgs = Array.isArray(told) ? told : null;
      said = TRACK_SAID[o.id] || '';
      delete TRACK_SAID[o.id];
      paint();
    };
    paint();
    return box;
  }
  /* The history of every order in a page of the list, read at once (staff
     with the Orders permission read it; supabase-tracking.sql), oldest
     first; each order's box then draws its own. */
  function trackingFor(batch, cards) {
    var ids = [];
    batch.forEach(function (o) {
      var card = cards[o.id], box = card && card.querySelector('.ord-track');
      if (box && box.vbpFill) ids.push(o.id);
    });
    if (!ids.length) return;
    function fillAll(rows, told) {
      ids.forEach(function (id) {
        var box = cards[id] && cards[id].querySelector('.ord-track');
        if (!box || !box.vbpFill) return;
        box.vbpFill(rows === null ? null : rows.filter(function (e) { return e.order_id === id; }),
                    told === null ? null : told.filter(function (m) { return m.order_id === id; }));
      });
    }
    var steps = Promise.resolve(sb.from('order_tracking')
      .select('id, order_id, shipment, kind, happened_at, recorded_at, note, courier, tracking, tracking_url, corrects, source, staff_name')
      .in('order_id', ids)
      .order('happened_at', { ascending: true })
      .order('recorded_at', { ascending: true })
      .limit(2000))
      .then(function (r) { return r && !r.error ? (r.data || []) : null; }, function () { return null; });
    /* Build 104: what the customer was told. Before
       supabase-tracking-messages.sql the table is not there: nothing shows. */
    var told = Promise.resolve(sb.from('order_messages')
      .select('order_id, step, channel, state, why, devices, devices_of, tries, created_at, updated_at')
      .in('order_id', ids)
      .order('created_at', { ascending: true })
      .limit(2000))
      .then(function (r) { return r && !r.error ? (r.data || []) : null; }, function () { return null; });
    Promise.all([steps, told]).then(function (both) { fillAll(both[0], both[1]); });
  }

  /* BUILD 76 · what the till has done with an order, in a sentence. */
  function tillSays(o) {
    function at(iso) {
      var t = new Date(iso);
      if (isNaN(t.getTime())) return '';
      return shortDate(iso) + ' ' + ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
    }
    if (o.pos_sale_id) {
      return 'Rung up at the shop' +
        (o.pos_receipt_no ? ' \u00b7 Receipt ' + o.pos_receipt_no : '') +
        (o.pos_invoice_no ? ' \u00b7 Invoice ' + o.pos_invoice_no : '') +
        (o.pos_completed_at ? ' \u00b7 ' + at(o.pos_completed_at) : '');
    }
    if (o.pos_claim_id) {
      return 'Being rung up at the shop' +
        (o.pos_claimed_by ? ' by ' + o.pos_claimed_by : '') +
        (o.pos_claimed_at ? ', since ' + at(o.pos_claimed_at) : '');
    }
    return '';
  }
  /* BUILD 87 · customers' requests on their orders (supabase-customer-
     requests.sql): cancel, return, exchange, a problem, asked from the
     customer's own account. The business platform answers them in its
     Online Orders (platform 512); until then, and whenever it suits, an
     administrator with the orders permission answers here. The customer is
     emailed each answer by the 15-minute check. Before that SQL, or for
     someone who may not read them, nothing shows. */
  var RQ_KIND = { cancel: 'Cancel the order', 'return': 'Return', exchange: 'Exchange', problem: 'A problem' };
  var RQ_REASON = {
    changed_mind: 'Changed their mind', ordered_by_mistake: 'Ordered it by mistake', too_slow: 'It is taking too long',
    wrong_size: 'The size or fit is wrong', not_as_shown: 'Not as shown on the website', damaged: 'It arrived damaged',
    quality: 'A problem with its quality', wrong_item: 'Not what they ordered', missing: 'Something is missing',
    other: 'Something else'
  };
  var RQ_STATE = {
    requested: 'Waiting for your answer', accepted: 'Accepted, not done yet', declined: 'Declined',
    done: 'Done', withdrawn: 'Withdrawn by the customer'
  };
  function rqPieces(rq) {
    return (Array.isArray(rq.items) ? rq.items : []).map(function (i) {
      return (Number(i.qty) > 1 ? i.qty + ' × ' : '') + (i.name || i.sku || '');
    }).filter(Boolean).join(', ');
  }
  function rqAcceptNote(rq, o) {
    if (rq.kind === 'cancel') {
      if (o.payment_method === 'online' && o.payment_status === 'paid') {
        return 'This order was paid online. Once you accept, refund it in the business platform ' +
               '(Sales › Online Refund): the refund cancels the order. Then mark this request done.';
      }
      if (o.pos_sale_id || o.pos_receipt_no) {
        return 'The till has rung this order up. Once you accept, undo the sale at the till, then mark this request done.';
      }
      return 'The order is cancelled at once, as if you set it to Cancelled, and the customer is emailed.';
    }
    if (rq.kind === 'problem') return 'Put it right with the customer, then mark this request done.';
    return 'Arrange it with the customer: the return at the till, and any refund through the business platform, ' +
           'as now. Then mark this request done.';
  }
  function requestBox(rq, o, card) {
    var box = document.createElement('div');
    box.className = 'ord-rq';
    box.setAttribute('data-rq', rq.ref || '');
    function line(text, cls) {
      var e = document.createElement('div');
      e.className = 'hint' + (cls ? ' ' + cls : '');
      e.textContent = text;
      box.appendChild(e);
    }
    function paint() {
      box.innerHTML = '';
      box.setAttribute('data-state', rq.status || '');
      var head = document.createElement('div');
      head.className = 'ord-rq-head';
      head.innerHTML = '<b>' + escapeHtml('Request ' + (rq.ref || '') + ' · ' + (RQ_KIND[rq.kind] || rq.kind)) + '</b>' +
        ' <span class="ord-rq-state">' + escapeHtml(RQ_STATE[rq.status] || rq.status) + '</span>';
      box.appendChild(head);
      line('Reason: ' + (RQ_REASON[rq.reason] || rq.reason));
      if (rqPieces(rq)) line('Pieces: ' + rqPieces(rq));
      if (rq.wants) line('Would like instead: ' + rq.wants);
      if (rq.detail) line('In their words: ' + rq.detail);
      line('Asked ' + payAt(rq.created_at));
      if (rq.answer) line('The answer: ' + rq.answer);
      if (rq.decided_at) {
        line('Answered ' + payAt(rq.decided_at) + (rq.decided_by ? ' by ' + rq.decided_by : '') +
             (rq.decided_from === 'platform' ? ', in the business platform' : rq.decided_from === 'admin' ? ', here' : ''));
      }
      if (rq.done_at) line('Done ' + payAt(rq.done_at));
      if (rq.status !== 'requested' && rq.status !== 'accepted') return;
      var row = document.createElement('div');
      row.className = 'row';
      row.style.marginTop = '8px';
      var stat = document.createElement('span');
      stat.className = 'stat';
      [['accept', 'Accept'], ['done', 'Mark done'], ['decline', 'Decline']].forEach(function (b) {
        if (b[0] === 'accept' && rq.status !== 'requested') return;
        if (b[0] === 'done' && rq.status !== 'accepted') return;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-out btn-sm ord-rq-' + b[0];
        btn.textContent = b[1];
        btn.addEventListener('click', function () { decide(b[0], stat); });
        row.appendChild(btn);
      });
      row.appendChild(stat);
      box.appendChild(row);
    }
    function decide(decision, stat) {
      var title = decision === 'accept' ? 'Accept request ' + rq.ref + '?'
        : decision === 'done' ? 'Mark request ' + rq.ref + ' done?' : 'Decline request ' + rq.ref + '?';
      var note = decision === 'accept' ? rqAcceptNote(rq, o)
        : decision === 'done' ? 'The customer is emailed that it is done.'
        : 'The customer is emailed your answer.';
      ask(title, {
        title: decision === 'decline' ? 'Decline' : decision === 'done' ? 'Done' : 'Accept',
        note: note,
        okText: decision === 'accept' ? 'Accept' : decision === 'done' ? 'Mark done' : 'Decline',
        input: { label: decision === 'decline' ? 'Your answer to the customer' : 'A word for the customer (if you like)',
                 maxLength: 1000 }
      }).then(function (answer) {
        if (answer === null || answer === false) return;
        answer = String(answer || '').trim();
        if (decision === 'decline' && !answer) {
          tell('Say why, in a few words: the customer is emailed it.', { title: 'Not declined' });
          return;
        }
        stat.textContent = 'Saving…'; stat.className = 'stat busy';
        Promise.resolve(sb.rpc('request_decide_admin', { p_id: rq.id, p_decision: decision, p_answer: answer || null }))
          .then(function (r) {
            var d = r && !r.error ? r.data : null;
            if (!d || !d.ok) {
              stat.textContent = 'Not saved'; stat.className = 'stat err';
              var why = d && d.why;
              tell(why === 'not_allowed' ? 'Your role may not answer requests: it needs the Orders permission.'
                 : why === 'not_now' ? 'This request has changed meanwhile (it is ' + (RQ_STATE[d.status] || d.status) + '). Reload the orders.'
                 : why === 'answer_needed' ? 'Say why, in a few words: the customer is emailed it.'
                 : (r && r.error && r.error.message) || 'That could not be saved just now.', { title: 'Not saved' });
              return;
            }
            var was = rq.status;
            var n = d.request || {};
            rq.status = n.status || rq.status;
            rq.answer = n.answer === undefined ? rq.answer : n.answer;
            rq.decided_at = n.decidedAt || rq.decided_at;
            rq.decided_by = n.decidedBy || rq.decided_by;
            rq.decided_from = n.decidedFrom || rq.decided_from;
            rq.done_at = n.doneAt || rq.done_at;
            var a = AUDIT();
            if (a) a.record({ action: 'changed', module: 'Orders', record: o.ref || 'an order',
                              changes: [{ field: 'request ' + rq.ref, from: was, to: rq.status }] });
            if (d.orderCancelled) {
              o.status = 'cancelled';
              var sel = card && card.querySelector('select');
              if (sel) sel.value = 'cancelled';
            }
            paint();
            if (d.orderCancelled) tell('The order is cancelled, and the customer will be emailed.', { title: 'Accepted' });
            else if (d.refundFirst) tell('Now refund it in the business platform (Sales › Online Refund). The refund cancels the order. Then mark this request done.', { title: 'Accepted' });
          }, function (e) {
            stat.textContent = 'Not saved'; stat.className = 'stat err';
            tell((e && e.message) || 'That could not be saved just now.', { title: 'Not saved' });
          });
      });
    }
    paint();
    return box;
  }
  function requestsFor(batch, cards) {
    var ids = batch.map(function (o) { return o.id; }).filter(Boolean);
    if (!ids.length) return;
    var byId = {};
    batch.forEach(function (o) { byId[o.id] = o; });
    Promise.resolve(sb.from('order_requests').select('*').in('order_id', ids).order('created_at', { ascending: true }))
      .then(function (r) {
        if (!r || r.error) return;
        (r.data || []).forEach(function (rq) {
          var card = cards[rq.order_id], o = byId[rq.order_id];
          var host = card && card.querySelector('.ord-requests');
          if (host && o) host.appendChild(requestBox(rq, o, card));
        });
      }, function () {});
  }

  /* BUILD 97 · the checkout agreement, kept on the order by the website
     (netlify/functions/_agreement.js, supabase-agreement.sql) and changed by
     nobody after: when the box was ticked, when the order reached the
     website, the IP address it came from, and the words agreed to. In
     Lusaka time, whoever is looking. Nothing for orders from before it. */
  function lusakaTime(t) {
    try {
      return new Date(t).toLocaleString('en-GB', { timeZone: 'Africa/Lusaka', day: 'numeric', month: 'short',
        year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    } catch (e) { return String(t || ''); }
  }
  function agreementSays(o) {
    if (!o || !o.agreed_at) return '';
    return (o.agreed_click_at ? 'ticked ' + lusakaTime(o.agreed_click_at) + '; ' : '') +
      'order received ' + lusakaTime(o.agreed_at) + ' (Lusaka time)' +
      (o.agreed_ip ? '; IP address ' + o.agreed_ip : '; IP address not known');
  }
  function agreementFor(o) {
    var says = agreementSays(o);
    if (!says) return null;
    var box = document.createElement('details');
    box.className = 'hint ord-agree';
    box.style.marginTop = '4px';
    var sum = document.createElement('summary');
    var b = document.createElement('b');
    b.textContent = 'Agreed at checkout: ';
    sum.appendChild(b);
    sum.appendChild(document.createTextNode(says));
    box.appendChild(sum);
    var words = document.createElement('div');
    words.className = 'ord-agree-words';
    words.textContent = o.agreed_text || '';
    box.appendChild(words);
    return box;
  }

  function orderRow(o) {
    var d = document.createElement('div');
    d.className = 'card';
    d.style.padding = '16px';

    var head = document.createElement('div');
    head.className = 'row';
    head.style.justifyContent = 'space-between';
    var who = [o.name, o.phone].filter(Boolean).join(' · ') || 'No details given';
    head.innerHTML =
      '<div><b>' + escapeHtml(o.ref || '') + '</b> · ' + escapeHtml(who) +
      '<div class="hint">' + escapeHtml(shortDate(o.created_at)) +
      (o.customer_id ? ' · signed in' : ' · guest') +
      ' · ' + escapeHtml(o.fulfilment === 'collection' ? 'collection' : 'delivery') + '</div></div>' +
      '<div style="text-align:right"><b>' +
      (o.total == null ? '—' : escapeHtml(fmtMoney(o.total))) + '</b>' + payBadge(o) + riskBadge(o) + '</div>';
    d.appendChild(head);

    /* BUILD 76 · rung up at the shop, through the platform's Online Orders.
       Written only by the platform (supabase-pos-orders.sql); shown here so
       the Orders tab and the till say the same thing. */
    var tillLine = tillSays(o);
    if (tillLine) {
      var till = document.createElement('div');
      till.className = 'hint till-line';
      till.style.marginTop = '4px';
      till.textContent = tillLine;
      d.appendChild(till);
    }
    [['progress-line', progressSays(o)], ['refund-line', refundSays(o)]].forEach(function (pair) {
      if (!pair[1]) return;
      var line = document.createElement('div');
      line.className = 'hint ' + pair[0];
      line.style.marginTop = '4px';
      line.textContent = pair[1];
      d.appendChild(line);
    });
    /* BUILD 89 · the courier and the tracking number (supabase-delivery.sql).
       BUILD 103 · the order's tracking, once supabase-tracking.sql is there. */
    var shipBox = ('tracking_hold_at' in o) ? trackFor(o) : shipFor(o);
    if (shipBox) d.appendChild(shipBox);
    /* BUILD 87 · the customer's requests on it, filled in by requestsFor. */
    var reqHost = document.createElement('div');
    reqHost.className = 'ord-requests';
    d.appendChild(reqHost);

    /* An order paid online: how the total breaks down. */
    if (o.payment_method === 'online' && (Number(o.delivery_fee) || Number(o.tax_total))) {
      var brk = document.createElement('div');
      brk.className = 'hint';
      brk.style.marginTop = '4px';
      brk.textContent = 'Items ' + fmtMoney(o.goods_total) +
        (Number(o.tax_total) ? ' · Tax ' + fmtMoney(o.tax_total) : '') +
        (Number(o.delivery_fee) ? ' · Delivery ' + fmtMoney(o.delivery_fee) : '');
      d.appendChild(brk);
    }

    /* BUILD 77 · a payment that does not match the order, and the payment's
       history. Both read only when there is something to show, and both
       quietly say less on a shop that has not run the SQL for them. */
    if (o.payment_method === 'online') payParts(o, d);

    var items = document.createElement('div');
    items.className = 'hint';
    items.style.marginTop = '8px';
    items.innerHTML = (o.order_items || []).map(function (it) {
      return escapeHtml((it.qty > 1 ? it.qty + ' × ' : '') + (it.name || it.sku || '')) +
             (it.price == null ? '' : ' — ' + escapeHtml(fmtMoney(it.price)));
    }).join('<br>') || 'No items recorded.';
    d.appendChild(items);

    [['Email', o.email], ['Address', o.address], ['Delivery instructions', o.delivery_instructions],
     ['Notes', o.notes]].forEach(function (pair) {
      if (!pair[1]) return;
      var e = document.createElement('div');
      e.className = 'hint';
      e.style.marginTop = '4px';
      e.innerHTML = '<b>' + pair[0] + ':</b> ' + escapeHtml(pair[1]);
      d.appendChild(e);
    });
    var agreed = agreementFor(o);          // build 97
    if (agreed) d.appendChild(agreed);

    var row = document.createElement('div');
    row.className = 'row';
    row.style.marginTop = '10px';
    var stat = document.createElement('span');
    stat.className = 'stat';

    var sel = document.createElement('select');
    sel.style.minWidth = '150px';
    STATUSES.forEach(function (v) {
      var op = document.createElement('option');
      op.value = v;
      op.textContent = NOTIFY.CHOICES[v] || (v.charAt(0).toUpperCase() + v.slice(1));
      if ((o.status || 'pending') === v) op.selected = true;
      sel.appendChild(op);
    });
    sel.addEventListener('change', function () {
      stat.textContent = 'Saving…'; stat.className = 'stat busy';
      sb.from('orders')
        .update({ status: sel.value, updated_at: new Date().toISOString() })
        .eq('id', o.id)
        .select('id')
        .then(function (r) {
          if (r.error) { stat.textContent = 'Error'; stat.className = 'stat err'; return; }
          if (notChanged(r)) {
            sel.value = o.status || 'pending';
            stat.textContent = 'Not saved'; stat.className = 'stat err';
            tell(NOT_CHANGED('orders'), { title: 'Not saved' });
            return;
          }
          var wasStatus = o.status || 'pending';
          o.status = sel.value;
          stat.textContent = 'Saved ✓'; stat.className = 'stat ok';
          var a = AUDIT();
          if (a) a.record({ action: 'changed', module: 'Orders', record: o.ref || 'an order',
                            changes: [{ field: 'status', from: wasStatus, to: sel.value }] });
          paintWhatsApp();
        });
    });
    row.appendChild(sel);

    /* The message follows the status. Changing an order to Ready and
       then tapping through to WhatsApp opens the customer's own thread
       with the ready message already written - which is how every other
       message on this site works, and the only way an owner will
       actually send them.

       Nothing is sent from here. The message is handed to WhatsApp and
       the owner presses send, in the conversation the order came from. */
    var wa = null;
    if (o.phone) {
      wa = document.createElement('a');
      wa.className = 'btn btn-out btn-sm';
      wa.target = '_blank'; wa.rel = 'noopener';
      row.appendChild(wa);
    }

    function paintWhatsApp() {
      if (!wa) return;
      var status = o.status || 'pending';
      var offer = NOTIFY.enabled && NOTIFY.enabled(status, notifySettings || {});
      var text = offer && NOTIFY.messageFor
        ? NOTIFY.messageFor(status, o, notifySettings || {}, {
            business: generalSettings.businessName || 'us',
            money: fmtMoney
          })
        : '';
      var href = NOTIFY.link ? NOTIFY.link(o.phone, text) : '';
      /* A number too short to be a real one gives no link at all, so the
         button says so rather than opening WhatsApp on nothing. */
      if (!href) {
        wa.removeAttribute('href');
        wa.className = 'btn btn-out btn-sm is-off';
        wa.textContent = 'No usable number';
        return;
      }
      wa.href = href;
      wa.className = 'btn btn-out btn-sm';
      wa.textContent = text ? 'Message about this order' : 'Open in WhatsApp';
    }
    paintWhatsApp();

    var del = document.createElement('button');
    del.className = 'btn btn-out btn-sm';
    del.textContent = 'Delete';
    del.addEventListener('click', function () {
      ask('Delete order ' + (o.ref || '') + '?',
          { danger: true, note: 'This removes the record entirely. To keep it but mark it ' +
                                'off, set the status to Cancelled instead.' })
        .then(function (yes) {
          if (!yes) return;
          sb.from('orders').delete().eq('id', o.id).select('id').then(function (r) {
            if (r && r.error) { tell(r.error.message, { title: 'Not deleted' }); return; }
            if (notChanged(r)) { tell(NOT_CHANGED('orders'), { title: 'Not deleted' }); return; }
            var a = AUDIT();
            if (a) a.record({ action: 'deleted', module: 'Orders', record: o.ref || 'an order' });
            d.remove();
          });
        });
    });
    row.appendChild(del);
    row.appendChild(stat);
    d.appendChild(row);
    return d;
  }

  // ---------- reviews ----------
  /* BUILD 90 · the Reviews tab has two halves: the reviews, and the
     answers published on pieces' pages (assets/admin/questions.js). */
  var revSegBound = false;
  function reviewsHalf(qa) {
    $('revShowReviews').classList.toggle('on', !qa);
    $('revShowReviews').setAttribute('aria-pressed', qa ? 'false' : 'true');
    $('revShowQa').classList.toggle('on', !!qa);
    $('revShowQa').setAttribute('aria-pressed', qa ? 'true' : 'false');
    $('revList').classList.toggle('hide', !!qa);
    $('revCount').classList.toggle('hide', !!qa);
    $('qaPane').classList.toggle('hide', !qa);
    if (qa && window.VBP_QUESTIONS) { window.VBP_QUESTIONS.mount({ sb: sb }); window.VBP_QUESTIONS.load(); }
  }
  function loadReviews() {
    if (!revSegBound && $('revShowQa')) {
      revSegBound = true;
      $('revShowReviews').addEventListener('click', function () { reviewsHalf(false); });
      $('revShowQa').addEventListener('click', function () { reviewsHalf(true); });
    }
    if ($('qaPane') && !$('qaPane').classList.contains('hide')) { reviewsHalf(true); return; }
    var host = $('revList'); host.innerHTML = '<p class="count">Loading…</p>';
    sb.from('reviews').select('*').order('created_at', { ascending: false }).then(function (r) {
      if (r.error) { host.innerHTML = '<p class="count">Error: ' + escapeHtml(r.error.message) + '</p>'; return; }
      var rows = r.data || [];
      $('revCount').textContent = rows.length + ' reviews';
      if (!rows.length) { host.innerHTML = '<p class="count">No reviews yet.</p>'; return; }
      host.innerHTML = '';
      rows.forEach(function (rev) { host.appendChild(reviewRow(rev)); });
    });
  }
  function reviewRow(rev) {
    var d = document.createElement('div'); d.className = 'card'; d.style.padding = '14px';
    var stars = ''; for (var i = 1; i <= 5; i++) stars += (i <= rev.rating ? '\u2605' : '\u2606');
    d.innerHTML = '<div style="color:#C8A24A;letter-spacing:2px">' + stars + '</div>' +
      '<div class="nm" style="font-size:18px">' + escapeHtml(rev.name) + '</div>' +
      '<div class="sku">' + (rev.sku ? escapeHtml(rev.sku) : 'Whole shop') + ' · ' + new Date(rev.created_at).toLocaleDateString() + '</div>' +
      '<p style="margin:8px 0;color:#15202e">' + escapeHtml(rev.comment || '') + '</p>';
    var row = document.createElement('div'); row.className = 'row';
    function reviewFlag(field, value) {
      var was = field === 'verified' ? !!rev.verified : rev.approved !== false;
      rev[field] = value;
      sb.from('reviews').update((function () { var o = {}; o[field] = value; return o; })())
        .eq('id', rev.id).then(function () {
          var a = AUDIT();
          if (a) a.record({ action: 'changed', module: 'Reviews',
                            record: rev.name || 'a review',
                            changes: [{ field: field, from: was ? 'on' : 'off',
                                        to: value ? 'on' : 'off' }] });
        });
    }
    row.appendChild(checkbox('Verified', !!rev.verified, function (v) { reviewFlag('verified', v); }));
    row.appendChild(checkbox('Shown', rev.approved !== false, function (v) { reviewFlag('approved', v); }));
    var del = document.createElement('button'); del.className = 'btn btn-out btn-sm'; del.textContent = 'Delete';
    del.addEventListener('click', function () {
      ask('Delete the review from ' + (rev.name || 'this customer') + '?',
          { danger: true, note: 'This cannot be undone. To hide it instead, untick Shown.' })
        .then(function (yes) {
          if (!yes) return;
          sb.from('reviews').delete().eq('id', rev.id).then(function () {
            var a = AUDIT();
            if (a) a.record({ action: 'deleted', module: 'Reviews',
                              record: rev.name || 'a review' });
            d.remove();
          });
        });
    });
    row.appendChild(del);
    d.appendChild(row);
    return d;
  }

  // ---------- subscribers ----------
  /* The list, and the five things an owner needs to do with it. Two of
     them matter more than they look.

     Somebody who asks to come off the list is UNSUBSCRIBED rather than
     deleted. Deleting them looks the same today and is not the same
     thing: while the row is there, the address is still the primary key,
     so no form on the site can quietly sign them up again. Delete is
     kept for the other case - erasing somebody entirely because they
     asked to be forgotten.

     And everything that writes to people - copy, BCC, export - covers
     only those still subscribed. Mailing somebody who left is exactly
     what recording their leaving was for. */
  var subRows = [];        // every row, newest first
  var subEmails = [];      // the addresses still subscribed

  function subActive(x) { return !x.unsubscribed_at; }
  /* BUILD 93 · how somebody left (supabase-accounts.sql). Empty for those
     who left before it, and on a database without the column. */
  var SUB_VIA = { link: 'by the link in an email', page: 'on the website\'s unsubscribe page',
                  account: 'in their account', admin: 'taken off by the shop' };
  function subVia(x) { return (x && SUB_VIA[x.unsubscribed_via]) ? ' · ' + SUB_VIA[x.unsubscribed_via] : ''; }

  /* BUILD 97 · whether the welcome email went, from the record the website
     keeps on each row (netlify/functions/_welcome.js, supabase-agreement.sql).
     Nothing is said for those who joined before that record, or on a
     database without it. The reasons are send-email.js's categories. */
  var WELCOME_WHY = {
    'not-set-up': 'email was not set up (Settings > Notifications)',
    connect: 'the mail server could not be reached',
    secure: 'a secure connection to the mail server could not be made',
    greeting: 'the mail server turned the connection away',
    login: 'the mail server refused the username or password',
    sender: 'the mail server refused the sender address',
    recipient: 'the mail server refused this address',
    message: 'the mail server refused the message',
    other: 'the mail server did not take it',
    slow: 'the mail server was too slow to answer',
    busy: 'many people joined in the same hour'
  };
  var WELCOME_AGAIN = { connect: 1, slow: 1, greeting: 1, other: 1, 'not-set-up': 1, busy: 1 };
  var subNews = {};        // Settings > Newsletter, for whether it is tried again by itself
  function welcomeSays(x) {
    if (!x || !subActive(x)) return '';
    if (x.welcomed_at) return 'welcome sent ' + shortDate(x.welcomed_at);
    if (!x.welcome_error) return '';
    if (x.welcome_error === 'unconfirmed') {
      return 'welcome may have arrived ' + shortDate(x.welcome_tried_at) + ': the mail server did not confirm it in time';
    }
    var joined = Date.parse(x.created_at);
    var again = WELCOME_AGAIN[x.welcome_error] && (Number(x.welcome_tries) || 0) < 3 &&
                isFinite(joined) && Date.now() - joined < 48 * 3600000 &&
                subNews.enabled !== false && subNews.welcomeOnJoin !== false;
    return 'welcome not sent ' + shortDate(x.welcome_tried_at) + ': ' +
           (WELCOME_WHY[x.welcome_error] || WELCOME_WHY.other) + (again ? '; it is tried again by itself' : '');
  }

  function loadSubscribers() {
    var host = $('subList'); host.innerHTML = '<p class="count">Loading…</p>';
    try {
      window.VBP_ADMIN.store.load('newsletter').then(function (n) { subNews = n || {}; }, function () {});
    } catch (e) { /* the record is shown all the same */ }
    sb.from('subscribers').select('*').order('created_at', { ascending: false }).then(function (r) {
      if (r.error) { host.innerHTML = '<p class="count">Error: ' + escapeHtml(r.error.message) + '</p>'; return; }
      subRows = r.data || [];
      drawSubscribers();
    });
  }

  function drawSubscribers() {
    var host = $('subList');
    var q = ($('subSearch').value || '').trim().toLowerCase();
    var shown = q ? subRows.filter(function (x) {
      return String(x.email || '').toLowerCase().indexOf(q) > -1;
    }) : subRows;

    var active = subRows.filter(subActive);
    subEmails = active.map(function (x) { return x.email; });
    var gone = subRows.length - active.length;
    $('subCount').textContent = active.length + (active.length === 1 ? ' subscriber' : ' subscribers') +
      (gone ? ' · ' + gone + ' unsubscribed' : '') +
      (q ? ' · showing ' + shown.length : '');

    host.innerHTML = '';
    if (!subRows.length) {
      host.innerHTML = '<p class="count">No subscribers yet.</p>';
      return;
    }
    if (!shown.length) {
      host.innerHTML = '<p class="count">No address matches “' + escapeHtml(q) + '”.</p>';
      return;
    }

    var card = document.createElement('div');
    card.className = 'card';
    card.style.padding = '6px 14px';
    shown.forEach(function (x) { card.appendChild(subscriberRow(x)); });
    host.appendChild(card);
  }

  function subscriberRow(x) {
    var row = document.createElement('div');
    row.className = 'sub-row' + (subActive(x) ? '' : ' is-off');

    var who = document.createElement('div');
    who.className = 'sub-who';
    var addr = document.createElement('span');
    addr.className = 'sub-addr';
    addr.textContent = x.email;
    who.appendChild(addr);
    var when = document.createElement('span');
    when.className = 'sku';
    when.textContent = subActive(x)
      ? 'joined ' + shortDate(x.created_at)
      : 'left ' + shortDate(x.unsubscribed_at) + subVia(x);
    who.appendChild(when);
    var wsays = welcomeSays(x);
    if (wsays) {
      var wline = document.createElement('span');
      wline.className = 'sub-welcome' + (x.welcomed_at ? '' : ' is-warn');
      wline.textContent = wsays;
      who.appendChild(wline);
    }
    row.appendChild(who);

    var acts = document.createElement('div');
    acts.className = 'sub-acts';

    if (subActive(x)) {
      var welcome = document.createElement('button');
      welcome.className = 'btn btn-out btn-sm';
      welcome.textContent = x.welcomed_at ? 'Send welcome again' : 'Send welcome';
      welcome.addEventListener('click', function () { sendWelcome(x, welcome); });
      acts.appendChild(welcome);

      var off = document.createElement('button');
      off.className = 'btn btn-out btn-sm';
      off.textContent = 'Unsubscribe';
      off.addEventListener('click', function () { setSubscribed(x, false); });
      acts.appendChild(off);
    } else {
      var back = document.createElement('button');
      back.className = 'btn btn-out btn-sm';
      back.textContent = 'Put back on';
      back.addEventListener('click', function () { setSubscribed(x, true); });
      acts.appendChild(back);
    }

    var del = document.createElement('button');
    del.className = 'btn btn-out btn-sm';
    del.textContent = 'Delete';
    del.addEventListener('click', function () { deleteSubscriber(x); });
    acts.appendChild(del);

    row.appendChild(acts);
    return row;
  }

  function setSubscribed(x, on) {
    var go = on
      ? Promise.resolve(true)
      : ask('Take ' + x.email + ' off the list? They stay recorded, which is what stops ' +
            'any form on the site signing them up again.',
            { title: 'Unsubscribe', okText: 'Take them off' });

    go.then(function (yes) {
      if (!yes) return;
      return sb.from('subscribers')
        .update({ unsubscribed_at: on ? null : new Date().toISOString() })
        .eq('email', x.email)
        .select('email')
        .then(function (r) {
          if (r.error) { tell(r.error.message, { title: 'That did not save' }); return; }
          if (notChanged(r)) { tell(NOT_CHANGED('subscribers'), { title: 'That did not save' }); return; }
          x.unsubscribed_at = on ? null : new Date().toISOString();
          x.unsubscribed_via = on ? null : 'admin';
          var a = AUDIT();
          if (a) a.record({ action: 'changed', module: 'Subscribers', record: x.email,
                            changes: [{ field: 'on the list', from: on ? 'off' : 'on',
                                        to: on ? 'on' : 'off' }] });
          drawSubscribers();
          if (on) return;
          /* The words the shop wrote for this, ready to send back. */
          return window.VBP_ADMIN.store.load('newsletter').then(function (n) {
            if (!n || !n.unsubscribeMessage) return;
            return tell('', { title: 'Send them this', copyText: n.unsubscribeMessage });
          }).catch(function () {});
        });
    });
  }

  function deleteSubscriber(x) {
    ask('Delete ' + x.email + ' entirely?',
        { danger: true,
          note: 'This erases the record. Nothing then stops the address being added again ' +
                'by any form on the site. To honour a request to stop hearing from you, ' +
                'use Unsubscribe instead.' })
      .then(function (yes) {
        if (!yes) return;
        sb.from('subscribers').delete().eq('email', x.email).then(function (r) {
          if (r.error) { tell(r.error.message, { title: 'That did not work' }); return; }
          subRows = subRows.filter(function (o) { return o.email !== x.email; });
          var a = AUDIT();
          if (a) a.record({ action: 'deleted', module: 'Subscribers', record: x.email });
          drawSubscribers();
        });
      });
  }

  /* One person at a time, using the email account set up in Settings >
     Notifications and the wording in Settings > Newsletter. */
  function sendWelcome(x, btn) {
    /* BUILD 97 · sent already (by itself when they joined, or from here):
       asked first, so nobody is sent it twice by a slip. */
    if (x.welcomed_at && !btn.dataset.again) {
      ask(x.email + ' was sent the welcome email on ' + shortDate(x.welcomed_at) + '. Send it again?',
          { title: 'Send it again?', okText: 'Send it again' })
        .then(function (yes) {
          if (!yes) return;
          btn.dataset.again = '1';
          sendWelcome(x, btn);
          delete btn.dataset.again;
        });
      return;
    }
    var email = x.email;
    btn.disabled = true;
    var was = btn.textContent;
    btn.textContent = 'Sending…';
    var reset = function () { btn.disabled = false; btn.textContent = was; };

    /* The website writes it from Settings > Newsletter and sends it with
       the stored account (build 77): this page sends only the address,
       which must be on the list. Anybody whose role is ticked for
       Subscribers may, without ever being handed the email password. */
    Promise.resolve(sb.auth.getSession()).then(function (r) {
      var session = r && r.data && r.data.session;
      if (!session) throw new Error('You are not signed in.');
      return fetch('/.netlify/functions/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json',
                   Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ kind: 'welcome', to: email })
      });
    }).then(function (res) {
      return res.json().catch(function () { throw new Error('The sender did not answer properly.'); });
    }).then(function (out) {
      reset();
      /* BUILD 97 · the row shows what the website recorded. */
      if (out.recorded) {
        x.welcome_tried_at = out.sent ? out.welcomedAt : out.triedAt;
        if (out.sent) { x.welcomed_at = out.welcomedAt; x.welcome_error = null; }
        else if (out.reason) x.welcome_error = out.reason;
        if (out.reason !== 'not-set-up') x.welcome_tries = (Number(x.welcome_tries) || 0) + 1;
        drawSubscribers();
      }
      if (out.sent) { tell('Sent to ' + email + '.', { title: 'Welcome sent' }); return; }
      tell(out.error || 'It did not send.', { title: 'That did not send' });
    }).catch(function (e) {
      reset();
      tell((e && e.message) || String(e), { title: 'That did not send' });
    });
  }

  $('subSearch').addEventListener('input', drawSubscribers);

  $('subExport').addEventListener('click', function () {
    if (!subEmails.length) { tell('No subscribers yet.', { title: 'Nothing to export' }); return; }
    /* A spreadsheet reads a leading =, + or @ as a formula, so a crafted
       address could run when the file is opened. Every field is quoted
       and anything starting that way is nudged clear of it. */
    var safe = function (v) {
      var t = String(v == null ? '' : v);
      if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
      return '"' + t.replace(/"/g, '""') + '"';
    };
    var lines = ['Email,Joined'];
    subRows.filter(subActive).forEach(function (x) {
      lines.push(safe(x.email) + ',' + safe(shortDate(x.created_at)));
    });
    var blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var d = new Date();
    a.href = url;
    a.download = 'vaultique-subscribers-' + d.getFullYear() + '-' +
      ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  });

  $('subCopy').addEventListener('click', function () {
    if (!subEmails.length) { tell('Nobody is on the list.', { title: 'Nothing to copy' }); return; }
    var text = subEmails.join(', ');
    /* Where the clipboard is unavailable the addresses are shown in a box
       ready to select, rather than in a browser prompt that truncates a
       long list and cannot be scrolled. */
    function show() { tell('', { title: 'Copy these addresses', copyText: text }); }
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(
        function () { tell('Copied ' + subEmails.length + ' addresses.', { title: 'Done' }); },
        show);
    } else show();
  });

  /* BUILD 93 · every newsletter carries the way off the list. A BCC email is
     one message for everybody, so it cannot carry a link signed for each
     address: it carries the footer from Settings > Newsletter, and the
     website's unsubscribe page, where an address typed in is off the list
     at once. */
  function newsletterFoot(n) {
    var foot = String((n && n.footer) || '').trim();
    var page = location.origin + '/unsubscribe';
    if (!/unsubscribe/i.test(foot)) foot = (foot ? foot + '\n' : '') + 'To stop these emails: ' + page;
    return foot;
  }
  $('subEmail').addEventListener('click', function () {
    if (!subEmails.length) { tell('Nobody is on the list.', { title: 'Nothing to send' }); return; }
    var store = window.VBP_ADMIN && window.VBP_ADMIN.store;
    Promise.resolve(store ? store.load('newsletter') : null).catch(function () { return null; }).then(function (n) {
      /* BUILD 102 · the words are Settings > Newsletter's "The newsletter
         itself" (assets/admin/emails.js); empty, the words it always had. */
      var E = window.VBP_EMAILS;
      var saved = { subject: n && n.draftSubject, body: n && n.draftBody };
      var foot = newsletterFoot(n);
      var subject, body;
      if (E && E.find('newsletter')) {
        subject = encodeURIComponent(E.render('newsletter',
          { shop: generalSettings.businessName || 'Vaultique Boutique', footer: foot }, saved).subject);
        body = encodeURIComponent(E.render('newsletter',
          { shop: generalSettings.businessName || 'Vaultique Boutique Point', footer: foot }, saved).text);
      } else {
        subject = encodeURIComponent('New arrivals at ' + (generalSettings.businessName || 'Vaultique Boutique'));
        body = encodeURIComponent('Hello,\n\nWe have new pieces in store.\n\n' +
          (generalSettings.businessName || 'Vaultique Boutique Point') + '\n\n--\n' + foot);
      }
      var url = 'mailto:?bcc=' + encodeURIComponent(subEmails.join(',')) + '&subject=' + subject + '&body=' + body;
      /* Handed to the mail app. Through VBP_ADMIN.openMail when something
         has put one there (the browser tests read what would be sent). */
      var A = window.VBP_ADMIN || {};
      if (typeof A.openMail === 'function') A.openMail(url); else window.location.href = url;
    });
  });

  // ---------- policies ----------
  /* BUILD 90 · the list, its window and its numbers are assets/admin/policies.js:
     "a policy window should just appear on the screen", and "the numbers in
     order should auto correct when a new policy is added". */
  function loadPolicies() {
    var P = window.VBP_POLICIES;
    if (!P) { $('polList').innerHTML = '<p class="count">The policies page could not load. Reload the admin.</p>'; return; }
    P.mount({ sb: sb });
    P.load();
  }
  $('polImport').addEventListener('click', function () {
    var defs = window.VBP_DEFAULT_POLICIES || [];
    if (!defs.length) { tell('No starter policies found.'); return; }
    sb.from('policies').select('id').then(function (r) {
      var have = (r.data || []).length;
      var first = have
        ? ask('Add the ' + defs.length + ' starter policies as well?',
              { title: 'You already have ' + have,
                okText: 'Add them',
                note: 'They are added alongside what you have, not instead of it. ' +
                      'You can delete any you do not want afterwards.' })
        : Promise.resolve(true);
      first.then(function (yes) {
        if (!yes) return;
        var rows = defs.map(function (p) { return { section: p.section, title: p.title, body: p.body, sort: p.sort }; });
        $('polCount').textContent = 'Importing…';
        /* After whatever is there already: their numbers follow on from
           the last one, so the order you have is kept (build 90). */
        sb.from('policies').select('sort').order('sort', { ascending: false }).limit(1).then(function (top) {
          var from = (top && top.data && top.data[0] && Number(top.data[0].sort)) || 0;
          rows.forEach(function (x, k) { x.sort = from + (k + 1) * 10; });
          sb.from('policies').insert(rows).then(function (r2) {
            if (r2.error) { tell('Error: ' + r2.error.message, { title: 'That did not save' }); return; }
            var a = AUDIT();
            if (a) a.record({ action: 'added', module: 'Policies', record: rows.length + ' starter policies' });
            loadPolicies();
          });
        });
      });
    });
  });

  function escapeHtml(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  /* ---------- asking, in the shop's own voice ---------------------------
     Replaces confirm() and alert(). Those carry the browser's chrome and
     the site's domain, which is a strange thing to be shown by your own
     admin halfway through deleting a policy.

       ask('Delete this policy?', { danger: true }) -> Promise<boolean>
       tell('No subscribers yet.')                  -> Promise<true>

     Escape cancels, Enter confirms, and focus goes back to whatever
     opened it, so a keyboard never gets stranded. */
  /* The two below live in assets/admin/dialogs.js, so any page in the
     folder can ask a question in the same voice. Held under the same
     names here, so every call site is unchanged. */
  var ask = window.VBP_DIALOGS.ask, tell = window.VBP_DIALOGS.tell;

  /* A change the database did not make.
     An update its rules do not allow is not an error to the database: it
     changes no rows and says nothing. The admin used to read that silence
     as "Saved \u2713" -- an order shown as Confirmed here stayed Pending on
     the customer's page. These saves now ask for the changed row back, and
     no row means it did not happen. */
  function notChanged(r) { return !r || !r.data || (Array.isArray(r.data) && r.data.length === 0); }
  function NOT_CHANGED(what) {
    return 'The database did not accept this change, so nothing was saved. This sign-in may not change ' + what +
           '. Sign out of the admin and sign in again with the shop owner\u2019s account, or ask the owner to ' +
           'allow it for your role in Settings > Users & Roles.';
  }
})();
