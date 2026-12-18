/* =====================================================================
   Vaultique Boutique Point - Admin > Settings > Emails (build 102)
   ---------------------------------------------------------------------
   "Add sections to edit newsletter or any other email/messages in
   settings" - "All, even automated ones should be editable".

   Every email the website sends, to customers and to the shop, each
   folded under its own name: the subject, the message, the placeholders
   it can fill in, how it will read (made by the same code that sends it,
   assets/admin/emails.js, with made-up details), and a button that sends a
   test of what is SAVED to an address of your choosing.

   An empty box means the original words, shown in grey: nothing changes
   until somebody types something and saves. "Start from the current
   words" puts the grey words in the box to change; "Back to the original
   words" empties it again.

   BUILD 104 · Each order email that goes to a customer has two more
   boxes, the title and the line shown on the customer's phone; each
   step's email (the group "each step of a delivery") can be switched
   off; the steps' names, as customers read them on their order page,
   are in that group too; and so is the switch for every phone message
   about orders. An empty box means the original words, as above.

   What is written elsewhere, and stays there:
     The newsletter's own emails   Settings > Newsletter (the welcome, the
                                   newsletter itself, asking somebody back)
     WhatsApp messages             Settings > Notifications
     Password reset, and the       Supabase, Authentication > Emails: they
     sign-up email when the        are Supabase's own, sent by Supabase
     website's key is not set
   ===================================================================== */
