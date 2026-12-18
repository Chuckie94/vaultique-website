/* =====================================================================
   Vaultique Boutique Point — the words of every email (build 102)
   ---------------------------------------------------------------------
   "Add sections to edit newsletter or any other email/messages in
   settings", and then: "All, even automated ones should be editable".

   Until build 102 the words of each email the website sends were written
   into the function that sends it, and only the newsletter's welcome
   email could be changed (Settings > Newsletter). This file is the list
   of all the others, with the words each one has always had. Settings >
   Emails (assets/admin/settings/emails.js) shows the list and keeps the
   shop's own words in site_settings, key 'emails'; the newsletter's own
   two (the newsletter itself and the email asking somebody back) are
   written in Settings > Newsletter, key 'newsletter'. The functions read
   them through netlify/functions/_emails.js, which runs this same file,
   so the preview in Settings and the email that goes are made by the
   same code.

   It is under assets/admin/ because only the admin and the functions read
   it: the customer app never has it (it names admin pages).

   NOTHING CHANGES UNTIL THE SHOP DECIDES. A box left empty means the
   words below, and the words below are, letter for letter, what build
   101 sent (tests/emails-same.test.cjs compares every email, in every
   variant, with a record made from build 101 itself).

   HOW A MESSAGE IS WRITTEN
     {ref}        a placeholder: filled in with that order's reference.
                  Each email has its own list, shown beside it in
                  Settings. {shop} is the shop's name in every email.
     [[ ... ]]    an optional part: left out when a placeholder inside it
                  has nothing to put in it, as "[[ (reference
                  {refund_ref})]]" when a refund has no reference.
     A blank line starts a new paragraph. A line holding only
     placeholders that have nothing to put in them is left out, and so is
     a paragraph left with nothing in it.

   WHAT IS NEVER CHANGED HERE, on purpose:
     * A TEST payment's emails, and the "[TEST]" in front of their
       subjects (build 77, W-04): a test must never read like a receipt.
     * "[CHECK STOCK]" and the PAID LATE paragraph on a payment that came
       in after its order was cancelled: the warning is the point.
     * The one-press "Stop all your alerts" line under a product alert,
       and the unsubscribe line under the newsletter: the way off a list
       is not optional.
     * Where each email goes, and when: only the words.

   A SAVED MESSAGE THAT DOES NOT CHECK OUT (a placeholder the email
   cannot fill, a required one missing, an optional part not closed) is
   refused by Settings when it is saved; should one reach the database
   another way, the email goes with its original words instead, and the
   function's log says so. An email is never stopped by its wording.

   The subject is always one line: a line break in it, typed or filled
   in, becomes a space (a line break in a subject could start a new
   header).

   SIGNED. Every email ends with the signature from Settings >
   Notifications, as it always has, except those marked unsigned (the
   shop's own payment emails, and the newsletter, which is written whole
   in the mail app). `after` is a line the function
   always adds under the words, shown in the preview as it will read.

   BUILD 104 · EACH STEP OF A DELIVERY. The group 'tracking' holds an
   email for each step of an order's delivery history
   (supabase-tracking.sql) that the order emails above do not already
   tell, and each order email that goes to a customer has words for the
   customer's phone too (`push`: a title and one line, kept as
   <id>PushTitle and <id>PushText). Each step's email can be switched off
   (<id>On), and so can every phone message about orders (orderPhones).
   STEPS: the steps' names, as customers read them on their order page
   (kept as stepName...), which {step} fills in. With nothing changed,
   every order email is word for word as before (the emails above are
   untouched), and the steps' names are build 103's.
   ===================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;

  /* ---------------------------------------------------------------
     The placeholders, said once. An email's own list can say one of
     them differently, when it means something particular there.
     --------------------------------------------------------------- */
  var PH = {
    shop:        { say: 'your shop’s name (Settings › General)', sample: 'Vaultique Boutique Point' },
    name:        { say: 'the customer’s name, as they gave it', sample: 'Chanda Mwansa' },
    first_name:  { say: 'the customer’s first name (“there” when none was given)', sample: 'Chanda' },
    ref:         { say: 'the order’s reference', sample: 'VB-3F9K' },
    summary:     { say: 'the order: each piece, the amounts, and where it goes', sample:
                   'Order VB-3F9K\n\n  2 \u00d7 Silk scarf, ivory  K840.00\n  1 \u00d7 Leather clutch  K840.00\n\n' +
                   'Items: K1,680.00\nPaid: K1,680.00 (mobile money)\n\nDelivering to: Plot 12, Kabulonga Road, Lusaka' },
    your_order:  { say: 'the line with the private link to the order (“Your order: …”)', sample:
                   'Your order: https://vaultiqueboutique.com/order/VB-3F9K?t=8c1f2a' },
    order_link:  { say: 'only the private link to the order (empty if the website has no address set)', sample:
                   'https://vaultiqueboutique.com/order/VB-3F9K?t=8c1f2a' },
    shop_note:   { say: 'the note you wrote when sending it out (left out when there is none)', sample: 'Sent with Yango; the driver will call you.' },
    courier:     { say: 'the courier, tracking number and tracking page, as recorded (left out when there are none)', sample:
                   'Courier: Zampost\nTracking number: ZP123456789ZM\nTrack it: https://track.example.com/ZP123456789ZM' },
    deliver_by:  { say: 'the day and time it will be marked delivered', sample: 'Monday 21 December, 10:30' },
    more_days:   { say: 'how many more days “Ask for more time” gives', sample: '3' },
    times_left:  { say: 'how many times it can still be asked, as “2 times” (empty when none are left)', sample: '2 times' },
    amount:      { say: 'the amount', sample: 'K840.00' },
    refund_ref:  { say: 'the refund’s reference (empty when there is none)', sample: 'RF-20931' },
    refund_note: { say: 'the note recorded with the refund (left out when there is none)', sample: 'Refunded to the number you paid from.' },
    pieces:      { say: 'the pieces the request is about (“pieces” when none were chosen)', sample: '1 \u00d7 Silk scarf, ivory' },
    shop_answer: { say: 'what you wrote when you answered (the first time they hear, and always with a refusal)', sample: 'We will collect it on Friday.' },
    order_page:  { say: 'the link to the order in their account (empty if the website has no address set)', sample:
                   'https://vaultiqueboutique.com/account/orders/VB-3F9K' },
    gateway:     { say: 'the payment gateway: Flutterwave or Lenco', sample: 'Lenco' },
    /* build 104: a step of a delivery */
    step:        { say: 'the step, in your words for the order page (below: “The steps’ names”)', sample: 'Out for delivery' },
    parcel:      { say: 'which parcel, when the order goes in more than one (“This is about parcel 2 of your order.”; left out when it goes in one)',
                   sample: '' },
    note:        { say: 'the words written with this step (left out when there are none)',
                   sample: 'With Mr Banda, who will call before he comes.' },
    when:        { say: 'when it happened, in Lusaka’s time', sample: 'Friday 18 December, 10:30' },
    corrected:   { say: 'the step that was put right: its name, or the words of an update', sample: 'Out for delivery' },
    health_link: { say: 'the link to Admin › Infrastructure Health', sample: 'https://vaultiqueboutique.com/admin.html#/health' }
  };

  /* ---------------------------------------------------------------
     The groups, in the order Settings shows them.
     --------------------------------------------------------------- */
  var GROUPS = [
    { id: 'orders', title: 'To your customers: orders and payments',
      note: 'Sent by the website itself as an order moves along.' },
    { id: 'tracking', title: 'To your customers: each step of a delivery',
      note: 'Sent within fifteen minutes of each step you add in Admin › Orders, by email and on the phones a customer ' +
            'asks for (Account › Notifications), never twice. Each customer chooses every step, or only the main ones ' +
            '(on its way, the delivery details, could not deliver it, a problem, the reminder, delivered); a customer ' +
            'without an account is emailed every step. “On its way”, the delivery details, the reminder and ' +
            '“Delivered” or “Collected” are the emails above, which now go to the phone too; these are the steps ' +
            'in between. Each can be switched off here.' },
    { id: 'requests', title: 'To your customers: answers to their requests',
      note: 'Sent when you accept, decline or finish a request a customer made from their order (cancel, return, exchange, a problem).' },
    { id: 'account', title: 'To your customers: their account',
      note: 'Sent when somebody creates an account on the website.' },
    { id: 'alerts', title: 'To your customers: product alerts',
      note: 'Sent when a piece somebody asked about is back in stock or cheaper.' },
    { id: 'rewards', title: 'Rewards',
      note: 'Sent when a customer links or joins your rewards from the website.' },
    { id: 'newsletter', title: 'The newsletter',
      note: 'Written in Settings › Newsletter, with the welcome email.' },
    { id: 'shop-orders', title: 'To you: orders and payments',
      note: 'Sent to the shop’s own address (Settings › Contact).' },
    { id: 'shop-risk', title: 'To you: the fraud check',
      note: 'Sent to the address in Settings › Fraud & Risk, or the shop’s own.' },
    { id: 'shop-security', title: 'To you: the admin’s security',
      note: 'Sent to the owner, and to the member of the team concerned.' },
    { id: 'shop-health', title: 'To you: the shop’s monitor, backups and tests',
      note: 'Sent to the addresses in Admin › Infrastructure Health, or the owner’s.' }
  ];

  /* The closing lines every answer to a request shares. */
  var REQUEST_TAIL = '\n\n[[From the shop: {shop_answer}]]\n\nIf you have a question, reply to this email.\n\n' +
                     '[[Your order: {order_page}]]';
  var REQUEST_KEYS = ['first_name', 'name', 'ref', 'shop_answer', 'order_page'];
  var REQUEST_PIECE_KEYS = REQUEST_KEYS.concat(['pieces']);

  /* BUILD 104 · What every step's email can fill in. */
  var STEP_KEYS = ['first_name', 'name', 'ref', 'step', 'parcel', 'note', 'when', 'your_order', 'order_link'];
  /* The same, with {step}, {parcel} and {note} shown as that step's would
     be in the preview. */
  function stepKeys(step, more) {
    more = more || {};
    return STEP_KEYS.map(function (k) {
      if (k === 'step') return { k: 'step', say: PH.step.say, sample: step };
      if (k === 'parcel' && more.parcel) return { k: 'parcel', say: PH.parcel.say, sample: more.parcel };
      if (k === 'note' && more.note) return { k: 'note', say: more.noteSay || PH.note.say, sample: more.note };
      return k;
    });
  }
  var PARCEL_2 = 'This is about parcel 2 of your order.';

  /* BUILD 104 · The steps' names, as customers read them on their order
     page and in {step}: the shop's own (Settings > Emails, kept as
     stepName...), or these, which are build 103's (assets/progress.js and
     supabase-tracking.sql's tracking_line say the same). */
  var STEPS = [
    { kind: 'dispatched',       field: 'stepNameDispatched',     words: 'Handed to the courier' },
    { kind: 'at_hub',           field: 'stepNameAtHub',          words: 'At the courier\'s hub' },
    { kind: 'out_for_delivery', field: 'stepNameOutForDelivery', words: 'Out for delivery' },
    { kind: 'attempt_failed',   field: 'stepNameAttemptFailed',  words: 'The courier could not deliver it this time' },
    { kind: 'problem',          field: 'stepNameProblem',        words: 'A problem with the delivery' },
    { kind: 'delivered',        field: 'stepNameDelivered',      words: 'Delivered by the courier' }
  ];
  var STEP_NAME_MAX = 60;
  /* {step} for the three kinds that have no name of their own. */
  var OTHER_STEPS = { courier: 'Delivery details', update: 'News from the shop', correction: 'A correction' };

  /* ---------------------------------------------------------------
     Every email. id: where its words are kept (<id>Subject, <id>Body);
     to: who receives it; when: what sends it; need: placeholders it
     cannot do without, and why; fixed: what stays as it is, and why.
     --------------------------------------------------------------- */
  var LIST = [
    /* ===================== to customers: orders and payments ===================== */
    { id: 'paymentReceived', group: 'orders', title: 'Payment received',
      to: 'the customer', when: 'an online payment is confirmed (Settings › Payments: “Email the customer”)',
      subject: 'Payment received \u2014 order {ref}',
      body: 'Hello {name},\n\nThank you. We have received your payment.\n\n{summary}\n\nWe will be in touch about your order shortly.',
      keys: ['name', 'first_name', 'ref', 'summary'],
      fixed: 'A TEST payment’s email keeps its own words, with “[TEST]” in front of the subject, so that it can never read like a receipt.' },

    { id: 'orderOnItsWay', group: 'orders', title: 'On its way',
      to: 'the customer', when: 'an order is sent out (once)',
      subject: 'Your order {ref} is on its way',
      body: 'Hello {first_name},\n\nYour order {ref} is on its way to you.\n{shop_note}\n\n{courier}\n\n' +
            'Once it has arrived, please press Confirm delivery on your order. If it has not arrived by {deliver_by}, ' +
            'press Ask for more time; otherwise it will be marked delivered then.\n\n{your_order}',
      push: { title: 'On its way', text: 'Your order {ref} is on its way.' },
      keys: ['first_name', 'name', 'ref', 'shop_note', 'courier', 'deliver_by', 'your_order', 'order_link'] },

    { id: 'orderTracking', group: 'orders', title: 'Delivery details',
      to: 'the customer', when: 'you add or change the courier or tracking number after “On its way” went',
      subject: 'Delivery details for your order {ref}',
      body: 'Hello {first_name},\n\nHere are the delivery details for your order {ref}, which is on its way to you.\n\n' +
            '{courier}\n\n{your_order}',
      push: { title: 'Delivery details', text: 'The courier’s details for your order {ref} are on your order page.' },
      keys: ['first_name', 'name', 'ref', 'courier', 'your_order', 'order_link'] },

    { id: 'orderReminder', group: 'orders', title: 'Has it arrived? (the reminder)',
      to: 'the customer', when: 'the days before it will be marked delivered (Settings › Delivery)',
      subject: 'Has your order {ref} arrived?',
      body: 'Hello {first_name},\n\nYour order {ref} will be marked delivered on {deliver_by}.\n\n' +
            'If it has arrived, please press Confirm delivery. If it has not, press Ask for more time' +
            '[[ ({more_days} more days, {times_left} left)]]. If there is a problem, reply to this email.\n\n{your_order}',
      push: { title: 'Has it arrived?', text: 'Your order {ref} will be marked delivered on {deliver_by}. Confirm it, or ask for more time.' },
      keys: ['first_name', 'name', 'ref', 'deliver_by', 'more_days', 'times_left', 'your_order', 'order_link'] },

    { id: 'orderDelivered', group: 'orders', title: 'Delivered',
      to: 'the customer', when: 'you mark an order delivered (not when the customer confirmed it themselves)',
      subject: 'Your order {ref} has been delivered',
      body: 'Hello {first_name},\n\nYour order {ref} has been delivered.\n\n' +
            'Thank you for shopping with {shop}. If anything is not right, reply to this email.',
      push: { title: 'Delivered', text: 'Your order {ref} has been delivered. Thank you!' },
      keys: ['first_name', 'name', 'ref'] },

    { id: 'orderDeliveredAuto', group: 'orders', title: 'Delivered, marked by itself',
      to: 'the customer', when: 'the days to say it arrived have passed, and the website marks it delivered',
      subject: 'Your order {ref} has been delivered',
      body: 'Hello {first_name},\n\nYour order {ref} has been delivered. The days to say it had arrived have passed, ' +
            'so it is now marked delivered.\n\nThank you for shopping with {shop}. If anything is not right, reply to this email.',
      push: { title: 'Delivered', text: 'Your order {ref} is now marked delivered.' },
      keys: ['first_name', 'name', 'ref'] },

    { id: 'orderCollected', group: 'orders', title: 'Collected',
      to: 'the customer', when: 'you mark a collection order collected',
      subject: 'Your order {ref} has been collected',
      body: 'Hello {first_name},\n\nYour order {ref} has been collected.\n\n' +
            'Thank you for shopping with {shop}. If anything is not right, reply to this email.',
      push: { title: 'Collected', text: 'Your order {ref} has been collected. Thank you!' },
      keys: ['first_name', 'name', 'ref'] },

    { id: 'orderRefund', group: 'orders', title: 'Refund made',
      to: 'the customer', when: 'a refund is made, on the website or the business platform',
      subject: 'Your refund for order {ref}',
      body: 'Hello {first_name},\n\nWe have refunded {amount} for your order {ref}[[ (reference {refund_ref})]].\n{refund_note}\n\n' +
            'It goes back the way you paid. Mobile money usually arrives within a day; a card can take up to a week.',
      keys: ['first_name', 'name', 'ref', 'amount', 'refund_ref', 'refund_note'] },

    /* ===================== to customers: each step of a delivery (build 104) ===================== */
    { id: 'stepHandedOver', group: 'tracking', title: 'Handed to the courier (another parcel, or later on)', canOff: true,
      to: 'the customer', when: 'you add “Handed to the courier” for another parcel, or after “On its way” has gone',
      subject: 'Your order {ref}: {step}',
      body: 'Hello {first_name},\n\nYour order {ref} has been handed to the courier.\n{parcel}\n{note}\n\n{courier}\n\n{your_order}',
      push: { title: '{step}', text: 'Your order {ref} is with the courier.' },
      keys: stepKeys('Handed to the courier', { parcel: PARCEL_2 }).concat(['courier']) },

    { id: 'stepParcelDetails', group: 'tracking', title: 'Delivery details for another parcel', canOff: true,
      to: 'the customer', when: 'you add the courier or tracking number of a second (third …) parcel',
      subject: 'Delivery details for your order {ref}',
      body: 'Hello {first_name},\n\nHere are the delivery details for your order {ref}.\n{parcel}\n{note}\n\n{courier}\n\n{your_order}',
      push: { title: 'Delivery details', text: 'The courier’s details for your order {ref} are on your order page.' },
      keys: stepKeys(OTHER_STEPS.courier, { parcel: PARCEL_2 }).concat(['courier']) },

    { id: 'stepAtHub', group: 'tracking', title: 'At the courier’s hub', canOff: true,
      to: 'the customer (unless they chose only the main steps)', when: 'you add “At the courier’s hub”',
      subject: 'Your order {ref}: {step}',
      body: 'Hello {first_name},\n\nYour order {ref} has reached the courier’s hub.\n{parcel}\n{note}\n\n{your_order}',
      push: { title: '{step}', text: 'Your order {ref} has reached the courier’s hub.' },
      keys: stepKeys('At the courier\'s hub') },

    { id: 'stepOutForDelivery', group: 'tracking', title: 'Out for delivery', canOff: true,
      to: 'the customer (unless they chose only the main steps)', when: 'you add “Out for delivery”',
      subject: 'Your order {ref}: {step}',
      body: 'Hello {first_name},\n\nYour order {ref} is out for delivery, and should reach you soon.\n{parcel}\n{note}\n\n' +
            'If you will not be there, reply to this email.\n\n{your_order}',
      push: { title: '{step}', text: 'Your order {ref} is out for delivery.' },
      keys: stepKeys('Out for delivery') },

    { id: 'stepAttemptFailed', group: 'tracking', title: 'The courier could not deliver it', canOff: true,
      to: 'the customer', when: 'you add “The courier could not deliver it this time”',
      subject: 'Your order {ref}: {step}',
      body: 'Hello {first_name},\n\nThe courier could not deliver your order {ref} this time.\n{parcel}\n{note}\n\n' +
            'We will be in touch to arrange another try. If you would like to tell us when suits you, reply to this email.\n\n{your_order}',
      push: { title: '{step}', text: 'The courier could not deliver your order {ref} this time. Open it to see what happens next.' },
      keys: stepKeys('The courier could not deliver it this time', { note: 'Nobody was at the gate at 14:00.' }) },

    { id: 'stepProblem', group: 'tracking', title: 'A problem with the delivery', canOff: true,
      to: 'the customer', when: 'you add “A problem with the delivery”',
      subject: 'Your order {ref}: {step}',
      body: 'Hello {first_name},\n\nThere is a problem with the delivery of your order {ref}.\n{parcel}\n{note}\n\n' +
            'We are on it, and will keep you posted. If you have a question, reply to this email.\n\n{your_order}',
      push: { title: '{step}', text: 'There is a problem with the delivery of your order {ref}. Open it to see what the shop says.' },
      keys: stepKeys('A problem with the delivery', { noteSay: 'what the problem is, as written with the step',
                                                      note: 'The address could not be found. Please call us on 0977 000 000.' }),
      need: { note: 'it says what the problem is' } },

    { id: 'stepDelivered', group: 'tracking', title: 'Delivered by the courier (one parcel, or before the order is marked)',
      canOff: true,
      to: 'the customer', when: 'you add “Delivered” for one parcel of several, or before the order itself is marked delivered',
      subject: 'Your order {ref}: {step}',
      body: 'Hello {first_name},\n\nThe courier has delivered your order {ref}.\n{parcel}\n{note}\n\n' +
            'If anything is not right, reply to this email.\n\n{your_order}',
      push: { title: '{step}', text: 'The courier has delivered your order {ref}.' },
      keys: stepKeys('Delivered by the courier', { parcel: 'This is about parcel 1 of your order.' }) },

    { id: 'stepUpdate', group: 'tracking', title: 'A short update', canOff: true,
      to: 'the customer (unless they chose only the main steps)', when: 'you, or the till, add a short update to the order',
      subject: 'News about your order {ref}',
      body: 'Hello {first_name},\n\nNews about your order {ref}:\n{note}\n{parcel}\n\n{your_order}',
      push: { title: 'News about your order', text: 'Your order {ref}: open it to read the shop’s news.' },
      keys: stepKeys(OTHER_STEPS.update, { noteSay: 'the update, as written', note: 'Your parcel reaches Kitwe on Monday morning.' }),
      need: { note: 'it is the news' } },

    { id: 'stepCorrection', group: 'tracking', title: 'A step put right', canOff: true,
      to: 'the customer, the way they were told the step it puts right', when: 'you correct a step the customer was told',
      subject: 'A correction about your order {ref}',
      body: 'Hello {first_name},\n\nWe told you something about your order {ref} that was not right: “{corrected}”.\n{parcel}\n' +
            '{note}\n\nWe are sorry for the confusion.\n\n{your_order}',
      push: { title: 'A correction', text: 'Something we told you about your order {ref} was not right. Open it to see.' },
      keys: stepKeys(OTHER_STEPS.correction, { noteSay: 'what was wrong, as written with the correction',
                                       note: 'It is still at the hub: “Out for delivery” was a mistake.' }).concat(['corrected']),
      need: { note: 'it says what was wrong' } },

    /* ===================== to customers: answers to their requests ===================== */
    { id: 'requestAcceptedCancelPaid', group: 'requests', title: 'Cancel accepted, paid online',
      to: 'the customer', when: 'you accept a request to cancel an order that was paid online',
      subject: 'Your request for order {ref}: accepted',
      body: 'Hello {first_name},\n\nWe have accepted your request to cancel your order {ref}.\n\n' +
            'You paid online, so your money comes back the way you paid. We will email you when the refund is made.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },
    { id: 'requestAcceptedCancel', group: 'requests', title: 'Cancel accepted',
      to: 'the customer', when: 'you accept a request to cancel an order not paid online',
      subject: 'Your request for order {ref}: accepted',
      body: 'Hello {first_name},\n\nWe have accepted your request to cancel your order {ref}.\n\n' +
            'We will email you again once it is cancelled.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },
    { id: 'requestAcceptedReturn', group: 'requests', title: 'Return accepted',
      to: 'the customer', when: 'you accept a request to return pieces',
      subject: 'Your request for order {ref}: accepted',
      body: 'Hello {first_name},\n\nWe have accepted your request to return {pieces} from your order {ref}.\n\n' +
            'We will be in touch to arrange it.' + REQUEST_TAIL,
      keys: REQUEST_PIECE_KEYS },
    { id: 'requestAcceptedExchange', group: 'requests', title: 'Exchange accepted',
      to: 'the customer', when: 'you accept a request to exchange pieces',
      subject: 'Your request for order {ref}: accepted',
      body: 'Hello {first_name},\n\nWe have accepted your request to exchange {pieces} from your order {ref}.\n\n' +
            'We will be in touch to arrange it.' + REQUEST_TAIL,
      keys: REQUEST_PIECE_KEYS },
    { id: 'requestAcceptedProblem', group: 'requests', title: 'Problem: you will put it right',
      to: 'the customer', when: 'you accept a problem a customer reported',
      subject: 'Your request for order {ref}: accepted',
      body: 'Hello {first_name},\n\nWe have looked at the problem you reported with your order {ref}, and we will put it right.\n\n' +
            'We will be in touch to arrange it.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },
    { id: 'requestDeclinedCancel', group: 'requests', title: 'Cancel not accepted',
      to: 'the customer', when: 'you decline a request to cancel',
      subject: 'Your request for order {ref}: not accepted',
      body: 'Hello {first_name},\n\nWe are sorry: we could not accept your request to cancel your order {ref}.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },
    { id: 'requestDeclinedReturn', group: 'requests', title: 'Return not accepted',
      to: 'the customer', when: 'you decline a request to return pieces',
      subject: 'Your request for order {ref}: not accepted',
      body: 'Hello {first_name},\n\nWe are sorry: we could not accept your request to return {pieces} from your order {ref}.' + REQUEST_TAIL,
      keys: REQUEST_PIECE_KEYS },
    { id: 'requestDeclinedExchange', group: 'requests', title: 'Exchange not accepted',
      to: 'the customer', when: 'you decline a request to exchange pieces',
      subject: 'Your request for order {ref}: not accepted',
      body: 'Hello {first_name},\n\nWe are sorry: we could not accept your request to exchange {pieces} from your order {ref}.' + REQUEST_TAIL,
      keys: REQUEST_PIECE_KEYS },
    { id: 'requestDeclinedProblem', group: 'requests', title: 'Problem not accepted',
      to: 'the customer', when: 'you decline a problem a customer reported',
      subject: 'Your request for order {ref}: not accepted',
      body: 'Hello {first_name},\n\nWe are sorry: we could not accept your request about the problem with your order {ref}.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },
    { id: 'requestDoneCancel', group: 'requests', title: 'Cancelled, as asked',
      to: 'the customer', when: 'an order is cancelled at the customer’s request',
      subject: 'Your order {ref} is cancelled',
      body: 'Hello {first_name},\n\nYour order {ref} is cancelled, as you asked.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },
    { id: 'requestDoneReturn', group: 'requests', title: 'Return done',
      to: 'the customer', when: 'you mark a return done',
      subject: 'Your request for order {ref}: done',
      body: 'Hello {first_name},\n\nYour return from order {ref} is done.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },
    { id: 'requestDoneExchange', group: 'requests', title: 'Exchange done',
      to: 'the customer', when: 'you mark an exchange done',
      subject: 'Your request for order {ref}: done',
      body: 'Hello {first_name},\n\nYour exchange from order {ref} is done.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },
    { id: 'requestDoneProblem', group: 'requests', title: 'Problem put right',
      to: 'the customer', when: 'you mark a reported problem put right',
      subject: 'Your request for order {ref}: done',
      body: 'Hello {first_name},\n\nThe problem with your order {ref} has been put right.' + REQUEST_TAIL,
      keys: REQUEST_KEYS },

    /* ===================== to customers: their account ===================== */
    { id: 'accountConfirm', group: 'account', title: 'Confirm your email',
      to: 'somebody creating an account', when: 'an account is created on the website',
      subject: 'Confirm your email for {shop}',
      body: 'Hello[[ {first_name}]],\n\nThank you for creating an account with {shop}. Open this link to confirm your ' +
            'email address and finish setting it up:\n\n{link}\n\nThe link works once, for 24 hours. If you did not ' +
            'create an account, ignore this email and nothing happens.',
      keys: [{ k: 'first_name', say: 'their first name, if they gave one (empty otherwise)', sample: 'Chanda' },
             { k: 'link', say: 'the link that confirms the address', sample: 'https://vaultiqueboutique.com/auth/v1/verify?token=…' }],
      need: { link: 'without it the account can never be confirmed' } },

    { id: 'accountConfirmWaiting', group: 'account', title: 'Confirm your email (started before)',
      to: 'the owner of an address whose account was started but never confirmed',
      when: 'somebody tries to create an account with that address again',
      subject: 'Confirm your email for {shop}',
      body: 'Hello,\n\nSomebody, most likely you, has just asked to create an account with {shop} using this email address. ' +
            'An account for it was started earlier and is still waiting to be confirmed, so no second one was made.\n\n' +
            'Open this link to confirm it and sign in:\n\n{link}\n\n' +
            'Your password is still the one chosen when the account was first started. {forgotten}\n\n' +
            'The link works once, for 24 hours. If this was not you, ignore this email and nothing happens.',
      keys: [{ k: 'link', say: 'the link that confirms the address and signs them in', sample: 'https://vaultiqueboutique.com/auth/v1/verify?token=…' },
             { k: 'forgotten', say: 'what to do about a forgotten password (follows Settings › Customer Accounts)', sample:
               'Forgotten your password? Press "Forgotten your password?" on the sign-in page and we will email you a link to choose a new one.' }],
      need: { link: 'without it the account can never be confirmed' } },

    { id: 'accountExists', group: 'account', title: 'You already have an account',
      to: 'the owner of an address that already has an account',
      when: 'somebody tries to create another account with that address',
      subject: 'You already have an account with {shop}',
      body: 'Hello,\n\nSomebody, most likely you, has just tried to create an account with {shop} using this email address. ' +
            'There is already an account for it, so no new one was made.\n\nSign in here: {sign_in_link}\n\n{forgotten}\n\n' +
            'If this was not you, ignore this email. Your account has not changed.',
      keys: [{ k: 'sign_in_link', say: 'the website’s account page', sample: 'https://vaultiqueboutique.com/account' },
             { k: 'forgotten', say: 'what to do about a forgotten password (follows Settings › Customer Accounts)', sample:
               'Forgotten your password? Press "Forgotten your password?" on the sign-in page and we will email you a link to choose a new one.' }] },

    /* ===================== to customers: product alerts ===================== */
    { id: 'alertBackInStock', group: 'alerts', title: 'Back in stock (one piece)',
      to: 'the customer who asked', when: 'a piece they asked about is back in stock',
      subject: 'Back in stock: {piece}',
      body: 'Hello {first_name},\n\n{pieces}\n\nIt is as the shop has it now, and can sell out again quickly.\n\n' +
            'You asked for this email on {shop}\'s website, and it is sent once. {see_alerts}',
      keys: ['first_name', { k: 'piece', say: 'the piece’s name', sample: 'Leather clutch' },
             { k: 'pieces', say: 'the piece, its price now and its link', sample:
               'Leather clutch is back in stock, at K840.00.\nhttps://vaultiqueboutique.com/product/VB-CL-01' },
             { k: 'see_alerts', say: 'where to see or stop their alerts', sample:
               'To see or stop your alerts: https://vaultiqueboutique.com/account/alerts' }],
      need: { pieces: 'it is what the email is about' },
      fixed: 'The line “Stop all your alerts in one press, without signing in” is always added at the end.',
      after: 'Stop all your alerts in one press, without signing in: https://vaultiqueboutique.com/.netlify/functions/unsubscribe?t=…' },

    { id: 'alertPriceDrop', group: 'alerts', title: 'Price drop (one piece)',
      to: 'the customer who asked', when: 'a piece they asked about costs less than when they asked',
      subject: 'Price drop: {piece}',
      body: 'Hello {first_name},\n\n{pieces}\n\nIt is as the shop has it now, and can sell out again quickly.\n\n' +
            'You asked for this email on {shop}\'s website, and it is sent once. {see_alerts}',
      keys: ['first_name', { k: 'piece', say: 'the piece’s name', sample: 'Leather clutch' },
             { k: 'pieces', say: 'the piece, its price now and then, and its link', sample:
               'Leather clutch is now K700.00, down from K840.00 when you asked.\nhttps://vaultiqueboutique.com/product/VB-CL-01' },
             { k: 'see_alerts', say: 'where to see or stop their alerts', sample:
               'To see or stop your alerts: https://vaultiqueboutique.com/account/alerts' }],
      need: { pieces: 'it is what the email is about' },
      fixed: 'The line “Stop all your alerts in one press, without signing in” is always added at the end.',
      after: 'Stop all your alerts in one press, without signing in: https://vaultiqueboutique.com/.netlify/functions/unsubscribe?t=…' },

    { id: 'alertSeveral', group: 'alerts', title: 'Several pieces at once',
      to: 'the customer who asked', when: 'several pieces they asked about are back or cheaper at the same time',
      subject: 'News about pieces you asked about',
      body: 'Hello {first_name},\n\n{pieces}\n\nEach is as the shop has it now, and can sell out again quickly.\n\n' +
            'You asked for this email on {shop}\'s website, and it is sent once. {see_alerts}',
      keys: ['first_name', { k: 'pieces', say: 'each piece, its price and its link', sample:
               'Leather clutch is back in stock, at K840.00.\nhttps://vaultiqueboutique.com/product/VB-CL-01\n\n' +
               'Silk scarf, ivory is now K380.00, down from K420.00 when you asked.\nhttps://vaultiqueboutique.com/product/VB-SC-02' },
             { k: 'see_alerts', say: 'where to see or stop their alerts', sample:
               'To see or stop your alerts: https://vaultiqueboutique.com/account/alerts' }],
      need: { pieces: 'it is what the email is about' },
      fixed: 'The line “Stop all your alerts in one press, without signing in” is always added at the end.',
      after: 'Stop all your alerts in one press, without signing in: https://vaultiqueboutique.com/.netlify/functions/unsubscribe?t=…' },

    /* ===================== rewards ===================== */
    { id: 'rewardsCode', group: 'rewards', title: 'The rewards code',
      to: 'the customer', when: 'they ask on the website to see their rewards points',
      subject: 'Your {shop} Rewards code: {code}',
      body: 'Your code is {code}\n\nType it on the website to see and use your rewards points there. It works for {minutes} minutes.\n\n' +
            'If you did not ask for this, you can ignore this email: nothing changes unless the code is typed in.',
      keys: [{ k: 'code', say: 'the code', sample: '482913' }, { k: 'minutes', say: 'how many minutes it works for', sample: '15' }],
      need: { code: 'it is what the email is for' } },
    { id: 'rewardsJoinAsked', group: 'rewards', title: 'We have your request to join',
      to: 'the customer', when: 'they ask on the website to join your rewards',
      subject: 'We have your request to join {shop} Rewards',
      body: 'Hello {first_name},\n\nThank you for asking to join {shop} Rewards. We will register you and email you your customer ' +
            'number, usually within a day. Once you have it, your points show in your account on the website.',
      keys: [{ k: 'first_name', say: 'the first name they gave', sample: 'Chanda' }] },
    { id: 'rewardsWelcome', group: 'rewards', title: 'Welcome to your rewards',
      to: 'the customer', when: 'your team registers somebody who asked to join',
      subject: 'Welcome to {shop} Rewards',
      body: 'Hello[[ {first_name}]], you are now registered for {shop} Rewards.\n\n' +
            'Your customer number is {number}. Give it at the till so your purchases earn points.\n\n' +
            'Sign in on the website and open your account to see your points and use them on your next order.',
      keys: [{ k: 'first_name', say: 'the first name they gave (empty when none)', sample: 'Chanda' },
             { k: 'number', say: 'their customer number', sample: 'VB-CUS-0006' }],
      need: { number: 'it is what they need at the till' } },
    { id: 'rewardsLinked', group: 'rewards', title: 'Your rewards are linked',
      to: 'the customer', when: 'your team links an account to the customer number they gave',
      subject: 'Your {shop} Rewards are linked',
      body: 'Your website account is now linked to your {shop} Rewards.\n\n' +
            'Your customer number is {number}. Give it at the till so your purchases earn points.\n\n' +
            'Sign in on the website and open your account to see your points and use them on your next order.',
      keys: [{ k: 'number', say: 'their customer number', sample: 'VB-CUS-0006' }],
      need: { number: 'it is what they need at the till' } },
    { id: 'rewardsForShop', group: 'rewards', title: 'Something waiting in Rewards (to you)',
      to: 'the shop', when: 'a customer asks to join or to link their rewards',
      subject: 'Rewards: {what}',
      body: '{what}.\n\nOpen your website admin > Rewards > Waiting for you to answer it.',
      keys: [{ k: 'what', say: 'what was asked', sample: 'Chanda Mwansa asked to join Vaultique Rewards' }] },

    /* ===================== the newsletter (Settings › Newsletter) ===================== */
    { id: 'newsletter', unsigned: true, group: 'newsletter', title: 'The newsletter itself',
      to: 'everybody on the list, in one email from your own mail app (Admin › Subscribers › Email all)',
      when: 'you press Email all',
      store: 'newsletter', fields: { subject: 'draftSubject', body: 'draftBody' },
      subject: 'New arrivals at {shop}',
      body: 'Hello,\n\nWe have new pieces in store.\n\n{shop}\n\n--\n{footer}',
      keys: [{ k: 'footer', say: 'the footer below, with the way off the list', sample:
               'You are receiving this because you joined our list at vaultiqueboutique.com. To stop these emails: vaultiqueboutique.com/unsubscribe' }],
      need: { footer: 'every newsletter must carry the way off the list' },
      fixed: 'It opens in your mail app with these words, ready for you to change before you send it.' },
    { id: 'rejoin', group: 'newsletter', title: 'Asking somebody back',
      to: 'an address that left the list and asks to join again',
      when: 'they join again on the website (they must say yes before anything else is sent)',
      store: 'newsletter', fields: { subject: 'rejoinSubject', body: 'rejoinBody' },
      subject: 'Receive emails from {shop} again?',
      body: 'Hello,\n\nSomebody, hopefully you, asked on our website to receive emails from {shop} again. This address ' +
            'unsubscribed earlier, so we are checking with you first.\n\nTo start receiving them again, open this link ' +
            'and press the button:\n\n{link}\n\nThe link works for three days. If you did not ask, ignore this email and nothing changes.',
      keys: [{ k: 'link', say: 'the link that puts them back on the list', sample:
               'https://vaultiqueboutique.com/.netlify/functions/newsletter?confirm=…' }],
      need: { link: 'without it nobody can come back' } },

    /* ===================== to the shop: orders and payments ===================== */
    { id: 'shopPaidOnline', unsigned: true, group: 'shop-orders', title: 'Paid online',
      to: 'the shop', when: 'a customer pays online (Settings › Payments: “Email the shop”)',
      subject: 'Paid online: order {ref} \u2014 {amount}',
      body: 'A customer has paid online.\n\n{summary}\n\n{customer}\n\nOpen the Orders tab in your admin to confirm it.',
      keys: ['ref', { k: 'amount', say: 'the amount paid', sample: 'K1,680.00' }, 'summary',
             { k: 'customer', say: 'the customer’s name, phone, email and notes', sample:
               'Customer: Chanda Mwansa\nPhone: 0977 123456\nEmail: chanda@example.com\nNotes: Please gift wrap.' }],
      fixed: 'A payment that came in late keeps “[CHECK STOCK]” and its PAID LATE warning in front; a TEST payment keeps its own words.' },
    { id: 'shopPaymentAttention', unsigned: true, group: 'shop-orders', title: 'A payment needs attention',
      to: 'the shop', when: 'a payment does not match its order (nothing is marked paid)',
      subject: 'Payment needs attention: order {ref}',
      body: 'A payment came in for order {ref}, but it does not match the order.\n\n{payment}\n\n' +
            'Nothing has been marked paid, and the order stays open. Check the payment in your {gateway} dashboard, then contact the customer.\n\n{customer}',
      keys: ['ref', 'gateway',
             { k: 'payment', say: 'the order’s amount, what came in, and the references', sample:
               'The order: K1,680.00\nReceived: K1,500.00 (mobile money)\nLenco reference: LN-2291\nOur reference: VB-3F9K-1a2b' },
             { k: 'customer', say: 'the customer’s name, phone and email', sample:
               'Customer: Chanda Mwansa\nPhone: 0977 123456\nEmail: chanda@example.com' }],
      fixed: 'A TEST payment keeps “[TEST]” in front of the subject, and a first line saying no money moved.' },
    { id: 'shopPaidTwice', unsigned: true, group: 'shop-orders', title: 'Paid twice, refund one',
      to: 'the shop', when: 'a second payment comes in for an order already paid',
      subject: 'Paid twice, refund one: order {ref}',
      body: 'A second payment came in for order {ref}, which another payment had already paid.\n\n{payment}\n\n' +
            'The order is paid once and counted once. This second payment is not counted anywhere: refund it to the customer ' +
            'from your {gateway} account, then let them know.\n\n{customer}',
      keys: ['ref', 'gateway',
             { k: 'payment', say: 'the amounts and the references of both payments', sample:
               'The order: K1,680.00\nReceived: K1,680.00 (card)\nOur reference: VB-3F9K-9c8d\nThe payment that paid the order: VB-3F9K-1a2b' },
             { k: 'customer', say: 'the customer’s name, phone and email', sample:
               'Customer: Chanda Mwansa\nPhone: 0977 123456\nEmail: chanda@example.com' }],
      fixed: 'A TEST payment keeps “[TEST]” in front of the subject, and a first line saying no money moved.' },
    { id: 'shopRequestCancel', group: 'shop-orders', title: 'A customer asks to cancel',
      to: 'the shop', when: 'a customer asks to cancel from their order',
      subject: 'Customer request: cancel order {ref}',
      body: 'A customer has asked to cancel order {ref}.\n\n{details}\n\n' +
            'Accept or decline it in Admin > Orders on the website, or in the business platform\'s Online Orders. The customer is emailed your answer.',
      keys: ['ref', { k: 'details', say: 'who, why, which pieces, their words and the request’s reference', sample:
               'Customer: Chanda Mwansa\nReason: Changed their mind\nRequest R-1042, Monday 14 December, 09:12.' }],
      need: { details: 'it says who is asking and why' } },
    { id: 'shopRequestReturn', group: 'shop-orders', title: 'A customer asks to return pieces',
      to: 'the shop', when: 'a customer asks to return pieces from their order',
      subject: 'Customer request: a return from order {ref}',
      body: 'A customer has asked to return pieces from order {ref}.\n\n{details}\n\n' +
            'Accept or decline it in Admin > Orders on the website, or in the business platform\'s Online Orders. The customer is emailed your answer.',
      keys: ['ref', { k: 'details', say: 'who, why, which pieces, their words and the request’s reference', sample:
               'Customer: Chanda Mwansa\nReason: The size or fit is wrong\nPieces: 1 \u00d7 Silk scarf, ivory\nRequest R-1043, Monday 14 December, 09:20.' }],
      need: { details: 'it says who is asking and why' } },
    { id: 'shopRequestExchange', group: 'shop-orders', title: 'A customer asks to exchange pieces',
      to: 'the shop', when: 'a customer asks to exchange pieces from their order',
      subject: 'Customer request: an exchange from order {ref}',
      body: 'A customer has asked to exchange pieces from order {ref}.\n\n{details}\n\n' +
            'Accept or decline it in Admin > Orders on the website, or in the business platform\'s Online Orders. The customer is emailed your answer.',
      keys: ['ref', { k: 'details', say: 'who, why, which pieces, what they would like instead, their words and the request’s reference', sample:
               'Customer: Chanda Mwansa\nReason: The size or fit is wrong\nPieces: 1 \u00d7 Linen dress\nWould like instead: The same in a 12\nRequest R-1044, Monday 14 December, 09:31.' }],
      need: { details: 'it says who is asking and why' } },
    { id: 'shopRequestProblem', group: 'shop-orders', title: 'A customer reports a problem',
      to: 'the shop', when: 'a customer reports a problem with their order',
      subject: 'Customer request: a problem with order {ref}',
      body: 'A customer has reported a problem with order {ref}.\n\n{details}\n\n' +
            'Accept or decline it in Admin > Orders on the website, or in the business platform\'s Online Orders. The customer is emailed your answer.',
      keys: ['ref', { k: 'details', say: 'who, what went wrong, their words and the request’s reference', sample:
               'Customer: Chanda Mwansa\nReason: It arrived damaged\nIn their words: The clasp is broken.\nRequest R-1045, Monday 14 December, 10:02.' }],
      need: { details: 'it says who is asking and why' } },
    { id: 'shopInstructionsChanged', group: 'shop-orders', title: 'Delivery instructions changed',
      to: 'the shop', when: 'a customer changes the delivery instructions on their order',
      subject: 'Delivery instructions changed: order {ref}',
      body: 'The customer has changed the delivery instructions for order {ref}. They now read:\n{instructions}\n\n{customer}\n\n' +
            'Please make sure whoever takes the order out has them. They are on the order in Admin > Orders, and are sent to the platform with the order.',
      keys: ['ref', { k: 'instructions', say: 'the instructions as they now read', sample: 'Leave it with the guard at the gate.' },
             { k: 'customer', say: 'the customer’s name and phone, and where it goes', sample:
               'Chanda Mwansa, 0977 123456\nDelivery to: Plot 12, Kabulonga Road, Lusaka' }],
      need: { instructions: 'it is what changed' } },
    { id: 'shopInstructionsRemoved', group: 'shop-orders', title: 'Delivery instructions removed',
      to: 'the shop', when: 'a customer removes the delivery instructions from their order',
      subject: 'Delivery instructions changed: order {ref}',
      body: 'The customer has removed the delivery instructions for order {ref}.\n\n{customer}\n\n' +
            'Please make sure whoever takes the order out has them. They are on the order in Admin > Orders, and are sent to the platform with the order.',
      keys: ['ref', { k: 'customer', say: 'the customer’s name and phone, and where it goes', sample:
               'Chanda Mwansa, 0977 123456\nDelivery to: Plot 12, Kabulonga Road, Lusaka' }] },

    /* ===================== to the shop: the fraud check ===================== */
    { id: 'riskCritical', group: 'shop-risk', title: 'Scored Critical',
      to: 'the shop', when: 'the fraud check scores something Critical (Settings › Fraud & Risk)',
      subject: 'Fraud check: Critical[[, order {ref}]]',
      body: '{what}[[, order {ref}]], was scored Critical ({score} points) by the fraud check.\n\n{did}\n\n{why}\n\n' +
            'Look at it in Admin > Fraud & Risk: Approve, Reject or Escalate.',
      keys: [{ k: 'ref', say: 'the order’s reference (empty when there is no order)', sample: 'VB-3F9K' },
             { k: 'what', say: 'what was checked: “A WhatsApp order”, “A payment just made”…', sample: 'A payment about to start' },
             { k: 'score', say: 'the points', sample: '95' },
             { k: 'did', say: 'what the check did, or would have done', sample: 'It was refused before the payment started, and nothing was charged.' },
             { k: 'why', say: 'the reasons, one per line', sample: 'Why:\n- The card was tried with three different names (60 points)\n- A new phone number (35 points)' }],
      need: { why: 'it says what to look at' } },
    { id: 'riskHeld', group: 'shop-risk', title: 'A payment held for review',
      to: 'the shop', when: 'the fraud check holds a payment that came in',
      subject: 'Payment held for review: order {ref}',
      body: 'A payment for order {ref} was confirmed by {gateway}, and the fraud check held it. It scored {level} ({score} points). ' +
            'The order says "needs attention" and the payment is not marked paid, so the till will not ring it up.\n\n{why}\n\n' +
            'In Admin > Fraud & Risk: Approve, and it is marked paid once {gateway} confirms it again (the customer is emailed then); ' +
            'or Reject, and refund the customer from your {gateway} account; or Escalate.\n\nOur reference: {tx_ref}',
      keys: [{ k: 'ref', say: 'the order’s reference (the payment’s when there is no order)', sample: 'VB-3F9K' }, 'gateway',
             { k: 'level', say: 'the level: High or Critical', sample: 'High' },
             { k: 'score', say: 'the points', sample: '72' },
             { k: 'why', say: 'the reasons, one per line', sample: 'Why:\n- Five payments from one connection in an hour (40 points)\n- A new phone number (32 points)' },
             { k: 'tx_ref', say: 'the payment’s own reference', sample: 'VB-3F9K-1a2b' }],
      need: { why: 'it says what to look at' },
      fixed: 'A TEST payment keeps “[TEST]” in front of the subject, and a first line saying no money moved.' },
    { id: 'riskEscalated', group: 'shop-risk', title: 'A case escalated to you',
      to: 'the owner', when: 'somebody on the team escalates a case in Admin › Fraud & Risk',
      subject: 'Fraud check: escalated to you[[, order {ref}]]',
      body: 'A case in Admin > Fraud & Risk was escalated to you[[, with this note: "{note}"]].\n\n' +
            '{who_scored} scored {level} ({score} points) when {checked}.\n\n{why}\n\n' +
            'It stays held, or marked, until it is approved or rejected there.',
      keys: [{ k: 'ref', say: 'the order’s reference (empty when there is no order)', sample: 'VB-3F9K' },
             { k: 'note', say: 'the note written when it was escalated', sample: 'Same phone as last week’s chargeback?' },
             { k: 'who_scored', say: '“Order VB-…”, or “It” when there is no order', sample: 'Order VB-3F9K' },
             { k: 'level', say: 'the level', sample: 'High' },
             { k: 'score', say: 'the points', sample: '72' },
             { k: 'checked', say: 'when it was checked: “the payment came in”…', sample: 'the payment came in' },
             { k: 'why', say: 'the reasons, one per line', sample: 'Why:\n- A new phone number (32 points)' }],
      need: { why: 'it says what to look at' } },

    /* ===================== to the shop: the admin's security ===================== */
    { id: 'staffSignInOwner', group: 'shop-security', title: 'A new sign-in to the admin (to the owner)',
      to: 'the owner', when: 'somebody signs in to the admin from a kind of device or a country new for their account',
      subject: 'New sign-in to the admin: {email}',
      body: '{email} ({role}) signed in to {shop}\'s admin from {new_what} this account has not signed in from before.\n\n{facts}\n\n' +
            'If this was them, there is nothing to do. If it was not: Settings > Users & Roles, "Sign out everywhere" and "New password" ' +
            'for them; for your own account, Settings > Security.',
      keys: [{ k: 'email', say: 'the account’s email', sample: 'mutale@vaultiqueboutique.com' },
             { k: 'role', say: '“the owner”, or its role', sample: 'role sales' },
             { k: 'new_what', say: 'what was new: “a kind of device”, “a country”, or both', sample: 'a kind of device' },
             { k: 'facts', say: 'when, the device, where, and how it was seen', sample:
               'When: Mon 14 Dec, 09:12 (Lusaka time)\nDevice: Chrome on Android\nWhere: Lusaka, Zambia\nSeen: when the admin page was opened' }],
      need: { facts: 'it says when and from where' } },
    { id: 'staffSignInStaff', group: 'shop-security', title: 'A new sign-in to the admin (to the person)',
      to: 'the member of the team who signed in', when: 'as above, for an account that is not the owner’s',
      subject: 'New sign-in to your {shop} admin account',
      body: 'Your account signed in to {shop}\'s admin from {new_what} it has not signed in from before.\n\n{facts}\n\n' +
            'If this was you, there is nothing to do. If it was not, tell the owner at once: they can sign your account out ' +
            'everywhere and give it a new password.',
      keys: [{ k: 'new_what', say: 'what was new: “a kind of device”, “a country”, or both', sample: 'a kind of device' },
             { k: 'facts', say: 'when, the device, where, and how it was seen', sample:
               'When: Mon 14 Dec, 09:12 (Lusaka time)\nDevice: Chrome on Android\nWhere: Lusaka, Zambia\nSeen: when the admin page was opened' }],
      need: { facts: 'it says when and from where' } },
    { id: 'staffWrongPasswords', group: 'shop-security', title: 'Wrong passwords on the admin',
      to: 'the owner', when: 'an account on the admin gets several wrong passwords in fifteen minutes',
      subject: 'Wrong passwords on the admin: {email}',
      body: '{count} wrong passwords in fifteen minutes for {email} ({role}) on {shop}\'s admin sign-in page.\n\n' +
            'Last try: {last_try}\nWhere: {where}\n\nThe page now makes everybody trying this account wait fifteen minutes. ' +
            'If it was not {them}, the password may be being guessed: change it (Settings > Security, or "New password" in Users & Roles) ' +
            'and make sure two-factor is on.',
      keys: [{ k: 'count', say: 'how many', sample: '5' },
             { k: 'email', say: 'the account’s email', sample: 'mutale@vaultiqueboutique.com' },
             { k: 'role', say: '“the owner”, or its role', sample: 'role sales' },
             { k: 'last_try', say: 'when the last one was', sample: 'Mon 14 Dec, 09:12 (Lusaka time)' },
             { k: 'where', say: 'where from, as far as is known', sample: 'Lusaka, Zambia' },
             { k: 'them', say: '“you” for the owner’s own account, “them” otherwise', sample: 'them' }] },

    /* ===================== to the shop: the monitor, backups and tests ===================== */
    { id: 'monitorAlert', group: 'shop-health', title: 'Monitor alert',
      to: 'the addresses in Admin › Infrastructure Health', when: 'the shop’s monitor finds a problem',
      subject: 'Alert: {title} ({shop})',
      body: '{found}\n\n{problems}\n\nAdmin > Infrastructure Health: {health_link}\n\n' +
            'You are sent this again after the quiet time while it lasts. Alerts can be switched off on the same page.',
      keys: [{ k: 'title', say: 'the problem, or how many there are', sample: 'The payment check-up has not run since Mon 14 Dec, 09:00' },
             { k: 'found', say: '“The shop’s monitor found a problem.”, or how many', sample: 'The shop\'s monitor found a problem.' },
             { k: 'problems', say: 'each problem, since when, and what it means', sample:
               'The payment check-up has not run since Mon 14 Dec, 09:00 (since Mon 14 Dec, 09:15 (Lusaka time))\nIt runs every 15 minutes.' },
             'health_link'],
      need: { problems: 'it says what is wrong' } },
    { id: 'monitorDaily', group: 'shop-health', title: 'The daily check',
      to: 'the addresses in Admin › Infrastructure Health', when: 'once a day, when there is something to say',
      subject: 'The shop\'s daily check, {date} ({shop})',
      body: 'The shop\'s checks for the last day, as Admin > Infrastructure Health shows them.\n\n{summary}\n\n' +
            'Admin > Infrastructure Health: {health_link}\n\n' +
            'This summary comes once a day, only when there is something to say. It can be switched off on the same page.',
      keys: [{ k: 'date', say: 'the day', sample: 'Mon 14 Dec' },
             { k: 'summary', say: 'what happened in the last day', sample:
               'Worth a look:\n• Email has failed twice: the mail server could not be reached\n\nThe last backup: Mon 14 Dec, 02:00 (Lusaka time), checked by restoring it.' },
             'health_link'],
      need: { summary: 'it is what the email is for' } },
    { id: 'monitorTest', group: 'shop-health', title: 'Test alert',
      to: 'the addresses in Admin › Infrastructure Health', when: 'you press “Send a test alert” there',
      subject: 'Test alert ({shop})',
      body: 'This is a test alert from the shop\'s monitor, sent from Admin > Infrastructure Health {when}.\n\n' +
            'If you are reading it, alerts reach this address. A real one says what is wrong, since when, and where to look.\n\n' +
            'Admin > Infrastructure Health: {health_link}',
      keys: [{ k: 'when', say: 'when it was sent', sample: 'Mon 14 Dec, 09:12 (Lusaka time)' }, 'health_link'] },
    { id: 'afterRestore', group: 'shop-health', title: 'After a restore',
      to: 'the shop', when: 'the owner starts the check after restoring a backup (Settings › Backups)',
      subject: 'After the restore: what the payment gateways say',
      body: 'The website was restored from the copy of {copy_time} UTC. Refunds are held until you press "The restore is finished" ' +
            'in Admin > Settings > Backups.\n\n{settled}\n\n{lost}\n\n{refunds}\n\n{notes}',
      keys: [{ k: 'copy_time', say: 'when the copy was made', sample: '2026-12-14 02:00' },
             { k: 'settled', say: 'how many waiting payments were confirmed paid', sample:
               '2 payments waiting in the copy were confirmed paid by the gateway, and the customers emailed.' },
             { k: 'lost', say: 'payments made after the copy, whose orders were lost', sample: 'No payment was made after the copy.' },
             { k: 'refunds', say: 'refunds made after the copy', sample: 'No refund was made after the copy.' },
             { k: 'notes', say: 'anything else the check noted (left out when nothing)', sample: '' }],
      need: { lost: 'it lists the customers to contact', refunds: 'it lists what must not be refunded again' } },
    { id: 'testEmail', group: 'shop-health', title: 'The test email',
      to: 'the address you type', when: 'you press “Send test email” in Settings › Notifications',
      subject: 'Test message from {shop}',
      body: 'This is a test from your website admin.\n\nIf you are reading it, your email settings work.',
      keys: [] }
  ];

  var BY_ID = {};
  LIST.forEach(function (e) { BY_ID[e.id] = e; });

  function find(id) { return Object.prototype.hasOwnProperty.call(BY_ID, id) ? BY_ID[id] : null; }

  /* Where an email's words are kept: the settings key, and the two names. */
  function where(id) {
    var e = find(id);
    if (!e) return null;
    return {
      key: e.store || 'emails',
      subject: (e.fields && e.fields.subject) || id + 'Subject',
      body: (e.fields && e.fields.body) || id + 'Body',
      /* build 104 */
      pushTitle: e.push ? id + 'PushTitle' : null,
      pushText: e.push ? id + 'PushText' : null,
      on: e.canOff ? id + 'On' : null
    };
  }

  /* An email's placeholders, each with what it means and a made-up value
     for the preview. {shop} is in every one. */
  function keysOf(id) {
    var e = find(id);
    if (!e) return [];
    var out = [{ k: 'shop', say: PH.shop.say, sample: PH.shop.sample }];
    (e.keys || []).forEach(function (x) {
      var k = typeof x === 'string' ? x : x.k;
      var base = PH[k] || {};
      out.push({ k: k, say: (typeof x === 'object' && x.say) || base.say || k,
                 sample: (typeof x === 'object' && x.sample != null) ? x.sample : (base.sample != null ? base.sample : '') });
    });
    return out;
  }
  function sample(id) {
    var v = {};
    keysOf(id).forEach(function (x) { v[x.k] = x.sample; });
    return v;
  }

  /* ---------------------------------------------------------------
     Reading a message
     --------------------------------------------------------------- */
  var TOKEN = /\{([a-z_]+)\}/g;
  var SUBJECT_MAX = 200;
  var BODY_MAX = 6000;

  /* The placeholders a piece of text uses, in order, once each. */
  function tokens(text) {
    var out = [];
    String(text == null ? '' : text).replace(TOKEN, function (m, k) {
      if (out.indexOf(k) < 0) out.push(k);
      return m;
    });
    return out;
  }

  /* The optional parts, checked: each [[ closed by ]], none inside
     another. Answers an explanation, or ''. */
  function partsProblem(text) {
    var s = String(text == null ? '' : text);
    var depth = 0;
    for (var i = 0; i < s.length - 1; i++) {
      var two = s.substr(i, 2);
      if (two === '[[') {
        if (depth) return 'An optional part starts inside another one. Close the first with ]] before starting the next with [[.';
        depth = 1; i++;
      } else if (two === ']]') {
        if (!depth) return 'There is a ]] that closes nothing. An optional part starts with [[ and ends with ]].';
        depth = 0; i++;
      }
    }
    if (depth) return 'An optional part starts with [[ but is not closed with ]].';
    var parts = s.match(/\[\[([\s\S]*?)\]\]/g) || [];
    for (var j = 0; j < parts.length; j++) {
      if (/[\r\n]/.test(parts[j])) return 'An optional part has to stay on one line: close it with ]] before the line ends.';
      if (!tokens(parts[j]).length) {
        return 'The optional part ' + parts[j] + ' has no placeholder in it, so nothing decides when to leave it out.';
      }
    }
    return '';
  }

  /* What is wrong with a message, for Settings and for the functions: a
     list of { field: 'subject' | 'body', say }. An empty box is never
     wrong: it means the original words. */
  function check(id, subject, body) {
    var e = find(id);
    var out = [];
    if (!e) return [{ field: 'body', say: 'This email is not on the list.' }];
    var known = keysOf(id).map(function (x) { return x.k; });
    function look(field, text) {
      var s = String(text == null ? '' : text);
      if (!s.trim()) return;
      var bad = tokens(s).filter(function (k) { return known.indexOf(k) < 0; });
      if (bad.length) {
        out.push({ field: field, say: '{' + bad.join('}, {') + '} ' + (bad.length > 1 ? 'are not placeholders' : 'is not a placeholder') +
                   ' this email can fill in. It can fill in: {' + known.join('}, {') + '}.' });
      }
      var p = partsProblem(s);
      if (p) out.push({ field: field, say: p });
      if (field === 'subject' && s.length > SUBJECT_MAX) {
        out.push({ field: field, say: 'A subject can be ' + SUBJECT_MAX + ' characters at most.' });
      }
      if (field === 'subject' && /[\r\n]/.test(s)) {
        out.push({ field: field, say: 'A subject is one line.' });
      }
      if (field === 'body' && s.length > BODY_MAX) {
        out.push({ field: field, say: 'A message can be ' + BODY_MAX + ' characters at most.' });
      }
    }
    look('subject', subject);
    look('body', body);
    var need = e.need || {};
    var s0 = String(subject == null ? '' : subject), b0 = String(body == null ? '' : body);
    Object.keys(need).forEach(function (k) {
      if (!b0.trim()) return;                        // the original words have it
      var inBody = tokens(b0).indexOf(k) >= 0;
      var inSubject = s0.trim() && tokens(s0).indexOf(k) >= 0;
      if (!inBody && !inSubject) {
        out.push({ field: 'body', say: 'This email needs {' + k + '}: ' + need[k] + '.' });
      }
    });
    return out;
  }

  /* ---------------------------------------------------------------
     Filling in a message
     --------------------------------------------------------------- */
  function valueOf(values, k) {
    if (!values || !Object.prototype.hasOwnProperty.call(values, k)) return null;   // not given: left as typed
    var v = values[k];
    return v == null ? '' : String(v);
  }

  /* One pass: placeholders are replaced, and what they are replaced with
     is never read again, so a customer's name that happens to contain
     {ref} stays exactly as they typed it. A placeholder not given in
     values is left as it is (the functions put {shop} in afterwards, as
     every email always has). */
  function fillPlain(text, values) {
    return String(text).replace(TOKEN, function (m, k) {
      var v = valueOf(values, k);
      return v == null ? m : v;
    });
  }
  function fill(text, values) {
    var s = String(text == null ? '' : text);
    var out = '';
    var re = /\[\[([\s\S]*?)\]\]/g;
    var last = 0, m;
    while ((m = re.exec(s))) {
      out += fillPlain(s.slice(last, m.index), values);
      var inner = m[1];
      var empty = tokens(inner).some(function (k) { return valueOf(values, k) === ''; });
      if (!empty) out += fillPlain(inner, values);
      last = re.lastIndex;
    }
    return out + fillPlain(s.slice(last), values);
  }

  /* Paragraph by paragraph, line by line. A line that only placeholders
     made empty is left out, with its line break; a paragraph left with
     nothing is left out, with its blank line. */
  function renderBody(text, values) {
    var src = String(text).replace(/\r\n?/g, '\n');
    var out = [];
    src.split(/\n[ \t]*\n/).forEach(function (p) {
      var kept = [];
      p.split('\n').forEach(function (line) {
        var hasParts = /\{[a-z_]+\}|\[\[/.test(line);
        var done = hasParts ? fill(line, values) : line;
        if (hasParts && done === '') return;
        kept.push(done);
      });
      var para = kept.join('\n');
      if (!kept.length || !/\S/.test(para)) return;
      out.push(para);
    });
    return out;
  }
  function renderSubject(text, values) {
    return fill(String(text), values).replace(/\r\n|\r|\n/g, ' ');
  }

  /* The email, ready to send: { subject, lines, text, saved, problems }.
     lines are its paragraphs (_mail.js joins them with a blank line and
     adds the signature, as it always has). saved: the shop's own
     words for it, as kept ({ subject, body } in the names where() says);
     anything empty or not checking out means the original words. */
  function render(id, values, saved) {
    var e = find(id);
    if (!e) throw new Error('No email called ' + id + '.');
    var s = saved || {};
    var subj = String(s.subject == null ? '' : s.subject);
    var body = String(s.body == null ? '' : s.body);
    var problems = check(id, subj, body);
    var subjectBad = problems.some(function (p) { return p.field === 'subject'; });
    var bodyBad = problems.some(function (p) { return p.field === 'body'; });
    var useSubject = subj.trim() && !subjectBad ? subj : e.subject;
    var useBody = body.trim() && !bodyBad ? body.replace(/^\s*\n/, '').replace(/\s+$/, '') : e.body;
    var text = renderBody(useBody, values).join('\n\n');
    return {
      subject: renderSubject(useSubject, values),
      /* Paragraph by paragraph, a placeholder that holds several (the
         pieces of an alert, the problems the monitor found) counting as
         several, as each was its own line before build 102. Joined with a
         blank line they are the text, exactly. */
      lines: text.split('\n\n'),
      text: text,
      saved: { subject: useSubject !== e.subject, body: useBody !== e.body },
      problems: problems
    };
  }

  /* ---------------------------------------------------------------
     BUILD 104 · On the customer's phone: a title and one line, filled in
     like the email, each on one line, never longer than a phone shows.
     An empty box, or words that do not check out, mean the original
     words; so does anything that comes out empty.
     --------------------------------------------------------------- */
  var PUSH_TITLE_MAX = 60;
  var PUSH_TEXT_MAX = 180;
  function oneLine(t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); }
  function cut(t, n) { return t.length > n ? t.slice(0, n - 1).replace(/\s+$/, '') + '\u2026' : t; }
  function checkPush(id, title, text) {
    var e = find(id);
    var out = [];
    if (!e || !e.push) return [{ field: 'pushText', say: 'This email has no phone message.' }];
    var known = keysOf(id).map(function (x) { return x.k; });
    function look(field, t, max) {
      var s = String(t == null ? '' : t);
      if (!s.trim()) return;
      var bad = tokens(s).filter(function (k) { return known.indexOf(k) < 0; });
      if (bad.length) {
        out.push({ field: field, say: '{' + bad.join('}, {') + '} ' + (bad.length > 1 ? 'are not placeholders' : 'is not a placeholder') +
                   ' this message can fill in. It can fill in: {' + known.join('}, {') + '}.' });
      }
      var p = partsProblem(s);
      if (p) out.push({ field: field, say: p });
      if (/[\r\n]/.test(s)) out.push({ field: field, say: 'A phone message is one line.' });
      if (s.length > max) out.push({ field: field, say: 'This can be ' + max + ' characters at most.' });
    }
    look('pushTitle', title, PUSH_TITLE_MAX);
    look('pushText', text, PUSH_TEXT_MAX);
    return out;
  }
  function renderPush(id, values, saved) {
    var e = find(id);
    if (!e || !e.push) return null;
    var s = saved || {};
    var t = String(s.title == null ? '' : s.title), x = String(s.text == null ? '' : s.text);
    var problems = checkPush(id, t, x);
    var tBad = problems.some(function (p) { return p.field === 'pushTitle'; });
    var xBad = problems.some(function (p) { return p.field === 'pushText'; });
    var title = oneLine(fill(t.trim() && !tBad ? t : e.push.title, values));
    var text = oneLine(fill(x.trim() && !xBad ? x : e.push.text, values));
    if (!title) title = oneLine(fill(e.push.title, values));
    if (!text) text = oneLine(fill(e.push.text, values));
    return { title: cut(title, PUSH_TITLE_MAX), text: cut(text, PUSH_TEXT_MAX), problems: problems };
  }
  function savedPushFrom(id, settingsByKey) {
    var w = where(id);
    if (!w || !w.pushTitle) return {};
    var row = (settingsByKey && settingsByKey[w.key]) || {};
    return { title: row[w.pushTitle], text: row[w.pushText] };
  }
  /* Whether a step's email (and its phone message) is switched on. */
  function isOn(id, settingsByKey) {
    var w = where(id);
    if (!w || !w.on) return true;
    var row = (settingsByKey && settingsByKey[w.key]) || {};
    return row[w.on] !== false;
  }
  /* Whether phone messages about orders are on at all. */
  function phonesOn(settingsByKey) {
    var row = (settingsByKey && settingsByKey.emails) || {};
    return row.orderPhones !== false;
  }
  /* A step's name: the shop's (one line, sixty characters at most), or the
     original. row: the 'emails' settings. The three kinds without a name
     on the order page (the courier's details, a short update, a
     correction) say what they are, in words that are not changed here. */
  function stepName(kind, row) {
    var st = null;
    for (var i = 0; i < STEPS.length; i++) if (STEPS[i].kind === kind) st = STEPS[i];
    if (!st) return Object.prototype.hasOwnProperty.call(OTHER_STEPS, kind) ? OTHER_STEPS[kind] : '';
    var own = oneLine(row && row[st.field]);
    return own && own.length <= STEP_NAME_MAX && !/[{}]|\[\[|\]\]/.test(own) ? own : st.words;
  }

  /* The shop's words for one email, out of the settings that keep them. */
  function savedFrom(id, settingsByKey) {
    var w = where(id);
    if (!w) return {};
    var row = (settingsByKey && settingsByKey[w.key]) || {};
    return { subject: row[w.subject], body: row[w.body] };
  }

  var api = {
    VERSION: VERSION,
    GROUPS: GROUPS,
    LIST: LIST,
    PLACEHOLDERS: PH,
    find: find,
    where: where,
    keysOf: keysOf,
    sample: sample,
    tokens: tokens,
    check: check,
    fill: fill,
    render: render,
    savedFrom: savedFrom,
    SUBJECT_MAX: SUBJECT_MAX,
    BODY_MAX: BODY_MAX,
    /* build 104 */
    STEPS: STEPS,
    STEP_NAME_MAX: STEP_NAME_MAX,
    PUSH_TITLE_MAX: PUSH_TITLE_MAX,
    PUSH_TEXT_MAX: PUSH_TEXT_MAX,
    checkPush: checkPush,
    renderPush: renderPush,
    savedPushFrom: savedPushFrom,
    isOn: isOn,
    phonesOn: phonesOn,
    stepName: stepName
  };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.VBP_EMAILS = api;
}(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this)));
