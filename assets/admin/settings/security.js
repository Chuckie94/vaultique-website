/* =====================================================================
   Vaultique Boutique Point - Admin > Settings > Security
   ---------------------------------------------------------------------
   The account that can change every price, read the bank details and
   empty the shop is protected by one password. This page is where that
   stops being the only thing standing in the way.

   What is on this page is chosen by one test: does it actually stop
   somebody, or does it only look as though it does.

     Two factor            real, and enforced at sign in rather than
                           merely enrolled - see the note in the shell
     Sign out other devices real, done on Supabase's side
     Idle timeout          real for this browser: the session is ended
     Remember me           real: the session stops surviving the browser
     Failed sign-in delay   honest but weak, and labelled as such
     Active session list    NOT BUILT - see below
     Roles and permissions  NOT BUILT - see below

   Two things the brief asked for are deliberately absent.

   A list of every device signed in cannot be got at from a browser.
   Supabase offers no such call to a page; only the service_role key can
   ask, and that key reads and writes everything while ignoring every
   security rule in the database. Shipping it to the website to populate
   a list would hand an attacker the whole shop in exchange for a nicety.
   So this page shows the session it can honestly see - this one - and
   offers the button the list existed to reach: sign every other device
   out.

   Roles and permissions are not built because hiding a tab is not a
   permission. Every rule in the database asks is_admin() and nothing
   finer, so a "limited" admin whose tabs were hidden would still be able
   to change anything by other means. Real roles mean a column on the
   admins table and every policy rewritten to respect it. That is a
   database change and a decision about staff, so it is asked for rather
   than assumed.
   ===================================================================== */
