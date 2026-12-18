/* =====================================================================
   Vaultique Boutique Point - Admin > Settings > Live Chat
   ---------------------------------------------------------------------
   Everything about the chat window that is the shop's decision rather
   than the code's, and the people who answer it.

   WHAT IS HERE AND WHAT IS NOT. Every setting on this page is read by
   something. The wording is read by the customer's window, the switches
   by the window or the answering page, the hours by both. Nothing here
   is a preference the site quietly ignores, and things that looked like
   settings but are really mechanisms — how often the window asks for new
   messages, how long a browser waits before it calls somebody away —
   stayed in the code where they can be reasoned about.

   THE PEOPLE ARE NOT HERE. This page used to carry a second list — chat
   logins, made here, signing in on a page of their own. There is one
   kind of person now: everybody signs in at /admin.html and their role
   decides what they see. They are made and changed in Settings > Users
   & Roles, and this page is the settings alone.
   ===================================================================== */
(function () {
  'use strict';
  if (!window.VBP_ADMIN) return;

  var A = window.VBP_ADMIN;

  /* The wording the customer's window falls back to when the shop has
     not written its own. Kept identical to the strings in chat.js and
     index.html: a default that disagrees with the built-in one would
     change the site the first time this section was saved, which is not
     what saving a form nobody edited should do. */
  var DEFAULTS = {
    enabled: true,
    /* The words beside the chat icon in the corner of the website. */
    fabLabel: true,
    fabText: 'Live chat',
    title: 'Chat with us',
    openingText: 'Tell us what you are looking for — we would love to help',
    hereText: 'Someone is here now',
    awayText: 'Leave a message — we will reply as soon as we are back',
    intro: 'Ask us anything — sizes, fit, colours, delivery, or a piece you ' +
           'cannot find. A member of the team will reply here.',
    placeholder: 'Write a message',

    askName: true,
    askNameText: 'Who are we speaking to?',
    jobReply: '',

    useHours: false,
    hours: null,
    hideOutsideHours: false,
    outsideHoursText: 'We are closed just now — leave a message and we will reply when we open',

    sendProducts: true,
    sendOrders: true,
    sendPhotos: true,
    waHandover: true,

    /* Notifications. All on, because a shop that has not opened this
       page still wants to know a customer is waiting — which is the
       whole point of the feature. pushPreview is read by the Netlify
       function that sends them, pushAll by the same, and the two desk
       settings by Live Chats itself. */
    pushPreview: true,
    pushAll: true,
    deskSound: true,
    deskVolume: 4,

    rememberHours: 4,
    canned: null,

    /* Build 83: the customer told that the shop has replied (assets/chat.js
       and netlify/functions/chat-push.js read these). */
    replyPush: true,
    replyPushWithin: 1,

    /* Build 102: the words of every notification and note the chat sends
       by itself, word for word what the website said before (the two
       notes: assets/chat.js; the notifications: netlify/functions/
       chat-push.js, WORDS; tests/chat-push.test.cjs checks they agree).
       A box left empty says these. */
    replyNoteText: 'We have replied to your message.',
    offerNoteText: 'We will reply here soon. Get a notification when we do?',
    notifyReplyText: 'We have replied to your message. Tap to read it.',
    notifyNewTitle: '{who} wrote to the shop',
    notifyNewText: 'Tap to answer.',
    notifyPassedTitle: 'A conversation was passed to you',
    notifyPassedText: '{who} is waiting for an answer.',
    notifyMentionTitle: '{author} mentioned you',
    notifyMentionText: 'In the chat with {who}.',

    /* What each Enquire button on the website starts the chat with (and
       the WhatsApp message, when the chat is off). Exactly the words in
       assets/app.js, ENQ_DEFAULTS. */
    enquireShop: 'I\'d like to shop with you.',
    enquireDelivery: 'I have a question about delivery.',
    enquireFaq: 'I have a question.',
    enquirePolicies: 'I have a question about your policies.',
    enquireSoldOut: 'I\'m interested in {product} (SKU: {sku}). Will it be available again?',
    enquirePrice: 'Could you tell me the price of {product} (SKU: {sku})?'
  };

  /* The store hands these back for anything the shop has not saved, and
     the storefront applies the same set of its own — see chat.js. */
  A.store.registerDefaults('chat', DEFAULTS);

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* Build 102: what each of the notifications' words can fill in (the
     same as WORDS in netlify/functions/chat-push.js). */
  var FILLS = {
    replyNoteText: [], offerNoteText: [], notifyReplyText: [],
    notifyNewTitle: ['who'], notifyNewText: ['who'],
    notifyPassedTitle: ['who'], notifyPassedText: ['who'],
    notifyMentionTitle: ['author', 'who'], notifyMentionText: ['author', 'who']
  };

  A.registerSetting({
    key: 'chat',
    title: 'Live Chat',
    summary: 'The chat window on the website, and how it behaves.',

    render: function (host, ctx) {
      /* Somebody looking for the people will look here first, because
         this is where they used to be. One line, at the top, rather
         than leaving them to hunt. */
      var moved = document.createElement('p');
      moved.className = 'grp-note';
      moved.style.marginBottom = '14px';
      moved.textContent = 'Who answers the chats is set in Settings > Users & Roles: ' +
                          'create somebody, and tick Live Chats against their role.';
      host.appendChild(moved);

      ctx.ui.form(host, {
        key: 'chat',
        savedMessage: 'Saved ✓ — the website picks this up within about a minute',

        groups: [
          {
            title: 'The chat window',
            note: 'Turning this off takes the button off the website entirely. ' +
                  'Conversations already had are kept and still readable in Live Chats.',
            fields: [
              { type: 'toggle', name: 'enabled', label: 'Offer live chat on the website' },
              { type: 'toggle', name: 'fabLabel', label: 'Show words beside the chat button',
                showIf: on('enabled'),
                hint: 'Off: just the round chat icon in the corner.' },
              { type: 'text', name: 'fabText', label: 'The words', maxLength: 20,
                placeholder: 'Live chat',
                showIf: function (v) { return !!v.enabled && v.fabLabel !== false; } },
              { type: 'text', name: 'title', label: 'What the window is called',
                maxLength: 40, showIf: on('enabled'),
                hint: 'Across the top of the chat window.' },
              { type: 'textarea', name: 'intro', label: 'What it says before anybody has written',
                maxLength: 300, rows: 3, showIf: on('enabled') },
              { type: 'text', name: 'placeholder', label: 'The grey words in the message box',
                maxLength: 60, showIf: on('enabled') }
            ]
          },
          {
            /* The owner: "Create a setting to edit the phrase for each one
               of them." Build 82 had the words written into the site. */
            title: 'Enquire buttons: the message each one starts',
            note: 'Every Enquire button on the website opens the chat with a message already ' +
                  'in the box, for the customer to send as it is or change first. These are ' +
                  'those messages. When the live chat is off, the same words start the ' +
                  'WhatsApp message instead. Each Size, delivery & returns panel has its own, ' +
                  'written in the panel itself in Settings > Customer Care. Leave a box empty ' +
                  'to use the words shown in it.',
            fields: [
              { type: 'text', name: 'enquireShop', label: 'Shopping made personal (the homepage band)',
                maxLength: 200, placeholder: DEFAULTS.enquireShop },
              { type: 'text', name: 'enquireDelivery', label: 'Delivery',
                maxLength: 200, placeholder: DEFAULTS.enquireDelivery },
              { type: 'text', name: 'enquireFaq', label: 'The end of the questions (FAQ)',
                maxLength: 200, placeholder: DEFAULTS.enquireFaq },
              { type: 'text', name: 'enquirePolicies', label: 'The policies page',
                maxLength: 200, placeholder: DEFAULTS.enquirePolicies },
              { type: 'text', name: 'enquireSoldOut', label: 'A sold-out piece',
                maxLength: 200, placeholder: DEFAULTS.enquireSoldOut,
                hint: '{product}, {sku} and {price} are filled in with the piece.' },
              { type: 'text', name: 'enquirePrice', label: 'A piece whose price is on request',
                maxLength: 200, placeholder: DEFAULTS.enquirePrice,
                hint: '{product} and {sku} are filled in with the piece.' }
            ]
          },
          {
            title: 'The line under the title',
            note: 'It says one of three things. Before anybody has written there is ' +
                  'nothing known about the desk, so it shows the first. Once a ' +
                  'conversation is going it changes on its own, depending on whether ' +
                  'somebody has the Live Chats page open and is not marked away.',
            fields: [
              { type: 'text', name: 'openingText', label: 'Before anybody has written',
                maxLength: 120, showIf: on('enabled'),
                hint: 'The first thing a customer reads. This is the greeting — make ' +
                      'it sound like somebody who wants to hear from them.' },
              { type: 'text', name: 'hereText', label: 'When somebody is at the desk',
                maxLength: 80, showIf: on('enabled') },
              { type: 'text', name: 'awayText', label: 'When nobody is',
                maxLength: 120, showIf: on('enabled'),
                hint: 'Say what happens next. A customer who knows their message will be ' +
                      'read later is far more likely to leave one.' }
            ]
          },
          {
            title: 'When somebody asks about a job',
            note: 'People ask a boutique for work, and those are not questions ' +
                  'the desk should have to answer one at a time. A message that ' +
                  'clearly asks about a job is answered straight away, and the ' +
                  'conversation is kept out of the queue — under "Job enquiries" ' +
                  'in Live Chats, never deleted. The customer is never shown a ' +
                  'label; they just get the answer below.',
            fields: [
              { type: 'textarea', name: 'jobReply', label: 'What to say', maxLength: 400,
                showIf: on('enabled'),
                placeholder: 'Thank you for your interest in working with Vaultique ' +
                             'Boutique Point. Job applications and vacancy enquiries ' +
                             'are not handled through Live Chat. Please use our ' +
                             'official recruitment channels for any available ' +
                             'opportunities.',
                hint: 'Leave it empty to say exactly what is written above. Point ' +
                      'people at wherever you actually want applications to go.' }
            ]
          },
          {
            title: 'Asking who they are',
            note: 'Offered, never demanded: a customer who would rather just ask their ' +
                  'question still gets an answer, and the box goes away once they have ' +
                  'said or declined.',
            fields: [
              { type: 'toggle', name: 'askName', label: 'Ask for a name after the first message',
                showIf: on('enabled') },
              { type: 'text', name: 'askNameText', label: 'How to ask', maxLength: 60,
                showIf: function (v) { return !!v.enabled && !!v.askName; } }
            ]
          },
          {
            title: 'Hours',
            note: 'Separate from the shop\'s trading hours in Settings > General, because ' +
                  'the hours somebody is at a keyboard are rarely the hours the doors are ' +
                  'open. Leave this off and the window is offered around the clock.',
            fields: [
              { type: 'toggle', name: 'useHours', label: 'Only offer chat at set times',
                showIf: on('enabled') },
              { type: 'hours', name: 'hours', label: 'When chat is offered',
                showIf: function (v) { return !!v.enabled && !!v.useHours; } },
              { type: 'toggle', name: 'hideOutsideHours',
                label: 'Hide the button outside those hours',
                hint: 'Off is usually better: a message left overnight is a customer who ' +
                      'came back. On is for a shop that would rather not be asked.',
                showIf: function (v) { return !!v.enabled && !!v.useHours; } },
              { type: 'text', name: 'outsideHoursText', label: 'What it says outside them',
                maxLength: 120,
                hint: 'Only while nobody is answering. Once somebody is at the desk, or has ' +
                      'replied to the customer, the window says its usual line, whatever ' +
                      'the time.',
                showIf: function (v) { return !!v.enabled && !!v.useHours && !v.hideOutsideHours; } }
            ]
          },
          {
            title: 'What the shop can send',
            note: 'The buttons above the reply box in Live Chats. Turning one off takes ' +
                  'the button away; it does not remove anything already sent.',
            fields: [
              { type: 'toggle', name: 'sendProducts', label: 'Send a piece', showIf: on('enabled'),
                hint: 'A card with the name, the price and a link to the piece.' },
              { type: 'toggle', name: 'sendOrders', label: 'Send an order', showIf: on('enabled'),
                hint: 'Where one of their orders has got to.' },
              { type: 'toggle', name: 'sendPhotos', label: 'Send a photo', showIf: on('enabled') }
            ]
          },
          {
            title: 'Telling a customer you have replied',
            note: 'After their first message, the chat offers the customer a notification for ' +
                  'when you reply, and offers it again if they close the chat while still waiting ' +
                  'for an answer. With the website still open they also see a note by the chat ' +
                  'button, and the count in the tab. The notification says only that you have ' +
                  'replied, never what: it shows on a locked screen. It works in Chrome, Edge and ' +
                  'Firefox, and on an iPhone once the website is added to the home screen. It needs ' +
                  'supabase-chat-reply-push.sql (build 83), and your own phone notifications set up ' +
                  'once in Live Chats.',
            fields: [
              { type: 'toggle', name: 'replyPush', label: 'Offer customers a notification when you reply',
                showIf: on('enabled') },
              { type: 'number', name: 'replyPushWithin',
                label: 'Only for a reply within this many hours of their last message',
                min: 0, max: 72, required: true, placeholder: '1', suffix: 'hours',
                showIf: function (v) { return !!v.enabled && v.replyPush !== false; },
                hint: 'One hour to begin with. 0 means any time while the chat is open, up to three ' +
                      'days after their last message: by then their browser has let the chat go.' },
              /* Build 102: their words. */
              { type: 'text', name: 'offerNoteText', placeholder: DEFAULTS.offerNoteText, label: 'Offering the notification', maxLength: 120,
                showIf: function (v) { return !!v.enabled && v.replyPush !== false; },
                hint: 'By the chat button, after their first message, with a Notify me button beside it.' },
              { type: 'text', name: 'notifyReplyText', placeholder: DEFAULTS.notifyReplyText, label: 'The notification', maxLength: 120,
                showIf: function (v) { return !!v.enabled && v.replyPush !== false; },
                hint: 'It shows on a locked screen, so say only that you have replied, never what. Its ' +
                      'title is your shop’s name, from Settings › General.' },
              { type: 'text', name: 'replyNoteText', placeholder: DEFAULTS.replyNoteText, label: 'The note by the chat button, when you reply while the website is open',
                maxLength: 120, showIf: on('enabled'),
                hint: 'With an Open chat button beside it. Shown whether or not they asked for notifications.' }
            ]
          },
          {
            title: 'How long a browser remembers',
            note: 'A customer who comes back the same afternoon finds their conversation ' +
                  'where they left it. A browser is not a person, though — a shop tablet or ' +
                  'a shared computer would otherwise hand one customer\'s conversation to ' +
                  'the next person to open the site.',
            fields: [
              { type: 'number', name: 'rememberHours', label: 'Hours', min: 1, max: 72,
                showIf: on('enabled'),
                hint: 'After this, the browser forgets and the next visitor gets a clean ' +
                      'window. A conversation you have ended is forgotten straight away, ' +
                      'whatever this says.' }
            ]
          },
          {
            title: 'Being told a customer is waiting',
            note: 'Each person turns their own phone on, in Live Chats — the button ' +
                  'marked “Notify me here”, pressed on the device that should buzz. ' +
                  'A browser only lets the shop ask once, so it is asked when somebody ' +
                  'presses it rather than the moment the page opens. These settings ' +
                  'decide what those notifications say, and what happens at the desk.',
            fields: [
              { type: 'toggle', name: 'pushPreview',
                label: 'Show what the customer wrote',
                showIf: on('enabled'),
                hint: 'On, the notification carries the message itself. Off, it says only ' +
                      'who wrote. Turn it off if the shop phone is ever handed round, or ' +
                      'left face up on a counter — a notification shows on a locked screen.' },
              { type: 'toggle', name: 'pushAll',
                label: 'Tell everybody about a conversation nobody has taken',
                showIf: on('enabled'),
                hint: 'On, an unanswered conversation buzzes every phone until somebody ' +
                      'takes it. Off, only the shop owner is told. Once somebody has ' +
                      'taken a conversation, only they are told about it either way.' },
              { type: 'toggle', name: 'deskSound',
                label: 'A sound at the desk',
                showIf: on('enabled'),
                hint: 'For somebody with the panel open in another tab. It plays only ' +
                      'when the tab is in the background — nobody needs a chime for a ' +
                      'message they are looking at.' },
              { type: 'number', name: 'deskVolume', label: 'How loud, out of 10',
                min: 1, max: 10,
                showIf: function (v) { return !!v.enabled && v.deskSound !== false; } }
            ]
          },
          {
            /* Build 102. */
            title: 'What your team’s notifications say',
            collapsible: true,
            note: 'The words on the phones of the people who answer the chat. {who} is filled in with the ' +
                  'customer’s name, or their phone or email (“A customer” or “Someone browsing” when there is ' +
                  'none); {author} with the colleague who wrote the note. An empty box says the words it had first.',
            fields: [
              { type: 'text', name: 'notifyNewTitle', placeholder: DEFAULTS.notifyNewTitle, label: 'A customer writes: the title', maxLength: 80,
                showIf: on('enabled') },
              { type: 'text', name: 'notifyNewText', placeholder: DEFAULTS.notifyNewText, label: 'A customer writes: the words under it', maxLength: 120,
                showIf: on('enabled'),
                hint: 'When “Show what the customer wrote” is off, or the message has no words (a photo, say). ' +
                      'Otherwise it is what they wrote.' },
              { type: 'text', name: 'notifyPassedTitle', placeholder: DEFAULTS.notifyPassedTitle, label: 'A conversation passed to somebody: the title',
                maxLength: 80, showIf: on('enabled') },
              { type: 'text', name: 'notifyPassedText', placeholder: DEFAULTS.notifyPassedText, label: 'A conversation passed to somebody: the words under it',
                maxLength: 120, showIf: on('enabled') },
              { type: 'text', name: 'notifyMentionTitle', placeholder: DEFAULTS.notifyMentionTitle, label: 'Named in a colleague’s note: the title', maxLength: 80,
                showIf: on('enabled') },
              { type: 'text', name: 'notifyMentionText', placeholder: DEFAULTS.notifyMentionText, label: 'Named in a colleague’s note: the words under it',
                maxLength: 120, showIf: on('enabled'),
                hint: 'When “Show what the customer wrote” is off, or the note is empty. Otherwise it is the note.' }
            ]
          },
          {
            title: 'Saved answers',
            /* Folded away to begin with. Thirty answers is a long list to
               scroll past every time the shop opens this page to change
               something else. */
            collapsible: true,
            note: 'The things you find yourself typing. They appear in a dropdown above ' +
                  'the reply box, and putting one in the box does not send it — it is a ' +
                  'starting point you can change first.',
            fields: [
              { type: 'list', name: 'canned', label: 'Answers',
                addLabel: 'Add an answer', max: 30,
                summary: function (row) { return row.title || 'New answer'; },
                fields: [
                  { type: 'text', name: 'title', label: 'What to call it', maxLength: 60,
                    required: true },
                  { type: 'textarea', name: 'body', label: 'The answer', maxLength: 1000,
                    rows: 3, required: true }
                ] }
            ]
          }
        ],

        validate: function (values, fail) {
          /* Build 102: a {word} the message cannot fill in would reach the
             phone as typed, so it is refused here (and the website would
             say the original words instead). */
          Object.keys(FILLS).forEach(function (name) {
            var t = String(values[name] == null ? '' : values[name]);
            var rest = t.replace(/\{([a-z]+)\}/g, function (m, k) { return FILLS[name].indexOf(k) > -1 ? '' : '\u0000'; });
            if (/[{}\u0000]/.test(rest)) {
              fail(name, !FILLS[name].length
                ? 'Nothing is filled in here, so leave out the curly brackets.'
                : FILLS[name].length === 1
                  ? 'Only {who} can be filled in here: the customer’s name, phone or email.'
                  : 'Only {author} and {who} can be filled in here.');
            }
          });
          if (values.enabled && values.useHours) {
            var h = values.hours || {};
            var any = Object.keys(h).some(function (k) { return h[k] && h[k].open; });
            if (!any) {
              fail('hours', 'Chat is set to open at certain times and no times are set, ' +
                            'so it would never be offered. Set at least one day, or turn ' +
                            'the hours off.');
            }
          }
        }
      });

    }
  });

  function on(name) {
    return function (v) { return !!v[name]; };
  }

})();