(function () {
  'use strict';
  if (!window.VBP_ADMIN) return;

  var A = window.VBP_ADMIN;
  var E = window.VBP_EMAILS;
  if (!E) return;

  var DEFAULTS = {};
  E.LIST.forEach(function (e) {
    var w = E.where(e.id);
    if (w.key !== 'emails') return;
    DEFAULTS[w.subject] = '';
    DEFAULTS[w.body] = '';
    /* build 104 */
    if (w.pushTitle) { DEFAULTS[w.pushTitle] = ''; DEFAULTS[w.pushText] = ''; }
    if (w.on) DEFAULTS[w.on] = true;
  });
  (E.STEPS || []).forEach(function (st) { DEFAULTS[st.field] = ''; });
  if (E.STEPS) DEFAULTS.orderPhones = true;
  A.store.registerDefaults('emails', DEFAULTS);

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

  /* ---------------------------------------------------------------
     One email's two boxes, for any Settings page that keeps them.
     --------------------------------------------------------------- */
  function fieldsFor(id) {
    var e = E.find(id);
    var w = E.where(id);
    var rows = Math.min(16, Math.max(5, String(e.body).split('\n').length + 2));
    var out = [];
    /* build 104: a step's email can be switched off, with its phone message. */
    if (w.on) {
      out.push({ type: 'toggle', name: w.on, label: 'Send this one, by email and to the phone',
                 hint: 'Off: customers still see the step on their order page, but are not emailed or sent it to their phone.' });
    }
    out.push(
      { type: 'text', name: w.subject, label: 'Subject', maxLength: E.SUBJECT_MAX,
        placeholder: e.subject },
      { type: 'textarea', name: w.body, label: 'The message', rows: rows, maxLength: E.BODY_MAX,
        placeholder: e.body,
        hint: 'Leave empty to use the words shown in grey.' });
    /* build 104: the same news on the customer's phone, for the phones they
       asked to be told on (Account › Notifications). */
    if (w.pushTitle) {
      out.push(
        { type: 'text', name: w.pushTitle, label: 'On the phone: the title', maxLength: E.PUSH_TITLE_MAX,
          placeholder: e.push.title },
        { type: 'text', name: w.pushText, label: 'On the phone: the line under it', maxLength: E.PUSH_TEXT_MAX,
          placeholder: e.push.text,
          hint: 'One line each, shown on the customer’s phone, even when it is locked: keep anything private out of it. ' +
                'Leave empty for the words in grey.' });
    }
    return out;
  }

  /* What is wrong with the boxes of these emails, for a form's validate. */
  function validate(ids, values, problem) {
    ids.forEach(function (id) {
      var w = E.where(id);
      E.check(id, values[w.subject], values[w.body]).forEach(function (p) {
        problem(p.field === 'subject' ? w.subject : w.body, p.say);
      });
      if (w.pushTitle && E.checkPush) {
        E.checkPush(id, values[w.pushTitle], values[w.pushText]).forEach(function (p) {
          problem(p.field === 'pushTitle' ? w.pushTitle : w.pushText, p.say);
        });
      }
    });
  }
  /* build 104: the steps' names, each one line, without { } or [[ ]]. */
  function validateSteps(values, problem) {
    (E.STEPS || []).forEach(function (st) {
      var v = String(values[st.field] == null ? '' : values[st.field]);
      if (!v.trim()) return;
      if (/[\r\n]/.test(v)) problem(st.field, 'A step’s name is one line.');
      else if (v.trim().length > E.STEP_NAME_MAX) problem(st.field, 'A step’s name can be ' + E.STEP_NAME_MAX + ' characters at most.');
      else if (/[{}]|\[\[|\]\]/.test(v)) problem(st.field, 'A step’s name is shown as it is: it cannot hold { }, [[ or ]].');
    });
  }

  /* The shop's name and signature, for the preview. */
  var shopName = 'Vaultique Boutique Point';
  var signature = '';
  function loadShop() {
    return Promise.all([
      A.store.load('general').catch(function () { return {}; }),
      A.store.load('notifications').catch(function () { return {}; })
    ]).then(function (r) {
      shopName = (r[0] && r[0].businessName) || 'Vaultique Boutique Point';
      signature = (r[1] && r[1].signature) || '';
    });
  }

  /* How it will read, as text: the subject, the words, the line always
     added, and the signature. */
  function preview(id, values) {
    var e = E.find(id);
    var w = E.where(id);
    var sample = E.sample(id);
    sample.shop = shopName;
    /* build 104: {step} as the shop names that step. */
    if (sample.step && E.STEPS) {
      E.STEPS.forEach(function (st) {
        if (st.words === sample.step) sample.step = E.stepName(st.kind, values);
      });
    }
    var r = E.render(id, sample, { subject: values[w.subject], body: values[w.body] });
    var text = r.text;
    if (e.after) text += '\n\n' + e.after;
    if (!e.unsigned) text += '\n\n' + (String(signature).trim() ? signature : shopName);
    var phone = w.pushTitle ? E.renderPush(id, sample, { title: values[w.pushTitle], text: values[w.pushText] }) : null;
    return { subject: r.subject, text: text, problems: r.problems, phone: phone };
  }

  /* The address tests go to: one box for the whole page, filled with the
     address of whoever is signed in. */
  var testTo = { value: '' };
  function myAddress(ctx) {
    return Promise.resolve(ctx && ctx.sb && ctx.sb.auth.getSession()).then(function (r) {
      var s = r && r.data && r.data.session;
      return (s && s.user && s.user.email) || '';
    }).catch(function () { return ''; });
  }

  function sendTest(ctx, id, to, msg, btn) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      msg.textContent = 'Enter the address to send the test to, at the top of the page.';
      msg.className = 'sec-msg err';
      return;
    }
    btn.disabled = true;
    msg.textContent = 'Sending…';
    msg.className = 'sec-msg';
    /* The website sends what is SAVED, as the real one would be: a test of
       words still on the screen would prove nothing about the shop that is
       running. */
    Promise.resolve(ctx.sb.auth.getSession()).then(function (r) {
      var session = r && r.data && r.data.session;
      if (!session) throw new Error('You are not signed in.');
      return fetch('/.netlify/functions/send-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
        body: JSON.stringify({ kind: 'template', id: id, to: to })
      });
    }).then(function (res) {
      return res.json().catch(function () { throw new Error('The mail sender did not answer properly.'); });
    }).then(function (out) {
      btn.disabled = false;
      if (out.sent) {
        msg.textContent = 'Sent, as saved, with made-up details. Check ' + to + ', including the junk folder.';
        msg.className = 'sec-msg ok';
        return;
      }
      msg.textContent = out.error || 'It did not send.';
      msg.className = 'sec-msg err';
    }).catch(function (e) {
      btn.disabled = false;
      msg.textContent = errText(e) + ' If you are not on your live website address, the sender is not there to answer.';
      msg.className = 'sec-msg err';
    });
  }

  /* Under one email's boxes: its placeholders, the two buttons, how it
     will read, and the test. */
  function extras(host, id, form, ctx) {
    var w = E.where(id);
    var e = E.find(id);
    /* Under the last of its boxes (build 104: the phone's line, when it has one). */
    var box = host.querySelector('#f_' + (w.pushText || w.body));
    var field = box && box.closest ? box.closest('.field') : null;
    if (!field || !field.parentNode) return null;

    var wrap = el('div', 'mail-extras');
    wrap.setAttribute('data-email', id);

    var keys = el('div', 'mail-keys');
    keys.appendChild(el('p', 'grp-note', 'It can fill in:'));
    var ul = el('ul', 'mail-key-list');
    E.keysOf(id).forEach(function (k) {
      var li = el('li');
      var code = el('code', null, '{' + k.k + '}');
      li.appendChild(code);
      li.appendChild(document.createTextNode(' ' + k.say));
      ul.appendChild(li);
    });
    keys.appendChild(ul);
    if (e.need) {
      Object.keys(e.need).forEach(function (k) {
        keys.appendChild(el('p', 'grp-note', 'It must keep {' + k + '}: ' + e.need[k] + '.'));
      });
    }
    wrap.appendChild(keys);

    var row = el('div', 'row');
    var start = el('button', 'btn btn-out btn-sm mail-start', 'Start from the current words');
    start.type = 'button';
    var back = el('button', 'btn btn-out btn-sm mail-back', 'Back to the original words');
    back.type = 'button';
    row.appendChild(start);
    row.appendChild(back);
    wrap.appendChild(row);

    wrap.appendChild(el('p', 'grp-note mail-how', 'How it will read, with made-up details:'));
    var pv = el('pre', 'wa-preview mail-preview');
    wrap.appendChild(pv);

    var testRow = el('div', 'row');
    var test = el('button', 'btn btn-out btn-sm mail-test', 'Send me a test of this one');
    test.type = 'button';
    testRow.appendChild(test);
    wrap.appendChild(testRow);
    var msg = el('p', 'sec-msg');
    wrap.appendChild(msg);

    field.parentNode.insertBefore(wrap, field.nextSibling);

    /* build 104: and how it will show on the customer's phone. */
    var pvPhone = null;
    if (w.pushTitle) {
      wrap.insertBefore(el('p', 'grp-note mail-how', 'On the customer’s phone:'), testRow);
      pvPhone = el('pre', 'wa-preview mail-preview mail-phone');
      wrap.insertBefore(pvPhone, testRow);
    }
    var names = [w.subject, w.body].concat(w.pushTitle ? [w.pushTitle, w.pushText] : []);
    var originals = {};
    originals[w.subject] = e.subject;
    originals[w.body] = e.body;
    if (w.pushTitle) { originals[w.pushTitle] = e.push.title; originals[w.pushText] = e.push.text; }
    function draw() {
      var v = form.values();
      var p = preview(id, v);
      pv.textContent = 'Subject: ' + p.subject + '\n\n' + p.text;
      if (pvPhone && p.phone) pvPhone.textContent = p.phone.title + '\n' + p.phone.text;
      var custom = names.some(function (n) { return String(v[n] || '').trim(); });
      back.disabled = !custom;
      start.disabled = names.every(function (n) { return String(v[n] || '').trim(); });
    }
    start.addEventListener('click', function () {
      var v = form.values();
      names.forEach(function (n) { if (!String(v[n] || '').trim()) form.set(n, originals[n]); });
      draw();
      var b = host.querySelector('#f_' + w.body);
      if (b) b.focus();
    });
    back.addEventListener('click', function () {
      names.forEach(function (n) { form.set(n, ''); });
      draw();
    });
    test.addEventListener('click', function () {
      if (form.isDirty()) {
        msg.textContent = 'Save your changes first: the test is sent as saved.';
        msg.className = 'sec-msg err';
        return;
      }
      sendTest(ctx, id, String(testTo.value || '').trim(), msg, test);
    });
    draw();
    return draw;
  }

  /* For Settings > Newsletter, and anything else keeping an email's words. */
  A.emailEditor = { fieldsFor: fieldsFor, validate: validate, extras: extras, loadShop: loadShop,
                    preview: preview, testTo: testTo, myAddress: myAddress };

  /* ---------------------------------------------------------------
     The page
     --------------------------------------------------------------- */
  var HERE = E.LIST.filter(function (e) { return E.where(e.id).key === 'emails'; });

  function groupsOfPage() {
    var out = [{
      title: 'Every email, in your words',
      note: 'Each email the website sends is below, under its name: press Show to change it. An empty box sends the ' +
            'words shown in grey, which are what the website has always sent. A word in curly brackets, like {ref}, is ' +
            'filled in for each email (each email lists the ones it can fill in), and {shop} is your shop’s name. ' +
            'A part in double square brackets, like [[ (reference {refund_ref})]], is left out when what is inside it ' +
            'has nothing to put in it. A blank line starts a new paragraph. Your signature from Settings › Notifications ' +
            'is added at the end, as now. Like your other settings, these words are kept where anyone who looks can ' +
            'read them, so never put a password, a key or anybody’s private details in them.',
      fields: [
        { type: 'note', label: 'Written elsewhere',
          text: 'The newsletter’s own emails (the welcome, the newsletter itself, and asking somebody back): Settings › ' +
                'Newsletter. The WhatsApp messages about an order: Settings › Notifications. The chat’s own words, and ' +
                'the notifications it sends by itself (to a customer when you reply, and to your team): Settings › ' +
                'Live Chat. The password reset email ' +
                '(and the sign-up email, if the website’s service key is not set in Netlify) are Supabase’s own: ' +
                'Supabase › Authentication › Emails.' },
        { type: 'note', label: 'Never changed here, on purpose',
          text: 'A TEST payment’s emails and “[TEST]” in their subjects (a test must never read like a receipt); ' +
                '“[CHECK STOCK]” and the warning on a payment that came in late; the one-press way to stop alerts; ' +
                'who each email goes to, and when.' }
      ]
    }];
    E.GROUPS.forEach(function (g) {
      var list = HERE.filter(function (e) { return e.group === g.id; });
      if (!list.length) return;
      out.push({ title: g.title, note: g.note, fields: g.id === 'tracking' ? trackingFields() : [] });
      /* build 104: the steps' names, before the steps' emails. */
      if (g.id === 'tracking' && E.STEPS) {
        out.push({
          title: 'The steps’ names, as customers read them',
          collapsible: true,
          note: 'On the customer’s order page, in its history, and in the emails and phone messages above and below ' +
                'wherever they say {step}. Leave a box empty for the name in grey. One line each, shown exactly as typed.',
          fields: E.STEPS.map(function (st) {
            return { type: 'text', name: st.field, label: st.words, maxLength: E.STEP_NAME_MAX, placeholder: st.words };
          })
        });
      }
      list.forEach(function (e) {
        out.push({
          title: e.title,
          collapsible: true,
          note: 'To ' + e.to + ', when ' + e.when + '.' + (e.fixed ? ' ' + e.fixed : ''),
          fields: fieldsFor(e.id)
        });
      });
    });
    return out;
  }

  /* build 104: phone messages about orders, all at once. */
  function trackingFields() {
    return [
      { type: 'toggle', name: 'orderPhones', label: 'Phone messages about orders',
        hint: 'On: a customer can ask, in Account › Notifications, to be told each step of their deliveries on their ' +
              'phone, as well as by email. Needs the shop’s phone notifications set up once (Live Chats › Notify me ' +
              'here). Off: nobody is offered it, and no phone message about an order is sent; the emails go on.' }
    ];
  }

  A.registerSetting({
    key: 'emails',
    title: 'Emails',
    summary: 'The words of every email the website sends, to your customers and to you.',
    render: function (host, ctx) {
      var draws = [];
      ctx.ui.form(host, {
        key: 'emails',
        savedMessage: 'Saved ✓ The next emails use these words.',
        groups: groupsOfPage(),
        validate: function (v, problem) {
          validate(HERE.map(function (e) { return e.id; }), v, problem);
          validateSteps(v, problem);
        },
        onChange: function () { draws.forEach(function (d) { d(); }); },
        afterLoad: function (values, form) {
          /* The address the tests go to, at the top. */
          var first = host.querySelector('.card');
          var card = el('div', 'card');
          card.appendChild(el('h3', null, 'Tests'));
          card.appendChild(el('p', 'grp-note',
            'Each email has a button that sends you a test of it, as saved, filled in with made-up details and ' +
            'marked [TEST]. It is sent from the email account in Settings › Notifications.'));
          var f = el('div', 'field');
          var lab = el('label', null, 'Send tests to');
          lab.setAttribute('for', 'mail_test_to');
          var to = document.createElement('input');
          to.type = 'email';
          to.id = 'mail_test_to';
          to.placeholder = 'your own address';
          f.appendChild(lab); f.appendChild(to);
          card.appendChild(f);
          testTo.value = '';
          to.addEventListener('input', function () { testTo.value = to.value; });
          myAddress(ctx).then(function (a) { if (a && !to.value) { to.value = a; testTo.value = a; } });
          if (first && first.parentNode) first.parentNode.insertBefore(card, first.nextSibling);

          /* The newsletter's emails: a way there. */
          var nl = el('div', 'card');
          nl.appendChild(el('h3', null, 'The newsletter’s emails'));
          nl.appendChild(el('p', 'grp-note', 'The welcome email, the newsletter itself and the email asking somebody ' +
                                              'back are written in Settings › Newsletter, beside the rest of the list.'));
          var row = el('div', 'row');
          var go = el('button', 'btn btn-out btn-sm', 'Open Settings › Newsletter');
          go.type = 'button';
          go.addEventListener('click', function () { ctx.navigate('settings', 'newsletter'); });
          row.appendChild(go);
          nl.appendChild(row);
          host.appendChild(nl);

          loadShop().then(function () {
            HERE.forEach(function (e) {
              var d = extras(host, e.id, form, ctx);
              if (d) draws.push(d);
            });
          });
        }
      });
    }
  });
})();