(function () {
  'use strict';
  if (!window.VBP_ADMIN) return;

  var A = window.VBP_ADMIN;
  var S = A.security || {};

  var DEFAULTS = {
    sessionTimeout: 30,        // minutes of no activity; 0 means never
    offerRememberMe: true,
    lockoutEnabled: true,
    lockoutAttempts: 5,
    lockoutMinutes: 15
  };

  A.store.registerDefaults('security', DEFAULTS);

  var TIMEOUTS = [
    { value: 0,   label: 'Never sign me out' },
    { value: 15,  label: 'After 15 minutes of no activity' },
    { value: 30,  label: 'After 30 minutes of no activity' },
    { value: 60,  label: 'After 1 hour of no activity' },
    { value: 120, label: 'After 2 hours of no activity' },
    { value: 480, label: 'After 8 hours of no activity' }
  ];

  /* ---- helpers -------------------------------------------------------- */

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function errText(e) {
    if (!e) return 'no reason given';
    return e.message || e.error_description || String(e);
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function when(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    var F = window.VBP_FORMAT || {};
    var day = F.date ? F.date(d, 'D MMMM YYYY') : d.toDateString();
    return day + ' at ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /* A labelled input inside one of the small inline forms. */
  function input(into, label, type, autocomplete) {
    var wrap = el('div', 'field');
    var id = 'sec_' + Math.random().toString(36).slice(2, 9);
    var lab = el('label', null, label);
    lab.setAttribute('for', id);
    var box = document.createElement('input');
    box.type = type || 'text';
    box.id = id;
    if (autocomplete) box.autocomplete = autocomplete;
    wrap.appendChild(lab);
    wrap.appendChild(box);
    into.appendChild(wrap);
    return box;
  }

  function say(node, msg, kind) {
    node.textContent = msg || '';
    node.className = 'sec-msg' + (kind ? ' ' + kind : '');
  }

  /* Check a password without disturbing the session that is open.

     Signing in again on the live client would replace the current
     session, and on an account with two factor enrolled it would drop it
     back to the unverified level half way through the page. A throwaway
     client that persists nothing answers the same question and leaves
     everything alone. */
  function passwordIsRight(ctx, email, password) {
    var cfg = ctx.cfg || {};
    if (!window.supabase || !window.supabase.createClient) {
      return Promise.reject(new Error('Could not check your password here.'));
    }
    var probe = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    return probe.auth.signInWithPassword({ email: email, password: password })
      .then(function (r) {
        /* Sign the throwaway session straight back out so it cannot be
           left lying around in memory any longer than the check needs. */
        try { probe.auth.signOut({ scope: 'local' }); } catch (e) {}
        return !r.error;
      });
  }

  /* Shared, because a second page now needs to ask the same question and
     two copies of a password check is one too many. Anything else that
     has to be certain who is at the keyboard uses this one. */
  A.passwordIsRight = passwordIsRight;

  /* ---- BUILD 94 · the security policy's week ---------------------------- */

  /* Lusaka's time, whatever the computer's clock is set to. */
  function lusaka(iso, withDay) {
    var d = new Date(iso);
    if (!iso || isNaN(d.getTime())) return '';
    var o = { timeZone: 'Africa/Lusaka', hour: '2-digit', minute: '2-digit' };
    if (withDay !== false) { o.day = 'numeric'; o.month = 'short'; }
    try { return d.toLocaleString('en-GB', o); } catch (e) { return d.toISOString().slice(0, 16).replace('T', ' '); }
  }
  function dayName(ymd) {
    var d = new Date(String(ymd) + 'T12:00:00Z');
    if (isNaN(d.getTime())) return String(ymd || '');
    try { return d.toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric' }); } catch (e) { return String(ymd); }
  }

  var VERDICT = {
    watching: { cls: 'csp-watch', head: 'Watching' },
    reports: { cls: 'csp-bad', head: 'Not clean yet' },
    no_card_payment: { cls: 'csp-watch', head: 'Waiting for a card payment' },
    clean: { cls: 'csp-ok', head: 'A clean week' }
  };

  /* What the verdict means, in the shop's words. */
  function verdictText(w) {
    var kept = Number(w.daysKept) || 0;
    var total = Number(w.total) || 0;
    switch (w.verdict) {
      case 'watching':
        return 'The reports have been kept for ' + kept + ' of the 7 days a clean week needs (since ' +
          lusaka(w.since) + ', Lusaka). Come back when the week is up.';
      case 'reports':
        return total + ' report' + (total === 1 ? '' : 's') + ' in the last 7 days, listed below. Each is something a browser ' +
          'would have refused if the whole policy were enforced. A clean week is 7 days without any.';
      case 'no_card_payment':
        return 'Nothing has been reported for 7 days. But no card payment has gone through Lenco\u2019s card window in ' +
          'Live mode this week, so the window and its 3-D Secure step have not been seen working under the policy. ' +
          'Wait for a customer\u2019s card payment, then look again.';
      case 'clean':
        if (w.lencoCardOn) {
          return 'Nothing has been reported for 7 days, and ' + w.cardPaymentsLivePaid + ' card payment' +
            (Number(w.cardPaymentsLivePaid) === 1 ? '' : 's') + ' went through Lenco\u2019s card window with the policy ' +
            'watching. The whole policy can now be enforced (the steps are below).';
        }
        /* Build 94: Lenco's window runs its script in this page, under this
           policy, so switching its cards on after enforcing would put it
           under a policy that never saw it. */
        return 'Nothing has been reported for 7 days. Card payments through Lenco are not switched on, so its window ' +
          'was not part of the week. The whole policy can now be enforced (the steps are below). Before switching ' +
          'Lenco\u2019s cards on later, delete CSP_ENFORCE in Netlify and deploy again, then enforce once more after ' +
          'a clean week with a card payment.';
      default:
        return '';
    }
  }

  function cspCard(host, sb) {
    var card = el('div', 'card csp-card');
    card.id = 'cspWeek';
    card.appendChild(el('h3', null, 'The security policy: the last 7 days'));
    card.appendChild(el('p', 'grp-note',
      'The website tells every browser what its pages may load and run. The part about scripts is enforced. The ' +
      'rest is watched: when a browser meets something the policy would refuse, it reports it here instead of ' +
      'refusing it. After a clean week, the whole policy can be enforced with one setting in Netlify.'));
    var body = el('div', 'csp-body');
    body.appendChild(el('p', 'grp-note', 'Reading the week\u2026'));
    card.appendChild(body);
    host.appendChild(card);

    Promise.resolve(sb.rpc('csp_week')).then(function (r) {
      if (r && r.error) throw r.error;
      paintWeek(body, (r && r.data) || {}, sb);
    }).catch(function (e) {
      body.innerHTML = '';
      var code = String((e && (e.code || e.status)) || '');
      if (code === 'PGRST202' || code === '404' || /could not find the function/i.test(errText(e))) {
        body.appendChild(el('p', 'csp-why', 'The reports are not kept yet: run supabase-limits.sql in Supabase (START-HERE.txt). ' +
          'Until then they are only in Netlify\u2019s function log (csp-report).'));
      } else if (code === '42501') {
        body.appendChild(el('p', 'csp-why', 'Only the owner, or a role with Settings ticked, can see the reports.'));
      } else {
        body.appendChild(el('p', 'csp-why', 'The week could not be read just now: ' + errText(e)));
      }
    });
  }

  function paintWeek(body, w, sb) {
    body.innerHTML = '';
    var v = VERDICT[w.verdict] || VERDICT.watching;
    var box = el('div', 'csp-verdict ' + v.cls);
    box.setAttribute('data-verdict', String(w.verdict || ''));
    box.appendChild(el('strong', null, v.head));
    box.appendChild(el('span', null, ' ' + verdictText(w)));
    body.appendChild(box);

    var days = el('ol', 'csp-days');
    (w.days || []).forEach(function (d) {
      var n = Number(d.reports) || 0;
      var li = el('li', n ? 'csp-day has' : 'csp-day');
      li.appendChild(el('span', 'csp-dn', dayName(d.day)));
      li.appendChild(el('span', 'csp-dc', String(n)));
      li.title = n + ' report' + (n === 1 ? '' : 's');
      days.appendChild(li);
    });
    body.appendChild(days);

    var facts = el('dl', 'bk-facts');
    function fact(k, val) { facts.appendChild(el('dt', null, k)); facts.appendChild(el('dd', null, val)); }
    fact('Kept since', lusaka(w.since) + ' (Lusaka)');
    fact('Card payments through Lenco this week', w.lencoCardOn
      ? (Number(w.cardPaymentsLivePaid) || 0) + ' paid in Live mode' +
        (Number(w.cardPaymentsPaid) > Number(w.cardPaymentsLivePaid) ? ', ' + (w.cardPaymentsPaid - w.cardPaymentsLivePaid) + ' in Test mode' : '') +
        ', of ' + (Number(w.cardPayments) || 0) + ' started'
      : 'not on offer (Lenco\u2019s cards are switched off)');
    var now = el('dd', null, '\u2014');
    facts.appendChild(el('dt', null, 'Netlify\u2019s setting, for the next deploy'));
    facts.appendChild(now);
    body.appendChild(facts);
    policyNow(sb, now);

    var kinds = w.kinds || [];
    if (kinds.length) {
      var t = el('table', 'csp-kinds');
      var hr = el('tr');
      ['Refused', 'From', 'On the page', 'Times', 'Last'].forEach(function (h) { hr.appendChild(el('th', null, h)); });
      t.appendChild(hr);
      kinds.forEach(function (k) {
        var tr = el('tr');
        tr.appendChild(el('td', null, String(k.directive || '?') + (k.enforced ? ' (blocked)' : '')));
        tr.appendChild(el('td', 'csp-wrap', String(k.blocked || '?') + (k.source ? ' \u00b7 from ' + k.source : '') +
          (k.sample ? ' \u00b7 \u201c' + k.sample + '\u201d' : '')));
        tr.appendChild(el('td', 'csp-wrap', String(k.page || '?')));
        tr.appendChild(el('td', null, String(k.n || 1)));
        tr.appendChild(el('td', null, lusaka(k.lastAt)));
        t.appendChild(tr);
      });
      var wrap = el('div', 'csp-table');
      wrap.appendChild(t);
      body.appendChild(wrap);
      body.appendChild(el('p', 'grp-note', 'A report about a browser extension or a visitor\u2019s own add-on is not kept: ' +
        'those say something about that visitor\u2019s browser, not about this website.'));
    }

    var how = el('details', 'csp-how');
    how.appendChild(el('summary', null, 'How to enforce the whole policy, and how to go back'));
    var ol = el('ol');
    ['When this card says \u201cA clean week\u201d: in Netlify, open Site configuration \u203a Environment variables.',
     'Add a variable named CSP_ENFORCE with the value on.',
     'Deploys \u203a Trigger deploy \u203a Deploy site. The build log says \u201cSecurity policy: ENFORCED\u201d.',
     'Run node tools/live-check.cjs with the shop\u2019s address: section 2 says the policy is enforced.',
     'Watch this card for a few days. A report marked (blocked) means a browser refused something.'].forEach(function (x) {
      ol.appendChild(el('li', null, x));
    });
    how.appendChild(ol);
    how.appendChild(el('p', 'grp-note', 'Back, if anything breaks (a customer cannot pay, a page looks wrong): delete ' +
      'CSP_ENFORCE in Netlify and deploy again. If that is not enough: set CSP_SCRIPTS to report, which puts everything back to ' +
      'report-only, scripts included, at the next deploy.'));
    body.appendChild(how);
  }

  /* What Netlify holds, as the health check reads it for an administrator. */
  function policyNow(sb, into) {
    Promise.resolve(sb.auth.getSession()).then(function (r) {
      var t = r && r.data && r.data.session && r.data.session.access_token;
      if (!t) return null;
      return fetch('/.netlify/functions/health', { headers: { Authorization: 'Bearer ' + t } })
        .then(function (res) { return res.ok ? res.json() : null; });
    }).then(function (h) {
      var words = { 'whole policy enforced': 'CSP_ENFORCE is on: the whole policy is enforced',
        'scripts enforced': 'the scripts part enforced, the rest watched (CSP_ENFORCE is not set)',
        'report-only': 'everything report-only (CSP_SCRIPTS = report)' };
      into.textContent = h && words[h.policy] ? words[h.policy] : 'not known (the health check did not answer)';
    }).catch(function () { into.textContent = 'not known (the health check did not answer)'; });
  }

  /* ---- the page -------------------------------------------------------- */

  A.registerSetting({
    key: 'security',
    title: 'Security',
    summary: 'Your login, two factor authentication, and who else can sign in.',
    render: function (host, ctx) {
      host.innerHTML = '';
      var sb = ctx.sb;
      var tell = ctx.tell || A.tell;
      var ask = ctx.ask || A.ask;
      var me = null;            // the signed in user
      var customerRules = {};   // password rules from Customer Accounts

      /* ============== your login ================================== */
      var loginCard = el('div', 'card');
      loginCard.appendChild(el('h3', null, 'Your login'));
      loginCard.appendChild(el('p', 'grp-note',
        'The email and password you use to open this admin. Changing either ' +
        'asks for your current password first.'));

      var whoRow = el('div', 'sys-row');
      whoRow.appendChild(el('span', 'sys-label', 'Signed in as'));
      var whoVal = el('span', 'sys-value', 'Reading…');
      whoRow.appendChild(whoVal);
      loginCard.appendChild(whoRow);

      var lastRow = el('div', 'sys-row');
      lastRow.appendChild(el('span', 'sys-label', 'This sign in began'));
      var lastVal = el('span', 'sys-value', '—');
      lastRow.appendChild(lastVal);
      loginCard.appendChild(lastRow);

      var loginBtns = el('div', 'row');
      var emailBtn = el('button', 'btn btn-out btn-sm', 'Change email');
      emailBtn.type = 'button';
      var pwBtn = el('button', 'btn btn-out btn-sm', 'Change password');
      pwBtn.type = 'button';
      loginBtns.appendChild(emailBtn);
      loginBtns.appendChild(pwBtn);
      loginCard.appendChild(loginBtns);

      var emailForm = el('div', 'sec-form hide');
      var pwForm = el('div', 'sec-form hide');
      loginCard.appendChild(emailForm);
      loginCard.appendChild(pwForm);
      host.appendChild(loginCard);

      /* --- change email --- */
      (function () {
        emailForm.appendChild(el('h4', null, 'Change the email you sign in with'));
        var cur = input(emailForm, 'Your current password', 'password', 'current-password');
        var next = input(emailForm, 'New email address', 'email', 'email');
        var msg = el('p', 'sec-msg');
        emailForm.appendChild(msg);
        var row = el('div', 'row');
        var go = el('button', 'btn btn-gold btn-sm', 'Change email');
        go.type = 'button';
        var no = el('button', 'btn btn-out btn-sm', 'Cancel');
        no.type = 'button';
        row.appendChild(go); row.appendChild(no);
        emailForm.appendChild(row);

        emailBtn.addEventListener('click', function () {
          pwForm.classList.add('hide');
          emailForm.classList.toggle('hide');
          if (!emailForm.classList.contains('hide')) cur.focus();
        });
        no.addEventListener('click', function () {
          emailForm.classList.add('hide'); cur.value = ''; next.value = ''; say(msg, '');
        });

        go.addEventListener('click', function () {
          var address = String(next.value || '').trim();
          if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
            say(msg, 'That does not look like an email address.', 'err'); return;
          }
          if (!cur.value) { say(msg, 'Enter your current password.', 'err'); return; }
          go.disabled = true;
          say(msg, 'Checking…');
          passwordIsRight(ctx, me.email, cur.value).then(function (right) {
            if (!right) { go.disabled = false; say(msg, 'That password is not right.', 'err'); return; }
            return sb.auth.updateUser({ email: address }).then(function (r) {
              go.disabled = false;
              if (r.error) { say(msg, errText(r.error), 'err'); return; }
              cur.value = ''; next.value = '';
              say(msg, '');
              emailForm.classList.add('hide');
              /* Supabase will not move the login until the address is
                 confirmed, and says so in a mail to both. Anything less
                 than that would let a typo lock the owner out. */
              tell('A confirmation link has been sent to ' + address + '. Your login stays ' +
                   'as it is until you open that link. Check the new address, and the old ' +
                   'one too - Supabase writes to both.',
                { title: 'Almost done' });
            });
          }).catch(function (e) {
            go.disabled = false;
            say(msg, errText(e), 'err');
          });
        });
      })();

      /* --- change password --- */
      (function () {
        pwForm.appendChild(el('h4', null, 'Change your password'));
        var cur = input(pwForm, 'Your current password', 'password', 'current-password');
        var a = input(pwForm, 'New password', 'password', 'new-password');
        var b = input(pwForm, 'New password again', 'password', 'new-password');
        var rule = el('p', 'count');
        pwForm.appendChild(rule);
        var msg = el('p', 'sec-msg');
        pwForm.appendChild(msg);
        var row = el('div', 'row');
        var go = el('button', 'btn btn-gold btn-sm', 'Change password');
        go.type = 'button';
        var no = el('button', 'btn btn-out btn-sm', 'Cancel');
        no.type = 'button';
        row.appendChild(go); row.appendChild(no);
        pwForm.appendChild(row);

        function refreshRule() {
          rule.textContent = S.passwordRule ? S.passwordRule(customerRules) : '';
        }
        refreshRule();

        a.addEventListener('input', function () {
          if (!a.value) { refreshRule(); return; }
          var bad = S.passwordProblem ? S.passwordProblem(a.value, customerRules) : '';
          rule.textContent = bad || 'That will do.';
        });

        pwBtn.addEventListener('click', function () {
          emailForm.classList.add('hide');
          pwForm.classList.toggle('hide');
          refreshRule();
          if (!pwForm.classList.contains('hide')) cur.focus();
        });
        no.addEventListener('click', function () {
          pwForm.classList.add('hide');
          cur.value = ''; a.value = ''; b.value = ''; say(msg, ''); refreshRule();
        });

        go.addEventListener('click', function () {
          var bad = S.passwordProblem ? S.passwordProblem(a.value, customerRules) : '';
          if (bad) { say(msg, bad, 'err'); return; }
          if (a.value !== b.value) { say(msg, 'The two new passwords are not the same.', 'err'); return; }
          if (!cur.value) { say(msg, 'Enter your current password.', 'err'); return; }
          if (cur.value === a.value) { say(msg, 'That is the password you already have.', 'err'); return; }

          go.disabled = true;
          say(msg, 'Checking…');
          passwordIsRight(ctx, me.email, cur.value).then(function (right) {
            if (!right) { go.disabled = false; say(msg, 'That password is not right.', 'err'); return; }
            return sb.auth.updateUser({ password: a.value }).then(function (r) {
              go.disabled = false;
              if (r.error) { say(msg, errText(r.error), 'err'); return; }
              cur.value = ''; a.value = ''; b.value = '';
              pwForm.classList.add('hide');
              say(msg, '');
              return ask('Your password is changed. Sign out every other device as well? ' +
                         'Anyone still signed in elsewhere with the old password stays signed in ' +
                         'until you do.',
                { title: 'Password changed', okText: 'Sign the others out', cancelText: 'Not now' })
                .then(function (yes) {
                  if (!yes) return;
                  return signOutOthers();
                });
            });
          }).catch(function (e) {
            go.disabled = false;
            say(msg, errText(e), 'err');
          });
        });
      })();

      /* ============== two factor =================================== */
      var mfaCard = el('div', 'card');
      mfaCard.appendChild(el('h3', null, 'Two factor authentication'));
      mfaCard.appendChild(el('p', 'grp-note',
        'A six digit code from an app on your phone, on top of your password. ' +
        'Somebody who learns your password still cannot sign in without your phone. ' +
        'Use Google Authenticator, Microsoft Authenticator, Authy, or any app of that kind.'));

      var mfaRow = el('div', 'sys-row');
      mfaRow.appendChild(el('span', 'sys-label', 'Status'));
      var mfaVal = el('span', 'sys-value', 'Reading…');
      mfaRow.appendChild(mfaVal);
      mfaCard.appendChild(mfaRow);

      var mfaBtns = el('div', 'row');
      var setupBtn = el('button', 'btn btn-gold btn-sm', 'Set up two factor');
      setupBtn.type = 'button';
      setupBtn.classList.add('hide');
      var offBtn = el('button', 'btn btn-out btn-sm', 'Turn two factor off');
      offBtn.type = 'button';
      offBtn.classList.add('hide');
      mfaBtns.appendChild(setupBtn);
      mfaBtns.appendChild(offBtn);
      mfaCard.appendChild(mfaBtns);

      var mfaForm = el('div', 'sec-form hide');
      mfaCard.appendChild(mfaForm);
      host.appendChild(mfaCard);

      var pendingFactor = null;

      /* Whether this account must keep two-factor (build 76: the owner,
         and any role that can open Settings, Orders or Subscribers).
         Turning it off would be turning off the only way the database
         lets this person in, so the button is not offered. A database
         from before build 76 has no such rule and the answer is no. */
      var required = false;
      var isOwner = false;
      var asked = Promise.resolve(sb.rpc('admin_gate')).then(function (r) {
        var g = r && !r.error && r.data;
        if (typeof g === 'string') { try { g = JSON.parse(g); } catch (e) { g = null; } }
        required = !!(g && g.required);
        isOwner = !!(g && g.owner);
      }, function () {});

      /* ============== two factor for everybody (build 93, D9) =========
         The owner's switch. Off until switched on; kept by the database
         (staff_security, supabase-accounts.sql), which is what enforces it. */
      var allCard = el('div', 'card hide sec-all');
      allCard.appendChild(el('h3', null, 'Two factor for everybody on the staff'));
      allCard.appendChild(el('p', 'grp-note',
        'Two factor is always required of the owner, and of every role that can open Settings, ' +
        'Orders, Subscribers or Fraud & Risk. Switched on here, everybody else needs it too, ' +
        'chat-only roles included: at their next sign-in they are asked to set it up, and until ' +
        'they have, the database lets them do nothing.'));
      var allRow = el('div', 'sys-row');
      allRow.appendChild(el('span', 'sys-label', 'For everybody'));
      var allVal = el('span', 'sys-value', 'Reading…');
      allRow.appendChild(allVal);
      allCard.appendChild(allRow);
      var allBtns = el('div', 'row');
      var allBtn = el('button', 'btn btn-out btn-sm', 'Switch it on');
      allBtn.type = 'button';
      allBtns.appendChild(allBtn);
      allCard.appendChild(allBtns);
      host.appendChild(allCard);
      var allOn = false;
      function paintAll() {
        allVal.textContent = allOn ? '✓ On: everybody on the staff signs in with a code'
                                   : 'Off: only the roles above must use it';
        allBtn.textContent = allOn ? 'Switch it off' : 'Switch it on';
      }
      asked.then(function () {
        if (!isOwner) return;
        return Promise.resolve(sb.from('staff_security').select('two_factor_all').eq('id', 1).maybeSingle())
          .then(function (r) {
            if (!r || r.error) return;          // supabase-accounts.sql not run yet: nothing to show
            allOn = !!(r.data && r.data.two_factor_all);
            allCard.classList.remove('hide');
            paintAll();
          });
      }).catch(function () {});
      allBtn.addEventListener('click', function () {
        var to = !allOn;
        ask(to ? 'Require two factor of everybody on the staff? Anybody who has not set it up is asked ' +
                 'to at their next sign-in, and can do nothing in the admin until they have.'
               : 'Go back to requiring two factor only of the owner and the roles that can open ' +
                 'Settings, Orders, Subscribers or Fraud & Risk?',
          { title: to ? 'Two factor for everybody' : 'Two factor for some', okText: to ? 'Switch it on' : 'Switch it off' })
          .then(function (yes) {
            if (!yes) return;
            return Promise.resolve(sb.rpc('staff_security_set', { p_two_factor_all: to })).then(function (r) {
              var d = r && r.data;
              if (r && r.error) throw r.error;
              if (!d || d.ok !== true) throw new Error('Only the owner, signed in with two factor, can change this.');
              allOn = !!d.twoFactorAll;
              paintAll();
            });
          })
          .catch(function (e) { tell(errText(e), { title: 'That did not change' }); });
      });

      function paintMfa(list) {
        if (list.length) {
          mfaVal.className = 'sys-value sys-ok';
          mfaVal.textContent = required
            ? '✓ On — required for your account, and asked for every time you sign in'
            : '✓ On — a code is required every time you sign in';
          setupBtn.classList.add('hide');
          offBtn.classList[required ? 'add' : 'remove']('hide');
        } else {
          mfaVal.className = 'sys-value sys-warn';
          mfaVal.textContent = '! Off — your password is the only thing protecting the shop';
          setupBtn.classList.remove('hide');
          offBtn.classList.add('hide');
        }
      }

      function refreshMfa() {
        return asked.then(function () { return S.factors(sb); }).then(paintMfa);
      }

      setupBtn.addEventListener('click', function () {
        mfaForm.innerHTML = '';
        mfaForm.classList.remove('hide');
        mfaForm.appendChild(el('p', 'count', 'Setting up…'));

        sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Vaultique admin' })
          .then(function (r) {
            if (r.error) throw r.error;
            pendingFactor = r.data.id;
            var totp = r.data.totp || {};
            mfaForm.innerHTML = '';
            mfaForm.appendChild(el('h4', null, 'Scan this with your authenticator app'));

            if (totp.qr_code) {
              var img = document.createElement('img');
              img.className = 'sec-qr';
              img.alt = 'QR code for setting up two factor authentication';
              img.src = totp.qr_code;
              mfaForm.appendChild(img);
            }

            mfaForm.appendChild(el('p', 'count',
              'Cannot scan it? Type this into the app by hand instead:'));
            var code = el('p', 'sec-secret', totp.secret || '');
            mfaForm.appendChild(code);

            var box = input(mfaForm, 'Now enter the six digit code the app shows', 'text');
            box.setAttribute('inputmode', 'numeric');
            box.setAttribute('autocomplete', 'one-time-code');
            box.maxLength = 7;

            var msg = el('p', 'sec-msg');
            mfaForm.appendChild(msg);

            var row = el('div', 'row');
            var go = el('button', 'btn btn-gold btn-sm', 'Confirm');
            go.type = 'button';
            var no = el('button', 'btn btn-out btn-sm', 'Cancel');
            no.type = 'button';
            row.appendChild(go); row.appendChild(no);
            mfaForm.appendChild(row);
            box.focus();

            function cancel() {
              /* An enrolment nobody confirmed is not protection, and
                 leaving it behind would clutter the account with factors
                 that never worked. */
              if (pendingFactor) {
                sb.auth.mfa.unenroll({ factorId: pendingFactor }).catch(function () {});
                pendingFactor = null;
              }
              mfaForm.classList.add('hide');
              mfaForm.innerHTML = '';
            }
            no.addEventListener('click', cancel);

            go.addEventListener('click', function () {
              var typed = String(box.value || '').replace(/\s/g, '');
              if (!/^\d{6}$/.test(typed)) {
                say(msg, 'The code is six digits.', 'err'); return;
              }
              go.disabled = true;
              say(msg, 'Checking…');
              sb.auth.mfa.challenge({ factorId: pendingFactor }).then(function (c) {
                if (c.error) throw c.error;
                return sb.auth.mfa.verify({
                  factorId: pendingFactor, challengeId: c.data.id, code: typed
                });
              }).then(function (r) {
                go.disabled = false;
                if (r.error) { say(msg, errText(r.error), 'err'); return; }
                pendingFactor = null;
                mfaForm.classList.add('hide');
                mfaForm.innerHTML = '';
                return refreshMfa().then(function () {
                  return tell('Two factor is on. From now on, signing in asks for a code ' +
                              'from your phone as well as your password. Keep the app - ' +
                              'without it you would need Supabase to let you back in.',
                    { title: 'Two factor is on' });
                });
              }).catch(function (e) {
                go.disabled = false;
                say(msg, errText(e), 'err');
              });
            });
          })
          .catch(function (e) {
            mfaForm.innerHTML = '';
            mfaForm.appendChild(el('p', 'err-txt', 'Two factor could not be set up: ' + errText(e)));
          });
      });

      offBtn.addEventListener('click', function () {
        /* BUILD 93 · the password first, as for changing the email address
           or the password: somebody who finds this admin open on a desk
           cannot take two factor off. */
        ask('Turn two factor off? Your password becomes the only thing between anyone ' +
            'and the whole shop, including the bank details.',
          { title: 'Turn two factor off?', danger: true, okText: 'Turn it off',
            input: { label: 'Your password, to confirm', type: 'password' } })
          .then(function (pw) {
            if (!pw) return;
            return Promise.resolve(sb.auth.getSession()).then(function (r) {
              var u = r && r.data && r.data.session && r.data.session.user;
              return passwordIsRight(ctx, (u && u.email) || '', pw);
            }).then(function (right) {
              if (!right) return tell('That password is not right. Two factor is still on.', { title: 'Not turned off' });
              return S.factors(sb).then(function (list) {
                if (!list.length) return refreshMfa();
                return sb.auth.mfa.unenroll({ factorId: list[0].id }).then(function (r) {
                  if (r.error) throw r.error;
                  return refreshMfa();
                });
              });
            });
          })
          .catch(function (e) { tell(errText(e), { title: 'That did not work' }); });
      });

      /* ============== devices ====================================== */
      var devCard = el('div', 'card');
      devCard.appendChild(el('h3', null, 'This device, and the others'));
      devCard.appendChild(el('p', 'grp-note',
        'A list of every device signed in is not something a web page can be told - ' +
        'only a key that can read and write your entire database could ask, and that ' +
        'key has no business being on the website. So this shows the session it can ' +
        'honestly see, and offers the button the list would have been for.'));

      var expRow = el('div', 'sys-row');
      expRow.appendChild(el('span', 'sys-label', 'This session'));
      var expVal = el('span', 'sys-value', '—');
      expRow.appendChild(expVal);
      devCard.appendChild(expRow);

      var remRow = el('div', 'sys-row');
      remRow.appendChild(el('span', 'sys-label', 'On this device'));
      var remVal = el('span', 'sys-value', '—');
      remRow.appendChild(remVal);
      devCard.appendChild(remRow);

      var devBtns = el('div', 'row');
      var othersBtn = el('button', 'btn btn-out btn-sm', 'Sign out every other device');
      othersBtn.type = 'button';
      devBtns.appendChild(othersBtn);
      devCard.appendChild(devBtns);
      host.appendChild(devCard);

      function signOutOthers() {
        /* BUILD 93 · the database first (supabase-accounts.sql): every other
           sign-in of this account loses the admin at once, not when its hour
           runs out. Then Supabase ends them for good. A database without
           that file has no such question, and the second step is all. */
        return Promise.resolve(sb.rpc('staff_sign_out_others')).catch(function () {}).then(function () {
          return sb.auth.signOut({ scope: 'others' });
        }).then(function (r) {
          if (r && r.error) throw r.error;
          return tell('Every other device has been signed out. This one is still signed in.',
            { title: 'Done' });
        }).catch(function (e) {
          return tell('That did not work: ' + errText(e), { title: 'Still signed in' });
        });
      }

      othersBtn.addEventListener('click', function () {
        ask('Sign out every device except this one? Anyone signed in elsewhere - ' +
            'another phone, another computer - will have to sign in again.',
          { title: 'Sign the others out?', okText: 'Sign them out' })
          .then(function (yes) { if (yes) return signOutOthers(); });
      });

      /* ============== BUILD 94 · the security policy's week ========
         The website tells every browser what its pages may load and run
         (the Content Security Policy, tools/build-site.cjs). The part about
         scripts is enforced; the rest is watched, and what a browser would
         have refused is reported (netlify/functions/csp-report.js) and
         kept seven days (supabase-limits.sql, csp_week). This card shows
         the week and says when it has been clean: the evidence for
         enforcing the whole policy with one Netlify setting, CSP_ENFORCE.
         It only reads. */
      cspCard(host, sb);

      /* ============== who else signs in ============================
         This card used to be the whole of it: a list of administrators,
         a button to add one, and a second, separate kind of person
         hired to answer chats who signed in somewhere else entirely.

         There is one kind of person now. Everybody signs in here, and
         what they can do comes from their role. That is a bigger job
         than a card on the Security page, so it has a page of its own
         and this points at it. */
      var admCard = el('div', 'card');
      admCard.appendChild(el('h3', null, 'Who else signs in'));
      admCard.appendChild(el('p', 'grp-note',
        'Everybody who works here signs in on this page, and their role decides ' +
        'what they can open. Create them, change a role, reset a password or ' +
        'switch somebody off in Users & Roles.'));
      var admGo = el('button', 'btn btn-out btn-sm', 'Open Users & Roles');
      admGo.type = 'button';
      admGo.addEventListener('click', function () { ctx.navigate('settings', 'users'); });
      admCard.appendChild(admGo);
      host.appendChild(admCard);

      /* ============== the saved settings =========================== */
      /* Everything above acts immediately. Only this last group is a form
         with a save bar, so the bar belongs at the bottom of the page. */
      ctx.ui.form(host, {
        key: 'security',
        savedMessage: 'Saved ✓ — takes effect the next time you sign in',
        groups: [
          {
            title: 'Signing in',
            note: 'How this admin behaves while you are using it.',
            fields: [
              { type: 'select', name: 'sessionTimeout', label: 'Sign me out automatically',
                options: TIMEOUTS,
                hint: 'A shared or shop-floor computer should not stay signed in. ' +
                      'Moving the mouse or typing counts as activity.' },
              { type: 'toggle', name: 'offerRememberMe', label: 'Offer "keep me signed in"',
                hint: 'When off, closing the browser always signs you out.' },
              { type: 'toggle', name: 'lockoutEnabled', label: 'Slow down repeated failed sign-ins',
                hint: 'After several wrong passwords, this device has to wait before trying ' +
                      'again. It stops somebody guessing at your own counter. It does not ' +
                      'stop a real attacker, who would simply use another browser - ' +
                      'Supabase limits sign-in attempts on its own side, and that is the ' +
                      'part that does.' },
              { type: 'number', name: 'lockoutAttempts', label: 'Wrong passwords allowed',
                half: true, min: 3, max: 20,
                showIf: function (v) { return !!v.lockoutEnabled; } },
              { type: 'number', name: 'lockoutMinutes', label: 'Then wait this many minutes',
                half: true, min: 1, max: 120,
                showIf: function (v) { return !!v.lockoutEnabled; } }
            ]
          }
        ]
      });

      /* ============== fill in what needs the server ================ */

      A.store.load('customer-accounts').then(function (v) { customerRules = v || {}; })
        .catch(function () {});

      sb.auth.getSession().then(function (r) {
        var session = r.data && r.data.session;
        me = (session && session.user) || null;
        whoVal.textContent = (me && me.email) || 'Not signed in';
        lastVal.textContent = me && me.last_sign_in_at
          ? when(me.last_sign_in_at) : '—';
        if (session && session.expires_at) {
          expVal.textContent = 'Expires ' + when(new Date(session.expires_at * 1000).toISOString());
        }
        remVal.textContent = S.remembering && S.remembering()
          ? 'Stays signed in when the browser closes'
          : 'Signed out when the browser closes';
      });

      refreshMfa();
    }
  });
})();
