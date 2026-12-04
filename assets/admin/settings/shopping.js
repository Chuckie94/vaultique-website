/* =====================================================================
   Vaultique Boutique Point - Admin > Settings > Shopping
   ---------------------------------------------------------------------
   What customers see on a product, and what they can do with it.

   Reviews used to live here, split across two groups. They are all in
   Settings > Reviews now - shown or not, written or not, and what
   happens to a new one - together rather than in two places.

   Stock: the POS feed sends whether a piece is in stock and whether only
   a few are left, and never the count itself. That comparison happens on
   the server, so "Show low stock warning" can exist without the number
   ever reaching a browser. Where "a few" begins is set by LOW_STOCK_AT
   in the Netlify environment variables, and is three by default.

   Checkout: ordering happens on WhatsApp, which is the design. A
   customer can gather several pieces in the cart and send them as one
   order, or buy a single piece straight from its card; both compose a
   message rather than taking a payment. What the checkout settings
   decide is what gets asked for before that message is composed, so the
   first thing to arrive is a complete order rather than "is this
   available?". The details travel in the message.

   Guest checkout is shown but locked. With no customer accounts there is
   nothing for it to be the alternative to, and a switch that does
   nothing is worse than one that says why.
   ===================================================================== */
(function () {
  'use strict';
  if (!window.VBP_ADMIN) return;

  var A = window.VBP_ADMIN;

  var SORTS = [
    { value: 'featured',    label: 'Featured' },
    { value: 'price-asc',   label: 'Price: low to high' },
    { value: 'price-desc',  label: 'Price: high to low' },
    { value: 'name',        label: 'Name A–Z' },
    { value: 'available',   label: 'In stock first' }
  ];

  var DEFAULTS = {
    showOutOfStock: true,
    soldOutDays: 0,
    showSku: true,
    showLowStock: true,
    showCategory: true,
    showBadges: true,
    /* Moved to Settings > Reviews. Kept here so a shop that had already
       switched either of them off still loads that answer, which is what
       the Reviews section reads once to carry it across. Neither is
       drawn on this page any more. */
    showReviews: true,
    defaultSort: 'featured',
    photoAutoSwipe: false,
    photoSwipeSeconds: 4,
    photoSizes: false,      // build 96: photos at the size a card shows them
    secondPhotoOnPoint: false,   // build 96: a card's hover photo fetched when pointed at
    rewardsOnline: false,
    askWhere: true,
    askWhereTitle: '',
    askWhereNote: '',

    enquiries: true,
    wishlist: true,
    sharing: true,
    compare: true,          // build 90
    customerReviews: true,

    whatsappCheckout: true,
    requireName: true,
    requirePhone: true,
    requireEmail: false,
    requireAddress: false,
    orderNotes: true,
    deliveryInstructions: true,
    checkoutLabel: 'Buy',
    consentText: 'I confirm that the information provided is accurate and consent to Vaultique Boutique processing my personal information for the purposes of fulfilling and managing my order, including processing or storage by authorised service providers outside Zambia, in accordance with the Privacy Policy.'
  };

  A.store.registerDefaults('shopping', DEFAULTS);

  A.registerSetting({
    key: 'shopping',
    title: 'Shopping',
    summary: 'Catalogue behaviour, stock display and how customers place an order.',
    render: function (host, ctx) {
      ctx.ui.form(host, {
        key: 'shopping',
        savedMessage: 'Saved ✓ — the site picks this up within about a minute',

        groups: [
          {
            title: 'Product display',
            note: 'What appears on a product card and on its page.',
            fields: [
              { type: 'toggle', name: 'showOutOfStock', label: 'Show pieces that are sold out',
                hint: 'Off hides them entirely. On shows them marked Sold Out, which lets ' +
                      'someone ask you to let them know when it is back.' },
              { type: 'number', name: 'soldOutDays', label: 'Then hide them after (days)', min: 0, max: 365,
                showIf: function (v) { return v.showOutOfStock !== false; },
                hint: 'A piece shows as Sold Out for this many days, then leaves the shop, the homepage ' +
                      'and search by itself. It comes back the moment it is in stock again. 0 keeps ' +
                      'showing it. A piece with any colour or size still in stock never counts as sold out. ' +
                      'Needs supabase-sold-out.sql.' },
              { type: 'toggle', name: 'showBadges', label: 'Show badges',
                hint: 'The New In and In Stock marks on a photo.' },
              { type: 'toggle', name: 'showLowStock', label: 'Show low stock warning',
                hint: 'Shows "Only a few left" when a piece is running down. The number ' +
                      'itself stays in the POS and never reaches the website.' },
              { type: 'toggle', name: 'showCategory', label: 'Show category',
                hint: 'The small line above a product name, and its row in the details.' },
              { type: 'toggle', name: 'showSku', label: 'Show product code',
                hint: 'The SKU row in the product details. Customers rarely need it, ' +
                      'but it makes an order unambiguous.' },
              { type: 'select', name: 'defaultSort', label: 'Default sorting', options: SORTS,
                hint: 'How the shop is ordered before anyone changes it.' },
              { type: 'toggle', name: 'photoAutoSwipe', label: 'Photos swipe by themselves',
                hint: 'Pieces with more than one photo move through them on their own: in the ' +
                      'shop, on the homepage and on the piece\u2019s own page. A photo pauses while ' +
                      'the customer points at it, and stops once they swipe or tap through it themselves.' },
              { type: 'number', name: 'photoSwipeSeconds', label: 'Seconds on each photo',
                min: 2, max: 15, suffix: 'seconds',
                showIf: function (v) { return !!v.photoAutoSwipe; },
                hint: 'Four is a comfortable pace.' },
              { type: 'toggle', name: 'photoSizes', label: 'Photos at the size the shop shows them',
                hint: 'The shop\u2019s cards ask Netlify for each photo 600 pixels wide, as WebP or AVIF ' +
                      'where the phone takes it, instead of the whole photo from Supabase Storage: less ' +
                      'data for customers, and far less of the 5 GB a month Supabase\u2019s Free plan ' +
                      'allows. Needs the [images] line in netlify.toml set to this website\u2019s Supabase ' +
                      'address first (HOW-TO-UPLOAD.txt, build 96); until then every photo is shown as ' +
                      'before. Try it on a deploy preview before the live shop.' },
              { type: 'toggle', name: 'secondPhotoOnPoint', label: 'Second photo only when pointed at',
                hint: 'A card’s second photo appears while a mouse is over it, yet every card in ' +
                      'reach fetches it as the shop opens: on a phone, which has no mouse, half the photos ' +
                      'it downloads are never seen. On, the second photo is fetched the first time the ' +
                      'mouse comes over the card. Phones fetch half as many photos; a computer shows the ' +
                      'second photo a moment later the first time. Photos that swipe by themselves are ' +
                      'not affected.' }
            ]
          },
          {
            title: 'Where visitors browse from',
            note: 'A visitor\u2019s town cannot be read from their connection: Zambia\u2019s mobile ' +
                  'networks send everybody through Lusaka. So the website asks, once, after somebody ' +
                  'has looked around for a little while: one tap on a town, or Country, Province and ' +
                  'Town. The answer is remembered on their phone and puts them in the right place on ' +
                  'the map in Analytics. Nobody has to answer, and the shop\u2019s own devices are never asked.',
            fields: [
              { type: 'toggle', name: 'askWhere', label: 'Ask visitors where they are browsing from' },
              { type: 'text', name: 'askWhereTitle', label: 'The question', maxLength: 80,
                placeholder: 'Where are you browsing from?',
                showIf: function (v) { return v.askWhere !== false; } },
              { type: 'text', name: 'askWhereNote', label: 'The line under it', maxLength: 200,
                placeholder: 'One tap helps us know where our customers are. We will not ask again.',
                showIf: function (v) { return v.askWhere !== false; } }
            ]
          },
          {
            title: 'What customers can do',
            fields: [
              { type: 'toggle', name: 'enquiries', label: 'Product enquiries',
                hint: 'The Enquire button on a piece that is sold out. It opens the live chat.' },
              { type: 'toggle', name: 'wishlist', label: 'Wishlist',
                hint: 'The heart on each piece, and the saved list behind it. Off also ' +
                      'removes the wishlist from the header.' },
              { type: 'toggle', name: 'rewardsOnline', label: 'Vaultique Rewards on the website',
                hint: 'Registered customers link their customer number in their account, see their points, and use ' +
                      'them on WhatsApp orders. Needs customer accounts on, supabase-rewards.sql run, and ' +
                      'POS_REWARDS_KEY, the platform\u2019s rewards door key, set in Netlify.' },
              { type: 'toggle', name: 'sharing', label: 'Product sharing',
                hint: 'A share button on each piece. Opens the phone’s own share ' +
                      'sheet, and copies the link on a computer.' },
              { type: 'toggle', name: 'compare', label: 'Compare pieces side by side',
                hint: 'A Compare button on each piece. Two to four chosen pieces are shown ' +
                      'together, their price, availability and details in rows. Kept on the ' +
                      'customer’s own device.' },
              { type: 'note', label: 'Reviews',
                text: 'Whether reviews appear, who may write them, and what happens to a new ' +
                      'one are all in Settings > Reviews now, together rather than split ' +
                      'across two sections.' }
            ]
          },
          {
            title: 'Checkout',
            note: 'Ordering happens on WhatsApp. Anything marked below is asked for first, ' +
                  'so the message that reaches you is a complete order rather than a question.',
            fields: [
              { type: 'toggle', name: 'whatsappCheckout', label: 'WhatsApp checkout',
                hint: 'Off turns the shop into a catalogue: prices and pieces stay, ' +
                      'the buy buttons go. Enquiries are separate and stay as you set them above.' },
              { type: 'text', name: 'checkoutLabel', label: 'Checkout button text',
                maxLength: 40, required: true,
                showIf: function (v) { return !!v.whatsappCheckout; },
                hint: 'What the button on each piece says.' },
              { type: 'note', name: 'guestNote',
                label: 'Guest checkout moved',
                text: 'Whether somebody may buy without an account is a question about ' +
                      'accounts, so it now sits in Settings > Customer Accounts beside ' +
                      'registration and the rest of them, rather than here beside the ' +
                      'catalogue.' },
              { type: 'toggle', name: 'requireName', label: 'Ask for a name',
                showIf: function (v) { return !!v.whatsappCheckout; } },
              { type: 'toggle', name: 'requirePhone', label: 'Ask for a phone number',
                showIf: function (v) { return !!v.whatsappCheckout; },
                hint: 'Worth having even though WhatsApp carries a number: the one they ' +
                      'message from is not always the one to call about a delivery.' },
              { type: 'toggle', name: 'requireEmail', label: 'Ask for an email address',
                showIf: function (v) { return !!v.whatsappCheckout; } },
              { type: 'toggle', name: 'requireAddress', label: 'Ask for a delivery address',
                showIf: function (v) { return !!v.whatsappCheckout; } },
              { type: 'toggle', name: 'orderNotes', label: 'Offer a notes box',
                showIf: function (v) { return !!v.whatsappCheckout; },
                hint: 'An optional line for anything else: a gift message, a preferred delivery day.' },
              { type: 'toggle', name: 'deliveryInstructions', label: 'Ask for delivery instructions',
                hint: 'An optional box for the courier, shown only when the order is to be delivered: a ' +
                      'landmark, the gate, the best time to come. It goes with the order, both ways, and the ' +
                      'customer can change it on their order until it is on its way (you are emailed when they ' +
                      'do). Needs supabase-delivery.sql to be kept on the order.' },
              { type: 'textarea', name: 'consentText', label: 'What customers agree to before ordering',
                maxLength: 600, required: true,
                hint: 'Always asked: no order goes on WhatsApp, from the cart or paid online until the ' +
                      'customer ticks this. The order message says they agreed, and each order keeps ' +
                      'when the box was ticked, the IP address the order came from and these words, ' +
                      'as they were at that moment (Admin > Orders). The words "Privacy ' +
                      'Policy" become a link to your privacy policy.' }
            ]
          }
        ],

      });
    }
  });
})();
