/* =====================================================================
   Vaultique Boutique Point — storefront app
   Vanilla JS, no dependencies. Reads the product-only feed at /api/products
   (served by the Netlify function) and renders the luxury storefront.
   WhatsApp is the checkout. The POS is never contacted by the browser.
   ===================================================================== */
(function () {
  'use strict';

  // ------------------------------------------------------------------ config
  var WA_SHOP = '260978323036';              // +260 97 832 3036  (default: orders & shopping)
  var WA_ENQUIRY = '260963539728';           // +260 96 353 9728  (general enquiries)
  var IG_HANDLE = '';                        // set your Instagram handle (no @) when ready
  var EMAIL = 'vaultiqueboutique@outlook.com';
  var IMG_EXTS = ['jpg', 'jpeg', 'png', 'webp'];
  var YEAR = new Date().getFullYear();

  // website's own Supabase (presentation data only; separate from POS).
  // Configured in config.js. If absent, the site runs on the POS feed alone.
  var WEB = (window.VBP_CONFIG && window.VBP_CONFIG.SUPABASE_URL && window.VBP_CONFIG.SUPABASE_ANON_KEY)
    ? window.VBP_CONFIG : null;
  var META = {};      // sku -> { image_url, gallery[], featured, is_new, hidden, description }
  var CONTENT = {};   // editable site content document
  var REVIEWS = [];   // approved reviews (site-wide when sku is null)
  // Settings > General in the admin. Defaults match the admin's own, so the
  // site reads the same whether or not the row has ever been saved.
  var SETTINGS = {
    businessName: 'Vaultique Boutique Point',
    tagline: 'Curated Elegance, Accessible Luxury',
    description: '',
    country: 'Zambia',
    city: 'Lusaka',
    address: '',
    timezone: 'Africa/Lusaka',
    currency: 'ZMW',
    dateFormat: 'DD/MM/YYYY',
    numberFormat: '1,234.56',
    businessHours: null,
    websiteStatus: 'live',
    maintenanceMode: false,
    maintenanceMessage: '',
    previewKey: ''     // never filled since build 76: the key stays in the database
  };
  var FMT = window.VBP_FORMAT || null;
  var THEME = window.VBP_THEME || null;
  var CT = window.VBP_CONTACT || null;
  var CONTACT = null;               // Settings > Contact & Social
  // Settings > Payments. Only the public half ever reaches here: which
  // methods are accepted, what they are called and what customers are
  // told. Account numbers live in a table this key cannot read.
  var PAY = null;
  // Settings > Homepage. The announcement, the hero, the story and the
  // values: the parts of the page that are words rather than products.
  var HOME = null;
  var SEC = window.VBP_SECTIONS || null;
  var HOME_TESTIMONIALS = [];       // quotes the shop wrote, not reviews customers left
  // Settings > Shopping. Defaults match the admin's, so the shop behaves the
  // same whether or not that section has ever been opened.
  var SHOP = {
    showOutOfStock: true, soldOutDays: 0, showSku: true, showLowStock: true, showCategory: true,
    showBadges: true, showReviews: true, defaultSort: 'featured',
    photoAutoSwipe: false, photoSwipeSeconds: 4,
    photoSizes: false,                          // build 96: photos at the size a card shows them
    secondPhotoOnPoint: false,                  // build 96: a card's hover photo fetched when pointed at
    rewardsOnline: false,
    askWhere: true, askWhereTitle: '', askWhereNote: '',
    enquiries: true, wishlist: true, sharing: true, customerReviews: true,
    whatsappCheckout: true,
    requireName: true, requirePhone: true, requireEmail: false, requireAddress: false,
    orderNotes: true, deliveryInstructions: true, checkoutLabel: 'Buy',
    compare: true,                              // build 90: two to four pieces side by side
    consentText: 'I confirm that the information provided is accurate and consent to Vaultique Boutique processing my personal information for the purposes of fulfilling and managing my order, including processing or storage by authorised service providers outside Zambia, in accordance with the Privacy Policy.'
  };
  // Settings > Pricing & Tax. Defaults match the admin's, and match the way
  // the shop was written before the section existed: a K in front, decimals
  // only when the amount has them, and the VAT line that used to be typed
  // into the product page by hand.
  var PRICING = {
    currencySymbol: '', currencyPosition: 'before', decimalPlaces: 'auto',
    taxMode: 'included', taxRate: 16, taxLabel: 'VAT',
    trackReductions: true, minReductionPercent: 5, reductionDays: 30,
    showSalePrice: true, showOriginalPrice: true, showDiscountPercent: true,
    percentWhere: 'both',
    onRequestEnabled: true, onRequestText: 'Price on request',
    onRequestButton: 'Ask about this piece',
    // promoName is the shop's own label for a promotion and is never shown
    // to a customer. It is mirrored here anyway so this list and the admin's
    // stay identical: a settings row the storefront only half-knows is how
    // a shop starts behaving differently the moment somebody presses Save.
    promoEnabled: false, promoName: '', promoType: 'percent', promoAmount: '',
    promoScope: 'all', promoCategories: '', promoFrom: '', promoTo: '',
    overridesEnabled: false
  };
  var MONEY = null;                 // the shop's money style, built once per load
  var ACCT = window.VBP_ACCOUNT || null;
  var SEO = window.VBP_SEO || null;
  var CARE = window.VBP_CARE || null;
  // Settings > Customer Care. An empty card list means the four the site
  // came with, so a shop that has never opened the section keeps them.
  /* Settings > Newsletter. Every one of these was written into
     index.html until now. The values here are exactly what the page has
     always said, so a shop that never opens the section sees no change. */
  /* Settings > Reviews. showReviews and customerReviews used to live in
     Shopping; they are read from there as a fallback so a shop that
     switched either off, and has not opened the new section yet, keeps
     its answer. See reviewsShown() and reviewsOpen(). */
  var REVIEWSET = {
    showReviews: true,
    showRatings: true,
    customerReviews: true,
    anonymous: false,
    anonymousLabel: 'A customer',
    autoPublish: false,
    minAutoRating: 4,
    /* Build 90: who may review a piece. 'buyers' (signed in, and bought
       it; marked Verified buyer) or 'anyone'. The database asks the same
       setting (supabase-shopping.sql, reviews_open_to_all). */
    whoReviews: 'buyers'
  };

  var REVIEW_ROW = false;   // whether Settings > Reviews has ever been saved

  var NEWSLETTER = {
    enabled: true,
    eyebrow: 'Stay in the know',
    heading: 'Join the list',
    blurb: 'New arrivals, private offers and styling notes, straight to your inbox.',
    placeholder: 'Your email address',
    buttonLabel: 'Subscribe',
    welcome: 'Thank you. You are on the list.',
    privacyNote: 'We respect your privacy and will never share your details.',
    /* Carried so the admin and the shop declare the same set. The sign-up
       form reads them from here through account.js, not from the band. */
    offerAtSignup: false,
    signupLabel: 'Email me new arrivals and private offers',
    /* Carried so the admin and the shop declare the same set. These four
       are the wording of an email the shop sends from the admin; nothing
       on the customer's side of the site reads them. */
    welcomeSubject: '', welcomeEmail: '', unsubscribeMessage: '', footer: ''
  };

  var CARESET = {
    careEnabled: true,
    careEyebrow: 'Here to help',
    careHeading: 'Size, delivery & returns',
    careSub: 'Everything you need to shop with confidence. Still unsure? Message us any time.',
    cards: [],
    faqEnabled: false, faqEyebrow: 'Questions', faqHeading: 'Frequently asked',
    faqSub: '', faqs: [], faqAskEnabled: true,
    faqAskText: 'Enquire'
  };
  // Settings > SEO. Empty by default: with nothing saved, every page falls
  // back to General's name and description, which is what it did before.
  var SEOSET = {
    title: '', description: '', keywords: '',
    /* Empty, so that a shop which has never opened Settings > SEO
       describes itself by the address it is actually being read at.
       A domain written in here would be claimed as the real home of
       every page on any site running this code, which is how a site
       gets dropped in favour of the one it names. seo.js falls back to
       location.origin when this is blank. */
    canonicalBase: '',
    ogTitle: '', ogDescription: '',
    googleVerification: '', bingVerification: '',
    sitemapEnabled: true, indexing: 'index', robotsExtra: '',
    pages: {}
  };
  // Settings > Customer Accounts. Off by default: a shop that has never
  // opened the section has no sign in anywhere, which is how it ran before.
  var ACCOUNTS = {
    accountsEnabled: false, registration: 'open', guestCheckout: true,
    emailVerification: true, phoneVerification: false,
    passwordMinLength: 8, passwordNeedsNumber: true, passwordNeedsSymbol: false,
    passwordReset: true,
    accountDeletion: true,
    deletionNote: 'Your account and saved addresses are removed. Orders already placed ' +
                  'are kept, since we need them for our own records.',
    orderHistory: true, historyScope: 'all', historyMonths: 12,
    savedAddresses: true, maxAddresses: 5,
    wishlistFollowsAccount: true,
    signupConsentText: '',
    /* Build 90: the portal's shopping (supabase-shopping.sql), each on
       unless switched off in Settings > Customer Accounts. */
    productAlerts: true, giftLists: true, shoppingPrefs: true, orderAgain: true,
    /* Build 102: passkeys (assets/account.js), off until the owner has
       switched them on in Supabase and then in Settings > Customer Accounts,
       and offered only on the address they belong to. */
    passkeys: false, passkeyDomain: 'vaultiqueboutique.com'
  };
  // Settings > Delivery & Collection. Defaults match the admin's, and the
  // wording matches the paragraph that used to be printed into the product
  // page, so a shop that has never opened the section reads as it did.
  var DELIVERY = {
    deliveryEnabled: true, areas: [], showFees: false,
    standardFee: '', standardDays: 'Confirmed on WhatsApp', freeOver: '',
    feesNote: 'Fees are calculated by distance and confirmed on WhatsApp before dispatch.',
    speeds: 'standard', sameDayFee: '', sameDayCutoff: '14:00',
    sameDayNote: 'Same-day delivery in Lusaka for orders confirmed before the cut-off.',
    pickupEnabled: true, pickupUseShopAddress: true, pickupLocation: '',
    pickupInstructions: 'Your order is held at the boutique for collection during trading hours. We will confirm on WhatsApp as soon as it is ready.',
    pickupNumberOverride: false, pickupNumber: '',
    terms: 'We deliver nationwide across Zambia where possible. Collection in person ' +
           'can also be arranged.',
    instructions: 'Tell us your area when you message and we will confirm the fee and ' +
                  'the timing before anything is dispatched.',
    numberOverride: false, number: ''
  };
  var BRANDING = null;              // Settings > Branding & Appearance
  var THEME_MEMO = 'vbp_theme';     // last applied theme, so a return visit is not repainted
  var POLICIES = (window.VBP_DEFAULT_POLICIES || []).slice();  // editable in admin

  // ------------------------------------------------------------------ helpers
  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function slug(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  /* A link typed into the settings, followed only if it is one of the kinds
     Settings > Homepage accepts (settings/homepage.js): a page on this site
     (#/... or /...), a web address (https:// or http://), an email
     (mailto:) or a phone number (tel:). The admin's form checks that, but
     the database cannot, so anything else written straight into it
     (javascript:, data: and the like) comes back as '' and the button keeps
     its own behaviour (build 78, W-13). Browsers skip tabs and line breaks
     inside an address, so a link with any is refused outright. */
  function safeHref(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s || /[\u0000-\u001f\u007f]/.test(s)) return '';
    if (/^#\//.test(s)) return s;
    if (/^\/(?![\/\\])/.test(s)) return s;
    if (/^https?:\/\/[^\/\\\s]/i.test(s)) return s;
    if (/^mailto:[^\s]/i.test(s) || /^tel:\+?[\d\s().-]+$/i.test(s)) return s;
    return '';
  }
  /* The announcement bar is the one place the settings may carry a little
     formatting: bold, italics, a line break, a link. Only that survives
     (build 78): any other tag is reduced to its text (a script, a style or
     a frame to nothing at all), every attribute is dropped, and a link
     keeps its address only if safeHref accepts it. The text is read inside
     a <template>, where nothing in it runs or loads, and the bar is built
     from new elements rather than from the text itself. */
  var SAFE_TAGS = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, SMALL: 1, SPAN: 1, BR: 1, A: 1 };
  var DROP_TAGS = /^(SCRIPT|STYLE|TEMPLATE|IFRAME|FRAME|OBJECT|EMBED|NOSCRIPT|SVG|MATH|TEXTAREA|SELECT|TITLE)$/;
  function fillSafe(target, html) {
    target.textContent = '';
    var t = document.createElement('template');
    if (!('content' in t)) { target.textContent = String(html == null ? '' : html).replace(/<[^>]*>/g, ''); return; }
    t.innerHTML = String(html == null ? '' : html);
    (function copy(from, to) {
      Array.prototype.forEach.call(from.childNodes, function (n) {
        if (n.nodeType === 3) { to.appendChild(document.createTextNode(n.nodeValue)); return; }
        if (n.nodeType !== 1) return;
        var tag = String(n.tagName).toUpperCase();
        if (DROP_TAGS.test(tag)) return;
        if (!SAFE_TAGS[tag]) { copy(n, to); return; }
        var e = document.createElement(tag.toLowerCase());
        if (tag === 'A') {
          var href = safeHref(n.getAttribute('href'));
          if (href) {
            e.setAttribute('href', href);
            if (/^https?:/i.test(href)) { e.setAttribute('target', '_blank'); e.setAttribute('rel', 'noopener'); }
          }
        }
        to.appendChild(e);
        if (tag !== 'BR') copy(n, e);
      });
    })(t.content, target);
  }
  function moneyStyle() {
    if (MONEY) return MONEY;
    if (FMT) MONEY = FMT.moneyStyle(SETTINGS, PRICING);
    return MONEY;
  }
  function formatPrice(n) {
    if (FMT) return FMT.money(n, moneyStyle());
    var num = Number(n) || 0;
    var hasDec = (Math.round(num * 100) / 100) % 1 !== 0;
    return 'K' + num.toLocaleString('en-US', {
      minimumFractionDigits: hasDec ? 2 : 0, maximumFractionDigits: 2
    });
  }
  /* Everything a price has to say about one piece, worked out once. The
     card, the quick view, the detail page, the search row and the message
     that goes to WhatsApp all read this, so none of them can disagree. */
  function priceOf(p) {
    if (FMT && FMT.priceView) return FMT.priceView(p, PRICING, moneyStyle());
    return { onRequest: false, now: Number(p.price) || 0, nowText: formatPrice(p.price),
             wasText: '', offText: '', percent: 0, saved: 0, tax: '', isSale: false };
  }
  /* The price as a line of text, with the original and the saving where
     there is one. Used wherever a price is a string rather than markup. */
  function priceLine(p) {
    var v = priceOf(p);
    if (v.onRequest) return v.nowText;
    return v.wasText ? v.nowText + ' (was ' + v.wasText + ')' : v.nowText;
  }
  /* The price as markup, for the places that can afford the strike
     through and the percentage. */
  function priceHtml(p, cls) {
    var v = priceOf(p);
    var out = '<span class="px-now">' + esc(v.nowText) + '</span>';
    if (v.wasText) out += ' <span class="px-was">' + esc(v.wasText) + '</span>';
    if (v.offText && PRICING.percentWhere !== 'badge') {
      out += ' <span class="px-off">' + esc(v.offText) + '</span>';
    }
    return '<div class="' + (cls || 'p') + (v.onRequest ? ' on-request' : '') + '">' + out + '</div>';
  }
  /* The tax line, or nothing at all when the shop would rather not say. */
  function taxHtml() {
    var t = FMT && FMT.taxLine ? FMT.taxLine(PRICING) : '';
    return t ? '<div class="detail-vat">' + esc(t) + '</div>' : '';
  }
  /* What the piece comes to on layby: the deposit, the balance and each
     month, from its selling price and Settings > Payments. On the product
     page only, and only where the piece can be had with its price on
     show. Display only: nothing here starts a layby, takes a deposit or
     holds the piece back. */
  function laybyHtml(p) {
    var L = window.VBP_LAYBY;
    if (!L || !p || !p.available || onRequest(p)) return '';
    var t = L.terms(PAY);
    var e = t ? L.estimate(priceOf(p).now, t.deposit, t.months) : null;
    if (!e) return '';
    return '<div class="layby" role="group" aria-label="Layby estimate">' +
      (e.balance > 0
        ? '<div class="layby-pill"><span class="layby-from">From <b>' + esc(money2(e.monthly)) +
          '</b> per month</span> <span class="layby-over">over ' + e.months +
          (e.months === 1 ? ' month' : ' months') + '</span></div>'
        : '') +
      '<dl class="layby-rows">' +
        '<div><dt>Product price</dt><dd>' + esc(money2(e.price)) + '</dd></div>' +
        '<div><dt>Deposit (' + esc(String(e.percent)) + '%)</dt><dd>' + esc(money2(e.deposit)) + '</dd></div>' +
        '<div><dt>Remaining balance</dt><dd>' + esc(money2(e.balance)) + '</dd></div>' +
      '</dl>' +
      '<p class="layby-note"><a class="layby-terms" href="' + esc(laybyTermsHref()) + '">' +
        'Layby Terms &amp; Conditions</a> apply. This is an estimate only.</p>' +
      '</div>';
  }
  /* Money to the ngwee, always: the estimate's figures have to be seen to
     add up, which K499 beside K149.70 would not. The shop's own symbol,
     side and separators otherwise. */
  function money2(n) {
    var st = moneyStyle();
    if (FMT && st) {
      var two = {}, k;
      for (k in st) if (Object.prototype.hasOwnProperty.call(st, k)) two[k] = st[k];
      two.decimals = 2;
      return FMT.money(n, two);
    }
    return 'K' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  /* The shop's own lay-by policy, opened at it on the Policies page. Found
     by its title, so one renamed in Admin > Policies is still found; with
     none at all, the Policies page itself. */
  function laybyTermsHref() {
    var p = (POLICIES || []).filter(function (x) { return x && /lay[\s-]?by/i.test(x.title || ''); })[0];
    return pathFor('policies' + (p ? '/' + slug(p.title) : ''));
  }
  /* A piece with no price shown cannot be bought, only asked about: nobody
     can agree to a figure they have not seen. */
  function sortPrice(p, whenHidden) {
    if (onRequest(p)) return whenHidden;
    return priceOf(p).now;
  }
  function onRequest(p) {
    return !!(p && p.priceOnRequest) && PRICING.onRequestEnabled !== false;
  }
  function formatDate(v) {
    if (FMT) return FMT.date(v, SETTINGS.dateFormat);
    var d = new Date(v);
    return isNaN(d.getTime()) ? '' : d.toLocaleDateString();
  }
  function waUrl(num, text) {
    if (CT) return CT.waUrl(num, text);
    return num ? 'https://wa.me/' + num + '?text=' + encodeURIComponent(text) : '';
  }
  function shopName() {
    return (SETTINGS && SETTINGS.businessName) || 'Vaultique Boutique';
  }
  /* Which number answers which kind of message. Orders and enquiries can
     go to different phones; either falls back to the main number, and
     that falls back to the number the site shipped with. */
  function orderNumber() {
    return (CONTACT && (CONTACT.orderNumber || CONTACT.whatsapp)) || WA_SHOP;
  }
  function enquiryNumber() {
    return (CONTACT && (CONTACT.enquiryNumber || CONTACT.orderNumber || CONTACT.whatsapp)) || WA_ENQUIRY;
  }
  function orderMessage(p) {
    var tpl = (CONTACT && CONTACT.orderMessage) ||
      "Hello {business}, I'd like to buy: {product} (SKU: {sku}), {price}. Is it available?";
    if (!CT) return tpl;
    return CT.fill(tpl, {
      business: shopName(), product: p.name, sku: p.sku, price: priceLine(p)
    });
  }
  function enquiryMessage() {
    var tpl = (CONTACT && CONTACT.enquiryMessage) || 'Hello {business}, I have an enquiry.';
    return CT ? CT.fill(tpl, { business: shopName() }) : tpl;
  }
  /* Each link on the page carries the reason it was tapped; the greeting
     in front of it is built from the business name. */
  function waSay(intent) {
    return CT ? CT.greet(shopName(), intent, enquiryMessage()) : (intent || '');
  }
  /* Where a buy button points. Buying always goes through the order form,
     where the customer agrees before anything is sent, so a buy button no
     longer carries a WhatsApp address that "open in new tab" could follow
     straight past it. An enquiry about a sold-out piece is not an order
     and keeps its direct link. */
  function buyHref(p) { return canBuy(p) ? '#order' : waLink(p); }
  function buyTarget(p) { return canBuy(p) ? '' : ' target="_blank" rel="noopener"'; }

  function waLink(p) {
    /* A piece held back for a conversation asks what it costs; it does not
       offer to buy at a figure nobody has been shown. Sold out pieces keep
       the ordinary message, which already ends by asking if it is
       available. */
    if (onRequest(p)) {
      return waUrl(enquiryNumber(), askPriceMessage(p));
    }
    return waUrl(orderNumber(), orderMessage(p));
  }
  function askPriceMessage(p) {
    var text = "Hello " + shopName() + ", could you tell me the price of " +
               p.name + " (SKU: " + p.sku + ")?";
    return text;
  }
  /* BUILD 85 · "Buy", in the shop's gold: the choice between checking out
     on the website and on WhatsApp comes after the details. A label that
     names WhatsApp (the old built-in "Buy on WhatsApp", saved with the
     settings) would promise what the button no longer does, so it reads
     "Buy". Any other wording the shop typed stays as it is. */
  function checkoutLabel() {
    var t = String((SHOP && SHOP.checkoutLabel) || '').trim();
    return (!t || /whats\s*app/i.test(t)) ? 'Buy' : t;
  }
  /* Whether a piece can be bought at all. With WhatsApp checkout off the
     shop is a catalogue: the pieces and prices stay, the buy buttons go.
     Enquiries are a separate switch and are unaffected. */
  function canBuy(p) {
    if (onRequest(p)) return false;
    return !!p.available && SHOP.whatsappCheckout !== false;
  }
  /* Whether THIS person may reach the WhatsApp step. Guest checkout and
     email confirmation both live in Settings > Customer Accounts, so the
     question is asked there rather than answered here twice. */
  function mayCheckout() { return !ACCT || ACCT.mayCheckout(); }
  function canAsk(p) {
    if (SHOP.enquiries === false) return false;
    /* A piece whose price is not shown can only be asked about, whether or
       not it is in stock: the price is the thing the conversation settles. */
    if (onRequest(p)) return true;
    return !p.available;
  }
  /* What the button says when it is not a buy button. A piece held back
     for a conversation gets the shop's own wording; a sold out piece keeps
     the plain word. */
  function askLabel(p, long) {
    if (onRequest(p)) return ownWords(PRICING.onRequestButton, /^ask about this piece$/i);
    return 'Enquire';
  }
  /* The shop's own words for an Enquire button, when it has typed some.
     The old built-in wording, and any wording that names WhatsApp, read
     "Enquire": the button opens the live chat now, so a label promising
     WhatsApp would be wrong. */
  function ownWords(text, oldDefault) {
    var t = String(text || '').trim();
    if (!t || (oldDefault && oldDefault.test(t)) || /whats\s*app/i.test(t)) return 'Enquire';
    return t;
  }
  /* WHAT EACH ENQUIRE BUTTON STARTS WITH. Settings > Live Chat >
     "Enquire buttons", one box each, read below in loadWebsiteData. These
     are the words used until the shop has saved its own, and exactly the
     admin's defaults (assets/admin/settings/chat.js), so saving that page
     unchanged changes nothing. A piece's {product}, {sku} and {price} are
     filled in. The help panels each carry their own, in Customer Care. */
  var ENQ_DEFAULTS = {
    enquireShop: 'I\'d like to shop with you.',
    enquireDelivery: 'I have a question about delivery.',
    enquireFaq: 'I have a question.',
    enquirePolicies: 'I have a question about your policies.',
    enquireSoldOut: 'I\'m interested in {product} (SKU: {sku}). Will it be available again?',
    enquirePrice: 'Could you tell me the price of {product} (SKU: {sku})?'
  };
  var ENQ = {};
  function enquiryText(kind, p) {
    var t = String(ENQ[kind] == null ? '' : ENQ[kind]).trim() || ENQ_DEFAULTS[kind] || '';
    if (!p) return t;
    var vars = { product: p.name, sku: p.sku, price: priceLine(p) };
    return t.replace(/\{(\w+)\}/g, function (whole, k) {
      return Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : whole;
    });
  }
  function pieceEnquiry(p) {
    return onRequest(p) ? { kind: 'enquirePrice', piece: p, num: enquiryNumber() }
                        : { kind: 'enquireSoldOut', piece: p, num: orderNumber() };
  }

  /* EVERY "ASK US" BUTTON OPENS THE LIVE CHAT.
     The owner: "All the ask on WhatsApp should now have Enquire and route
     to the website live chat instead of WhatsApp." So each of them says
     Enquire and opens the chat window (assets/chat.js, VBP_CHAT.enquire)
     with the words the WhatsApp message used to start with, ready to send.

     WhatsApp stays behind each one as the way out, for when there is no
     chat to open: switched off in Settings > Live Chat, or hidden outside
     chat hours. Ordering is not an enquiry and is unchanged: Buy and
     Continue on WhatsApp still go to WhatsApp. */
  function enquireLink(a, how, label) {
    if (!a) return a;
    a.classList.add('btn-chat');
    a.innerHTML = chatIcon() + esc(label || 'Enquire');
    a.__how = how || {};
    a.setAttribute('data-enquire-kind', a.__how.kind || 'panel');
    paintEnquire(a);
    if (a.__enquire) return a;
    a.__enquire = true;
    a.addEventListener('click', function (e) {
      var C = window.VBP_CHAT;
      var said = a.getAttribute('data-enquire-text') || '';
      var out = a.getAttribute('target') ? a.href : '';
      if (!C || !C.enquire || (C.state && C.state() === 'off')) {
        if (!out) e.preventDefault();        // nowhere to go: stay put
        return;                              // WhatsApp, as before
      }
      e.preventDefault();
      C.enquire(said).then(function (opened) {
        if (opened || !out) return;
        var w = null;
        try { w = window.open(out, '_blank', 'noopener'); } catch (x) { w = null; }
        if (!w) location.href = out;
      });
    });
    return a;
  }
  /* The words, and the WhatsApp address behind them for when the chat is
     off, worked out from the button's description and the shop's current
     settings. Done again for every button on the page when Settings > Live
     Chat arrives, which can be after the buttons are drawn. */
  function paintEnquire(a) {
    var how = a.__how || {};
    var text = how.kind ? enquiryText(how.kind, how.piece) : String(how.text || '');
    a.setAttribute('data-enquire-text', text);
    var num = how.num || enquiryNumber();
    var out = num ? waUrl(num, waSay(text)) : '';
    if (out) { a.href = out; a.target = '_blank'; a.rel = 'noopener'; }
    else { a.href = '#'; a.removeAttribute('target'); }
  }
  function refreshEnquiries() {
    $all('[data-enquire-kind]').forEach(paintEnquire);
  }
  function waGeneral(text) {
    return waUrl(orderNumber(), waSay(text));
  }
  function waEnquiry(text) {
    return waUrl(enquiryNumber(), waSay(text));
  }

  // safe storage (degrades to memory if blocked, e.g. in preview frames)
  var mem = {};
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return mem[k] || null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) { mem[k] = v; } }
  };

  // ------------------------------------------------------------------ images
  // The stand-in shown for a product with no photo. It is drawn here rather
  // than in CSS, so it has to be told the brand colours; left hardcoded it
  // was the one navy-and-gold patch left on a re-branded shop.
  function placeholderSrc() {
    var ink = '#0B1F3A', mark = '#C8A24A', name = 'VAULTIQUE BOUTIQUE';
    if (THEME) {
      var v = THEME.variables(BRANDING);
      ink = v['navy'] || ink;
      mark = v['gold'] || mark;
    }
    var label = (SETTINGS && SETTINGS.businessName) ? SETTINGS.businessName.toUpperCase() : name;
    // The lettering is widely spaced, so a long name would run off the edge.
    if (label.length > 24) label = label.slice(0, 23).replace(/\s+$/, '') + '\u2026';
    var initials = label.split(/\s+/).slice(0, 2).map(function (w) { return w.charAt(0); }).join('');
    function enc(hex) { return hex.replace('#', '%23'); }
    var svg =
      "<svg xmlns='http://www.w3.org/2000/svg' width='480' height='600'>" +
      "<rect width='100%' height='100%' fill='" + enc(ink) + "'/>" +
      "<rect x='20' y='20' width='440' height='560' fill='none' stroke='" + enc(mark) + "' stroke-opacity='.4'/>" +
      "<text x='50%' y='45%' fill='" + enc(mark) + "' font-family='Georgia,serif' font-size='78' " +
      "text-anchor='middle' letter-spacing='8'>" + esc(initials) + "</text>" +
      "<text x='50%' y='55%' fill='" + enc(mark) + "' font-family='Arial' font-size='13' " +
      "letter-spacing='6' text-anchor='middle'>" + esc(label) + "</text></svg>";
    return 'data:image/svg+xml;charset=utf-8,' + svg;
  }
  // Optional local image files (images/<SKU>.jpg and friends) are only looked up
  // when the admin is NOT connected. Once photos are managed in the admin, probing
  // for files that do not exist would fire a 404 for every product, so we skip it.
  // Set LOCAL_IMAGES: true in config.js to force the local file fallback back on.
  var USE_LOCAL = (window.VBP_CONFIG && typeof window.VBP_CONFIG.LOCAL_IMAGES === 'boolean')
    ? window.VBP_CONFIG.LOCAL_IMAGES
    : !WEB;

  /* A photo fades in once it has arrived, rather than snapping in line by
     line as it downloads. Whatever happens -- loaded, failed, or already
     there from the cache -- it ends up shown. */
  function fadeWhenLoaded(img) {
    if (!img) return;
    img.classList.add('img-fade');
    function shown() { img.classList.add('is-in'); }
    img.addEventListener('load', shown);
    img.addEventListener('error', shown);
    if (img.complete && img.naturalWidth) shown();
    setTimeout(shown, 4000);
  }

  // <img> with: admin photo (if any) -> SKU files (if enabled) -> placeholder
  /* BUILD 96 · PHOTOS AT THE SIZE A CARD SHOWS THEM (Settings > Shopping,
     off until it is switched on).

     A photo is uploaded at up to 1800 pixels (image-shrink.js), 200 to 400
     KB, and a card in the shop shows it a few hundred pixels wide. Every
     card on every visit downloaded the whole photo from this website's
     Supabase Storage, whose Free plan allows 5 GB of downloads a month
     (WEBSITE-96-SCALE.md has the arithmetic). With the setting on, a card
     asks Netlify's image service for the photo at 600 pixels wide, as WebP
     or AVIF where the browser takes either; Netlify fetches the original
     once and keeps what it made.

     Only photos in this website's Supabase Storage are sent that way, and
     netlify.toml's [images] line must name that address (HOW-TO-UPLOAD.txt,
     build 96): until it does, Netlify refuses, and every photo falls back
     to its original, as it was before. So a photo is never lost to the
     setting: whatever Netlify cannot give, the original is shown. */
  var STORED_PHOTO = /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//;
  var CARD_PHOTO_W = 600;
  function sizedPhoto(url, w) {
    if (!SHOP.photoSizes || !url || !STORED_PHOTO.test(url)) return url;
    return '/.netlify/images?url=' + encodeURIComponent(url) + '&w=' + w;
  }
  /* The sized photo first, the original if Netlify cannot give it, and
     then whatever the caller does when the original fails too. */
  function photoInto(imgEl, url, w, lastly) {
    var sized = sizedPhoto(url, w);
    if (sized === url) { imgEl.onerror = lastly || null; imgEl.src = url; return; }
    imgEl.onerror = function () { imgEl.onerror = lastly || null; imgEl.src = url; };
    imgEl.src = sized;
  }

  function attachImgChain(imgEl, p) {
    var sku = (p && p.sku) ? p.sku : p;
    var url = (p && typeof p === 'object') ? p.image_url : null;
    if (PREVIEW) { imgEl.src = placeholderSrc(); return; }
    if (url) { photoInto(imgEl, url, CARD_PHOTO_W, function () { imgEl.onerror = null; imgEl.src = placeholderSrc(); }); return; }
    if (!USE_LOCAL) { imgEl.src = placeholderSrc(); return; }
    var i = -1;
    function next() {
      i++;
      if (i < IMG_EXTS.length) { imgEl.src = '/images/' + sku + '.' + IMG_EXTS[i]; }
      else { imgEl.onerror = null; imgEl.src = placeholderSrc(); }
    }
    imgEl.onerror = next;
    next();
  }
  function preload(url, cb) {
    if (PREVIEW || !USE_LOCAL) { cb(false); return; }
    var im = new Image();
    im.onload = function () { cb(true); };
    im.onerror = function () { cb(false); };
    im.src = url;
  }
  // resolve a usable primary image: admin photo -> first existing SKU file -> placeholder
  function resolvePrimary(p, cb) {
    var sku = (p && p.sku) ? p.sku : p;
    if (p && typeof p === 'object' && p.image_url) { cb(p.image_url); return; }
    if (PREVIEW || !USE_LOCAL) { cb(placeholderSrc()); return; }
    var i = 0;
    (function tryNext() {
      if (i >= IMG_EXTS.length) { cb(placeholderSrc()); return; }
      var url = '/images/' + sku + '.' + IMG_EXTS[i++];
      var im = new Image();
      im.onload = function () { cb(url); };
      im.onerror = tryNext;
      im.src = url;
    })();
  }
  function bgStyle(url) { return "background-image:url('" + url + "')"; }

  // ------------------------------------------------------------------ state
  var PRODUCTS = [];
  /* Whether the feed has answered yet. The cart can be opened before it
     has, and a cart that called every piece in it missing because the
     products had not arrived would be lying. */
  var FEED_LOADED = false;
  var PREVIEW = false;
  var CATEGORIES = [];   // categories that currently have products
  var ALLCATS = [];      // the categories the platform says the shop has
  // The full set of categories the boutique plans to carry. Any of these with no
  // products yet shows automatically as "Coming soon". Editable via site content
  // (set a "categories" array) or just edit this list.
  var filterCat = 'All';
  var filterColor = 'All';
  var filterSize = 'All';
  var inStockOnly = false;
  var searchTerm = '';
  var sortBy = 'featured';
  var mode = 'shop'; // or 'wishlist'

  var wishlist = parseList(store.get('vbp_wishlist'));
  var recent = parseList(store.get('vbp_recent'));
  /* The cart lives in this browser and nowhere else. Adding a piece to it
     reserves nothing, holds nothing and deducts no stock: the POS is not
     told, because until an order is sent there is no order. */
  var CART_MEMO = 'vbp_cart';
  /* The most of one piece the cart holds when the feed says nothing
     tighter. netlify/functions/products.js caps what it sends at the same
     number, so a figure below it is the stock itself. */
  var CART_MAX = 99;
  /* Lines this page has had to cut back because fewer are left than were
     in the cart: sku -> how many there had been. The panel says so on that
     line until the customer changes it. */
  var CART_CUT = {};
  /* Photos already worked out for the cart, kept for as long as the page
     lives. The panel is redrawn whole on every change, and without this
     every thumbnail would blink each time somebody tapped plus. */
  var CART_IMG = {};
  var cart = parseCart(store.get(CART_MEMO));
  function parseList(s) { try { return s ? JSON.parse(s) : []; } catch (e) { return []; } }
  function saveWishlist() {
    store.set('vbp_wishlist', JSON.stringify(wishlist));
    /* The device keeps its own copy either way, so a customer who signs
       out still has what they saved. The account copy is the one that
       travels. */
    if (ACCT && ACCT.wishlistFollows()) ACCT.pushWishlist(wishlist);
  }
  function saveRecent() { store.set('vbp_recent', JSON.stringify(recent)); }

  function bySku(sku) { for (var i = 0; i < PRODUCTS.length; i++) if (PRODUCTS[i].sku === sku) return PRODUCTS[i]; return null; }



  // ------------------------------------------------------------------ theme
  // Branding arrives with everything else, which would mean a moment of the
  // default navy and gold before the shop's own colours land. The stylesheet
  // that was worked out last time is kept and re-applied straight away, so a
  // returning visitor sees the right colours from the first paint. It is
  // replaced as soon as the real settings arrive.
  function preApplyCachedTheme() {
    if (!WEB || !THEME) return;
    var css = store.get(THEME_MEMO);
    if (!css) return;
    var tag = document.getElementById('vbp-theme');
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'vbp-theme';
      document.head.appendChild(tag);
    }
    tag.textContent = css;
  }

  function applyTheme() {
    if (!THEME) return;
    THEME.apply(BRANDING);
    try { store.set(THEME_MEMO, THEME.cssFor(BRANDING)); } catch (e) {}
  }

  /* The shop's own logo and colours, asked for on their own and ahead of
     everything else.

     They used to arrive with the other sixteen settings in
     loadWebsiteData, which gathers them all and applies them in one go
     once the slowest has answered — and loadWebsiteData does not start
     until /api/products has come back, because it is called from there.
     So the logo was two waits deep: the catalogue first, and then the
     slowest of seventeen settings requests after it.

     For almost all of those that is right. A page drawn half from the
     new settings and half from the old would be worse than one drawn a
     moment later, and none of it is on screen before the products are
     anyway. The logo is the exception, because while we wait it is not
     missing — it is WRONG. index.html ships with the logo the site was
     built with sitting in the header, so a shop that had uploaded its
     own sat looking at the old one for as long as both waits took, and
     then watched it change. Long enough to notice, and the obvious
     reading of it is that the upload did not work.

     The colours have had a cure for this all along: preApplyCachedTheme,
     just above, replays the last visit's stylesheet before any of this
     is asked for. But it keeps CSS, and a logo is not CSS.

     So this one row is fetched at load, beside the catalogue instead of
     behind it, and the theme is applied the moment it arrives. Nothing
     in the theme reads anything but branding, so there is nothing for it
     to wait for.

     Asked for once, however many times this is called: loadWebsiteData
     waits on this same promise rather than making the request again, so
     the shop is never asked twice for one row. */
  var brandingAsked = null;
  function startBranding() {
    if (brandingAsked) return brandingAsked;
    if (!WEB) return (brandingAsked = Promise.resolve());

    var base = WEB.SUPABASE_URL.replace(/\/+$/, '');
    var h = { apikey: WEB.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + WEB.SUPABASE_ANON_KEY };

    brandingAsked = fetch(base + '/rest/v1/site_settings?key=eq.branding&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        BRANDING = (rows && rows[0] && rows[0].data) || null;
        /* An early logo is a nicety; the load is not. Nothing here is
           allowed to cost the shop the rest of its settings.

           applyTheme runs a second time in finishLoad, and has to: if
           this request fails the line below never runs, and that one
           still puts the shipped defaults up. Twice costs one stylesheet
           write and is otherwise invisible — every piece of it sets a
           value rather than adding one. */
        try { applyTheme(); } catch (e) {}
      })
      .catch(function () {});

    return brandingAsked;
  }



  // Settings > Shopping on the page. The per-product pieces are handled
  // where each card and page is drawn; this covers what sits outside them.
  function applyShopSettings() {
    // The shop opens on the chosen order, and the dropdown agrees with it.
    if (SHOP.defaultSort) {
      sortBy = SHOP.defaultSort;
      var sel = $('#sortSelect');
      if (sel) {
        sel.value = SHOP.defaultSort;
        if (sel.selectedIndex < 0) { sel.selectedIndex = 0; sortBy = sel.value; }
      }
    }

    // With the wishlist off, its heart in the header has nothing behind it.
    if (!SHOP.wishlist) {
      var wb = $('#wishBtn');
      if (wb) wb.classList.add('hide');
    }

    /* A shop with WhatsApp checkout switched off is a catalogue: no piece
       carries a buy button, so no piece carries an add-to-cart button, and
       a cart icon over an empty cart nobody can fill is furniture. The
       cart itself is left alone — whatever a customer gathered before the
       switch was thrown is still theirs when it is thrown back. */
    if (SHOP.whatsappCheckout === false) {
      var cbn = $('#cartBtn');
      if (cbn) cbn.classList.add('hide');
    }

    // Reviews: showing them and accepting them are separate switches.
    if (!reviewsShown()) {
      var sec = $('#reviews');
      if (sec) sec.classList.add('hide');
    }
    if (!reviewsOpen()) {
      $all('#siteReviewBtn, [data-review-open]').forEach(function (b) { b.classList.add('hide'); });
    }
  }




  // ---------------------------------------------------------------- hero photos
  /* THE HERO, AS EARLY AS IT CAN BE. The photos are named in Settings >
     Homepage, so the page cannot know them until that row arrives. They
     are painted the moment it does -- not after the other sixteen
     settings rows and the catalogue -- and remembered in this browser, so
     that on the next visit index.html asks for the first one while the
     page is still being read, before any script has run. */
  var HERO_MEMO = 'vbp_hero';
  function paintHeroPhotos(h) {
    if (!h) return;
    var urls = [];
    ['#heroPhoto1', '#heroPhoto2', '#heroPhoto3'].forEach(function (sel, i) {
      var url = h['heroImage' + (i + 1)] || '';
      urls.push(url);
      var e = $(sel);
      if (!e || !url) return;
      var css = "url('" + url + "')";
      if (e.style.backgroundImage.replace(/"/g, "'") !== css) e.style.backgroundImage = css;
    });
    try {
      if (h.heroEnabled === false || !urls.some(Boolean)) localStorage.removeItem(HERO_MEMO);
      else localStorage.setItem(HERO_MEMO, JSON.stringify(urls));
    } catch (e) {}
  }

  // ------------------------------------------------- the announcement strip
  /* BUILD 100 · THE SHOP'S OWN WORDS, OR NO STRIP. The owner: "Nationwide
     delivery and shop and buy on WhatsApp should go. Best alternative,
     make a section I can edit them so that they're changed whenever I
     want." The section is Settings > Homepage > Announcement bar: on or
     off, and the words. Until build 99 index.html carried words of its own
     ("Nationwide delivery where possible · Shop & buy on WhatsApp"), shown
     before the settings had arrived and wherever they said nothing. Now
     the strip starts empty and hidden, and shows only:
       - what Settings > Homepage says, once that section has been saved
         (off, or the words, which may not be blank there);
       - for a shop that has never saved it, the strip the retired Site
         Content tab held, if any (and the section shows those words, to
         be changed or switched off there: assets/admin/settings/
         homepage.js);
       - otherwise nothing.
     The strip this browser last showed is kept (vbp_announce) and put up
     at once on the next visit, so the page does not move when the
     settings answer; and taken down at once if they say otherwise. */
  var ANNOUNCE_MEMO = 'vbp_announce';
  function announceWords() {
    var h = HOME;
    if (h && ('announceEnabled' in h || 'announceText' in h)) {
      return h.announceEnabled === false ? '' : String(h.announceText || '').trim();
    }
    return String((CONTENT && CONTENT.announce) || '').trim();
  }
  function paintAnnounce(html) {
    var bar = $('#announceBar');
    if (!bar) return;
    if (html) fillSafe(bar, html); else bar.textContent = '';
    bar.classList.toggle('hide', !String(bar.textContent || '').trim());
  }
  function preApplyAnnounce() {
    var memo = '';
    try { memo = localStorage.getItem(ANNOUNCE_MEMO) || ''; } catch (e) {}
    if (memo) paintAnnounce(memo.slice(0, 2000));
  }
  function applyAnnounce() {
    var words = announceWords();
    paintAnnounce(words);
    try {
      if (words) localStorage.setItem(ANNOUNCE_MEMO, words);
      else localStorage.removeItem(ANNOUNCE_MEMO);
    } catch (e) { /* not remembered: the next visit waits for the settings */ }
  }

  // ---------------------------------------------------------------- homepage
  // Settings > Homepage on the page. Runs after applyContent, so where the
  // two still overlap it is the setting that has the last word.
  function applyHomepageSettings() {
    var h = HOME;
    if (!h) return;                       // never saved: leave Site Content's work

    // Announcement bar: applyAnnounce (build 100), which reads this too.

    // Hero
    var hero = $('#hero');
    if (h.heroEnabled === false) {
      if (hero) hero.classList.add('hide');
    } else {
      if (hero) hero.classList.remove('hide');
      setText('#heroEyebrow', h.heroEyebrow);
      setText('#heroTitle', h.heroTitle);
      setText('#heroTitleEm', h.heroTitleEm);
      setText('#heroSub', h.heroSubtitle);
      paintHeroPhotos(h);
      applyHeroCta(h);
    }

    // The philosophy band's photo, when one has been uploaded.
    if (h.philosophyImage) checkEditorialPhoto(h.philosophyImage);

    // Our story. Once this section has been saved, a paragraph left empty
    // is meant to be gone rather than left as the words the site shipped.
    setText('#storyHeading', h.storyHeading);
    [['#storyP1', h.storyP1], ['#storyP2', h.storyP2]].forEach(function (pair) {
      var e = $(pair[0]);
      if (!e) return;
      if (pair[1]) { e.textContent = pair[1]; e.classList.remove('hide'); }
      else e.classList.add('hide');
    });

    applyValues(h.values);
    applyTestimonials(h.testimonials);
    applyLookbook(h.lookImages);
    applyPromo();
    applySections();      // last, so it moves sections that are already dressed
  }

  /* The first hero button. Blank sends it to the shop, which is what it has
     always done; anything else is followed as written. */
  function applyHeroCta(h) {
    var btn = $('.hero-cta [data-go-shop]') || $('.hero-cta .btn');
    if (!btn) return;
    if (h.heroCtaText) btn.textContent = h.heroCtaText;

    var link = safeHref(h.heroCtaLink);
    if (!link) return;                    // leave the built-in shop behaviour
    var a = document.createElement('a');
    a.className = btn.className;
    a.textContent = btn.textContent;
    a.href = link;
    if (/^https?:/i.test(link)) { a.target = '_blank'; a.rel = 'noopener'; }
    btn.parentNode.replaceChild(a, btn);
  }

  /* Quotes the shop has written down, shown alongside the reviews
     customers leave. An empty list means only real reviews appear. */
  function applyTestimonials(list) {
    if (!Array.isArray(list)) return;
    HOME_TESTIMONIALS = list.filter(function (t) { return t && t.quote; });
    if (reviewsShown()) renderSiteReviews();
  }

  /* The placeholder class has to come off before the photo goes on. It
     paints its gradient with the `background` shorthand, which quietly
     resets size, position and repeat as well, so a photo left underneath
     it renders at its natural size in the tile's top left corner and
     tiles across — which looks like a flat patch of colour rather than a
     photograph. The category cards have always taken it off; the lookbook
     never did. */
  function dressTile(e, url) {
    if (!e || !url) return;
    e.classList.remove('fallback');
    e.style.backgroundImage = "url('" + url + "')";
  }
  /* One row of hours: the chip saying where the clock stands right now,
     then the week itself. The chip is left off when the browser cannot
     work with the shop's time zone, because a guess about whether the
     shop is open is worse than saying nothing. */
  function writeHours(sel, line, state) {
    var host = $(sel);
    if (!host) return;
    host.textContent = '';
    if (state && state.known) {
      var chip = el('span', 'open-chip' + (state.open ? ' is-open' : ''));
      chip.textContent = state.text;
      host.appendChild(chip);
      host.appendChild(document.createTextNode(' '));
    }
    host.appendChild(document.createTextNode(line));
  }

  /* ---- delivery and collection, in words ----------------------------
     One place answers what the shop offers, so the product page, the
     checkout step and the homepage band cannot describe it differently.
     Everything here returns '' when there is nothing to say, and a shop
     that offers neither says nothing at all rather than an empty heading. */

  function deliversAnywhere() { return DELIVERY.deliveryEnabled !== false; }
  function collectsInPerson() { return DELIVERY.pickupEnabled !== false; }
  function feesShown() { return deliversAnywhere() && !!DELIVERY.showFees; }
  function sameDayOffered() { return deliversAnywhere() && DELIVERY.speeds === 'both'; }

  function deliveryAreas() {
    return (DELIVERY.areas || []).filter(function (a) { return a && a.name; });
  }

  /* A fee written the shop's way, or the word for having none. An area
     with an empty fee is free where fees are shown, because a shop that
     publishes its charges and leaves one blank is saying it costs
     nothing, not that it forgot. */
  function feeText(fee) {
    if (fee === '' || fee === null || fee === undefined) return 'Free';
    var n = Number(fee);
    if (!isFinite(n) || n <= 0) return 'Free';
    return formatPrice(n);
  }

  /* 'Lusaka · same day · K80' — as much of it as the shop has said. */
  function areaLine(a) {
    var bits = [a.name];
    if (a.days) bits.push(a.days);
    if (feesShown()) bits.push(feeText(a.fee));
    return bits.join(' · ');
  }

  /* Where an order can be collected: the shop's own address unless the
     shop collects somewhere else. */
  function pickupWhere() {
    if (!collectsInPerson()) return '';
    if (DELIVERY.pickupUseShopAddress === false) return String(DELIVERY.pickupLocation || '').trim();
    var bits = [SETTINGS.address, SETTINGS.city, SETTINGS.country]
      .map(function (x) { return String(x || '').trim(); })
      .filter(Boolean);
    return bits.join(', ');
  }

  /* Which number answers a delivery or collection question. Contact &
     Social holds the numbers; this only chooses between them, so a shop
     never ends up with two that disagree. */
  function deliveryNumber() {
    if (DELIVERY.numberOverride && DELIVERY.number) {
      return String(DELIVERY.number).replace(/[^0-9]/g, '');
    }
    return orderNumber();
  }
  function pickupNumber() {
    if (DELIVERY.pickupNumberOverride && DELIVERY.pickupNumber) {
      return String(DELIVERY.pickupNumber).replace(/[^0-9]/g, '');
    }
    return orderNumber();
  }

  /* The delivery half, as lines of text. */
  function deliveryLines() {
    if (!deliversAnywhere()) return [];
    var out = [];
    var areas = deliveryAreas();
    if (areas.length) areas.forEach(function (a) { out.push(areaLine(a)); });
    else if (DELIVERY.standardDays) out.push(DELIVERY.standardDays);

    if (feesShown()) {
      var charge = [];
      if (DELIVERY.standardFee !== '' && Number(DELIVERY.standardFee) > 0) {
        charge.push('Elsewhere ' + formatPrice(DELIVERY.standardFee));
      }
      if (DELIVERY.freeOver !== '' && Number(DELIVERY.freeOver) > 0) {
        charge.push('Free over ' + formatPrice(DELIVERY.freeOver));
      }
      if (charge.length) out.push(charge.join(' · '));
    } else if (DELIVERY.feesNote) {
      out.push(DELIVERY.feesNote);
    }

    if (sameDayOffered()) {
      var sd = DELIVERY.sameDayNote || 'Same-day delivery available.';
      if (DELIVERY.sameDayCutoff) sd += ' Order by ' + DELIVERY.sameDayCutoff + '.';
      if (feesShown() && DELIVERY.sameDayFee !== '' && Number(DELIVERY.sameDayFee) > 0) {
        sd += ' ' + formatPrice(DELIVERY.sameDayFee) + '.';
      }
      out.push(sd);
    }
    return out;
  }

  /* The collection half. */
  function pickupLines() {
    if (!collectsInPerson()) return [];
    var out = [];
    var where = pickupWhere();
    out.push(where ? 'Collect in person from ' + where + '.' : 'Collection in person can be arranged.');
    if (DELIVERY.pickupInstructions) out.push(DELIVERY.pickupInstructions);
    return out;
  }

  /* What the product page's Delivery & collection panel says. This used
     to be a paragraph typed into the source, stating the areas, the
     charging and the collection offer, changeable only by editing code. */
  function deliveryPanelHtml() {
    var parts = [];
    var d = deliveryLines();
    if (d.length) {
      parts.push('<div class="dl-block"><span class="dl-h">Delivery</span>' +
                 d.map(function (t) { return '<div>' + esc(t) + '</div>'; }).join('') + '</div>');
    }
    var c = pickupLines();
    if (c.length) {
      parts.push('<div class="dl-block"><span class="dl-h">Collection</span>' +
                 c.map(function (t) { return '<div>' + esc(t) + '</div>'; }).join('') + '</div>');
    }
    /* Terms are terms of something. On a shop that neither delivers nor
       collects there is nothing for them to be about, and a panel built
       from leftover wording alone would stand there saying so. */
    if (!parts.length) return '';
    if (DELIVERY.terms) parts.push('<div class="dl-terms">' + esc(DELIVERY.terms) + '</div>');
    /* The seven delivery policies already on the site are one tap away
       rather than repeated here. */
    if (hasDeliveryPolicy()) {
      parts.push('<a class="dl-more" href="' + pathFor('policies') + '">Read the full delivery policy</a>');
    }
    return parts.join('');
  }
  function hasDeliveryPolicy() {
    return (POLICIES || []).some(function (p) {
      return p && String(p.section || '').toLowerCase().indexOf('deliver') > -1;
    });
  }

  /* ---- customer accounts ---------------------------------------------
     Everything about accounts lives in assets/account.js. This is only
     the wiring: hand it the client and the settings, then keep the
     header, the wishlist and the checkout in step with who is signed in.

     A shop with accounts off never gets past the first line. */
  function startAccounts() {
    if (!ACCT) return;
    ACCT.hooks.money = formatPrice;
    ACCT.hooks.date = formatDate;
    /* The newsletter wording, and the one way to join it. Handed over
       rather than reached for, so account.js never has to know how this
       site talks to its database. */
    ACCT.hooks.newsletter = NEWSLETTER;
    /* The tick-box beside a new account. p_rejoin is deliberately NOT
       set: opening an account is not asking to undo an unsubscribe, and
       the row that records that wish is there precisely so no form on
       the site can quietly walk over it.

       BUILD 97 · Joined through the website's newsletter function, the
       same way as the band on the homepage and the account page, so a new
       address is sent the welcome email. An address that left the list is
       not put back: a link goes to that inbox, as from the band. Without
       the function (no service key in Netlify, or a failure there), the
       old way, which sends nothing. keepalive: the page may move on before
       the answer comes back. */
    ACCT.hooks.subscribe = function (email) {
      if (!WEB || !email) return Promise.resolve();
      var oldWay = function () { return webRpc('subscribe_email', { p_email: email }).catch(function () {}); };
      return fetch('/.netlify/functions/newsletter', {
        method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email })
      }).then(function (r) {
        if (r.ok || r.status === 400 || r.status === 429) return;   // joined, or told no: nothing more to do
        return oldWay();
      }, oldWay).catch(function () {});
    };
    /* Recording an order (build 76): the website's place-order function
       prices it from the catalogue and writes it, so the Orders tab holds
       the shop's prices, not this page's. The customer's own sign-in goes
       with it when there is one, for the function to check. */
    ACCT.hooks.placeOrder = function (payload, token) {
      var headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = 'Bearer ' + token;
      return fetch('/.netlify/functions/place-order', {
        method: 'POST', headers: headers, body: JSON.stringify(payload)
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (b) {
          if (!r.ok) throw new Error((b && b.error) || 'The order was not recorded.');
          return b;
        });
      });
    };
    /* The database refuses an order while the shop is shut. This is what
       lets the owner place one anyway while they are testing. */
    ACCT.hooks.previewKey = previewKey;
    ACCT.hooks.privacyHref = privacyHref;
    /* BUILD 86 · the customer portal (assets/account.js). Its pages move
       through this router, its ask-us buttons are the shop's own (the live
       chat, or WhatsApp when it is closed), and it reads the wishlist and
       the pieces looked at on this device from here. */
    ACCT.hooks.go = go;
    ACCT.hooks.enquire = function (a, text, label) { return enquireLink(a, { text: text }, label); };
    ACCT.hooks.wishlist = function () { return wishlist; };
    ACCT.hooks.wishlistOn = function () { return !!SHOP.wishlist; };
    ACCT.hooks.recentSkus = function () { return recent; };
    ACCT.hooks.recentCards = function () {
      return recent.map(bySku).filter(Boolean).map(function (p, i) { return productCard(p, i, false); });
    };
    ACCT.hooks.shopName = function () { return (SETTINGS && SETTINGS.businessName) || 'Vaultique Boutique Point'; };
    /* BUILD 102 · the shop's time zone (Settings > General), for the times
       in Download my personal data. */
    ACCT.hooks.timezone = function () { return (SETTINGS && SETTINGS.timezone) || 'Africa/Lusaka'; };
    /* BUILD 102 · the fresh check before closing the account, changing the
       password, or adding or removing a passkey (assets/account.js,
       confirmIdentity): a second client that keeps nothing. No storage and
       no refreshing, and a name of its own, so it never touches the sign-in
       this page runs on. A new one for each check, so no check outlives the
       action it was for. */
    var CHECKS = 0;
    ACCT.hooks.checkClient = function () {
      if (!WEB || !window.supabase || !window.supabase.createClient) return null;
      return window.supabase.createClient(WEB.SUPABASE_URL, WEB.SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
                storageKey: 'vbp-fresh-check-' + (++CHECKS) }
      });
    };
    /* BUILD 90 · the portal's shopping pages: Order again, Recently
       purchased, Shopping preferences. Pieces go to the cart the shop's
       own way, at today's prices, never more than it has. */
    ACCT.hooks.reorder = reorderPieces;
    ACCT.hooks.openCart = openCart;
    ACCT.hooks.cards = function (skus) {
      return (skus || []).map(bySku).filter(function (p) { return p && onShelf(p); })
        .map(function (p, i) { return productCard(p, i, false); });
    };
    ACCT.hooks.product = function (sku) {
      var p = bySku(sku);
      if (!p) return null;
      return { sku: p.sku, name: p.name, onShelf: onShelf(p), available: !!p.available && onShelf(p),
               buyable: canBuy(p) && onShelf(p), price: priceOf(p).nowText };
    };
    ACCT.hooks.sizes = catalogueSizes;
    ACCT.hooks.categories = function () { return ALLCATS.slice(); };
    /* Told what the shop has decided straight away, so the router knows
       whether #/account is a page here before the client has downloaded. */
    ACCT.configure(ACCOUNTS);

    withClient(function (client) { begin(client); });

    function begin(client) {
    ACCT.start(client, ACCOUNTS).then(function () {
      paintAccount();
      paintRewards();
      /* A session found after the page had already drawn: the account
         view needs redrawing, or it would sit there offering a sign-in to
         somebody already signed in. */
      if (accountRoute()) renderAccount(true);
      else renderOrdersAgain();
      /* Whatever was wished for on this device before signing in is
         merged with whatever the account already held, so nothing is
         lost by signing in on a second phone. */
      if (ACCT.wishlistFollows()) {
        ACCT.mergeWishlist(wishlist).then(function (merged) {
          if (merged && merged.join('|') !== wishlist.join('|')) {
            wishlist = merged;
            saveWishlist();
            updateWishCount();
            if (mode === 'wishlist') renderGrid();
          }
        });
      }
    });

    ACCT.onChange(function () {
      paintAccount();
      paintRewards();
      if (window.VBP_REWARDS) window.VBP_REWARDS.forget();   // another person's points are not this one's
      /* Build 86: drawn again only if who is signed in changed, not for a
         new sign-in token or a saved address (assets/account.js, render). */
      if (accountRoute()) renderAccount(true);
      else renderOrdersAgain();
      /* Build 90: a piece's page or the shop drawn before the sign-in came
         back: who may review it, the alert's state, the customer's sizes
         and categories, asked again now. */
      if (viewShown === 'detail') refreshPieceForAccount();
      else if (viewShown === 'shop') renderChips();
    });
    }
  }

  /* Fetches the Supabase client, but only for a shop that has accounts
     switched on. Everyone else never asks for it, so the library is not
     on the critical path of a page that would never use it. */
  // Kept in this folder at a fixed version, not taken from a CDN as
  // whatever release was newest that day: assets/vendor/README.txt.
  var CLIENT_SRC = '/assets/vendor/supabase-js-2.120.0.js';
  function withClient(then) {
    if (!WEB || !ACCOUNTS.accountsEnabled) { then(null); return; }
    if (window.supabase && window.supabase.createClient) { then(webClient()); return; }
    var tag = document.createElement('script');
    tag.src = CLIENT_SRC;
    tag.async = true;
    tag.onload = function () { then(webClient()); };
    /* A shop whose customers cannot load the library still sells: the
       account panel simply never appears, and guests carry on. */
    tag.onerror = function () { then(null); };
    document.head.appendChild(tag);
  }

  /* The storefront reads with the anon key; the account layer needs the
     same client so a signed-in customer's own rows come back. Built once,
     and only where accounts are actually on. */
  var WEB_CLIENT = null;
  function webClient() {
    if (WEB_CLIENT) return WEB_CLIENT;
    if (!WEB || !ACCOUNTS.accountsEnabled) return null;
    if (!window.supabase || !window.supabase.createClient) return null;
    try {
      WEB_CLIENT = window.supabase.createClient(WEB.SUPABASE_URL, WEB.SUPABASE_ANON_KEY);
    } catch (e) { WEB_CLIENT = null; }
    return WEB_CLIENT;
  }

  function paintAccount() {
    var btn = $('#acctBtn');
    if (!btn) return;
    if (!ACCT || !ACCT.enabled()) { btn.classList.add('hide'); return; }
    btn.classList.remove('hide');
    btn.setAttribute('aria-label', ACCT.signedIn() ? 'Your account' : 'Sign in');
    btn.classList[ACCT.signedIn() ? 'add' : 'remove']('is-in');
  }

  /* BUILD 86 · /account is the customer's dashboard, and /account/<page>
     (or /account/orders/<order number>) one of its pages: the customer
     portal, in assets/account.js. Soft: drawn again only if who is signed
     in, or the page, changed. */
  function accountRoute() {
    var m = /^account(?:\/([a-z-]+)(?:\/([^/?#]+))?)?\/?$/.exec(currentRoute());
    if (!m) return null;
    var arg = m[2] || '';
    try { arg = decodeURIComponent(arg); } catch (e) {}
    return { sec: m[1] || '', arg: arg };
  }
  function renderAccount(soft) {
    if (!ACCT) return;
    /* BUILD 100 · in the app, a shop without accounts has an Account
       screen of its own (route_): drawn again, it stays that screen, not
       the account page's "not available". */
    if (!ACCT.enabled() && appMode() && typeof ACCT.renderAppAccount === 'function') {
      var host = $('#accountBody');
      if (host && !(soft && host.querySelector('.ac-applist'))) ACCT.renderAppAccount(host);
      return;
    }
    var r = accountRoute() || { sec: '', arg: '' };
    ACCT.render($('#accountBody'), r.sec, r.arg, !!soft);
  }
  /* BUILD 100 · the Orders tab (/orders), drawn again when the sign-in or
     the account settings become known after it was first drawn: the
     app's Orders shortcut opens it before either has been read. */
  function renderOrdersAgain() {
    if (!ACCT || typeof ACCT.renderOrdersTab !== 'function' || currentRoute() !== 'orders') return;
    ACCT.renderOrdersTab($('#accountBody'), true);
  }

  /* ---- the help panels and the FAQ -----------------------------------
     Three of the four panels used to have their wording written into
     index.html, where nobody could edit them; the fourth was already
     filled from Settings > Payments. All four are settings now, and a
     panel can still borrow its answer from the section that owns it
     rather than repeating it here. */

  function applyCare() {
    drawCare();
    drawFaq();
  }

  function careSource(card) {
    /* A borrowing panel takes the lines the owning section already
       produces. Its own words are the fallback, so a panel set to borrow
       from a section that has nothing to say is not left blank. */
    if (card.source === 'delivery') {
      var d = deliveryLines().concat(pickupLines());
      if (d.length) return d;
    }
    if (card.source === 'payments') {
      var told = (payMethods() || []).filter(function (m) { return m.instructions; });
      if (told.length) {
        return told.map(function (m) { return m.name + ': ' + m.instructions; });
      }
    }
    return String(card.body || '').split(/\n+/).filter(function (t) { return t.trim(); });
  }

  function policyHref(title) {
    if (!title || !SEO) return '';
    var found = (POLICIES || []).filter(function (p) {
      return p && p.title === title;
    })[0];
    if (!found) return '';
    return pathFor('policies/' + SEO.slug(found.title));
  }

  function drawCare() {
    var sec = $('#care'), grid = $('#careGrid');
    if (!sec || !grid) return;

    if (CARESET.careEnabled === false) { sec.classList.add('hide'); return; }

    var list = CARE ? CARE.cards(CARESET.cards) : (CARESET.cards || []);
    grid.innerHTML = '';

    var drawn = 0;
    list.forEach(function (card, i) {
      var lines = careSource(card);
      /* A panel with nothing to say is worse than one fewer panel. */
      if (!lines.length) return;
      drawn++;

      var cell = el('div', 'care-card reveal d' + ((i % 3) + 1));
      var ic = el('div', 'ic');
      ic.innerHTML = CARE ? CARE.icon(card.icon) : '';
      cell.appendChild(ic);

      var h = el('h3', 'serif');
      h.textContent = card.title || '';
      cell.appendChild(h);

      var body = el('div', 'care-body');
      body.textContent = lines.join('\n');
      cell.appendChild(body);

      var href = policyHref(card.policy);
      if (href) {
        var more = el('a', 'care-policy');
        more.href = href;
        more.textContent = 'Read the full policy';
        cell.appendChild(more);
      }

      if (card.ask) {
        var wa = el('a', 'btn btn-wa care-wa');
        enquireLink(wa, { text: card.ask, num: enquiryNumber() });
        cell.appendChild(wa);
      }
      grid.appendChild(cell);
    });

    setText('#careEyebrow', CARESET.careEyebrow);
    setText('#careHeading', CARESET.careHeading);
    var sub = $('#careSub');
    if (sub) {
      sub.textContent = CARESET.careSub || '';
      sub.classList[CARESET.careSub ? 'remove' : 'add']('hide');
    }
    sec.classList[drawn ? 'remove' : 'add']('hide');
  }

  function drawFaq() {
    var sec = $('#faq'), host = $('#faqList');
    if (!sec || !host) return;

    var qs = (CARESET.faqs || []).filter(function (f) { return f && f.q && f.a; });
    /* Switched on with nothing written is an empty heading, so the
       questions decide rather than the switch. */
    if (!CARESET.faqEnabled || !qs.length) { sec.classList.add('hide'); return; }

    setText('#faqEyebrow', CARESET.faqEyebrow);
    setText('#faqHeading', CARESET.faqHeading);
    var sub = $('#faqSub');
    if (sub) {
      sub.textContent = CARESET.faqSub || '';
      sub.classList[CARESET.faqSub ? 'remove' : 'add']('hide');
    }

    host.innerHTML = '';
    qs.forEach(function (f, i) {
      var item = el('div', 'faq-item');
      var head = el('button', 'faq-q');
      head.type = 'button';
      head.setAttribute('aria-expanded', 'false');
      head.setAttribute('aria-controls', 'faq-a-' + i);
      head.innerHTML = '<span></span><span class="pm">+</span>';
      head.querySelector('span').textContent = f.q;

      var body = el('div', 'faq-a');
      body.id = 'faq-a-' + i;
      var inner = el('div', 'inner');
      inner.textContent = f.a;

      var href = policyHref(f.policy);
      if (href) {
        var more = el('a', 'care-policy');
        more.href = href;
        more.textContent = 'Read the full policy';
        inner.appendChild(document.createElement('br'));
        inner.appendChild(more);
      }
      body.appendChild(inner);

      head.addEventListener('click', function () {
        var open = item.classList.toggle('open');
        head.setAttribute('aria-expanded', open ? 'true' : 'false');
        head.querySelector('.pm').textContent = open ? '−' : '+';
      });

      item.appendChild(head); item.appendChild(body);
      host.appendChild(item);
    });

    var foot = $('#faqAsk');
    if (!foot) {
      foot = el('div', 'faq-foot');
      foot.id = 'faqAsk';
      host.parentNode.appendChild(foot);
    }
    foot.innerHTML = '';
    if (CARESET.faqAskEnabled !== false) {
      var a = el('a', 'btn btn-wa');
      enquireLink(a, { kind: 'enquireFaq', num: enquiryNumber() },
                  ownWords(CARESET.faqAskText, /^(still not sure\? )?ask us on whatsapp$/i));
      foot.appendChild(a);
    }
    sec.classList.remove('hide');
  }

  function applyLookbook(list) {
    if (!Array.isArray(list)) return;
    for (var i = 0; i < 6; i++) dressTile($('#look' + (i + 1)), list[i]);
  }

  /* The row of promises under the story. Rebuilt rather than filled in, so
     a shop can have three or six rather than exactly four. The icons cycle
     through the set the design shipped with. */
  var VALUE_ICONS = [
    "<path d='M12 2l2.4 7.4H22l-6 4.5 2.3 7.1L12 16.6 5.7 21l2.3-7.1-6-4.5h7.6z'/>",
    "<path d='M20 12l-8 8-8-8a5 5 0 017-7l1 1 1-1a5 5 0 017 7z'/>",
    "<path d='M21 11.5a8.38 8.38 0 01-9 8.5 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.2A8.38 8.38 0 014 11.5 8.5 8.5 0 0112.5 3 8.5 8.5 0 0121 11.5z'/>",
    "<path d='M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'/>"
  ];
  function applyValues(list) {
    if (!Array.isArray(list) || !list.length) return;   // keep the shipped four
    var host = $('#valuesGrid');
    if (!host) return;
    host.innerHTML = '';
    list.forEach(function (v, i) {
      if (!v || (!v.t && !v.s)) return;
      var cell = el('div', 'trust-cell');
      cell.innerHTML =
        "<svg viewBox='0 0 24 24'>" + VALUE_ICONS[i % VALUE_ICONS.length] + '</svg>' +
        '<div><div class="t"></div><div class="s"></div></div>';
      cell.querySelector('.t').textContent = v.t || '';
      cell.querySelector('.s').textContent = v.s || '';
      host.appendChild(cell);
    });
  }


  // The order of the page, the sections that are on it, and their wording.
  // Sections are siblings inside <main>, so putting them in the shop's order
  // is a matter of re-appending them in that order.
  function applySections() {
    if (!HOME || !SEC) return;
    var list = SEC.reconcile(HOME.sections);
    if (!list.length) return;

    var main = document.querySelector('main');
    if (!main) return;

    list.forEach(function (row) {
      var sec = document.getElementById(row.id);
      if (!sec || sec.parentNode !== main) return;   // never move a page view

      if (row.on === false) { sec.classList.add('hide'); }
      else if (row.id !== 'promo') { sec.classList.remove('hide'); }

      /* Its own heading, where the shop has given one. */
      if (row.title) {
        var h = sec.querySelector('.section-head h2, .row-head h2');
        if (h) h.textContent = row.title;
      }
      if (row.desc) {
        var head = sec.querySelector('.section-head');
        if (head) {
          var para = head.querySelector('p');
          if (!para) { para = el('p'); head.appendChild(para); }
          para.textContent = row.desc;
        }
      }

      main.appendChild(sec);        // moving, not copying: this is the order
    });
  }

  /* The promotional banner. It only appears when it has been switched on
     and given something to say, since an empty band is worse than none. */
  /* The homepage band. Two cards at most, and it hides itself entirely
     when the shop offers neither, rather than standing there as a heading
     over nothing. */
  function applyDeliveryBand() {
    var sec = $('#delivery-sec');
    if (!sec) return;

    var cards = [];
    var d = deliveryLines();
    if (d.length) cards.push(['Delivery', deliveryIcon(), d]);
    var c = pickupLines();
    if (c.length) cards.push(['Collection', pickupIcon(), c]);

    if (!cards.length) { sec.classList.add('hide'); return; }

    var grid = $('#deliveryGrid');
    if (grid) {
      grid.innerHTML = '';
      cards.forEach(function (card) {
        var cell = el('div', 'dl-card');
        cell.innerHTML = '<div class="ic">' + card[1] + '</div>' +
          '<h3 class="serif"></h3>' +
          card[2].map(function () { return '<div class="dl-l"></div>'; }).join('');
        cell.querySelector('h3').textContent = card[0];
        var lines = cell.querySelectorAll('.dl-l');
        card[2].forEach(function (t, i) { if (lines[i]) lines[i].textContent = t; });
        grid.appendChild(cell);
      });
    }

    var sub = $('#deliverySub');
    if (sub) {
      sub.textContent = DELIVERY.terms || '';
      sub.classList[DELIVERY.terms ? 'remove' : 'add']('hide');
    }

    var foot = $('#deliveryFoot');
    if (foot) {
      foot.innerHTML = '';
      var num = deliversAnywhere() ? deliveryNumber() : pickupNumber();
      if (num) {
        var a = el('a', 'btn btn-wa');
        enquireLink(a, { kind: 'enquireDelivery', num: num });
        foot.appendChild(a);
      }
      if (hasDeliveryPolicy()) {
        var more = el('a', 'dl-more');
        more.href = pathFor('policies');
        more.textContent = 'Read the full delivery policy';
        foot.appendChild(more);
      }
    }
    sec.classList.remove('hide');
  }
  function deliveryIcon() {
    return "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.4'>" +
           "<rect x='1' y='3' width='15' height='13'/><path d='M16 8h4l3 3v5h-7V8z'/>" +
           "<circle cx='5.5' cy='18.5' r='2.5'/><circle cx='18.5' cy='18.5' r='2.5'/></svg>";
  }
  function pickupIcon() {
    return "<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.4'>" +
           "<path d='M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z'/>" +
           "<circle cx='12' cy='10' r='3'/></svg>";
  }

  function applyPromo() {
    var sec = $('#promo');
    if (!sec || !HOME) return;
    if (!HOME.promoEnabled || !HOME.promoTitle) { sec.classList.add('hide'); return; }

    setText('#promoTitle', HOME.promoTitle);
    var text = $('#promoText');
    if (text) {
      text.textContent = HOME.promoText || '';
      text.classList[HOME.promoText ? 'remove' : 'add']('hide');
    }
    var bg = $('#promoBg');
    if (bg) bg.style.backgroundImage = HOME.promoImage ? "url('" + HOME.promoImage + "')" : '';

    var cta = $('#promoCta');
    if (cta) {
      if (HOME.promoCtaText) {
        cta.textContent = HOME.promoCtaText;
        var link = safeHref(HOME.promoCtaLink);
        if (link) {
          cta.href = link;
          if (/^https?:/i.test(link)) { cta.target = '_blank'; cta.rel = 'noopener'; }
        } else {
          cta.href = '#/shop';
        }
        cta.classList.remove('hide');
      } else {
        cta.classList.add('hide');
      }
    }
    sec.classList.remove('hide');
  }

  // ---------------------------------------------------------------- payments
  // Which ways of paying to show, and what to say about each. The account
  // numbers behind them are deliberately unreachable from here.
  var PAY_METHODS = [
    { key: 'cash',   fallback: 'Cash' },
    { key: 'bank',   fallback: 'Bank Transfer' },
    { key: 'mobile', fallback: 'Mobile Money' },
    { key: 'card',   fallback: 'Card Payment' },
    { key: 'cod',    fallback: 'Payment on Delivery' }
  ];

  function payMethods() {
    if (!PAY) return null;                   // nothing saved yet
    return PAY_METHODS
      .filter(function (m) { return PAY[m.key + 'Enabled']; })
      .map(function (m) {
        return {
          key: m.key,
          name: PAY[m.key + 'Name'] || m.fallback,
          instructions: PAY[m.key + 'Instructions'] || ''
        };
      });
  }

  function applyPaymentSettings() {
    var list = payMethods();
    if (!list) return;                       // leave what Site Content left

    var row = $('#payRow');
    if (row) {
      row.innerHTML = '';
      list.forEach(function (m) {
        var s = el('span');
        s.textContent = m.name;
        row.appendChild(s);
      });
      row.classList[list.length ? 'remove' : 'add']('hide');
    }

    /* The How to pay panel used to be built here. It is a Customer Care
       panel now, like the other three, and borrows these instructions
       instead of being a fourth card with its own rules. */
  }

  // ---------------------------------------------------------------- ordering
  // WhatsApp is the checkout, and this is the step in front of it.
  // Whatever Settings > Shopping asks for is collected here and folded
  // into the message, so the first thing the shop receives is a complete
  // order rather than "is this available?" followed by four rounds of
  // questions. A single piece and a whole cart both come through here:
  // see orderOf() and orderOfCart() below.
  //
  // The buyer's own details are kept in this browser only, so a returning
  // customer does not retype them, and they travel inside the WhatsApp
  // message rather than being sent anywhere on their own.

  var ORDER_MEMO = 'vbp_buyer';

  function buyerFields() {
    return [
      { key: 'name',    on: SHOP.requireName,    label: 'Your name',        type: 'text',  ac: 'name' },
      { key: 'phone',   on: SHOP.requirePhone,   label: 'Phone number',     type: 'tel',   ac: 'tel' },
      { key: 'email',   on: SHOP.requireEmail,   label: 'Email address',    type: 'email', ac: 'email' },
      /* Only worth asking where something is going if something is being
         sent. With delivery off, or with the customer collecting, the box
         asks for what nobody needs. */
      { key: 'address', on: SHOP.requireAddress && deliversAnywhere(),
        label: 'Delivery address', type: 'area',  ac: 'street-address',
        onlyWhenDelivering: true }
    ].filter(function (f) { return f.on; });
  }

  /* The customer is asked how they want the order only when there is a
     real choice to make. One option is not a choice, it is a sentence. */
  function offersBoth() { return deliversAnywhere() && collectsInPerson(); }

  /* The delivery-or-collection choice rides along inside the details step
     rather than being a reason to create one. A shop that has switched off
     every question is saying "do not interrupt, just open WhatsApp", and
     putting a step back for one more question would contradict it. Where
     there is no step, the conversation settles it, as it always did. */
  function needsDetails() {
    /* Paying online needs a name, a phone and an email to hand to the
       payment page, so with it switched on the details step always opens.
       Switched off, this is exactly what it always was. */
    return buyerFields().length > 0 || !!SHOP.orderNotes || instructionsOn() || payOnline() || consentOn();
  }
  /* BUILD 89 · delivery instructions: the customer's own words for the
     courier, asked for at checkout when the order is to be delivered
     (Settings > Shopping, on unless switched off). */
  function instructionsOn() { return SHOP.deliveryInstructions !== false && deliversAnywhere(); }

  /* CONSENT BEFORE ANY ORDER (Settings > Shopping > Checkout). One box the
     customer must tick before an order goes anywhere -- WhatsApp, the
     cart or paying online -- in the shop's own words. "Privacy Policy" in
     those words becomes a link to the privacy policy, opened in a new tab
     so the half-filled order is still there when they come back. */
  var consentNow = false;
  /* BUILD 97 · when the box was ticked, on the page's steady clock
     (performance.now), so the order can say how long before sending it was
     ticked. The website works out the time from its own clock
     (netlify/functions/_agreement.js): a phone set to the wrong time
     changes nothing. 0: not known (the box was ticked before the page could
     see it, or not at all). */
  var consentAt = 0;
  function steadyNow() {
    try { if (window.performance && typeof performance.now === 'function') return performance.now(); } catch (e) {}
    return Date.now();
  }
  /* What goes with the order: that the box was ticked, and how long ago.
     The words are not sent: the website keeps the shop's own, as set at
     that moment, so no request can put other words on the record. */
  function agreementNow() {
    var box = $('#od_consent');
    if (!consentNow && !(box && box.checked)) return null;
    return { given: true, ms: consentAt ? Math.max(0, Math.round(steadyNow() - consentAt)) : null };
  }
  /* ALWAYS ASKED. There is no switch to turn it off: no order of any kind
     goes anywhere without it. Only the wording is the shop's to change,
     and wording left empty falls back to the standard words rather than
     to no box at all. */
  var CONSENT_DEFAULT = SHOP.consentText;
  function consentOn() { return true; }
  function consentWords() { return String(SHOP.consentText || '').trim() || CONSENT_DEFAULT; }
  function privacyHref() {
    var p = (POLICIES || []).filter(function (x) { return x && /privacy/i.test(x.title || ''); })[0];
    if (p && SEO) return pathFor('policies/' + SEO.slug(p.title));
    return pathFor('policies/privacy-policy');
  }
  function consentHtml() {
    if (!consentOn()) return '';
    var words = esc(consentWords()).replace(/Privacy Policy/,
      '<a href="' + esc(privacyHref()) + '" target="_blank" rel="noopener">Privacy Policy</a>');
    /* Ticked once for this order stays ticked: going back from the payment
       quote redraws the form, and agreeing twice to the same order is a
       chore. Closing the form forgets it. */
    return '<label class="od-consent"><input type="checkbox" id="od_consent"' + (consentNow ? ' checked' : '') + '>' +
      '<span>' + words + '</span></label>';
  }
  /* True when the box is ticked, or when the shop does not ask. Says why
     and points at the box when it is not. */
  function consentGiven(msg) {
    if (!consentOn()) return true;
    var box = $('#od_consent');
    if (box && box.checked) return true;
    msg.textContent = 'Please tick the box to confirm your details and give your consent.';
    msg.className = 'rv-msg err';
    var wrap = box && box.parentNode;
    if (wrap) { wrap.classList.remove('is-wrong'); void wrap.offsetWidth; wrap.classList.add('is-wrong'); }
    if (box) box.focus();
    return false;
  }

  function savedBuyer() {
    try { return JSON.parse(store.get(ORDER_MEMO) || '{}') || {}; }
    catch (e) { return {}; }
  }
  function rememberBuyer(d) {
    try { store.set(ORDER_MEMO, JSON.stringify(d)); } catch (e) {}
  }

  /* What is being ordered, in the one shape the details step, the record
     and the message all read. A piece bought on its own is a cart of one,
     which is what lets both go through the same door rather than growing
     a second checkout beside the first. */
  function orderOf(p) {
    return { lines: [{ product: p, qty: 1 }], single: p };
  }
  /* The cart as an order: the lines the shop can actually sell today. A
     piece that sold out while it sat there is left behind rather than
     sent, so the message and the total agree with the panel. */
  function orderOfCart() {
    var lines = cartRows().filter(function (r) { return r.priced; })
      .map(function (r) { return { product: r.product, qty: Math.min(r.line.qty, r.limit) }; });
    return { lines: lines, single: null };
  }
  function orderTotal(order) {
    var t = 0;
    order.lines.forEach(function (l) {
      var v = priceOf(l.product);
      if (!v.onRequest) t += v.now * l.qty;
    });
    return t;
  }
  function orderItemCount(order) {
    var n = 0;
    order.lines.forEach(function (l) { n += l.qty; });
    return n;
  }
  /* What the details step calls the thing being bought. */
  function orderTitle(order) {
    if (order.single) return order.single.name;
    var n = orderItemCount(order);
    return n + (n === 1 ? ' item' : ' items');
  }

  /* A whole cart as a message. The single-piece template is not stretched
     over it: {product}, {sku} and {price} each name one thing, and a shop
     that rewrote that template wrote it about one piece. So the list is
     built here instead, from the same prices, currency and tax line the
     cart panel was showing a moment ago. */
  function cartMessageLines(order) {
    var out = ['Hello ' + shopName() + ", I'd like to order:", ''];
    order.lines.forEach(function (l, i) {
      var v = priceOf(l.product);
      out.push((i + 1) + '. ' + l.product.name + ' (SKU: ' + l.product.sku + ')');
      out.push('   ' + l.qty + ' \u00d7 ' + v.nowText + ' = ' + formatPrice(v.now * l.qty));
    });
    out.push('');
    out.push('Total: ' + formatPrice(orderTotal(order)));
    var tax = taxLineText();
    if (tax) out.push('(' + tax + ')');
    return out;
  }

  /* The order message: what is being bought first, then whatever was
     collected, each on its own line so it reads as an order in WhatsApp. */
  function composeOrder(order, details) {
    /* One piece keeps the shop's own template, exactly as it always has:
       a shop that customised it sees no change. */
    var lines = order.single ? [orderMessage(order.single)] : cartMessageLines(order);
    /* BUILD 76 · the order's number first, the one the shop types into the
       platform's Online Orders to ring it up. Only when the site recorded
       the order; otherwise the message is exactly what it always was. */
    if (details && details.ref) lines.unshift('Order ' + details.ref, '');
    var labels = { name: 'Name', phone: 'Phone', email: 'Email',
                   address: 'Delivery address', instructions: 'Delivery instructions', notes: 'Notes' };
    ['name', 'phone', 'email', 'address', 'instructions', 'notes'].forEach(function (k) {
      var v = details && details[k];
      if (v) lines.push(labels[k] + ': ' + v);
    });
    /* Only said when the customer was actually given the choice. On a
       shop that only delivers, "Delivery" in the message is noise. */
    if (offersBoth() && details && details.how) {
      lines.push(details.how === 'collection' ? 'Collecting in person' : 'To be delivered');
    }
    /* Points promised on the server, for the till to take when the order
       is rung up under this customer number. */
    if (details && details.rewards) {
      var rw = details.rewards, RWm = window.VBP_REWARDS;
      lines.push('Rewards: customer number ' + rw.number + ', use ' + RWm.points(rw.points) +
                 ' points (−' + RWm.money(rw.value) + '). Ref ' + rw.ref + '.');
      lines.push('To pay after points: ' + RWm.money(rw.pay));
    }
    /* The order says the customer agreed, so the shop has it in writing. */
    if (details && details.consent) lines.push('Privacy consent: given');
    return lines.join('\n');
  }

  /* BUILD 76 · how long the order form waits for the order's number before
     sending the message without it. Recording an order is one quick call;
     a phone on a poor connection must still reach WhatsApp. */
  var ORDER_WAIT = 6000;
  function withTimeout(p, ms) {
    return new Promise(function (done) {
      var over = false;
      var t = setTimeout(function () { over = true; done(null); }, ms);
      p.then(function (v) { if (!over) { clearTimeout(t); done(v); } },
             function () { if (!over) { clearTimeout(t); done(null); } });
    });
  }

  function openOrderForm(order) {
    var modal = $('#orderModal'), body = $('#orderBody');
    /* No dialog on the page: straight to WhatsApp with what we have,
       which for a cart still has to be composed rather than read off a
       link the markup was carrying. */
    /* No dialog on the page means no consent box, so no order: nothing
       is sent to WhatsApp without the customer having agreed. */
    if (!modal || !body) return;

    var fields = buyerFields();
    var saved = savedBuyer();
    /* Online payment, when the shop has switched it on and every piece in
       the order has a price. It adds a second button under the WhatsApp
       one, and whichever of name, phone, email and address the shop does
       not already ask for -- marked as needed only to pay online, and
       never required for WhatsApp. */
    var payable = payOnline() && payReady() && order.lines.length > 0 &&
      order.lines.every(function (l) { return !priceOf(l.product).onRequest; });
    if (payable) fields = fields.concat(payFields(fields));

    /* A signed-in customer's default address beats what this device
       happens to remember: they chose it deliberately, and it is the one
       that follows them between phones. */
    var book = (ACCT && ACCT.addressesOn()) ? ACCT.state.addresses : [];
    var chosen = (ACCT && ACCT.addressesOn()) ? ACCT.defaultAddress() : null;
    var me = (ACCT && ACCT.signedIn()) ? (ACCT.state.profile || {}) : {};

    /* Somebody signed in has already told the shop their name, their phone
       and where they live. Asking again is asking them to prove they can
       type. Their own details come first, then the address they chose,
       then whatever this device happened to remember. */
    if (chosen || me.name || me.phone) {
      saved = {
        name: (chosen && chosen.recipient) || me.name || saved.name || '',
        phone: (chosen && chosen.phone) || me.phone || saved.phone || '',
        email: (ACCT && ACCT.signedIn() && ACCT.state.user.email) || saved.email || '',
        address: chosen ? [chosen.address, chosen.city].filter(Boolean).join(', ')
                        : (saved.address || ''),
        instructions: saved.instructions || '',      // build 89
        how: saved.how
      };
    }

    body.innerHTML =
      '<button class="qv-close" id="odClose" aria-label="Close">&times;</button>' +
      '<div class="c">' + esc(orderTitle(order)) + '</div>' +
      '<h3 class="serif">Your details</h3>' +
      '<p class="od-lead">' + (payable ? 'So your order arrives complete.'
        : 'So your order arrives complete. We will carry on from here on WhatsApp.') + '</p>' +
      /* Delivery or collection, asked before anything else, because the
         answer decides whether the address below is worth filling in. */
      (offersBoth()
        ? '<div class="od-how" role="radiogroup" aria-label="How would you like your order">' +
            '<label class="od-pick"><input type="radio" name="odHow" value="delivery"' +
              (saved.how === 'collection' ? '' : ' checked') + '><span>Delivered</span></label>' +
            '<label class="od-pick"><input type="radio" name="odHow" value="collection"' +
              (saved.how === 'collection' ? ' checked' : '') + '><span>Collected in person</span></label>' +
          '</div>'
        : '') +
      /* Only where there is a choice to make. One saved address needs no
         picker: it is already in the boxes below. */
      (book.length > 1
        ? '<label class="rv-lbl" for="od_book">Deliver to</label>' +
          '<select id="od_book">' +
          book.map(function (a, i) {
            var t = [a.label, a.address, a.city].filter(Boolean).join(' · ');
            return '<option value="' + i + '"' +
              (chosen && a.id === chosen.id ? ' selected' : '') + '>' + esc(t) + '</option>';
          }).join('') +
          '</select>'
        : '') +
      fields.map(function (f) {
        var v = esc(saved[f.key] || '');
        return '<label class="rv-lbl" for="od_' + f.key + '">' + esc(f.label) +
          (f.payOnly ? ' <span class="od-opt">needed to pay online</span>' : '') + '</label>' +
          (f.type === 'select'
            ? '<select id="od_' + f.key + '" autocomplete="' + f.ac + '">' +
                '<option value="">Choose your town</option>' +
                f.options.map(function (o) {
                  return '<option' + (saved[f.key] === o ? ' selected' : '') + '>' + esc(o) + '</option>';
                }).join('') +
                '<option value="__other">My town is not listed</option>' +
              '</select>'
          : f.type === 'area'
            ? '<textarea id="od_' + f.key + '" rows="2" maxlength="200" autocomplete="' + f.ac + '">' + v + '</textarea>'
            : '<input type="' + f.type + '" id="od_' + f.key + '" maxlength="120" autocomplete="' + f.ac + '" value="' + v + '">');
      }).join('') +
      (instructionsOn()
        ? '<label class="rv-lbl" for="od_instructions">Delivery instructions <span class="od-opt">optional</span></label>' +
          '<textarea id="od_instructions" rows="2" maxlength="300" placeholder="For the courier: a landmark, the gate, ' +
            'the best time to deliver">' + esc(saved.instructions || '') + '</textarea>'
        : '') +
      (SHOP.orderNotes
        ? '<label class="rv-lbl" for="od_notes">Anything else <span class="od-opt">optional</span></label>' +
          '<textarea id="od_notes" rows="2" maxlength="300" placeholder="' +
            (instructionsOn() ? 'A gift message, or anything else we should know' : 'A landmark, a gift message, a preferred day') +
            '"></textarea>'
        : '') +
      '<div id="odPoints"></div>' +
      consentHtml() +
      '<div class="rv-actions">' +
        /* BUILD 85 · the website first, in gold; WhatsApp beside it, in green:
           the only green button there is opens WhatsApp. */
        (payable ? '<button class="btn btn-gold od-pay" id="odPay">' + esc(payLabel()) + '</button>' : '') +
        '<button class="btn btn-wa" id="odGo">' + waIcon() + 'WhatsApp checkout</button>' +
        '<span class="rv-msg" id="odMsg"></span>' +
      '</div>';

    $('#odClose').addEventListener('click', closeOrderForm);

    /* VAULTIQUE REWARDS. A signed-in customer whose account is linked is
       offered their points, worked out on the server from the platform's
       own figures. Never in the way: if rewards cannot be reached, the
       box simply does not appear. */
    var RW = window.VBP_REWARDS, rwQuote = null;
    if (RW && RW.ready()) {
      RW.quote(orderTotal(order)).then(function (q) {
        var slot = $('#odPoints', body);
        if (!q || !slot || !document.body.contains(slot)) return;
        rwQuote = q;
        slot.innerHTML = '<label class="od-points"><input type="checkbox" id="od_points">' +
          '<span>Use my rewards points: <b>' + esc(RW.points(q.points)) + ' points</b> take <b>' +
          esc(RW.money(q.value)) + '</b> off this order.</span></label>';
      });
    }
    function pointsWanted() { var b = $('#od_points', body); return !!(b && b.checked && rwQuote); }

    var cBox = $('#od_consent', body);
    if (cBox) cBox.addEventListener('change', function () {
      consentNow = cBox.checked;
      consentAt = cBox.checked ? steadyNow() : 0;     // build 97: the moment it was ticked
      if (cBox.checked) {
        cBox.parentNode.classList.remove('is-wrong');
        var m = $('#odMsg');
        if (m && /tick the box/i.test(m.textContent)) { m.textContent = ''; m.className = 'rv-msg'; }
      }
    });

    var picker = $('#od_book', body);
    if (picker) {
      picker.addEventListener('change', function () {
        var a = book[Number(picker.value)] || {};
        var an = $('#od_address', body), nm = $('#od_name', body), ph = $('#od_phone', body);
        if (an) an.value = [a.address, a.city].filter(Boolean).join(', ');
        if (nm && a.recipient) nm.value = a.recipient;
        if (ph && a.phone) ph.value = a.phone;
      });
    }

    /* The address box follows the choice: asked for when the order is
       being sent somewhere, put away when it is being fetched. The note
       under it follows too, so the customer reads the right thing. */
    var howInputs = $all('input[name="odHow"]', body);
    var addrWrap = null, addrLabel = null;
    var insBox = $('#od_instructions', body), insLabel = body.querySelector('label[for="od_instructions"]');
    if (howInputs.length) {
      var addrBox = $('#od_address', body);
      if (addrBox) {
        addrWrap = addrBox;
        addrLabel = body.querySelector('label[for="od_address"]');
      }
      var howNote = el('p', 'od-how-note');
      var howAnchor = body.querySelector('.od-how');
      if (howAnchor) howAnchor.parentNode.insertBefore(howNote, howAnchor.nextSibling);

      var applyHow = function () {
        var collecting = chosenHow() === 'collection';
        if (addrWrap) {
          addrWrap.classList[collecting ? 'add' : 'remove']('hide');
          if (addrLabel) addrLabel.classList[collecting ? 'add' : 'remove']('hide');
        }
        /* BUILD 89 · instructions for the courier, only when it is delivered. */
        if (insBox) {
          insBox.classList[collecting ? 'add' : 'remove']('hide');
          if (insLabel) insLabel.classList[collecting ? 'add' : 'remove']('hide');
        }
        /* Short, here. A customer at the point of sending is deciding, not
           reading a tariff: where to come if they are collecting, and what
           happens next if they are not. The full areas and fees are on the
           product page and the homepage band. */
        var lines = collecting
          ? pickupLines()
          : (DELIVERY.instructions ? [DELIVERY.instructions] : []);
        howNote.textContent = lines.join(' ');
        howNote.classList[lines.length ? 'remove' : 'add']('hide');
      };
      howInputs.forEach(function (r) { r.addEventListener('change', applyHow); });
      applyHow();
    }

    function chosenHow() {
      if (!offersBoth()) return deliversAnywhere() ? 'delivery' : 'collection';
      var picked = body.querySelector('input[name="odHow"]:checked');
      return picked ? picked.value : 'delivery';
    }

    function collect() {
      var out = {};
      var how = chosenHow();
      fields.forEach(function (f) {
        /* An address typed before the customer switched to collection is
           not sent: it would have you delivering to somewhere they said
           they were coming to fetch from. */
        if (f.onlyWhenDelivering && how === 'collection') { out[f.key] = ''; return; }
        var e = $('#od_' + f.key);
        out[f.key] = e ? e.value.trim() : '';
      });
      var n = $('#od_notes');
      if (n) out.notes = n.value.trim();
      /* BUILD 89 · not sent for an order being collected. */
      var ins = $('#od_instructions');
      out.instructions = ins && how !== 'collection' ? ins.value.replace(/\s+/g, ' ').trim().slice(0, 300) : '';
      out.how = how;
      return out;
    }

    var sending = false;      // build 76: one order per tap while the number is fetched
    function go() {
      if (sending) return;
      var d = collect();
      var msg = $('#odMsg');
      /* A field that does not apply cannot be missing. Asking a customer
         who is collecting to fill in a delivery address before they are
         allowed to continue would be a dead end. */
      var missing = fields.filter(function (f) {
        if (f.onlyWhenDelivering && d.how === 'collection') return false;
        if (f.payOnly) return false;          // asked only for paying online
        return !d[f.key];
      });
      if (missing.length) {
        msg.textContent = 'Please fill in ' + missing[0].label.toLowerCase() + '.';
        msg.className = 'rv-msg err';
        var e = $('#od_' + missing[0].key);
        if (e) e.focus();
        return;
      }
      if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) {
        msg.textContent = 'That does not look like an email address.';
        msg.className = 'rv-msg err';
        $('#od_email').focus();
        return;
      }
      if (!consentGiven(msg)) return;
      d.consent = consentOn();
      /* Remembered for next time: their details and how they liked to
         receive it. An address is only overwritten when one was given, so
         collecting once does not lose the address they typed before. */
      var keep = savedBuyer();
      fields.forEach(function (f) {
        if (f.onlyWhenDelivering && d.how === 'collection') return;
        keep[f.key] = d[f.key];
      });
      keep.how = d.how;
      /* BUILD 89 · instructions belong with the address they are for, and are
         kept with it on this device; notes are for this order only. */
      if (d.how !== 'collection' && $('#od_instructions')) keep.instructions = d.instructions;
      rememberBuyer(keep);

      /* BUILD 76 · THE ORDER NUMBER IN THE MESSAGE. The owner: "I want to
         link its order numbers with the platform. The order numbers should
         be searchable in the platform as online orders."

         So the order is recorded first and its number (VB-3F9K2) heads the
         message, which is what the shop types into the platform's Online
         Orders. The tab is opened now, while the tap still counts as the
         customer's, and filled in once the number is back.

         The WhatsApp message IS the order; this row is a convenience on top
         of it, so a write that fails or is slow must still not cost the
         sale. After ORDER_WAIT the message goes without a number, exactly
         as it always did. */
      sending = true;
      var tab = window.open('', '_blank');
      try { if (tab) tab.opener = null; } catch (x) { /* the tab is WhatsApp's */ }
      var holdOn = pointsWanted();
      msg.textContent = holdOn ? 'Using your points…' : 'Preparing your order…';
      msg.className = 'rv-msg';
      /* recordOrder has always taken a list of items; until now it only
         ever got one. A cart fills the same list. */
      var recorded = !ACCT ? Promise.resolve(null) : withTimeout(Promise.resolve().then(function () {
        return ACCT.recordOrder({
          name: d.name, phone: d.phone, email: d.email,
          address: d.address, notes: d.notes, instructions: d.instructions,
          fulfilment: d.how,
          agreement: agreementNow(),          // build 97: the ticked box, kept on the order
          /* Which pieces and how many. The prices and the total are the
             server's to work out (build 76), from the same catalogue. */
          items: order.lines.map(function (l) {
            return { sku: l.product.sku, name: l.product.name, qty: l.qty };
          })
        });
      }), ORDER_WAIT);

      function send() {
        var u = waUrl(orderNumber(), composeOrder(order, d));
        closeOrderForm();
        if (tab) tab.location.href = u; else window.location.href = u;
      }

      recorded.then(function (rec) {
        d.ref = (rec && rec.ref) ? String(rec.ref) : '';
        if (!holdOn) { send(); return; }
        /* The points are promised on the server first, recomputed there,
           and only then written into the message. They are promised on the
           order's own number, so the till finds them with the order; an
           order the site could not record keeps a reference of its own,
           settled by hand as before. */
        var ref = d.ref || RW.newRef();
        RW.hold(ref, orderTotal(order)).then(function (r) {
          var h = r.held;
          d.rewards = { ref: ref, number: r.number, points: h.points, value: h.value,
                        pay: Math.max(0, Math.round((orderTotal(order) - h.value) * 100) / 100) };
          send();
        }, function (e) {
          sending = false;
          if (tab) tab.close();
          msg.textContent = e.message + ' Untick the points to order without them.';
          msg.className = 'rv-msg err';
        });
      });
    }

    $('#odGo').addEventListener('click', go);
    var payBtn = $('#odPay');
    if (payBtn) payBtn.addEventListener('click', function () {
      var d = collect();
      var msg = $('#odMsg');
      var need = fields.filter(function (f) {
        if (f.onlyWhenDelivering && d.how === 'collection') return false;
        return !d[f.key];
      });
      if (need.length) {
        msg.textContent = 'Please fill in ' + need[0].label.toLowerCase() + '.';
        msg.className = 'rv-msg err';
        var e1 = $('#od_' + need[0].key);
        if (e1) e1.focus();
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email || '')) {
        msg.textContent = 'Please give an email address, for your receipt.';
        msg.className = 'rv-msg err';
        var e2 = $('#od_email'); if (e2) e2.focus();
        return;
      }
      if (!consentGiven(msg)) return;
      if (pointsWanted()) {
        msg.textContent = 'Rewards points can be used when you order on WhatsApp. Untick them to pay online.';
        msg.className = 'rv-msg err';
        return;
      }
      d.consent = true;            // carried to "WhatsApp instead" from the quote, too
      var keep = savedBuyer();
      fields.forEach(function (f) {
        if (f.onlyWhenDelivering && d.how === 'collection') return;
        keep[f.key] = d[f.key];
      });
      keep.how = d.how;
      rememberBuyer(keep);
      order.__lastTx = null;       // build 88: the details may have changed: a new order
      showPayQuote(order, d);
    });
    body.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') { e.preventDefault(); go(); }
    });

    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
    var first = $('#od_' + (fields[0] ? fields[0].key : 'notes'));
    /* The first box, but only if nobody has started on the form yet. On a
       slow phone this runs well after the form appears, and moving the
       cursor while somebody was already typing in another box put their
       phone number into the name box. */
    if (first) setTimeout(function () {
      var a = document.activeElement;
      if (a && a !== document.body && body.contains(a)) return;
      first.focus();
    }, 60);
  }

  function closeOrderForm() {
    consentNow = false;
    consentAt = 0;
    var m = $('#orderModal');
    if (m) m.classList.remove('open');
    document.body.style.overflow = '';
    document.documentElement.classList.remove('chat-over-pay');   // build 88: payment "Contact us"
  }

  /* ==================================================================
     PAYING ONLINE -- card and mobile money, through Flutterwave

     Switched on in Settings > Payments > Online payment, and nothing
     here does anything until it is. WhatsApp checkout is untouched: this
     is a second button beside it.

     THE PAGE NEVER SAYS WHAT TO CHARGE. It sends the pieces and how many
     of each; the server works out the price from the POS feed and the
     shop's price rules (netlify/functions/_pay.js), shows it back as a
     quote, and charges exactly that. The card or mobile money details are
     typed on Flutterwave's own page, never on this one.
     ================================================================== */
  var PAY_MEMO = 'vbp_pay';
  var PAY_FN = '/.netlify/functions/';
  /* Which payment this browser went off to make, and whether it was the
     cart's, so that coming back paid can empty the cart. Kept in
     localStorage rather than only for this tab: a phone that comes back
     from its banking or mobile money app in a fresh tab still knows. A
     day old, it is forgotten. */
  function payMemo(v) {
    try {
      if (v === undefined) {
        var m = JSON.parse(localStorage.getItem(PAY_MEMO) || sessionStorage.getItem(PAY_MEMO) || 'null');
        return m && m.tx && (!m.at || Date.now() - m.at < 86400000) ? m : null;
      }
      if (v === null) { localStorage.removeItem(PAY_MEMO); sessionStorage.removeItem(PAY_MEMO); return null; }
      v.at = Date.now();
      localStorage.setItem(PAY_MEMO, JSON.stringify(v));
    } catch (e) {}
    return null;
  }
  /* In Test mode only the shop may pay (build 77, decision Q3): anybody
     else could "pay" with Flutterwave's published test cards. The shop
     tests with its preview key (Settings > General); the payment
     functions refuse everybody else as well, whatever this page shows. */
  function payOnline() {
    return !PREVIEW && !!PAY && PAY.onlineEnabled === true &&
           (PAY.onlineCard !== false || PAY.onlineMobile !== false) &&
           (PAY.onlineMode === 'live' || previewing());
  }
  function payLabel() {
    if (PAY && PAY.onlineLabel) return PAY.onlineLabel;
    return 'Website checkout';
  }
  /* BUILD 85 · IS FLUTTERWAVE REALLY THERE? The switch in Settings > Payments
     can be on before Flutterwave's keys are in Netlify, and a button that
     ends at "Online payment is not ready yet" is a dead end. So the server
     is asked, once, while online payment is on: pay-status ?check=1 answers
     yes or no for each key, never a key. Until it says the key for the mode
     chosen is there, Website checkout is not offered, and WhatsApp checkout
     stands alone, as before. */
  /* BUILD 88 · THE WAYS OF PAYING, AS THE SERVER OFFERS THEM. The same
     question now also answers which ways of paying can be paid right now
     (Mobile Money with its networks, Debit / Credit Card), worked out by the
     server from the settings and the keys in Netlify. The customer chooses a
     way of paying, never a gateway: Lenco takes mobile money by a request to
     the customer's phone and cards in its own secure window; Flutterwave,
     once switched on, keeps its own page. A server from before build 88
     answers without the list, and is read the build 85 way. */
  var PAY_READY = null, PAY_WAYS = null;
  function askPayReady() {
    if (PAY_READY !== null || !payOnline()) return;
    PAY_READY = false;                            // not offered while asking
    fetch(PAY_FN + 'pay-status?check=1', { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        var mode = PAY.onlineMode === 'live' ? 'live' : 'test';
        if (j && Array.isArray(j.methods)) {
          PAY_WAYS = j.methods.filter(function (m) {
            return m && /^(mobile|bank|card)$/.test(m.key) && /^(prompt|window|page)$/.test(m.via);
          });
          PAY_READY = !!(j.service === true && PAY_WAYS.length);
        } else {
          PAY_READY = !!(j && j.service === true && j[mode] === true);
        }
      }, function () { PAY_READY = false; });
  }
  function payReady() { return PAY_READY === true; }
  /* The chooser is shown once a way of paying is taken on this website
     (Lenco). Flutterwave's page alone offers its own choice, as before. */
  function payWays() { return PAY_WAYS || []; }
  function chooserNeeded() {
    return payWays().some(function (m) { return m.via !== 'page'; });
  }
  function payFields(have) {
    var got = {};
    have.forEach(function (f) { got[f.key] = true; });
    var want = [
      { key: 'name',  label: 'Your name',     type: 'text',  ac: 'name' },
      { key: 'phone', label: 'Phone number',  type: 'tel',   ac: 'tel' },
      { key: 'email', label: 'Email address', type: 'email', ac: 'email' }
    ];
    if (deliversAnywhere()) {
      want.push({ key: 'address', label: 'Delivery address', type: 'area', ac: 'street-address',
                  onlyWhenDelivering: true });
      /* Delivery priced by town zone and parcel weight (Settings > Delivery):
         the customer picks their town from the shop's own list. */
      var towns = payTowns();
      if (towns.length) {
        want.push({ key: 'town', label: 'Your town', type: 'select', ac: 'address-level2',
                    onlyWhenDelivering: true, options: towns });
      }
    }
    return want.filter(function (f) { return !got[f.key]; })
               .map(function (f) { f.payOnly = true; return f; });
  }
  function payTowns() {
    if (!DELIVERY || !DELIVERY.payDelivery || DELIVERY.feeMethod !== 'zones') return [];
    var seen = {}, out = [];
    (DELIVERY.towns || []).forEach(function (t) {
      var n = String((t && t.name) || '').trim();
      if (!n || seen[n.toLowerCase()]) return;
      seen[n.toLowerCase()] = true;
      out.push(n);
    });
    return out;
  }
  function payCall(fn, body) {
    var h = { 'Content-Type': 'application/json' };
    try {
      var t = ACCT && ACCT.accessToken && ACCT.accessToken();
      if (t) h.Authorization = 'Bearer ' + t;
    } catch (e) {}
    return fetch(PAY_FN + fn, { method: 'POST', headers: h, body: JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) { j._code = r.status; return j; });
      });
  }
  function payItems(order) {
    return order.lines.map(function (l) { return { sku: l.product.sku, qty: l.qty }; });
  }

  /* The quote: what the server says this order costs, delivery and all,
     before anybody is sent anywhere to pay it. `note`, when given, is said
     under it once it is drawn: why the customer is looking at it again. */
  function showPayQuote(order, d, note, retryOf) {
    var body = $('#orderBody');
    if (!body) return;
    var choose = chooserNeeded();
    body.innerHTML =
      '<button class="qv-close" id="odClose" aria-label="Close">&times;</button>' +
      '<div class="c">Pay online</div>' +
      '<h3 class="serif">Your order</h3>' +
      '<p class="od-lead" id="pqLead">Working out your total…</p>' +
      '<div class="pq" id="pqBox"></div>' +
      (choose ? '<div class="pm hide" id="pqWays"></div>' : '') +
      '<div class="rv-actions">' +
        '<button class="btn btn-gold" id="pqPay" disabled>Pay</button>' +
        '<button class="btn btn-outline" id="pqBack">Back</button>' +
        '<span class="rv-msg" id="pqMsg"></span>' +
      '</div>' +
      (choose ? '<p class="od-note" id="pqNote">' + esc(waysNote()) + '</p>'
      : '<p class="od-note">You will pay on Flutterwave’s secure page, by ' +
      (PAY.onlineCard !== false && PAY.onlineMobile !== false ? 'card or mobile money'
        : PAY.onlineCard !== false ? 'card' : 'mobile money') +
      '. Your card and PIN are never seen by this website.</p>');
    $('#odClose').addEventListener('click', closeOrderForm);
    $('#pqBack').addEventListener('click', function () { openOrderForm(order); });

    var ask = { items: payItems(order), fulfilment: d.how, town: d.town || '', preview: previewKey() || null };
    payCall('pay-quote', ask).then(function (q) {
      var lead = $('#pqLead'), box = $('#pqBox'), btn = $('#pqPay');
      if (!lead) return;                                   // closed meanwhile
      if (q._code !== 200) {
        lead.textContent = (q.problems && q.problems.length) ? q.problems.join(' ')
          : (q.error || 'Your total could not be worked out just now.');
        lead.classList.add('err');
        btn.textContent = 'Complete your order via WhatsApp';
        btn.disabled = false;
        btn.addEventListener('click', function () { openOrderForm(order); });
        return;
      }
      lead.textContent = 'Please check your order before paying.';
      var rows = q.lines.map(function (l) {
        return '<div class="pq-row"><span>' + esc(lineNameOf(l.sku, l.name)) + ' × ' + l.qty + '</span><span>' + esc(l.totalText) + '</span></div>';
      });
      if (q.lines.length > 1 || q.tax || q.deliveryText) {
        rows.push('<div class="pq-row pq-sub"><span>Items</span><span>' + esc(q.goodsText) + '</span></div>');
      }
      if (q.tax) rows.push('<div class="pq-row"><span>' + esc(q.taxLabel) + '</span><span>' + esc(q.taxText) + '</span></div>');
      if (q.deliveryText) {
        rows.push('<div class="pq-row"><span>' + esc(q.deliveryLabel || 'Delivery') + '</span><span>' +
                  esc(q.deliveryText) + '</span></div>');
      }
      rows.push('<div class="pq-row pq-total"><span>Total</span><span>' + esc(q.totalText) + '</span></div>');
      if (q.deliveryNote && !q.deliveryText) rows.push('<p class="pq-note">' + esc(q.deliveryNote) + '</p>');
      box.innerHTML = rows.join('');
      btn.textContent = 'Pay ' + q.totalText;
      btn.disabled = false;
      /* BUILD 88 · the ways of paying, chosen here; the gateway is the
         server's business. Without them, Flutterwave's page as before. */
      if (choose) {
        var pick = drawWays($('#pqWays'), d, function (c, b, others) {
          payHere(order, d, q, c, retryOf, { btn: b, msg: $('#pqMsg'), label: b.textContent, also: others });
        });
        btn.addEventListener('click', function () {
          var c = pick();
          if (!c) return;
          if (c.via === 'page') { startPayment(order, d, btn, q.total, c.key); return; }
          payHere(order, d, q, c, retryOf, { btn: btn, msg: $('#pqMsg') });
        });
      } else {
        btn.addEventListener('click', function () { startPayment(order, d, btn, q.total); });
      }
      if (note) {
        var said = $('#pqMsg');
        if (said) { said.textContent = note; said.className = 'rv-msg err'; }
      }
    });
  }

  /* `expect` is the total on the quote the customer is looking at. The
     server charges its own figure, never this one; it only refuses to go
     ahead if the two differ, so nobody pays an amount they were not shown. */
  function startPayment(order, d, btn, expect, method) {
    var msg = $('#pqMsg');
    btn.disabled = true;
    btn.textContent = 'Opening the payment page…';
    var ask = {
      items: payItems(order), fulfilment: d.how, town: d.town || '', preview: previewKey() || null,
      buyer: { name: d.name, phone: d.phone, email: d.email, address: d.address, notes: d.notes, instructions: d.instructions },
      expect: expect,
      agreement: agreementNow()               // build 97: the ticked box, kept on the order
    };
    if (method) ask.method = method;           // build 88: the way of paying chosen
    payCall('pay-start', ask).then(function (r) {
      /* Flutterwave's own page, and nothing else: an address that is not
         https:// is not followed, whoever sent it (build 78). */
      if (r._code === 200 && /^https:\/\/[^\/\\\s]/i.test(String(r.link || ''))) {
        payMemo({ tx: r.txRef, cart: !order.single });
        location.href = r.link;
        return;
      }
      if (r._code === 409 && r.changed) {
        showPayQuote(order, d, (r.problems && r.problems[0]) ||
          'The total has changed since you checked it. Please look at your order again before paying.');
        return;
      }
      btn.disabled = false;
      btn.textContent = 'Try again';
      if (msg) {
        msg.textContent = (r.problems && r.problems.join(' ')) || r.error ||
                          'The payment page could not be opened. Nothing has been charged.';
        msg.className = 'rv-msg err';
      }
    }, function () {
      btn.disabled = false;
      btn.textContent = 'Try again';
      if (msg) { msg.textContent = 'Check your connection and try again. Nothing has been charged.'; msg.className = 'rv-msg err'; }
    });
  }

  /* ==================================================================
     BUILD 88 · PAYING ON THIS PAGE: the ways of paying, chosen here
     ------------------------------------------------------------------
     Mobile Money: the customer chooses the network and the number; the
     server asks Lenco to send a request to that phone, and the customer
     approves it there with their own PIN. Only the number is typed here.

     Debit / Credit Card: Lenco's own secure window opens over this page
     (Lenco's script, from pay.lenco.co and nowhere else). The card number
     and security code are typed into Lenco's window, never into this page,
     and never reach this website.

     Either way, this page believes only the server, and the server believes
     only Lenco's own answer about the payment: nothing here ever says paid
     because a window closed or a callback ran.
     ================================================================== */
  var ZM_NETS = { airtel: ['097', '077'], mtn: ['096', '076'], zamtel: ['095', '075'] };
  var ZM_NAME = { airtel: 'Airtel Money', mtn: 'MTN MoMo', zamtel: 'Zamtel Kwacha' };
  var LENCO_SCRIPTS = ['https://pay.lenco.co/js/v1/inline.js', 'https://pay.sandbox.lenco.co/js/v1/inline.js'];
  var TX_REF = /^VB-[A-Z0-9]{5}-[a-f0-9]{10}$/;
  function zmNumber(v) {
    var d = String(v || '').replace(/\D/g, '');
    if (d.length === 12 && d.indexOf('260') === 0) d = '0' + d.slice(3);
    else if (d.length === 9 && /^[79]/.test(d)) d = '0' + d;
    return /^0[79]\d{8}$/.test(d) ? d : '';
  }
  function zmNetwork(v) {
    var n = zmNumber(v);
    if (!n) return '';
    var pre = n.slice(0, 3);
    for (var k in ZM_NETS) if (ZM_NETS[k].indexOf(pre) > -1) return k;
    return '';
  }
  function attemptKey() {
    try {
      var a = new Uint8Array(12);
      window.crypto.getRandomValues(a);
      return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    } catch (e) {
      return (Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 24);
    }
  }
  /* What is said under the ways of paying, for the way chosen. Mobile money
     names the company that processes it. A card does not: it is tied to a
     gateway only once its window opens, because with a second card gateway
     (international cards, a later build) the customer's answer, a card
     issued in Zambia or an international card, decides which one takes it
     (netlify/functions/_cardroute.js). */
  function wayNote(m) {
    if (!m) return '';
    if (m.key === 'card') {
      return m.via === 'page'
        ? 'Your card details are entered on a secure payment page and are never kept by this website.'
        : 'Your card details are entered in a secure payment window and are never kept by this website.';
    }
    if (m.key === 'mobile' && m.via === 'page') return 'You will complete the payment on a secure payment page.';
    return m.processor ? 'Payments are processed securely by ' + m.processor + '.' : 'Payments are processed securely.';
  }
  function waysNote() { return wayNote(payWays()[0]); }
  function waySub(m) {
    if (m.key === 'mobile') {
      return m.via === 'prompt' && m.networks && m.networks.length
        ? m.networks.map(function (n) { return n.label; }).join(' · ')
        : 'Airtel, MTN and Zamtel';
    }
    if (m.key === 'card') return m.via === 'window' ? 'In a secure payment window' : 'On a secure payment page';
    if (m.key === 'bank') return 'Straight from your bank account';
    return '';
  }
  var WAY_ICON = {
    mobile: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><line x1="10.5" y1="18" x2="13.5" y2="18"/></svg>',
    bank: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 9 12 4.5 20.5 9"/><line x1="4" y1="20" x2="20" y2="20"/><line x1="6.5" y1="11" x2="6.5" y2="17"/><line x1="10.2" y1="11" x2="10.2" y2="17"/><line x1="13.8" y1="11" x2="13.8" y2="17"/><line x1="17.5" y1="11" x2="17.5" y2="17"/></svg>',
    card: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5.5" width="19" height="13" rx="2"/><line x1="2.5" y1="10" x2="21.5" y2="10"/><line x1="6" y1="14.5" x2="10" y2="14.5"/></svg>'
  };

  /* The chooser, drawn under the total. Answers a function that reads the
     choice, or says what is missing and answers null. onPay(choice, button,
     others): pay straight away, from a button of the chooser's own (the two
     card buttons, below). */
  function drawWays(host, d, onPay) {
    var ways = payWays();
    var mobile = ways.filter(function (m) { return m.key === 'mobile'; })[0];
    var cardWay = ways.filter(function (m) { return m.key === 'card'; })[0];
    var nets = (mobile && mobile.via === 'prompt' && mobile.networks) || [];
    var offered = function (k) { return nets.some(function (n) { return n.key === k; }); };
    var guess = zmNetwork(d.phone);
    var state = { key: ways[0] ? ways[0].key : '', network: offered(guess) ? guess : (nets.length === 1 ? nets[0].key : '') };
    /* A Zambian card or an international card: once a second card gateway
       exists (issuerChoice), choosing Debit / Credit Card shows two buttons
       in place of Pay, "Pay with Zambian card" and "Pay with international
       card" (the owner's words, build 89), each of which pays at once.
       Nothing about the card itself is ever asked: every card detail is
       typed in the gateway's own window, never on this website. Not shown
       today: every card goes to Lenco. */
    var askIssuer = !!(cardWay && cardWay.via === 'window' && cardWay.issuerChoice);
    var ISSUERS = [{ key: 'local', label: 'Pay with Zambian card' }, { key: 'international', label: 'Pay with international card' }];
    host.innerHTML =
      '<p class="pm-head" id="pmHead">How would you like to pay?</p>' +
      '<div class="pm-list" role="radiogroup" aria-labelledby="pmHead">' +
      ways.map(function (m) {
        return '<button type="button" class="pm-opt" role="radio" aria-checked="false" data-way="' + esc(m.key) + '">' +
          '<span class="pm-ico">' + (WAY_ICON[m.key] || '') + '</span>' +
          '<span class="pm-txt"><span class="pm-name">' + esc(m.label) + '</span>' +
          '<span class="pm-sub">' + esc(waySub(m)) + '</span></span></button>';
      }).join('') + '</div>' +
      (nets.length
        ? '<div class="pm-panel hide" data-for="mobile">' +
            '<p class="pm-lbl" id="pmNetLbl">Mobile money network</p>' +
            '<div class="pm-nets" role="radiogroup" aria-labelledby="pmNetLbl">' +
              nets.map(function (n) {
                return '<button type="button" class="pm-net" role="radio" aria-checked="false" data-net="' + esc(n.key) + '">' +
                  esc(n.label) + '</button>';
              }).join('') +
            '</div>' +
            '<label class="rv-lbl" for="pm_number">Mobile money number</label>' +
            '<input type="tel" id="pm_number" inputmode="tel" autocomplete="tel" maxlength="16" placeholder="097 123 4567" value="' +
              esc(zmNumber(d.phone)) + '">' +
            '<p class="pm-hint" id="pmHint">A payment approval request will be sent to this number. Please check and verify ' +
              'the phone number is correct before proceeding.</p>' +
          '</div>'
        : '') +
      (askIssuer
        ? '<div class="pm-panel hide" data-for="card">' +
            '<div class="pm-cardpay">' +
              ISSUERS.map(function (i, n) {
                return '<button type="button" class="btn ' + (n ? 'btn-outline' : 'btn-gold') + ' pm-cardbtn" data-issuer="' +
                  i.key + '">' + esc(i.label) + '</button>';
              }).join('') +
            '</div>' +
          '</div>'
        : '');
    host.classList.remove('hide');
    var num = $('#pm_number', host);
    function clearMsg() {
      var m = $('#pqMsg');
      if (m && /err/.test(m.className)) { m.textContent = ''; m.className = 'rv-msg'; }
    }
    function paint() {
      $all('.pm-opt', host).forEach(function (b) {
        var on = b.getAttribute('data-way') === state.key;
        b.classList[on ? 'add' : 'remove']('on');
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      $all('.pm-panel', host).forEach(function (p) {
        p.classList[p.getAttribute('data-for') === state.key ? 'remove' : 'add']('hide');
      });
      $all('.pm-net', host).forEach(function (b) {
        var on = b.getAttribute('data-net') === state.network;
        b.classList[on ? 'add' : 'remove']('on');
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      /* The two card buttons stand in for Pay while a card is chosen. */
      var main = $('#pqPay');
      if (main) main.classList[askIssuer && state.key === 'card' ? 'add' : 'remove']('hide');
      var note = $('#pqNote');
      if (note) note.textContent = wayNote(ways.filter(function (m) { return m.key === state.key; })[0]);
    }
    $all('.pm-opt', host).forEach(function (b) {
      b.addEventListener('click', function () { state.key = b.getAttribute('data-way'); clearMsg(); paint(); });
    });
    $all('.pm-net', host).forEach(function (b) {
      b.addEventListener('click', function () { state.network = b.getAttribute('data-net'); clearMsg(); paint(); });
    });
    $all('.pm-cardbtn', host).forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.disabled || !onPay) return;
        clearMsg();
        var others = $all('.pm-cardbtn', host).filter(function (x) { return x !== b; });
        onPay({ key: 'card', via: cardWay.via, issuer: b.getAttribute('data-issuer') }, b, others);
      });
    });
    /* The network follows the number as it is typed, when it can tell. */
    if (num) num.addEventListener('input', function () {
      var g = zmNetwork(num.value);
      if (g && offered(g) && g !== state.network) { state.network = g; paint(); }
      clearMsg();
    });
    paint();
    return function pick() {
      var way = ways.filter(function (m) { return m.key === state.key; })[0];
      var msg = $('#pqMsg');
      var say = function (t, focus) {
        if (msg) { msg.textContent = t; msg.className = 'rv-msg err'; }
        if (focus) focus.focus();
        return null;
      };
      if (!way) return say('Please choose how you would like to pay.');
      if (way.key === 'mobile' && way.via === 'prompt') {
        if (!state.network) return say('Please choose your mobile money network.');
        var n = zmNumber(num && num.value);
        if (!n) return say('Please enter your mobile money number: ten digits, starting with 09 or 07.', num);
        var belongs = zmNetwork(n);
        if (belongs && belongs !== state.network) {
          return say(offered(belongs)
            ? 'This is ' + (belongs === 'zamtel' ? 'a ' : 'an ') + ZM_NAME[belongs] + ' number. Please choose ' +
              ZM_NAME[belongs] + ', or enter your ' + ZM_NAME[state.network] + ' number.'
            : 'This is ' + (belongs === 'zamtel' ? 'a ' : 'an ') + ZM_NAME[belongs] + ' number, which cannot be ' +
              'used here at the moment. Please enter your ' + ZM_NAME[state.network] + ' number, or choose another ' +
              'payment method.', num);
        }
        return { key: 'mobile', via: 'prompt', network: state.network, momo: n, processor: way.processor || '' };
      }
      if (way.key === 'card' && askIssuer) return say('Please choose Pay with Zambian card or Pay with international card.');
      return { key: way.key, via: way.via };
    };
  }

  /* Pay, the chosen way, on this page. `retryOf`: the order's last try, so a
     second press is the same order tried again, never a second order.

     ONE PRESS, ONE PAYMENT. Each press carries a key the server keeps with
     the payment it makes. When an answer is lost on the line, the next press
     sends the same key again, whatever is chosen: if the first press reached
     the server, the customer is shown that payment (a request already on
     their phone) and nothing new is sent. */
  function payHere(order, d, q, c, retryOf, ui) {
    var btn = ui.btn, msg = ui.msg, also = ui.also || [];
    also.forEach(function (b) { b.disabled = true; });
    if (btn) { btn.disabled = true; btn.textContent = c.key === 'card' ? 'Opening the secure window…' : 'Sending the request…'; }
    if (msg) { msg.textContent = ''; msg.className = 'rv-msg'; }
    var key = order.__payKey || attemptKey();
    order.__payKey = key;
    var ask = {
      items: payItems(order), fulfilment: d.how, town: d.town || '', preview: previewKey() || null,
      buyer: { name: d.name, phone: d.phone, email: d.email, address: d.address, notes: d.notes, instructions: d.instructions },
      expect: q.total, method: c.key, attempt: key,
      agreement: agreementNow()               // build 97: the ticked box, kept on the order
    };
    if (c.key === 'mobile') { ask.network = c.network; ask.momo = c.momo; }
    if (c.key === 'card' && c.issuer) ask.cardIssuer = c.issuer;    // Zambian or international, never a card detail
    var last = retryOf || order.__lastTx || null;
    if (last && TX_REF.test(last)) ask.retry = { txRef: last };
    var label = ui.label || ('Pay ' + q.totalText);
    var again = function (t) {
      if (btn) { btn.disabled = false; btn.textContent = label; }
      also.forEach(function (b) { b.disabled = false; });
      if (msg && t) { msg.textContent = t; msg.className = 'rv-msg err'; }
    };
    var lost = function () {
      /* Nothing came back: the key is kept for the next press. */
      again('We were unable to connect to the payment service. Please check your internet connection and try again.');
    };
    payCall('pay-start', ask).then(function (r) {
      /* No answer of ours (a gateway timeout page, a dropped line): the
         request may or may not have arrived, so it is treated as lost. */
      if (r._code >= 500 && !r.error && !r.txRef) { lost(); return; }
      order.__payKey = null;
      if (r._code === 200 && TX_REF.test(String(r.txRef || ''))) {
        order.__lastTx = r.txRef;
        payMemo({ tx: r.txRef, cart: !order.single });
        if (r.via === 'window' && r.widget && !r.status) { openLencoWindow(order, d, q, c, r, ui); return; }
        watchHere(order, d, q, c, r, key);
        return;
      }
      if (r._code === 409 && r.changed) {
        order.__lastTx = null;
        showPayQuote(order, d, (r.problems && r.problems[0]) ||
          'The total has changed since you checked it. Please look at your order again before paying.');
        return;
      }
      if (r.restart) order.__lastTx = null;
      if (r._code === 409 && r.wait && btn) {
        /* An earlier request for this order may still be approved: no new
           one until it can no longer be (the server holds to the same). */
        again(r.error);
        holdButton(btn, label, Number(r.wait) || 30);
        return;
      }
      again((r.problems && r.problems.join(' ')) || r.error ||
            'We were unable to start your payment. Please try again or choose another payment method.');
    }, lost);
  }
  /* A button that may not be pressed for `secs` seconds. `each(left)` is
     told the seconds left, every second, and 0 when the wait is over. */
  function holdButton(btn, label, secs, each) {
    if (!btn) return;
    var until = Date.now() + Math.min(300, Math.max(1, secs)) * 1000;
    btn.disabled = true;
    (function tick() {
      if (!document.body.contains(btn)) return;
      var left = Math.ceil((until - Date.now()) / 1000);
      if (left <= 0) {
        btn.disabled = false;
        btn.textContent = label;
        if (each) each(0);
        return;
      }
      if (each) each(left);
      setTimeout(tick, 1000);
    }());
  }

  /* Lenco's own window, for cards. Its script comes from Lenco's two
     addresses and nowhere else, whatever the server says. */
  var LENCO_LOADING = {};
  function loadLenco(src) {
    if (LENCO_SCRIPTS.indexOf(src) < 0) return Promise.reject(new Error('not a Lenco script'));
    if (LENCO_LOADING[src]) return LENCO_LOADING[src];
    LENCO_LOADING[src] = new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () {
        if (window.LencoPay && typeof window.LencoPay.getPaid === 'function') ok(window.LencoPay);
        else { delete LENCO_LOADING[src]; no(new Error('no LencoPay')); }
      };
      s.onerror = function () { delete LENCO_LOADING[src]; no(new Error('not loaded')); };
      document.head.appendChild(s);
    });
    return LENCO_LOADING[src];
  }
  function openLencoWindow(order, d, q, c, r, ui) {
    var w = r.widget || {};
    loadLenco(w.script).then(function (LP) {
      var done = false;
      /* The processor is named now, where the card number is entered: the
         card is going to this gateway. */
      var lead = $('#pqLead'), note = $('#pqNote');
      if (lead && document.body.contains(lead)) lead.textContent = 'Please enter your card details in the secure payment window.';
      if (note && document.body.contains(note)) note.textContent = 'Payments are processed securely by ' + (r.processor || 'Lenco') + '.';
      if (ui.btn) ui.btn.textContent = 'Paying in the secure window…';
      var after = function (how) {
        if (done) return;
        done = true;
        watchHere(order, d, q, c, Object.assign({}, r, { after: how }));
      };
      LP.getPaid({
        key: w.key, reference: w.reference, email: w.email, amount: w.amount, currency: w.currency,
        label: w.label, bearer: w.bearer, channels: ['card'], customer: w.customer,
        onSuccess: function () { after('success'); },
        onConfirmationPending: function () { after('pending'); },
        onClose: function () { after('closed'); }
      });
    }, function () {
      if (ui.btn) { ui.btn.disabled = false; ui.btn.textContent = 'Try again'; }
      if (ui.msg) {
        ui.msg.textContent = 'We were unable to open the secure payment window. Please check your internet connection ' +
          'and try again. No money has been taken.';
        ui.msg.className = 'rv-msg err';
      }
    });
  }

  /* "Contact us" from a payment screen: the website chat, with the order
     number in the box, ready to send. The chat window is lifted above the
     payment window for as long as that is open, so the customer comes back
     to their payment, which is still being watched. With no chat to open,
     WhatsApp, in a new tab (never in place of the payment screen). */
  function payContact(a, ref) {
    if (!a) return;
    var text = 'Hello, I need help with the payment for my order ' + ref + '.';
    var out = waGeneral(text);
    var C = window.VBP_CHAT;
    if (!out && !(C && C.enquire)) { a.classList.add('hide'); return; }
    if (out) { a.href = out; a.target = '_blank'; a.rel = 'noopener'; } else a.href = '#';
    var noChat = false;
    a.addEventListener('click', function (e) {
      var C2 = window.VBP_CHAT;
      if (noChat || !(C2 && C2.enquire && !(C2.state && C2.state() === 'off'))) {
        if (!out) e.preventDefault();
        return;                                   // WhatsApp, in a new tab
      }
      e.preventDefault();
      document.documentElement.classList.add('chat-over-pay');
      C2.enquire(text).then(function (opened) {
        if (opened) return;
        /* No chat after all (switched off, outside chat hours): the link
           becomes WhatsApp's, for the customer to press. */
        document.documentElement.classList.remove('chat-over-pay');
        noChat = true;
        if (out) a.textContent = 'Contact us on WhatsApp';
        else a.classList.add('hide');
      });
    });
  }

  /* With the customer until the server (asking Lenco) says paid, failed,
     cancelled or needs attention. `key`: the key of the press of Pay that
     made this payment, needed to cancel it. */
  function watchHere(order, d, q, c, r, key) {
    var body = $('#orderBody'), modal = $('#orderModal');
    if (!body) return;
    if (modal && !modal.classList.contains('open')) { modal.classList.add('open'); document.body.style.overflow = 'hidden'; }
    var card = c.key === 'card';
    var tx = r.txRef;
    var ref = r.ref || '';
    body.innerHTML =
      '<button class="qv-close" id="odClose" aria-label="Close">&times;</button>' +
      '<div class="c">' + esc(card ? 'Debit / Credit Card' : 'Mobile Money') + (r.test ? ' · Test mode' : '') + '</div>' +
      '<h3 class="serif" id="pwHead"></h3>' +
      '<p class="od-lead" id="pwLead"></p>' +
      '<div class="pw-wait" id="pwWait" role="status" aria-live="polite"><span class="pw-spin" aria-hidden="true"></span>' +
        '<span id="pwWaitTxt"></span></div>' +
      '<p class="pw-help hide" id="pwHelp">Didn’t receive approval request? Please try again or use another payment ' +
        'method. <a class="pw-contact" id="pwContact" href="#">Contact us</a></p>' +
      '<div class="pw-detail hide" id="pwDetail"></div>' +
      '<div class="rv-actions" id="pwActs"><span class="rv-msg" id="pwMsg"></span></div>' +
      '<p class="od-note" id="pwNote"></p>';
    var over = false, began = Date.now(), tries = 0, misses = 0, timer = null, helpTimer = null, helpShown = false;
    var stopped = false;          // no more asking on its own; Check payment status still asks
    var paused = false;           // while Cancel payment is being asked
    /* This watch lasts as long as its own screen: anything drawn in its place
       (another try, the choice of payment method, the order form) ends it. */
    var headEl = $('#pwHead');
    var alive = function () { return !over && document.body.contains(headEl); };
    $('#odClose').addEventListener('click', function () { finish(); closeOrderForm(); });
    payContact($('#pwContact'), ref);
    function finish() {
      over = true;
      if (timer) clearTimeout(timer);
      if (helpTimer) clearTimeout(helpTimer);
    }
    function say(head, lead, wait) {
      var h = $('#pwHead'), l = $('#pwLead'), w = $('#pwWait'), t = $('#pwWaitTxt');
      if (!h) return;
      h.textContent = head;
      l.textContent = lead;
      if (wait) { t.textContent = wait; w.classList.remove('hide'); } else w.classList.add('hide');
    }
    function tell(t, bad) {
      var m = $('#pwMsg');
      if (m) { m.textContent = t || ''; m.className = 'rv-msg' + (bad ? ' err' : ''); }
    }
    function help(on) {
      var h = $('#pwHelp');
      if (h) h.classList[on ? 'remove' : 'add']('hide');
    }
    function buttons(list) {
      var acts = $('#pwActs');
      if (!acts) return;
      acts.innerHTML = '';
      list.forEach(function (b, i) {
        var e = document.createElement('button');
        e.type = 'button';
        e.className = 'btn ' + (i === 0 ? 'btn-gold' : 'btn-outline');
        e.id = b.id;
        e.textContent = b.text;
        e.addEventListener('click', function () { if (!e.disabled) b.go(e); });
        acts.appendChild(e);
      });
      var m = document.createElement('span');
      m.className = 'rv-msg';
      m.id = 'pwMsg';
      acts.appendChild(m);
    }
    function busy(on) {
      $all('#pwActs .btn').forEach(function (b) { b.disabled = !!on; });
    }
    var note = $('#pwNote');
    if (note) note.textContent = 'Order ' + ref + '.' +
      (r.test ? ' Test mode: please use the sandbox test numbers and cards. No money will be taken.' : '');

    function retryNow(e, with_) {
      tell('');
      payHere(order, d, q, with_ || c, tx, { btn: e, msg: $('#pwMsg'), label: e.textContent });
    }
    function another() { finish(); showPayQuote(order, d, '', tx); }
    function whatsapp() { finish(); order.__lastTx = null; openOrderForm(order); }
    var tryAgain = { id: 'pwAgain', text: 'Try again', go: function (e) { retryNow(e); } };
    var otherWay = { id: 'pwOther', text: 'Choose another payment method', go: another };
    var viaWa = { id: 'pwWa', text: 'Complete your order via WhatsApp', go: whatsapp };
    var checkNow = { id: 'pwCheck', text: 'Check payment status', go: function (e) { checkStatus(e); } };
    var cancelIt = { id: 'pwCancel', text: 'Cancel payment', go: function (e) { cancelPayment(e); } };

    /* ---- the answers ------------------------------------------------- */
    function done(how, s) {
      s = s || {};
      finish();
      help(false);
      tell('');
      var memo = payMemo();
      var clearCart = function () {
        if (memo && memo.tx === tx) {
          if (memo.cart) { cart = []; saveCart(); afterCartChange(); }
          payMemo(null);
        }
      };
      var oref = s.ref || ref;
      if (how === 'paid') {
        var test = !!(s.test || r.test);
        say(test ? 'Test Payment Successful' : 'Payment Successful',
            test ? 'Your test payment has been successfully processed. No money was taken.'
                 : 'Your payment has been successfully processed. Thank you for shopping with ' + shopName() + '.', '');
        if (note) note.textContent = 'Order ' + oref + (s.amountText ? ' · ' + s.amountText : '') + '. ' +
          (test ? 'It is marked TEST in the Orders tab, and the emails say TEST.'
                : 'A confirmation has been sent to your email.');
        clearCart();
        buttons([
          { id: 'pwView', text: 'View order details', go: function () { orderDetails(oref, s); } },
          { id: 'pwOk', text: 'Continue shopping', go: function () { closeOrderForm(); } }
        ]);
      } else if (how === 'review') {
        if (s.duplicate) {
          say('Payment Already Received', 'We have already received payment for order ' + oref + '. This second ' +
              'payment will be refunded to you, and we will contact you shortly.', '');
        } else if (s.held) {
          /* BUILD 91 · held by the shop's checks: received, being checked. */
          say('Payment Under Review', 'We have received your payment for order ' + oref + '. Our team is checking it ' +
              'before your order goes ahead, and will contact you shortly. Please do not pay again.', '');
        } else {
          say('Payment Under Review', 'We have received a payment for order ' + oref + ', but it does not match the ' +
              'order total. Our team will review it and contact you shortly. Please do not pay again.', '');
        }
        clearCart();
        buttons([{ id: 'pwOk', text: 'Continue shopping', go: function () { closeOrderForm(); } }]);
      } else if (how === 'closed') {
        say('Payment Not Completed', 'The secure payment window was closed before the payment was completed. ' +
            'No money has been taken.', '');
        buttons([tryAgain, otherWay, viaWa]);
      } else if (how === 'cancelled') {
        say('Payment Cancelled', 'Your payment has been cancelled and no money has been taken.' +
            (s.onPhone ? ' If the approval request is still showing on your phone, please do not authorise it.' : ''), '');
        buttons([tryAgain, otherWay, viaWa]);
        var wait = Number(s.retryAfter) || 0;
        if (wait > 0) {
          /* The request may still be on the phone: no new one for a while,
             so that the order is never paid twice (the server holds to the
             same). */
          var a1 = $('#pwAgain'), o1 = $('#pwOther');
          holdButton(o1, o1.textContent, wait);
          holdButton(a1, a1.textContent, wait, function (left) {
            tell(left ? 'To prevent a double payment, a new payment can be started in ' + left +
                        (left === 1 ? ' second.' : ' seconds.') : '');
          });
        }
      } else if (how === 'failed') {
        say('Payment Unsuccessful', s.reason || (card
          ? 'We were unable to process your card payment. Please try again or choose another payment method.'
          : 'We were unable to process your payment. Please try again or choose another payment method.'), '');
        buttons([tryAgain, otherWay, viaWa]);
      } else {
        /* A card not confirmed in two minutes: the bank's check is still
           under way. The confirmation email follows the payment. */
        say('Payment Confirmation Pending', 'We have not yet received confirmation of your payment from your bank. If ' +
            'your payment was approved, your order confirmation will be sent to your email as soon as it is ' +
            'received. Please do not pay again for this order.', '');
        buttons([checkNow, { id: 'pwOk', text: 'Close', go: function () { closeOrderForm(); } }]);
      }
    }

    /* ---- VIEW ORDER DETAILS -------------------------------------------
       Signed in: the order's own page in the account. Otherwise the order
       is shown here, from what the customer has just paid for. */
    function orderDetails(oref, s) {
      if (ACCT && ACCT.enabled && ACCT.enabled() && ACCT.signedIn && ACCT.signedIn()) {
        closeOrderForm();
        go('account/orders/' + encodeURIComponent(oref));
        return;
      }
      var box = $('#pwDetail');
      if (!box) return;
      var rows = (q.lines || []).map(function (l) {
        return '<div class="pq-row"><span>' + esc(lineNameOf(l.sku, l.name)) + ' × ' + l.qty + '</span><span>' + esc(l.totalText) + '</span></div>';
      });
      if (q.deliveryText) {
        rows.push('<div class="pq-row"><span>' + esc(q.deliveryLabel || 'Delivery') + '</span><span>' + esc(q.deliveryText) + '</span></div>');
      }
      rows.push('<div class="pq-row pq-total"><span>Total paid</span><span>' + esc(s.amountText || q.totalText || '') + '</span></div>');
      var how = card ? 'Debit / Credit Card' : ('Mobile Money' + (r.networkLabel ? ' (' + r.networkLabel + ')' : ''));
      box.innerHTML =
        '<dl class="pw-facts">' +
          '<div><dt>Order number</dt><dd>' + esc(oref) + '</dd></div>' +
          '<div><dt>Payment</dt><dd>' + esc(how) + '</dd></div>' +
          '<div><dt>' + (d.how === 'collection' ? 'Collection' : 'Delivery to') + '</dt><dd>' +
            esc(d.how === 'collection' ? 'From the shop' : (d.address || '')) + '</dd></div>' +
          (d.email ? '<div><dt>Confirmation sent to</dt><dd>' + esc(d.email) + '</dd></div>' : '') +
        '</dl>' +
        '<div class="pq">' + rows.join('') + '</div>';
      box.classList.remove('hide');
      say('Order Details', 'Thank you for your order. Please keep your order number for reference.', '');
      buttons([{ id: 'pwOk', text: 'Continue shopping', go: function () { closeOrderForm(); } }]);
    }

    /* ---- while waiting ------------------------------------------------ */
    function waitingWords() {
      if (card) {
        if (r.after === 'closed') {
          say('Checking Your Payment', 'The secure payment window was closed. We are checking whether a payment was made.', 'Checking…');
        } else {
          say('Confirming Your Payment', 'Please wait while we confirm your payment with your bank. Please keep this page open.',
              'Waiting for confirmation…');
        }
        buttons([]);
        return;
      }
      say('Payment Authorisation Required',
          (r.uncertain ? 'A payment approval request is on its way to ' : 'A payment approval request has been sent to ') +
          (r.number || 'your phone') + '. Please check your phone and follow the instructions to authorise the ' +
          'transaction. Once approved, your payment will be processed and your order confirmation will follow.',
          'Waiting for your approval…');
      buttons(helpShown ? [tryAgain, checkNow, otherWay, cancelIt] : [checkNow, otherWay, cancelIt]);
    }
    /* "Didn't receive approval request?", once a new request can be sent:
       the server says when (retryAfter), and holds to the same. */
    function helpIn(secs) {
      if (card || helpShown || !alive()) return;
      if (helpTimer) clearTimeout(helpTimer);
      helpTimer = setTimeout(function () {
        if (!alive()) return;
        helpShown = true;
        help(true);
        waitingWords();
      }, Math.max(0, secs) * 1000);
    }
    /* How long the page keeps asking on its own: every 3 seconds at first,
       then every 5, then every 10. A card for two minutes; mobile money for
       ten (an approval can come late). After that, Check payment status. */
    var LIMIT = card ? 120000 : 600000;
    function later() {
      if (!alive()) return;
      var age = Date.now() - began;
      if (card && r.after === 'closed' && tries >= 3) return done('closed');
      if (age >= LIMIT) {
        if (card) return done('pending');
        stopped = true;
        return;
      }
      timer = setTimeout(ask, tries < 10 ? 3000 : (age < 180000 ? 5000 : 10000));
    }
    function answer(s) {
      if (s.status === 'paid' || s.status === 'review' || s.status === 'failed' || s.status === 'cancelled') {
        done(s.status, s);
        return true;
      }
      if (s.retryAfter != null && !helpShown) helpIn(Number(s.retryAfter) || 0);
      return false;
    }
    function ask() {
      if (!alive() || stopped || paused) return;
      tries++;
      fetch(PAY_FN + 'pay-status?tx_ref=' + encodeURIComponent(tx), { cache: 'no-store' })
        .then(function (x) { return x.json(); })
        .then(function (s) {
          if (!alive() || paused) return;
          if (misses >= 3) tell('');
          misses = 0;
          if (!answer(s)) later();
        }, function () {
          if (!alive() || paused) return;
          /* The line dropped: said once it has happened a few times, and the
             page keeps asking. The payment itself is not affected. */
          misses++;
          if (misses === 3) {
            tell('We are having trouble connecting to check your payment. Please check your internet connection. ' +
                 'You can check the payment status again at any time.', true);
          }
          later();
        });
    }

    /* ---- the buttons -------------------------------------------------- */
    function checkStatus(e) {
      var label = e.textContent;
      busy(true);
      e.textContent = 'Checking…';
      tell('');
      fetch(PAY_FN + 'pay-status?tx_ref=' + encodeURIComponent(tx), { cache: 'no-store' })
        .then(function (x) { return x.json(); })
        .then(function (s) {
          if (!alive() || !document.body.contains(e)) return;
          busy(false);
          e.textContent = label;
          if (answer(s)) return;
          tell(card ? 'Your payment has not been confirmed yet. Please wait a moment and check again.'
                    : 'Your payment has not been authorised yet. Please check your phone and follow the instructions.');
          if (stopped) { stopped = false; began = Date.now(); tries = 10; later(); }
        }, function () {
          if (!alive() || !document.body.contains(e)) return;
          busy(false);
          e.textContent = label;
          tell('We were unable to check your payment status. Please check your internet connection and try again later.', true);
        });
    }
    function cancelPayment(e) {
      var label = e.textContent;
      busy(true);
      e.textContent = 'Cancelling…';
      tell('');
      paused = true;
      if (timer) clearTimeout(timer);
      var resume = function (t) {
        paused = false;
        if (!document.body.contains(e)) return;
        busy(false);
        e.textContent = label;
        if (t) tell(t, true);
        later();
      };
      payCall('pay-status', { action: 'cancel', txRef: tx, attempt: key || '' }).then(function (s) {
        if (!alive()) return;
        if (s._code === 200 && answer(s)) return;
        if (s._code === 200) { resume(''); return; }
        resume(s._code >= 500 && !s.error
          ? 'We were unable to cancel the payment because of a connection problem. Please check your internet connection and try again.'
          : (s.error || 'We were unable to cancel the payment. Please try again.'));
      }, function () {
        resume('We were unable to cancel the payment because of a connection problem. Please check your internet connection and try again.');
      });
    }

    if (r.status === 'paid' || r.status === 'review' || r.status === 'failed' || r.status === 'cancelled') return done(r.status, r);
    waitingWords();
    if (!card && r.retryAfter != null) helpIn(Number(r.retryAfter) || 0);
    else if (!card) helpIn(90);
    timer = setTimeout(ask, card ? 1200 : 2500);
  }

  /* Back from Flutterwave. What the address says is only a hint: the
     server asks Flutterwave itself, and this page says what it was told. */
  function showPaymentReturn() {
    var q = {};
    try { new URLSearchParams(location.search).forEach(function (v, k) { q[k] = v; }); } catch (e) {}
    try { history.replaceState({}, '', pathFor('')); } catch (e) {}
    var modal = $('#orderModal'), body = $('#orderBody');
    if (!modal || !body || !q.tx_ref) return;
    body.innerHTML =
      '<button class="qv-close" id="odClose" aria-label="Close">&times;</button>' +
      '<div class="c">Payment</div>' +
      '<h3 class="serif" id="prHead">Checking your payment…</h3>' +
      '<p class="od-lead" id="prLead">This takes a moment. Please keep this page open.</p>' +
      '<div class="rv-actions" id="prActs"></div>';
    $('#odClose').addEventListener('click', closeOrderForm);
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';

    /* BUILD 77 · Checked for two minutes, not twenty seconds: a mobile money
       approval on the phone often takes longer than that. Every 2.5 seconds
       at first, then every 5 (the server asks Flutterwave about one payment
       at most every 5 seconds anyway). */
    var tries = 0, began = Date.now(), left = false, over = false;
    var CHECK_FOR_MS = 120000;
    function again() {
      if (over) return;
      if (Date.now() - began >= CHECK_FOR_MS) return done(left ? 'left' : 'pending', {});
      setTimeout(ask, tries < 8 ? 2500 : 5000);
    }
    function ask() {
      if (over) return;
      tries++;
      var u = PAY_FN + 'pay-status?tx_ref=' + encodeURIComponent(q.tx_ref) +
              (q.transaction_id ? '&transaction_id=' + encodeURIComponent(q.transaction_id) : '');
      fetch(u, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (r) {
        if (r.status === 'paid') return done('paid', r);
        if (r.status === 'review') return done('review', r);
        /* "Nothing has been taken" only on Flutterwave's own word (the
           server says failed). The address saying the customer cancelled
           only means they left Flutterwave's page: an approval on the phone
           can still come through, so that is said, and the page keeps
           checking. */
        if (r.status === 'failed') return done('failed', r);
        if (q.status === 'cancelled' && tries >= 2 && !left) { left = true; show('left', r); }
        again();
      }, function () { again(); });
    }
    function done(how, r) {
      over = true;
      show(how, r);
    }
    function show(how, r) {
      var head = $('#prHead'), lead = $('#prLead'), acts = $('#prActs');
      if (!head) return;
      var memo = payMemo();
      if (how === 'paid') {
        head.textContent = r.test ? 'Test payment received' : 'Payment received';
        lead.textContent = r.test
          ? 'This was a TEST payment: no money was taken. Order ' + (r.ref || '') +
            ' is marked TEST in the Orders tab, and the emails say TEST too.'
          : 'Thank you. Order ' + (r.ref || '') + ' is paid' +
            (r.amountText ? ' (' + r.amountText + ')' : '') +
            '. A confirmation is on its way to your email, and we will be in touch about your order.';
        if (memo && memo.tx === q.tx_ref) {
          if (memo.cart) { cart = []; saveCart(); afterCartChange(); }
          payMemo(null);
        }
        acts.innerHTML = '<button class="btn btn-gold" id="prOk">Continue shopping</button>';
        $('#prOk').addEventListener('click', closeOrderForm);
      } else if (how === 'review') {
        /* BUILD 77 · Money came in, but not what the order asked for. The
           shop has been told; the order is with them. Its cart goes, as for
           a paid order, so that nothing invites a second payment. */
        head.textContent = 'We need to check your payment';
        lead.textContent = r.held
          ? 'Your payment for order ' + (r.ref || '') + ' has come in. Our team is checking it before your order ' +
            'goes ahead, and will contact you shortly. Please do not pay again.'
          : 'A payment for order ' + (r.ref || '') + ' has come in, but it does not ' +
            'match the order. We will contact you about it. Please do not pay again.';
        if (memo && memo.tx === q.tx_ref) {
          if (memo.cart) { cart = []; saveCart(); afterCartChange(); }
          payMemo(null);
        }
        acts.innerHTML = '<button class="btn btn-gold" id="prOk">Close</button>';
        $('#prOk').addEventListener('click', closeOrderForm);
      } else if (how === 'left') {
        head.textContent = 'The payment was not completed';
        lead.textContent = 'If you approved it on your phone, it may still arrive, and you will get ' +
          'an email when it does. Please do not pay again before then.';
        acts.innerHTML = '<button class="btn btn-gold" id="prOk">Close</button>';
        $('#prOk').addEventListener('click', function () { over = true; closeOrderForm(); });
      } else if (how === 'failed') {
        head.textContent = 'The payment did not go through';
        lead.textContent = 'Nothing has been taken. You can try again, or order on WhatsApp instead.';
        acts.innerHTML = '<button class="btn btn-gold" id="prAgain">Try again</button>';
        $('#prAgain').addEventListener('click', function () {
          closeOrderForm();
          if (memo && memo.cart) openCart();
        });
      } else {
        head.textContent = 'Waiting for confirmation';
        lead.textContent = 'We have not heard back from your bank or mobile money provider yet. ' +
          'If you approved the payment, you will get an email as soon as it arrives. ' +
          'Please do not pay a second time.';
        acts.innerHTML = '<button class="btn btn-gold" id="prOk">Close</button>';
        $('#prOk').addEventListener('click', closeOrderForm);
      }
    }
    ask();
  }

  /* ---- an order behind its private link -------------------------------
     BUILD 78 · The customer's email about an order on its way carries a
     link to that order alone: vaultiqueboutique.com/order/VB-XXXXX?t=...
     It shows where the order is, with Confirm delivery and Ask for more time,
     for a customer who ordered without an account as much as one with.
     The link's own long random key is the whole permission: the database
     (order_progress_link) answers only for that order, and with nothing a
     stranger could use: the first name, the pieces, the receipt number and
     the progress; never the phone, address or email. */
  function showOrderLink(ref) {
    var q = {};
    try { new URLSearchParams(location.search).forEach(function (v, k) { q[k] = v; }); } catch (e) {}
    var modal = $('#orderModal'), body = $('#orderBody');
    if (!modal || !body) return;
    var PG = window.VBP_PROGRESS;
    body.innerHTML =
      '<button class="qv-close" id="odClose" aria-label="Close">&times;</button>' +
      '<div class="c">Your order</div>' +
      '<h3 class="serif" id="olHead"></h3>' +
      '<p class="od-lead" id="olLead">One moment…</p>' +
      '<div id="olBody"></div>';
    $('#olHead').textContent = ref;
    function shut() {
      closeOrderForm();
      try { history.replaceState({}, '', pathFor('')); } catch (e) {}
    }
    $('#odClose').addEventListener('click', shut);
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';

    function ask(action) {
      if (!WEB || !q.t) return Promise.resolve({ ok: false, why: 'not_found' });
      return fetch(WEB.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/rpc/order_progress_link', {
        method: 'POST',
        headers: { apikey: WEB.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + WEB.SUPABASE_ANON_KEY,
                   'Content-Type': 'application/json' },
        body: JSON.stringify({ p_ref: ref, p_token: q.t, p_action: action || null })
      }).then(function (r) {
        if (r.status === 404) return { ok: false, why: 'not_set_up' };
        return r.json().then(function (j) { return j && typeof j === 'object' ? j : { ok: false, why: 'offline' }; });
      }).catch(function () { return { ok: false, why: 'offline' }; });
    }
    /* BUILD 103 · the order's tracking history (supabase-tracking.sql:
       order_tracking_link, the same number and key), read once as the link
       opens. Before that file, or when it cannot be read, nothing changes:
       the shop's updates show as before. */
    var hist = null;
    function history() {
      if (!WEB || !q.t) return Promise.resolve(null);
      return fetch(WEB.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/rpc/order_tracking_link', {
        method: 'POST',
        headers: { apikey: WEB.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + WEB.SUPABASE_ANON_KEY,
                   'Content-Type': 'application/json' },
        body: JSON.stringify({ p_ref: ref, p_token: q.t })
      }).then(function (r) {
        if (!r.ok) return null;
        return r.json().then(function (j) {
          return j && j.ok && Array.isArray(j.events) && j.events.length ? j.events : null;
        });
      }).catch(function () { return null; });
    }
    function draw(r, said) {
      var lead = $('#olLead'), host = $('#olBody');
      if (!lead || !host) return;
      host.innerHTML = '';
      if (r && r.progress && hist) {
        r.progress.ship = Object.assign({ courier: null, tracking: null, url: null, updates: [] },
                                        r.progress.ship || {}, { history: hist });
      }
      if (!r || !r.order || !r.progress) {
        lead.className = 'od-lead err';
        lead.textContent = r && r.why === 'offline'
          ? 'Your order could not be reached just now. Check the internet and open the link again.'
          : 'This link does not open an order. It may be mistyped, or from an older email. ' +
            'If you have an account, your orders are on your account page.';
        return;
      }
      var o = r.order;
      lead.className = 'od-lead';
      lead.textContent = 'Hello ' + (o.firstName || 'there') + '. Here is where your order is.';
      (o.items || []).forEach(function (it) {
        var line = document.createElement('div');
        line.className = 'ac-item';
        line.textContent = (it.qty > 1 ? it.qty + ' × ' : '') + (it.name || '');
        host.appendChild(line);
      });
      if (o.total != null) {
        var tot = document.createElement('div');
        tot.className = 'ac-total';
        tot.textContent = 'Total ' + formatPrice(o.total) + (o.receiptNo ? ' · Receipt ' + o.receiptNo : '');
        host.appendChild(tot);
      }
      /* BUILD 100 · the same timeline as the order's page in the account
         (assets/progress.js), from what the link's answer carries; the
         buttons below then have no steps of their own. */
      var line = PG && typeof PG.timeline === 'function';
      if (line) PG.timeline(host, PG.fromLink(o, r.progress));
      if (PG) {
        PG.draw(host, r.progress, {
          money: formatPrice,
          steps: !line,
          message: said || '',
          onConfirm: function () { return ask('confirm'); },
          onExtend: function () { return ask('extend'); },
          after: function (answer, words) { draw(answer, words); }
        });
      }
    }
    Promise.all([ask(null), history()]).then(function (got) { hist = got[1]; draw(got[0], ''); });
  }

  /* Every buy button comes through here. With nothing to ask for, it is
     the straight-to-WhatsApp link the shop has always had. */
  function startOrder(e, p) {
    /* A shop that requires an account, or an unconfirmed email address,
       stops here rather than at WhatsApp. Being told why on the page is
       better than a conversation that goes nowhere. */
    if (!mayCheckout()) {
      e.preventDefault();
      openCheckoutBlock();
      return;
    }
    /* Counted here and not a line earlier: above this point the shop has
       refused checkout and nobody has started one. */
    if (window.VBP_TRACK) window.VBP_TRACK.event('checkout_start', { sku: p && p.sku, label: p && p.name });
    e.preventDefault();
    openOrderForm(orderOf(p));
  }

  /* The cart's way to the same place. There is no anchor behind this one
     to fall through to, so where a piece with nothing to ask would follow
     its href, a cart composes its message and opens WhatsApp itself. */
  function startCartCheckout() {
    var order = orderOfCart();
    /* An empty cart cannot be sent, and neither can one holding only
       pieces the shop can no longer sell. The button is not drawn in
       either case; this is the second lock, for a click that reached
       here another way. */
    if (!order.lines.length) return;
    if (!mayCheckout()) { closeCart(); openCheckoutBlock(); return; }
    if (window.VBP_TRACK) window.VBP_TRACK.event('checkout_start', null);
    closeCart();
    if (needsDetails()) { openOrderForm(order); return; }
    /* Nothing to ask for: straight out, the way a buy button with no
       questions behind it goes straight to WhatsApp. */
    var url = waUrl(orderNumber(), composeOrder(order, null));
    if (url) window.open(url, '_blank', 'noopener');
  }

  /* Not a form: a sentence and a way forward. */
  function openCheckoutBlock() {
    var modal = $('#orderModal'), body = $('#orderBody');
    var why = ACCT ? ACCT.whyNotCheckout() : '';
    if (!modal || !body) { go('account'); return; }
    body.innerHTML =
      '<button class="qv-close" id="odClose" aria-label="Close">&times;</button>' +
      '<h3 class="serif">One moment</h3>' +
      '<p class="od-lead"></p>' +
      '<div class="rv-actions"><button class="btn btn-gold" id="odAcct">Go to your account</button></div>';
    body.querySelector('.od-lead').textContent = why;
    $('#odClose').addEventListener('click', closeOrderForm);
    $('#odAcct').addEventListener('click', function () {
      closeOrderForm();
      go('account');
    });
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
  }

  // ------------------------------------------------------------------ share
  function shareIcon() {
    return "<svg viewBox='0 0 24 24' aria-hidden='true'>" +
      "<circle cx='18' cy='5' r='3'/><circle cx='6' cy='12' r='3'/><circle cx='18' cy='19' r='3'/>" +
      "<line x1='8.6' y1='10.6' x2='15.4' y2='6.4'/><line x1='8.6' y1='13.4' x2='15.4' y2='17.6'/></svg>";
  }

  /* Hand a piece to whatever the phone uses for sharing. On a computer, or
     anywhere the share sheet is unavailable, the address is copied instead
     and the button says so. */
  function shareProduct(p, btn) {
    var url = location.origin + location.pathname + '#/product/' + encodeURIComponent(p.sku);
    var data = {
      title: p.name,
      /* priceLine, not the till's number: a shared piece must carry the
         price the page was showing. Sharing the raw figure would put the
         old price on a reduced piece, and the hidden one on a piece whose
         price is meant to be asked for. */
      text: p.name + ' · ' + priceLine(p) + ' · ' + shopName(),
      url: url
    };
    function said(msg) {
      if (!btn) return;
      var had = btn.getAttribute('data-label') || btn.textContent;
      btn.setAttribute('data-label', had);
      btn.textContent = msg;
      setTimeout(function () { btn.innerHTML = shareIcon() + had.replace(/^\s+/, ''); }, 1800);
    }
    if (navigator.share) {
      navigator.share(data).catch(function () { /* dismissed, which is not a failure */ });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { said('Link copied'); },
                                              function () { said('Could not copy'); });
      return;
    }
    var t = document.createElement('textarea');
    t.value = url;
    document.body.appendChild(t);
    t.select();
    try { document.execCommand('copy'); said('Link copied'); }
    catch (e) { said('Could not copy'); }
    document.body.removeChild(t);
  }

  // ------------------------------------------------------------------ gate
  // Maintenance mode, and any website status other than Live, replace the
  // shop with a notice. Maintenance wins, which is what the admin promises.
  //
  // The check needs the settings row, so it cannot happen before the page
  // has painted. To keep an ordinary visit fast we do not hide the shop
  // while we wait; instead we remember the last known state and hide up
  // front only for a browser that was gated last time. A normal customer
  // therefore pays nothing, and during a real closure only the very first
  // view of that browser can flash the shop.
  var GATE_MEMO = 'vbp_gate';

  /* Testing a shop that is shut.

     The owner has to open the site to see their changes, and the moment
     they do a customer can be on it as well. A preview key settles that:
     the shop stays shut to everybody, and one address lets the owner in.

         https://yourshop.com/?preview=YOURKEY

     Held for the tab rather than carried in every link, so moving around
     the site does not need it repeated and closing the tab forgets it.

     Since build 76 it is kept in the private settings, where no visitor
     can read it, and only the database says whether a key is right
     (checkPreview below). What it stops is a customer wandering in during
     an hour's work, which is the thing that actually happens. Left empty,
     nobody walks past the notice at all. */
  var PREVIEW_MEMO = 'vbp_preview';
  function previewKey() {
    var given = '';
    try {
      var m = (location.search || '').match(/[?&]preview=([^&#]*)/);
      if (m) given = decodeURIComponent(m[1]);
    } catch (e) {}
    try {
      if (given) { sessionStorage.setItem(PREVIEW_MEMO, given); return given; }
      return sessionStorage.getItem(PREVIEW_MEMO) || '';
    } catch (e) { return given; }
  }
  /* Whether this browser may see the shop while it is shut.

     Asked of the database (build 76), once, while the settings load: the
     key is no longer in the settings this page downloads, so there is
     nothing here to compare it with, which is the point. On a database
     from before supabase-hardening.sql, preview_ok still reads the public
     settings, so the answer is the same either side of the upgrade. The
     database asks the question again of anything that writes. */
  var PREVIEW_OK = false;
  function checkPreview() {
    var k = previewKey().trim();
    if (!k || !WEB) { PREVIEW_OK = false; return Promise.resolve(); }
    return webRpc('preview_ok', { p_key: k })
      .then(function (yes) { PREVIEW_OK = yes === true; }, function () { PREVIEW_OK = false; });
  }
  function previewing() { return PREVIEW_OK; }
  window.VBP_PREVIEW = previewKey;      // the chat widget sends it too

  function gateReason() {
    if (previewing()) return '';        // the owner, testing
    if (SETTINGS.maintenanceMode) return 'maintenance';
    if (SETTINGS.websiteStatus === 'coming-soon') return 'coming-soon';
    if (SETTINGS.websiteStatus === 'closed') return 'closed';
    return '';
  }

  function preHideIfLastGated() {
    if (!WEB) return;                      // no settings to read; never hide
    if (store.get(GATE_MEMO) !== '1') return;
    document.documentElement.classList.add('vbp-gated');
    // A request that fails rejects and we carry on, but one that simply
    // hangs never would, and this visitor would be left looking at an
    // empty screen. Give up waiting and show the shop; if the settings do
    // arrive and say we are closed, applyGate puts the notice back.
    setTimeout(function () {
      if (!$('.gate')) document.documentElement.classList.remove('vbp-gated');
    }, 6000);
  }

  function gateCopy(reason) {
    var name = SETTINGS.businessName || 'Vaultique Boutique Point';
    if (reason === 'maintenance') {
      return {
        eyebrow: 'Back shortly',
        title: 'We are just making a few improvements',
        body: SETTINGS.maintenanceMessage ||
              'We are making a few improvements and will be back shortly.',
        showHours: false
      };
    }
    if (reason === 'coming-soon') {
      return {
        eyebrow: 'Opening soon',
        title: name + ' is on its way',
        body: SETTINGS.description ||
              'Our online boutique is being prepared. Message us any time and we will let you know the moment we open.',
        showHours: true
      };
    }
    return {
      eyebrow: 'Temporarily closed',
      title: 'We are not trading at the moment',
      body: SETTINGS.description ||
            'We are closed for now. Message us and we will come back to you as soon as we reopen.',
      showHours: true
    };
  }

  function renderGate(reason) {
    var c = gateCopy(reason);
    var wrap = el('div', 'gate');

    var inner = el('div', 'gate-inner');
    var brand = el('div', 'gate-brand serif');
    brand.textContent = SETTINGS.businessName || 'Vaultique Boutique Point';
    var eyebrow = el('div', 'gate-eyebrow');
    eyebrow.textContent = c.eyebrow;
    var h = el('h1', 'gate-title serif');
    h.textContent = c.title;
    var p = el('p', 'gate-body');
    p.textContent = c.body;

    inner.appendChild(brand);
    inner.appendChild(eyebrow);
    inner.appendChild(h);
    inner.appendChild(p);

    if (c.showHours && SETTINGS.businessHours && FMT) {
      var line = FMT.summariseHours(SETTINGS.businessHours);
      if (line) {
        var hrs = el('div', 'gate-hours');
        hrs.textContent = 'Usual trading hours · ' + line;
        inner.appendChild(hrs);
      }
    }

    var acts = el('div', 'gate-actions');
    var wa = el('a', 'gate-btn');
    /* waSay() already opens with "Hello <shop>, " — see greet() in
       contact.js. Writing it here as well is how the notice used to hand
       a customer a message beginning "Hello Shop, Hello Shop, ". */
    wa.href = waGeneral('I have a question.');
    wa.target = '_blank'; wa.rel = 'noopener';
    wa.textContent = 'Message us on WhatsApp';
    acts.appendChild(wa);

    if (EMAIL) {
      var mail = el('a', 'gate-btn gate-btn-quiet');
      mail.href = 'mailto:' + EMAIL;
      mail.textContent = EMAIL;
      acts.appendChild(mail);
    }
    inner.appendChild(acts);

    if (SETTINGS.tagline) {
      var tag = el('div', 'gate-tagline');
      tag.textContent = SETTINGS.tagline;
      inner.appendChild(tag);
    }

    wrap.appendChild(inner);
    document.body.appendChild(wrap);
    document.documentElement.classList.add('vbp-gated');
    document.title = (SETTINGS.businessName || 'Vaultique Boutique Point') + ' · ' + c.eyebrow;

    /* A shop that is closed, coming soon or under maintenance should not
       be gathering search traffic to a notice. The page stays followable
       so a crawler still finds the links, and comes back to a real shop
       once the notice is gone.

       The whole set is applied rather than the one tag, because apply()
       replaces what it owns: handing it robots alone would take the shop
       name and the sharing picture off a page people still share. */
    if (SEO) {
      try {
        /* Its own name: `c` up at the top of this function is the notice
           the shop is showing, and a second `var c` was quietly the same
           variable — harmless only because nothing used the first one
           after this point, which is not a thing to leave standing. */
        var seoCtx = seoContext();
        var view = SEO.forRoute(seoCtx, '');
        view.robots = 'noindex, follow';
        view.title = document.title;      // the notice named itself just above
        SEO.apply(SEO.tagsFor(view, seoCtx));
      } catch (e) {}
    }
  }

  // Returns true when the site is gated and the shop must not be built.
  function applyGate() {
    var reason = gateReason();
    store.set(GATE_MEMO, reason ? '1' : '0');
    if (!reason) {
      document.documentElement.classList.remove('vbp-gated');
      return false;
    }
    renderGate(reason);
    /* Nothing should carry on working behind the notice. The chat panel
       is hidden by the gate's stylesheet, but hidden is not stopped: it
       would go on asking the database for messages nobody can read. */
    try {
      var C = window.VBP_CHAT;
      if (C && typeof C.standDown === 'function') C.standDown();
    } catch (e) {}
    return true;
  }

  // ------------------------------------------------------------------ data load
  function load() {
    websiteData(function () {});          // start now; finishLoad picks it up
    /* BUILD 96 · THE SHOP OPENS ON AN ADDRESS SHARED FOR ONE MINUTE.

       This was asked with cache: 'no-store', so that the browser never
       showed a list it had kept itself. That also sends the request headers
       Cache-Control: no-cache and Pragma: no-cache (seen in
       tests/feed-refresh.browser.cjs), and Netlify does not publish whether
       its cache obeys them. If it does, every visitor's first request went
       past the cache to the function and the platform.

       Now the address changes once a minute (?since=minute<n>), and is
       asked plainly: no browser can be given a copy kept from an earlier
       minute, and Netlify's cache answers everybody else who opens the shop
       in the same minute (products.js finds a copy by preview and since). */
    var opening = '/api/products' + (previewKey() ? '?preview=' + encodeURIComponent(previewKey()) + '&' : '?') +
                  'since=minute' + Math.floor(Date.now() / 60000);
    fetch(opening)
      .then(function (r) { if (!r.ok) throw new Error('bad'); return r.json(); })
      .then(function (d) {
        PRODUCTS = (d && d.products) || [];
        LIVE.version = (d && d.version) || '';
        /* A feed that answers with nothing is not a feed that failed. An
           empty POS is a real answer and the shop should show an empty
           shop, not twelve invented pieces. Only a request that could not
           be made or could not be read falls back to the samples, which
           is what makes opening this file straight off a disk still show
           the design. */
        finishLoad();
      })
      .catch(function () { usePreview(); });
  }
  function usePreview() {
    PREVIEW = true;
    var b = $('#previewBanner'); if (b) b.classList.add('show');
    PRODUCTS = SAMPLE.slice();
    finishLoad();
  }

  /* ==================================================================
     LIVE PRODUCT UPDATES

     The shop's catalogue lives in the business platform. Until now this
     page read it once, at load, and never looked again: a piece added in
     the shop did not appear until somebody refreshed, and one deleted
     stayed on the website until they did.

     HOW IT LEARNS THAT SOMETHING CHANGED. Not by asking. A scheduled
     function reads one timestamp from the platform and, when it moves,
     writes a row into this website's own database. Supabase Realtime
     delivers that row to every browser with the shop open, and only then
     is the catalogue fetched. Nothing here sits on a timer asking for
     products that have not changed.

     THE SIGNAL IS NOT THE DATA. The pulse says only "something changed".
     What actually changed still comes from /api/products, which is the
     one thing allowed to read the platform and the one thing that
     decides which six fields a visitor may see. Moving that decision
     into the browser would mean giving every visitor a key that can read
     the whole business, so it stays exactly where it is.

     AND IT IS NEVER THE ONLY WAY. A socket can fail to open, a library
     can fail to load from its CDN, a laptop can sleep through the
     signal. So a plain refresh runs behind all of it — rarely while the
     socket is up, more often when it is not — and a tab brought back to
     the front checks immediately. The socket makes this prompt. The
     fallback is what makes it certain.
     ================================================================== */
  var LIVE = {
    version: '',      // fingerprint of the catalogue currently on screen
    started: false,
    channel: null,
    timer: null,
    busy: false,
    at: 0             // when the feed was last asked for
  };
  var FALLBACK_FAST = 180000;   // 3 minutes — nothing is listening for us
  var FALLBACK_SLOW = 900000;   // 15 minutes — a safety net behind a live socket

  /* Fetch the feed and redraw ONLY if it is genuinely different. A signal
     that turns out to mean nothing costs one small request and no
     repaint, which is what makes it safe to react to every one. */
  function refreshProducts(stamp) {
    /* Samples are on screen because the feed could not be read at all.
       Redrawing from it would replace a working demonstration with an
       empty shop, so that state is left exactly as it is. */
    if (PREVIEW || LIVE.busy) return;
    LIVE.busy = true;
    LIVE.at = Date.now();

    var u = '/api/products' + (previewKey() ? '?preview=' + encodeURIComponent(previewKey()) : '');
    /* BUILD 96 · ONE ADDRESS FOR EVERY TAB TOLD OF THE SAME CHANGE.

       The feed is cached at the edge for a couple of minutes, and a copy
       stored before a change is exactly what must not come back after one.
       This used to make sure of it by asking for an address nobody else
       would ask for (?at=<the time>), which went past Netlify's cache on
       every refresh of every tab: with a thousand visitors, a thousand
       readings of the platform for one change (WEBSITE-96-SCALE.md).

       A pulse now carries the time of the change it announces, and every
       tab asks for ?since=<that time>. No copy of that address can be older
       than the change (the address did not exist before it), and every tab
       after the first is given the same fresh copy by the cache.

       The timers and a tab brought back to the front ask for the plain
       address, and are given the kept copy, at most two minutes old: they
       are the safety net behind the pulse, not the way a change arrives.

       A pulse with no time in it (an older pulse, or a stand-in), and the
       moment a socket opens (true), are met as before, with an address of
       their own, so a change is never missed: since=now<the time>. Not
       ?at= any more: the cache now ignores every parameter but preview and
       since (products.js, Netlify-Vary), so ?at= would be given the kept
       copy. */
    var fresh = typeof stamp === 'string' && /^[0-9A-Za-z:.+ -]{10,64}$/.test(stamp) ? stamp : '';
    if (fresh) u += (u.indexOf('?') > -1 ? '&' : '?') + 'since=' + encodeURIComponent(fresh);
    else if (stamp === true) u += (u.indexOf('?') > -1 ? '&' : '?') + 'since=now' + Date.now();

    /* Asked plainly, so Netlify's cache may answer: a request marked
       no-store or no-cache also carries a Cache-Control header of its own,
       which a cache may take as "do not answer me from a copy". Only the
       old way, with an address of its own, is still asked as before. */
    fetch(u, stamp === true ? { cache: 'no-store' } : {})
      .then(function (r) { if (!r.ok) throw new Error('bad'); return r.json(); })
      .then(function (d) {
        LIVE.busy = false;
        var list = (d && d.products) || [];
        var v = (d && d.version) || '';
        /* No version means the feed could not fingerprint itself, and the
           honest reading of that is "assume it changed". */
        if (v && LIVE.version && v === LIVE.version) { takeCartLimits(list); return; }
        LIVE.version = v;
        PRODUCTS = list;
        redrawProducts();
      })
      .catch(function () {
        /* A failed refresh changes nothing. What is on screen was true
           when it was drawn and stays until something better arrives. */
        LIVE.busy = false;
      });
  }

  /* How many of each piece the cart may hold moves with every sale, and
     is left out of the version so that a sale in the shop does not redraw
     the page under a visitor. It is taken in here instead: the figures
     copied across, the cart brought back within them, and the buttons and
     any open cart told. */
  function takeCartLimits(list) {
    var fresh = {}, moved = false;
    list.forEach(function (p) { if (p && p.sku) fresh[p.sku] = p.maxQty; });
    PRODUCTS.forEach(function (p) {
      if (Object.prototype.hasOwnProperty.call(fresh, p.sku) && p.maxQty !== fresh[p.sku]) {
        p.maxQty = fresh[p.sku];
        moved = true;
      }
    });
    /* Most refreshes find nothing moved, and an open cart is not redrawn
       under somebody's thumb for nothing. */
    if (!moved) return;
    fitCartToStock();
    afterCartChange();
  }

  /* Redraw everything the catalogue feeds, and nothing else.

     This is the same sequence the first load runs once the products
     land — the website's own content, theme, policies and settings are
     NOT re-applied, because none of them came from the platform and none
     of them changed. */
  function redrawProducts() {
    var y = 0;
    try { y = window.scrollY || window.pageYOffset || 0; } catch (e) {}
    mergeMeta();
    boot();

    /* boot() routes, and routing scrolls a fresh page to the top. A
       visitor halfway down the shop did not ask to be sent back up.

       ONLY A JUMP TO THE TOP IS UNDONE, and that is deliberate. Pinning
       the exact pixel back would be worse than leaving it alone: when a
       piece is added above where they are reading, the browser shifts
       the view down by the height of the new card so the SAME THING
       stays under their eyes. That adjustment is correct, and forcing
       the old number back would drag them onto different products.

       So the rule is the narrow one — if the redraw sent them to the top
       and they were not at the top, put them back; otherwise let the
       browser's own adjustment stand. */
    if (y > 0) {
      var restore = function () {
        try {
          var at = window.scrollY || window.pageYOffset || 0;
          if (at < 2) window.scrollTo(0, y);
        } catch (e) {}
      };
      /* Checked over a short window rather than once. The jump to the top
         does not happen in the same breath as the redraw — images finish
         arriving and the layout settles first — so a single check runs
         before the thing it is there to undo and sees nothing wrong. A
         few hundred milliseconds covers it and then stops: after that,
         any scrolling is the visitor's own and must be left alone. */
      restore();
      if (window.requestAnimationFrame) window.requestAnimationFrame(restore);
      setTimeout(restore, 60);
      setTimeout(restore, 150);
      setTimeout(restore, 320);
    }
  }

  function setFallback(ms) {
    if (LIVE.timer) clearInterval(LIVE.timer);
    LIVE.timer = setInterval(function () {
      /* A tab nobody is looking at costs the shop nothing. It catches up
         the moment it is brought back to the front. */
      if (document.hidden) return;
      refreshProducts();
    }, ms);
  }

  /* Its own client. The account layer builds one too, but only for a shop
     with accounts switched on, and the catalogue has to stay live either
     way. The library is fetched once and shared. */
  var LIVE_CLIENT = null;
  function liveClient() {
    if (LIVE_CLIENT) return LIVE_CLIENT;
    if (!WEB || !window.supabase || !window.supabase.createClient) return null;
    try {
      LIVE_CLIENT = window.supabase.createClient(WEB.SUPABASE_URL, WEB.SUPABASE_ANON_KEY);
    } catch (e) { LIVE_CLIENT = null; }
    return LIVE_CLIENT;
  }
  function withRealtime(then) {
    if (!WEB) { then(null); return; }
    if (window.supabase && window.supabase.createClient) { then(liveClient()); return; }
    var tag = document.createElement('script');
    tag.src = CLIENT_SRC;
    tag.async = true;
    tag.onload = function () { then(liveClient()); };
    /* A visitor who cannot load the library still sees a shop that
       updates, just on the slower of the two routes. */
    tag.onerror = function () { then(null); };
    document.head.appendChild(tag);
  }

  function startLiveProducts() {
    if (LIVE.started) return;
    LIVE.started = true;

    /* Started BEFORE the socket is attempted, not after it fails. If the
       library never loads or the subscription never settles, the shop is
       already covered rather than waiting to find out. */
    setFallback(FALLBACK_FAST);

    /* Every tab subscribes for itself, so every tab is told. Nothing is
       shared between them and nothing needs to be. */
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      if (Date.now() - LIVE.at < 30000) return;
      refreshProducts();
    });
    window.addEventListener('online', function () { refreshProducts(); });

    if (PREVIEW) return;   // no feed to be live about

    withRealtime(function (c) {
      if (!c || typeof c.channel !== 'function') return;   // fallback has it
      try {
        LIVE.channel = c
          .channel('vbp-product-pulse')
          .on('postgres_changes',
              { event: '*', schema: 'public', table: 'product_pulse' },
              function (payload) {
                /* BUILD 96 · the platform's time of the change, if the pulse
                   carries it (product-pulse.js writes it as pos_updated_at);
                   true means "a change, time unknown". */
                var row = payload && payload['new'];
                refreshProducts((row && row.pos_updated_at) ? String(row.pos_updated_at) : true);
              })
          .subscribe(function (status) {
            if (status === 'SUBSCRIBED') {
              /* The catalogue may have changed while the socket was
                 opening, and nobody would ever be told about that one.
                 BUILD 96 · still asked the old way, past the cache: once
                 per socket opened, and Supabase lets only so many open at
                 once (200 on its Free plan), so this stays small. */
              refreshProducts(true);
              setFallback(FALLBACK_SLOW);
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
              /* Straight back to the plain refresh. Supabase reconnects
                 on its own; if it succeeds this drops back to the slow
                 net above, and if it never does the shop is still live. */
              setFallback(FALLBACK_FAST);
            }
          });
      } catch (e) {
        setFallback(FALLBACK_FAST);
      }
    });
  }
  /* The website's own settings used to be asked for only after the
     catalogue had answered, so a visitor waited for the two one after the
     other. They are now asked for at the same moment (load() starts
     this), and finishLoad waits for whichever is slower. */
  var WEB_DATA = null;
  function websiteData(cb) {
    if (!WEB_DATA) {
      WEB_DATA = Promise.all([
        new Promise(function (resolve) { loadWebsiteData(resolve); }),
        checkPreview()
      ]);
    }
    WEB_DATA.then(function () { cb(); });
  }
  function finishLoad() {
    websiteData(function () {
      applyContent(CONTENT);          // contact details first, the gate uses them
      applyAnnounce();                // build 100: the shop's own words, or no strip
      applyTheme();                   // the notice below is branded too
      if (applyGate()) return;        // closed or under maintenance: build nothing
      askPayReady();                  // build 85: is Flutterwave really there?
      mergeMeta();
      applySettings();
      applyShopSettings();
      /* Before the homepage, and outside it: applyHomepageSettings gives up
         early on a shop that has never saved that section, and the delivery
         band is not the homepage's to withhold. Drawn first so that when
         the homepage does run, applySections can move a band that is
         already dressed. */
      applyDeliveryBand();
      applyNewsletter();
      applyHomepageSettings();
      applyPaymentSettings();
      /* After Payments and Delivery, because a panel can borrow from
         either and both have to have spoken first. */
      applyCare();
      applyContactSettings();
      bindWa();                       // rebuild every link with the real numbers
      bindEmailIg();
      applyLocalBackgrounds();
      startAccounts();
      startWhere();
      boot();
    });
  }
  /* "Where are you browsing from?" (assets/where.js), as Settings >
     Shopping has it. It waits for the visitor to look around first, and
     asks nobody the visit counter is not counting. */
  function startWhere() {
    var W = window.VBP_WHERE;
    if (!W || typeof W.start !== 'function') return;
    try {
      W.configure({ enabled: SHOP.askWhere !== false, title: SHOP.askWhereTitle || '', note: SHOP.askWhereNote || '' });
      W.start();
    } catch (e) {}
  }
  // Hero and lookbook photos normally come from the admin. If the admin is not
  // connected, fall back to optional local files, but only then (no 404 probing
  // once the admin is in use).
  function applyLocalBackgrounds() {
    if (!USE_LOCAL) return;
    ['#heroPhoto1', '#heroPhoto2', '#heroPhoto3'].forEach(function (id, i) {
      var e = $(id); if (!e || e.style.backgroundImage) return;
      var u = '/images/hero-' + (i + 1) + '.jpg';
      preload(u, function (ok) { if (ok) e.style.backgroundImage = "url('" + u + "')"; });
    });
    for (var k = 1; k <= 6; k++) (function (k) {
      var e = $('#look' + k); if (!e || e.style.backgroundImage) return;
      var u = '/images/look-' + k + '.jpg';
      preload(u, function (ok) { if (ok) dressTile(e, u); });
    })(k);
  }
  // pull the website's own photos + content (separate Supabase, read-only here)
  function loadWebsiteData(cb) {
    if (!WEB) { cb(); return; }
    var base = WEB.SUPABASE_URL.replace(/\/+$/, '');
    var h = { apikey: WEB.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + WEB.SUPABASE_ANON_KEY };
    var pending = 17;
    function done() { if (--pending === 0) cb(); }
    fetch(base + '/rest/v1/product_meta?select=*', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) { (rows || []).forEach(function (m) { if (m && m.sku) META[m.sku] = m; }); })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_content?id=eq.1&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) { if (rows && rows[0] && rows[0].data) CONTENT = rows[0].data || {}; })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/reviews?approved=eq.true&select=*&order=created_at.desc', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) { REVIEWS = rows || []; })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/policies?select=*&order=sort.asc', { headers: h })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rows) { if (rows && rows.length) POLICIES = rows; })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.homepage&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        HOME = (rows && rows[0] && rows[0].data) || null;
        if (HOME && HOME.heroEnabled !== false) paintHeroPhotos(HOME);
      })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.payments&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) { PAY = (rows && rows[0] && rows[0].data) || null; })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.shopping&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) SHOP[k] = d[k];
        }
        paintRewards();
      })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.reviews&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        REVIEW_ROW = true;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) {
            REVIEWSET[k] = d[k];
          }
        }
      })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.newsletter&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) {
            NEWSLETTER[k] = d[k];
          }
        }
      })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.customer-care&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) {
            CARESET[k] = d[k];
          }
        }
      })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.seo&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) {
            SEOSET[k] = d[k];
          }
        }
      })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.customer-accounts&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) {
            ACCOUNTS[k] = d[k];
          }
        }
      })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.delivery&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) {
            DELIVERY[k] = d[k];
          }
        }
      })
      .catch(function () {}).then(done);
    fetch(base + '/rest/v1/site_settings?key=eq.pricing&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) {
            PRICING[k] = d[k];
          }
        }
      })
      .catch(function () {}).then(done);
    /* Settings > Live Chat, for the Enquire buttons' words. Not counted
       among the seventeen: the buttons work with the built-in words, and
       take the shop's own the moment they land. */
    fetch(base + '/rest/v1/site_settings?key=eq.chat&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = (rows && rows[0] && rows[0].data) || {};
        Object.keys(ENQ_DEFAULTS).forEach(function (k) { ENQ[k] = typeof d[k] === 'string' ? d[k] : ''; });
        refreshEnquiries();
      })
      .catch(function () {});
    fetch(base + '/rest/v1/site_settings?key=eq.contact&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) { CONTACT = (rows && rows[0] && rows[0].data) || null; })
      .catch(function () {}).then(done);
    /* BUILD 104 · the shop's own names for the steps of a delivery
       (Settings › Emails, "The steps' names"), the words an order's page
       shows them by (assets/progress.js). Only those six are asked for,
       not the emails' words. Not counted among the seventeen either: an
       order's page shows the original names until these land. */
    var stepNames = [['dispatched', 'Dispatched'], ['at_hub', 'AtHub'], ['out_for_delivery', 'OutForDelivery'],
      ['attempt_failed', 'AttemptFailed'], ['problem', 'Problem'], ['delivered', 'Delivered']]
      .map(function (p) { return p[0] + ':data->>stepName' + p[1]; }).join(',');
    fetch(base + '/rest/v1/site_settings?key=eq.emails&select=' + stepNames, { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0];
        if (d && typeof d === 'object') window.VBP_STEP_NAMES = d;
      })
      .catch(function () {});
    /* Branding is not asked for here. It has been in flight since init
       and was applied the moment it landed — see startBranding. It is
       waited on so the count still comes to seventeen and the rest of
       the load is exactly as it was. */
    startBranding().then(done, done);
    fetch(base + '/rest/v1/site_settings?key=eq.general&select=data', { headers: h })
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (rows) {
        var d = rows && rows[0] && rows[0].data;
        if (!d) return;
        for (var k in d) {
          if (Object.prototype.hasOwnProperty.call(d, k) && d[k] !== null && d[k] !== undefined) {
            SETTINGS[k] = d[k];
          }
        }
      })
      .catch(function () {}).then(done);
  }
  function asArray(v) { if (Array.isArray(v)) return v; try { var a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  // attach per-product photos/flags from the website DB, and drop hidden items
  /* A sale that has been running for months is not news. After the shop's
     chosen number of days the piece keeps its lower price and simply stops
     being advertised as reduced. A missing date is treated as recent,
     because a reduction we cannot date is better shown than hidden. */
  function freshReduction(recordedAt) {
    if (PRICING.trackReductions === false) return false;
    var days = Number(PRICING.reductionDays);
    if (!isFinite(days) || days <= 0) return true;
    if (!recordedAt) return true;
    var t = new Date(recordedAt).getTime();
    if (isNaN(t)) return true;
    return (Date.now() - t) <= days * 86400000;
  }
  /* How many days a piece stays a New Arrival (Settings > Homepage).
     Not set: 30. 0: until it is unticked. A piece ticked before the
     date was recorded (the SQL not run yet) stays new, as it always did. */
  function newDays() {
    var v = HOME && HOME.newArrivalDays;
    if (v === undefined || v === null || v === '') return 30;
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : 0;
  }
  function stillNew(since) {
    var days = newDays();
    if (!days || !since) return true;
    var t = new Date(since).getTime();
    if (isNaN(t)) return true;
    return (Date.now() - t) <= days * 86400000;
  }
  function mergeMeta() {
    PRODUCTS = PRODUCTS.map(function (p) {
      var m = META[p.sku];
      if (m) {
        p.image_url = m.image_url || '';
        p.gallery = asArray(m.gallery);
        p.videos = asArray(m.videos);
        p.featured = !!m.featured;
        /* New for as long as Settings > Homepage says, counted from the
           day it was ticked New in Products & Photos. */
        p.new_since = m.new_since || '';
        p.is_new = !!m.is_new && stillNew(m.new_since);
        p.best_seller = !!m.best_seller;
        p.hidden = !!m.hidden;
        if (m.description) p.customDesc = m.description;

        /* Pricing. The price itself is the POS's and is left alone. What
           the meta adds is only what the POS cannot say: the higher price
           this piece was last seen at, a website price that replaces the
           till's, and whether the figure is shown at all. */
        p.priceOnRequest = !!m.on_request;
        if (m.price_override !== null && m.price_override !== undefined && m.price_override !== '') {
          p.priceOverride = Number(m.price_override) || 0;
        }
        /* A former price sent by the till itself outranks the one the
           admin remembered: it is the shop's own record rather than the
           website's observation. The memory is the fallback for tills that
           do not keep one. */
        var ref = Number(m.ref_price);
        if (!(Number(p.wasPrice) > 0) &&
            isFinite(ref) && ref > 0 && freshReduction(m.ref_price_at)) {
          p.wasPrice = ref;
        }
      }
      return p;
    }).filter(function (p) { return !p.hidden; });
  }
  function boot() {
    FEED_LOADED = true;
    computeCats();
    buildCategoryMenus();
    buildCollections();
    buildHomeRows();
    buildFilters();
    if (reviewsShown()) renderSiteReviews();
    updateWishCount();
    fitCartToStock();
    updateCartCount();
    /* Opened before the products landed, the cart said "one moment". They
       have landed, so it can now say what it holds. */
    if (cartOpen()) renderCart();
    bindAccountButton();
    route();
    backTo(true);           // build 100: a page loaded again returns to its place
    /* Started here because this is the first moment the catalogue is on
       screen, and guarded inside so that the redraws it later causes do
       not start it again. */
    startLiveProducts();
  }
  function catHasProducts(c) {
    var n = String(c || '').trim().toLowerCase();
    return PRODUCTS.some(function (p) { return String(p.category || '').trim().toLowerCase() === n; });
  }
  function computeCats() {
    var fromProducts = [];
    PRODUCTS.forEach(function (p) { if (p.category && fromProducts.indexOf(p.category) === -1) fromProducts.push(p.category); });
    CATEGORIES = fromProducts;
    /* THE CATEGORIES ARE THE PLATFORM'S, exactly as the pieces are.
       ------------------------------------------------------------------
       This used to join two lists: the categories that really have pieces,
       and eleven more written into this file -- WOMEN'S APPAREL, JEWELLERY,
       BRIDAL & WEDDING COLLECTION and the rest -- which appeared on the
       homepage, in both category menus and in the shop's filter chips,
       marked "Coming soon".

       Nobody had chosen them. They were a guess at what a boutique might
       one day stock, made when this file was written, and they advertised
       departments the shop did not have. A customer tapping one found an
       empty shelf.

       So the list is what the platform says it is. Add a category there
       and it appears here; stop stocking it and it goes. The same rule
       the pieces themselves follow, and for the same reason: this website
       does not get to invent stock.

       "Soon" HAS NOT GONE, and means something narrower now. A category
       whose pieces are all sold out is still marked -- that is a real
       category with nothing on the shelf today, which is worth saying. */
    ALLCATS = fromProducts;
  }

  // ------------------------------------------------------------------ category menus
  function buildCategoryMenus() {
    var dd = $('#navCats'), mm = $('#mmCats');
    if (dd) {
      dd.innerHTML = '';
      var all = el('a'); all.textContent = 'All Products'; all.addEventListener('click', function () { goShop('All'); });
      dd.appendChild(all);
      ALLCATS.forEach(function (c) {
        var a = el('a'); a.textContent = c;
        if (!catHasProducts(c)) { a.classList.add('cat-soon'); a.innerHTML = esc(c) + ' <span class="soon">Soon</span>'; }
        a.addEventListener('click', function () { goShop(c); });
        dd.appendChild(a);
      });
    }
    if (mm) {
      ALLCATS.forEach(function (c) {
        var a = el('a'); a.style.fontSize = '20px';
        a.textContent = c;
        if (!catHasProducts(c)) { a.classList.add('cat-soon'); a.innerHTML = esc(c) + ' <span class="soon">Soon</span>'; }
        a.addEventListener('click', function () { closeMobile(); goShop(c); });
        mm.appendChild(a);
      });
    }
  }

  // ------------------------------------------------------------------ collections
  function buildCollections() {
    var host = $('#collections'); if (!host) return;
    host.innerHTML = '';
    ALLCATS.slice(0, 12).forEach(function (c) {
      var has = catHasProducts(c);
      var card = el('a', 'col-card reveal' + (has ? '' : ' col-soon'));
      card.setAttribute('role', 'button');
      card.setAttribute('aria-label', c + ' collection');
      var ph = el('div', 'ph fallback');
      /* THE SHOP'S OWN PICTURE FIRST, if it has uploaded one in
         Settings > Homepage > Collection pictures. Until that section
         existed the only way to put a picture on one of these cards was
         to commit a file called collection-<category>.jpg and redeploy
         the whole site.

         THE FILE STILL WORKS, and is tried when nothing has been
         uploaded, so a shop that has been dropping files in the images
         folder for months loses nothing by taking this build. */
      var pic = (HOME && HOME['col_' + slug(c)]) || '';
      /* AN UPLOADED PICTURE IS LOADED DIRECTLY, not through preload().
         preload() answers "no" whenever the admin is connected, because
         it exists to stop the site probing the images folder for files
         that are not there -- and routing the uploaded picture through
         it meant every picture uploaded in the admin was thrown away and
         the card stayed navy and gold. */
      if (pic) {
        var probe = new Image();
        probe.onload = function () { ph.classList.remove('fallback'); ph.style.cssText = bgStyle(pic); };
        probe.src = pic;
      } else {
        pic = '/images/collection-' + slug(c) + '.jpg';
        preload(pic, function (ok) {
          if (ok) { ph.classList.remove('fallback'); ph.style.cssText = bgStyle(pic); }
        });
      }
      var ov = el('div', 'ov');
      ov.innerHTML = '<div class="k">Collection</div><div class="n serif">' + esc(c) + '</div>' +
        (has ? '<div class="go">Explore →</div>' : '<div class="go soon-go">Coming soon</div>');
      card.appendChild(ph); card.appendChild(ov);
      if (!has) { var rib = el('div', 'soon-ribbon'); rib.textContent = 'Coming soon'; card.appendChild(rib); }
      card.addEventListener('click', function () { goShop(c); });
      host.appendChild(card);
    });
    observeReveals();
  }

  // ------------------------------------------------------------------ home rows
  function rowFor(test, limit) {
    var out = [];
    for (var i = 0; i < PRODUCTS.length && out.length < (limit || 10); i++) {
      if (test(PRODUCTS[i])) out.push(PRODUCTS[i]);
    }
    return out;
  }
  /* Which pieces the Women's and Men's rows show, by category. Kept in one
     place because the rows and their Discover links must agree. */
  var ROW_TEST = {
    women: function (p) { return /women|ladies/i.test(p.category); },
    men: function (p) { return /\bmen\b|gent/i.test(p.category) && !/women/i.test(p.category); }
  };
  /* Where a row's Discover link goes: the shop, opened on the category
     most of that row's pieces are in. It used to scroll to the row it sat
     on, which went nowhere. A shop with no such pieces gets the whole
     shop rather than an empty one. */
  function discoverRow(key) {
    var test = ROW_TEST[key], count = {}, best = 'All', most = 0;
    if (!test) { goShop('All'); return; }
    PRODUCTS.forEach(function (p) {
      if (!test(p)) return;
      count[p.category] = (count[p.category] || 0) + 1;
      if (count[p.category] > most) { most = count[p.category]; best = p.category; }
    });
    goShop(best);
  }
  function buildHomeRows() {
    var featured = PRODUCTS.filter(function (p) { return p.featured; }).slice(0, 12);
    var best = PRODUCTS.filter(function (p) { return p.best_seller; }).slice(0, 12);
    /* Only what is ticked New and still within its days, newest first.
       Nothing new: the row hides, rather than calling old pieces new. */
    var newArrivals = PRODUCTS.filter(function (p) { return p.is_new; })
      .sort(function (a, b) { return String(b.new_since || '').localeCompare(String(a.new_since || '')); });
    var women = rowFor(ROW_TEST.women, 10);
    var men = rowFor(ROW_TEST.men, 10);
    /* "All products": a look across the whole shop, in-stock pieces first.
       It used to be "Accessories", which caught bags and shoes by their
       category name and called them accessories. */
    var all = collapseVariants(PRODUCTS.slice(), true)
      .sort(function (a, b) { return (b.available ? 1 : 0) - (a.available ? 1 : 0); })
      .slice(0, 12);

    fillRow('row-featured', 'sec-featured', featured, false);
    fillRow('row-new', 'sec-new', collapseVariants(newArrivals, true).slice(0, 12), true);
    fillRow('row-best', 'sec-best', best, false);
    fillRow('row-women', 'sec-women', women, false);
    fillRow('row-men', 'sec-men', men, false);
    fillRow('row-acc', 'sec-acc', all, false);
  }
  function fillRow(trackId, secId, list, markNew) {
    /* BUILD 409. The rows on the home page group the same way the shop does.
       Collapsed here rather than at each caller, because a row that was missed
       would be the one place a jacket still appeared three times. */
    /* The homepage follows the same rules as the shop: a piece sold out in
       every colour and size is left off when Settings > Shopping says so. */
    list = collapseVariants((list || []).filter(onShelf), true).filter(function (p) {
      return p.available || SHOP.showOutOfStock;
    });
    var track = document.getElementById(trackId);
    var sec = document.getElementById(secId);
    if (!track || !sec) return;
    if (!list.length) { sec.style.display = 'none'; return; }
    sec.style.display = '';
    track.innerHTML = '';
    list.forEach(function (p, i) { track.appendChild(productCard(p, i, markNew)); });
  }

  /* PIECES IN THE SHOP AND ON THE HOMEPAGE SWIPE TOO, under the same
     switch as a piece's own page (Settings > Shopping). Each card with
     more than one photo moves through them at the shop's pace, only
     while it is on screen and not being pointed at, and the cards start
     a moment apart so a whole row never changes at once. One clock for
     every card on the page, not one each. */
  /* A TRUE CROSS-FADE. The next photo is laid over the one showing and
     brought up slowly once it has fully arrived; only then is the one
     beneath taken away. Nothing ever blinks or switches. Back to the first
     photo, the top layer simply fades away to reveal it. */
  var FADE_MS = 1200;
  function crossFade(thumb, src) {
    var layers = $all('img.auto-layer', thumb);
    var top = layers[layers.length - 1];
    thumb.classList.toggle('auto-alt', !!src);
    if (!src) {
      layers.forEach(function (l) { l.classList.remove('is-on'); });
      setTimeout(function () { layers.forEach(function (l) { if (l.parentNode) l.parentNode.removeChild(l); }); }, FADE_MS + 100);
      return;
    }
    if (top && (top.getAttribute('data-photo') || top.getAttribute('src')) === src) return;
    var img = document.createElement('img');
    img.className = 'auto-layer';
    img.setAttribute('data-photo', src);      // build 96: src may be the sized copy
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    img.onload = function () {
      img.onload = null;
      void img.offsetWidth;
      img.classList.add('is-on');
      setTimeout(function () {
        layers.forEach(function (l) { if (l.parentNode) l.parentNode.removeChild(l); });
      }, FADE_MS + 100);
    };
    thumb.appendChild(img);
    photoInto(img, src, CARD_PHOTO_W, function () { if (img.parentNode) img.parentNode.removeChild(img); });
  }

  var cardSwipes = [];
  var cardClock = null;
  var cardSeen = null;
  /* The shop's settings can arrive after the first cards are drawn, so
     the switch and the pace are read on every beat, not once. */
  function swipeMs() { return Math.min(15, Math.max(2, Number(SHOP.photoSwipeSeconds) || 4)) * 1000; }
  function calmMotion() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }
  function cardAutoSwipe(thumb, photos, idx) {
    if (!photos.length || calmMotion()) return;
    var entry = { thumb: thumb, photos: photos.slice(0, 5), step: 0, seen: false,
                  next: Date.now() + swipeMs() + ((idx || 0) % 5) * 700 };
    cardSwipes.push(entry);
    if (!cardSeen && 'IntersectionObserver' in window) {
      cardSeen = new IntersectionObserver(function (list) {
        list.forEach(function (x) {
          cardSwipes.forEach(function (c) { if (c.thumb === x.target) c.seen = x.isIntersecting; });
        });
      }, { threshold: 0.5 });
    }
    if (cardSeen) cardSeen.observe(thumb); else entry.seen = true;
    if (cardClock) return;
    cardClock = setInterval(function () {
      var now = Date.now();
      cardSwipes = cardSwipes.filter(function (c) {
        if (!document.body.contains(c.thumb)) { if (cardSeen) cardSeen.unobserve(c.thumb); return false; }
        return true;
      });
      if (!cardSwipes.length) { clearInterval(cardClock); cardClock = null; return; }
      if (document.hidden || !SHOP.photoAutoSwipe) return;
      cardSwipes.forEach(function (c) {
        if (now < c.next || !c.seen || c.thumb.matches(':hover')) return;
        c.next = now + swipeMs();
        c.step = (c.step + 1) % (c.photos.length + 1);
        crossFade(c.thumb, c.step === 0 ? null : c.photos[c.step - 1]);
      });
    }, 500);
  }

  // ------------------------------------------------------------------ product card
  function productCard(p, idx, markNew) {
    var card = el('div', 'card');
    var attrs = [p.size, p.color, p.material].filter(Boolean).join(' · ');

    var thumb = el('div', 'thumb');
    thumb.addEventListener('click', function () { openProduct(p.sku); });

    var img = el('img', 'primary');
    img.alt = p.name; img.loading = 'lazy';
    fadeWhenLoaded(img);
    attachImgChain(img, p);
    thumb.appendChild(img);
    // secondary image on hover: admin gallery photo, else images/<SKU>-2.jpg
    /* Build 96: it is shown only while a pointer is over the card, yet it
       was fetched for every card in reach as the page opened: on a phone,
       which has no pointer, half of the photos it downloaded were never
       seen (WEBSITE-96-SCALE.md). With Settings > Shopping > "Second photo
       only when pointed at" on, it is fetched the first time a pointer
       comes over the card. Off, exactly as before. The photos that swipe
       by themselves are fetched when their turn comes, either way; an
       images/<SKU>-2.jpg is looked for at once while they swipe, since
       finding it is what puts it among them. */
    var whenPointed = function (fn, findsSwipePhoto) {
      if (!SHOP.secondPhotoOnPoint || (findsSwipePhoto && SHOP.photoAutoSwipe)) return fn();
      var once = function () { thumb.removeEventListener('pointerenter', once); fn(); };
      thumb.addEventListener('pointerenter', once);
    };
    var sec2 = (p.gallery && p.gallery[0]) ? p.gallery[0] : null;
    if (sec2) {
      var s2 = el('img', 'secondary'); s2.alt = p.name + ' alternate view';
      s2.loading = 'lazy'; thumb.appendChild(s2);
      whenPointed(function () { photoInto(s2, sec2, CARD_PHOTO_W); });
      cardAutoSwipe(thumb, (p.gallery || []).filter(Boolean), idx);
    } else {
      whenPointed(function () {
        preload('/images/' + p.sku + '-2.jpg', function (ok) {
          if (!ok) return;
          var s = el('img', 'secondary'); s.alt = p.name + ' alternate view';
          s.loading = 'lazy'; s.src = '/images/' + p.sku + '-2.jpg';
          thumb.appendChild(s);
          cardAutoSwipe(thumb, ['/images/' + p.sku + '-2.jpg'], idx);
        });
      }, true);
    }

    if (SHOP.showBadges) {
      var badges = el('div', 'badges');
      if (markNew || p.is_new) { var nb = el('span', 'tag new'); nb.textContent = 'New In'; badges.appendChild(nb); }
      /* Reduced pieces say so here rather than under their own switch:
         Settings > Products & Shopping already governs badges. */
      var pv = priceOf(p);
      if (pv.offText && PRICING.percentWhere !== 'inline') {
        var db = el('span', 'tag sale'); db.textContent = pv.offText; badges.appendChild(db);
      } else if (pv.isSale && !pv.offText) {
        var sb0 = el('span', 'tag sale'); sb0.textContent = 'Sale'; badges.appendChild(sb0);
      }
      var sb = el('span', 'tag ' + (p.available ? 'stock' : 'out'));
      /* The feed says whether only a few are left without saying how many. */
      sb.textContent = !p.available ? cardOutText(p)
        : (SHOP.showLowStock && p.lowStock) ? 'Only a few left' : 'In Stock';
      if (p.available && SHOP.showLowStock && p.lowStock) sb.className = 'tag low';
      badges.appendChild(sb);
      thumb.appendChild(badges);
    }

    if (SHOP.wishlist) {
      var wish = el('button', 'wish' + (isWished(p.sku) ? ' active' : ''));
      wish.setAttribute('aria-label', 'Add to wishlist');
      wish.innerHTML = heartIcon();
      wish.addEventListener('click', function (e) { e.stopPropagation(); toggleWish(p.sku, wish); });
      thumb.appendChild(wish);
    }

    var quick = el('button', 'quick'); quick.textContent = 'Quick View';
    quick.addEventListener('click', function (e) { e.stopPropagation(); openQuickView(p.sku); });
    thumb.appendChild(quick);

    var info = el('div', 'card-info');
    info.innerHTML =
      (SHOP.showCategory ? '<div class="c">' + esc(p.category) + '</div>' : '') +
      '<div class="n serif"></div>' +
      '<div class="a">' + esc(attrs) + '</div>' +
      priceHtml(p);
    var nm = info.querySelector('.n'); nm.textContent = p.name;
    nm.addEventListener('click', function () { openProduct(p.sku); });

    /* A piece carries a button when it can be bought, or when it is sold
       out and enquiries are on. With neither there is nothing useful for
       one to do. */
    if (canBuy(p) || canAsk(p)) {
      var waLine = el('div', 'wa-line');
      var wa = el('a', 'btn btn-wa');
      if (canBuy(p)) {
        wa.href = buyHref(p);
        wa.classList.add('btn-buy');            // build 85: gold, and no WhatsApp mark
        wa.textContent = checkoutLabel();
        wa.addEventListener('click', function (e) { startOrder(e, p); });
      } else {
        enquireLink(wa, pieceEnquiry(p), askLabel(p, false));
      }
      waLine.appendChild(wa);
      /* Beneath the buy button, not instead of it. A piece that can be
         bought can also be gathered for later; one that can only be asked
         about has nothing to gather. */
      if (canBuy(p)) waLine.appendChild(cartButton(p));
      info.appendChild(waLine);
    }

    card.appendChild(thumb); card.appendChild(info);
    return card;
  }

  // ------------------------------------------------------------------ wishlist
  function bindAccountButton() {
    var b = $('#acctBtn');
    if (b) b.addEventListener('click', function () { go('account'); });
  }
  function isWished(sku) { return wishlist.indexOf(sku) > -1; }
  function toggleWish(sku, btn) {
    var i = wishlist.indexOf(sku);
    if (i > -1) wishlist.splice(i, 1); else wishlist.push(sku);
    saveWishlist(); updateWishCount();
    if (btn) btn.classList.toggle('active', isWished(sku));
    if (mode === 'wishlist') renderGrid();
  }
  function updateWishCount() {
    var c = $('#wishCount'); if (!c) return;
    c.textContent = wishlist.length;
    c.style.display = wishlist.length ? 'flex' : 'none';
  }


  // ---------------------------------------------------------------------- cart
  /* Pieces a customer has gathered, before they say a word to the shop.
     It is a list held in this browser: nothing is reserved, no stock is
     deducted and the POS never hears about it, because a cart is not an
     order. Checkout is still WhatsApp, unchanged and still one piece at a
     time; this is the step in front of it.

     Only the SKU and the quantity are kept. Names, prices and photos are
     read from the live feed every time the cart is drawn, so a piece that
     changed price overnight can never be shown at yesterday's figure. The
     name is stored beside them as a label of last resort, and used for
     one thing only: saying which piece has since left the shop. */

  function parseCart(s) {
    var raw;
    try { raw = s ? JSON.parse(s) : []; } catch (e) { return []; }
    if (!Array.isArray(raw)) return [];
    var seen = {}, out = [];
    raw.forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var sku = String(it.sku == null ? '' : it.sku);
      /* One line per piece. Two lines for the same SKU would be two
         answers to "how many of these do you want". */
      if (!sku || seen[sku]) return;
      seen[sku] = 1;
      out.push({ sku: sku, qty: clampQty(it.qty), name: String(it.name == null ? '' : it.name) });
    });
    return out;
  }
  function clampQty(n) {
    n = Math.floor(Number(n));
    if (!isFinite(n) || n < 1) return 1;
    return n > CART_MAX ? CART_MAX : n;
  }
  /* THE OWNER: "in cart, product quantity shouldn't add more than what is
     in stock."

     How many of one piece the cart will hold: as many as the shop has,
     which the feed sends as maxQty, and never more than CART_MAX. A feed
     from before it carried the figure, and the samples shown when there
     is no feed at all, carry none, and then the cart stops at CART_MAX
     exactly as it always did. */
  function cartLimit(p) {
    var m = p ? Math.floor(Number(p.maxQty)) : NaN;
    if (!isFinite(m) || m < 1) return CART_MAX;
    return m < CART_MAX ? m : CART_MAX;
  }
  /* Whether the stock, rather than the cart's own ceiling, is what stops
     this piece at the quantity already in the cart. */
  function allInCart(p, n) {
    var cap = cartLimit(p);
    return !!p && !!p.available && n > 0 && n >= cap && cap < CART_MAX;
  }
  /* Brings the cart back within what the shop has. Stock moves while a
     cart waits in a browser -- a piece sells in the shop, or to somebody
     else -- so a line holding more than is left is cut back to what is,
     and marked so the panel can say why. A piece sold out altogether is
     left alone: the panel already says so and leaves it out of the order. */
  function fitCartToStock() {
    var changed = false;
    cart.forEach(function (line) {
      var p = bySku(line.sku);
      if (!p || !p.available) return;
      var cap = cartLimit(p);
      if (line.qty > cap) {
        if (!CART_CUT[line.sku]) CART_CUT[line.sku] = line.qty;
        line.qty = cap;
        changed = true;
      }
    });
    if (changed) saveCart();
  }
  function saveCart() { store.set(CART_MEMO, JSON.stringify(cart)); }
  function cartLine(sku) {
    for (var i = 0; i < cart.length; i++) if (cart[i].sku === sku) return cart[i];
    return null;
  }
  function cartQty(sku) { var l = cartLine(sku); return l ? l.qty : 0; }
  function cartCount() {
    var n = 0;
    cart.forEach(function (l) { n += l.qty; });
    return n;
  }

  /* Everything the cart needs to know about one line, worked out against
     the feed as it stands now. A piece that has sold out, or left the shop
     altogether, stays in the cart and says so rather than disappearing:
     silently emptying somebody's cart is worse than telling them. */
  function cartRows() {
    return cart.map(function (line) {
      var p = bySku(line.sku);
      var view = p ? priceOf(p) : null;
      var priced = !!(p && p.available && view && !view.onRequest);
      return {
        line: line,
        product: p,
        name: (p && p.name) || line.name || line.sku,
        /* BUILD 101 · which colour and size, for a piece that comes in
           several: two lines of one dress are otherwise the same name twice,
           and a line that says "Sold out" has to say which one has. */
        variation: p ? variationOf(p).text : '',
        gone: !p,
        soldOut: !!p && !p.available,
        priced: priced,
        unit: priced ? view.now : 0,
        unitText: priced ? view.nowText : '',
        sub: priced ? view.now * line.qty : 0,
        limit: (p && p.available) ? cartLimit(p) : CART_MAX,
        full: allInCart(p, line.qty),
        cutFrom: CART_CUT[line.sku] || 0
      };
    });
  }
  function cartTotal() {
    var t = 0;
    cartRows().forEach(function (r) { if (r.priced) t += r.sub; });
    return t;
  }

  /* BUILD 90 · Order again (assets/account.js): each piece of a past order
     back in the cart, as many as it had, never more than the shop has.
     Says what went in, what is not on sale now, and what went in short. */
  function reorderPieces(items) {
    var added = [], gone = [], fewer = [];
    (items || []).forEach(function (it) {
      var p = it && bySku(it.sku);
      var label = (p && p.name) || (it && (it.name || it.sku)) || 'A piece';
      if (!p || !onShelf(p) || !canBuy(p)) { gone.push(label); return; }
      var want = Math.max(1, Math.floor(Number(it.qty) || 1));
      var line = cartLine(p.sku), have = line ? line.qty : 0;
      var room = Math.max(0, cartLimit(p) - have);
      var n = Math.min(want, room);
      if (n <= 0) { fewer.push(label); return; }
      if (line) { line.qty = clampQty(have + n); line.name = p.name; }
      else cart.push({ sku: p.sku, qty: n, name: p.name });
      added.push(label);
      if (n < want) fewer.push(label);
    });
    if (added.length) { saveCart(); afterCartChange(); bumpCartIcon(); }
    return { added: added, gone: gone, fewer: fewer };
  }
  /* The sizes the shop has on its shelves, in the order sizes are worn. */
  function catalogueSizes() {
    var ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '2XL', '3XL', '4XL'];
    var seen = {}, out = [];
    PRODUCTS.forEach(function (p) {
      var s = String((p && p.size) || '').trim();
      if (s && onShelf(p) && !seen[s]) { seen[s] = 1; out.push(s); }
    });
    return out.sort(function (a, b) {
      var ia = ORDER.indexOf(a.toUpperCase()), ib = ORDER.indexOf(b.toUpperCase());
      if (ia > -1 || ib > -1) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      var na = parseFloat(a), nb = parseFloat(b);
      if (isFinite(na) && isFinite(nb) && na !== nb) return na - nb;
      return a.localeCompare(b);
    });
  }
  function addToCart(p, btn) {
    /* The same rule the buy button follows. A piece that cannot be bought
       cannot be gathered either, so nothing reaches the cart that the shop
       would then have to explain. */
    if (!p || !canBuy(p)) return;
    var line = cartLine(p.sku);
    if (line) {
      if (line.qty >= cartLimit(p)) {
        flashCartBtn(btn, allInCart(p, line.qty) ? 'That is all we have' : 'That is the most we can add');
        return;
      }
      line.qty = clampQty(line.qty + 1);
      line.name = p.name;
    } else {
      cart.push({ sku: p.sku, qty: 1, name: p.name });
    }
    saveCart();
    afterCartChange();
    flashCartBtn(btn, 'Added');
    bumpCartIcon();
    cartToast(p);
    if (window.VBP_TRACK) window.VBP_TRACK.event('add_to_cart', { sku: p.sku, label: p.name });
  }
  function setCartQty(sku, qty) {
    var line = cartLine(sku);
    if (!line) return;
    var p = bySku(sku);
    qty = clampQty(qty);
    if (p && p.available && qty > cartLimit(p)) qty = cartLimit(p);
    line.qty = qty;
    delete CART_CUT[sku];
    saveCart();
    afterCartChange();
  }
  function removeFromCart(sku) {
    cart = cart.filter(function (l) { return l.sku !== sku; });
    delete CART_CUT[sku];
    saveCart();
    afterCartChange();
  }
  /* One place for what has to happen after the cart moves, so a count, a
     button and an open panel can never end up telling three stories. */
  function afterCartChange() {
    updateCartCount();
    syncCartButtons();
    if (!cartOpen()) return;
    /* The panel is redrawn whole, which on its own would drop the keyboard
       back to the top of the page on every tap. Whoever was on the plus
       button is put back on it. */
    var keep = focusedCartControl();
    renderCart();
    restoreCartFocus(keep);
  }
  function focusedCartControl() {
    var node = document.activeElement;
    if (!node || !node.getAttribute) return null;
    var names = ['data-inc', 'data-dec', 'data-rm'];
    for (var i = 0; i < names.length; i++) {
      var v = node.getAttribute(names[i]);
      if (v != null) return { attr: names[i], sku: v };
    }
    return null;
  }
  function restoreCartFocus(keep) {
    if (!keep) return;
    var body = $('#cartBody');
    if (!body) return;
    var line = body.querySelector('.cart-line[data-sku="' + cssEsc(keep.sku) + '"]');
    var b = line && line.querySelector('[' + keep.attr + ']');
    if (b && !b.disabled) { b.focus(); return; }
    /* The button can disable itself under the finger — the minus that
       reached one — and the line can be gone altogether. Fall back to the
       nearest control that still exists, then to the way out. */
    var alt = line && line.querySelector('.qty-btn:not(:disabled), .cart-rm');
    if (alt) { alt.focus(); return; }
    var c = $('#ctClose', body);
    if (c) c.focus();
  }

  function updateCartCount() {
    var n = cartCount();
    var c = $('#cartCount');
    if (c) {
      c.textContent = n;
      c.style.display = n ? 'flex' : 'none';
    }
    /* The badge is a number with no word beside it. Read aloud it would be
       "cart, 3"; this says what the 3 is. */
    var b = $('#cartBtn');
    if (b) b.setAttribute('aria-label', n ? 'Cart, ' + n + (n === 1 ? ' item' : ' items') : 'Cart');
  }
  /* The icon acknowledges the tap, for the customer who added from the
     bottom of a long page and never saw the header. */
  /* "Added to your cart", with the piece's photo, sliding up from the
     bottom for three seconds: seen wherever on the page the button was,
     and one tap from the cart. */
  var toastTimer = null;
  function cartToast(p) {
    var t = $('#cartToast');
    if (!t) {
      t = el('div', 'cart-toast');
      t.id = 'cartToast';
      t.setAttribute('role', 'status');
      t.setAttribute('aria-live', 'polite');
      t.innerHTML = '<span class="ct-img"><img alt=""></span><span class="ct-words">' +
        '<span class="ct-said">Added to your cart</span><span class="ct-name"></span></span>' +
        '<button type="button" class="ct-view">View cart</button>';
      document.body.appendChild(t);
      $('.ct-view', t).addEventListener('click', function () {
        t.classList.remove('show');
        openCart();
      });
    }
    $('.ct-name', t).textContent = p.name || '';
    attachImgChain($('.ct-img img', t), p);
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }
  function bumpCartIcon() {
    var b = $('#cartBtn');
    if (!b) return;
    b.classList.remove('bump');
    void b.offsetWidth;
    b.classList.add('bump');
  }

  // ------------------------------------------------------------- cart buttons
  function bagIcon() {
    return "<svg viewBox='0 0 24 24' aria-hidden='true' fill='none' stroke='currentColor' " +
      "stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'>" +
      "<path d='M6.4 7h13.2l-1.5 10.4a2 2 0 01-2 1.6H9.9a2 2 0 01-2-1.6z'/>" +
      "<path d='M9.2 7V5.6a2.8 2.8 0 015.6 0V7'/></svg>";
  }
  function tickIcon() {
    return "<svg viewBox='0 0 24 24' aria-hidden='true' fill='none' stroke='currentColor' " +
      "stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>" +
      "<polyline points='20 6 9 17 4 12'/></svg>";
  }
  /* What an add-to-cart button says depends on what the cart already
     holds, so it is written here rather than at each of the three places
     one is drawn. */
  function paintCartBtn(btn) {
    var sku = btn.getAttribute('data-cart-sku');
    var n = cartQty(sku);
    /* Everything the shop has of this piece is already in the cart, so
       the button says so and stops, rather than taking a tap it cannot
       honour. */
    var full = allInCart(bySku(sku), n);
    /* The words sit in their own span so that a phone, short of room, can
       show the bag alone beside the buy button; data-n carries the count
       it shows instead. The label is what a screen reader says either way. */
    btn.innerHTML = bagIcon() + '<span class="btn-cart-t">' +
      (!n ? 'Add to cart' : full ? 'In cart · ' + n + ' · all we have' : 'In cart · ' + n) + '</span>';
    btn.setAttribute('aria-label', !n ? 'Add to cart'
      : full ? 'In your cart, ' + n + '. That is all we have in stock'
      : 'In your cart, ' + n + '. Add another');
    btn.setAttribute('data-n', n ? String(n) : '');
    btn.classList.toggle('in-cart', !!n);
    btn.classList.toggle('at-max', full);
    btn.disabled = full;
  }
  function cartButton(p) {
    var b = el('button', 'btn btn-outline btn-cart');
    b.type = 'button';
    b.setAttribute('data-cart-sku', p.sku);
    paintCartBtn(b);
    b.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      addToCart(p, b);
    });
    return b;
  }
  /* A tap has to be seen to have worked, and on a phone the header badge
     is often off screen. The button says so itself for a moment, then goes
     back to saying what the cart now holds. */
  function flashCartBtn(btn, word) {
    if (!btn) return;
    btn.classList.add('is-flash');
    btn.innerHTML = tickIcon() + '<span class="btn-cart-t">' + esc(word) + '</span>';
    clearTimeout(btn._cartFlash);
    btn._cartFlash = setTimeout(function () {
      btn.classList.remove('is-flash');
      paintCartBtn(btn);
    }, 1500);
  }
  /* Every add-to-cart button on the page, brought back into line after the
     cart changes anywhere else — including from inside the cart itself. A
     button mid-flash is left alone and repaints when its moment is up. */
  function syncCartButtons() {
    $all('[data-cart-sku]').forEach(function (b) {
      if (!b.classList.contains('is-flash')) paintCartBtn(b);
    });
  }

  // --------------------------------------------------------------- cart panel
  function cartOpen() {
    var m = $('#cartModal');
    return !!m && m.classList.contains('open');
  }
  function openCart() {
    var m = $('#cartModal');
    if (!m) return;
    renderCart();
    m.classList.add('open');
    document.body.style.overflow = 'hidden';
    var c = $('#ctClose');
    if (c) setTimeout(function () { c.focus(); }, 60);
  }
  function closeCart() {
    var m = $('#cartModal');
    if (m) m.classList.remove('open');
    document.body.style.overflow = '';
  }

  function renderCart() {
    var body = $('#cartBody');
    if (!body) return;

    var head =
      '<button class="qv-close" id="ctClose" aria-label="Close">&times;</button>' +
      '<div class="c">Your selection</div>' +
      '<h3 class="serif">Your cart</h3>';

    if (!cart.length) {
      body.innerHTML = head +
        '<p class="od-lead">Nothing here yet. Add a piece and it will wait for you, ' +
        'on this device, until you are ready.</p>' +
        '<div class="rv-actions"><button class="btn btn-gold" id="ctShop">Browse the collection</button></div>';
      bindCartChrome(body);
      return;
    }

    /* Opened before the feed has answered. The lines are known, their
       prices are not, and inventing either would be worse than a pause. */
    if (!FEED_LOADED) {
      body.innerHTML = head +
        '<p class="od-lead">One moment — fetching today\u2019s prices.</p>';
      bindCartChrome(body);
      return;
    }

    var rows = cartRows();
    var n = cartCount();
    var unbuyable = rows.filter(function (r) { return !r.priced; }).length;
    /* Whether there is an order to send at all: at least one line the shop
       can still sell, and a shop still taking orders. */
    var sendable = rows.length > unbuyable && SHOP.whatsappCheckout !== false;

    body.innerHTML = head +
      '<p class="od-lead">' + n + (n === 1 ? ' item' : ' items') +
        '. Nothing is reserved: your pieces are held here on this device only.</p>' +
      '<div class="cart-lines">' +
        rows.map(cartLineHtml).join('') +
      '</div>' +
      '<div class="cart-foot">' +
        '<div class="cart-total"><span>Total</span><span class="serif" id="ctTotal">' +
          esc(formatPrice(cartTotal())) + '</span></div>' +
        (taxLineText() ? '<div class="cart-tax">' + esc(taxLineText()) + '</div>' : '') +
        (unbuyable
          ? '<div class="cart-warn">' +
              (unbuyable === 1
                ? 'One piece is no longer available and is not counted in the total' +
                  (sendable ? ' or sent.' : '.')
                : unbuyable + ' pieces are no longer available and are not counted in the total' +
                  (sendable ? ' or sent.' : '.')) +
            '</div>'
          : '') +
        /* Nothing to send is not an error to explain after the fact: the
           button is simply not there, and the line says what is missing. */
        (sendable
          ? '<div class="cart-actions">' +
              '<button class="btn btn-wa btn-buy" id="ctGo">Checkout</button>' +
              '<button class="btn btn-outline" id="ctShop">Continue shopping</button>' +
            '</div>' +
            (payReady()
              ? '<p class="cart-note">Your whole cart goes as one order: check it out on the website, or on WhatsApp.</p>'
              : '<p class="cart-note">Your whole cart goes across in one message, ' +
                'and we carry on from there. Nothing is paid on this site.</p>')
          : '<p class="cart-note">Nothing here can be ordered at the moment. ' +
              'Remove what has sold out, or add a piece that is in stock.</p>' +
            '<div class="cart-actions">' +
              '<button class="btn btn-gold" id="ctShop">Continue shopping</button>' +
            '</div>') +
      '</div>';

    bindCartChrome(body);
    bindCartLines(body);

    /* Only the photos this page has not worked out yet. The ones it has
       are already in the markup above; asking for them again is what made
       the thumbnails blink on every tap. A piece with no photo of its own
       gets the same stand-in the cards use. */
    rows.forEach(function (r) {
      if (!r.product || CART_IMG[r.line.sku]) return;
      resolvePrimary(r.product, function (src) {
        CART_IMG[r.line.sku] = src;
        var t = body.querySelector('.cart-line[data-sku="' + cssEsc(r.line.sku) + '"] .cart-thumb');
        if (t) t.innerHTML = cartThumbImg(src);
      });
    });
  }

  /* Quotes and backslashes inside a SKU would break out of the attribute
     selector above. Nothing in the feed looks like that today, but a SKU
     is typed by a person at a till. */
  function cssEsc(s) { return String(s).replace(/["\\]/g, '\\$&'); }

  function taxLineText() {
    return (FMT && FMT.taxLine) ? FMT.taxLine(PRICING) : '';
  }

  function cartLineHtml(r) {
    var sku = r.line.sku;
    /* Settings-sourced wording can reach this line, so it is built as
       plain text and escaped once on the way in. */
    var status = r.gone ? 'No longer in the collection'
               : r.soldOut ? 'Sold out'
               : !r.priced ? (PRICING.onRequestText || 'Price on request')
               : r.unitText + ' each';
    /* Build 101: the colour and size, under the name and in what a screen
       reader says of the buttons, for a piece that comes in several. */
    var said = r.name + (r.variation ? ', ' + r.variation : '');
    return '<div class="cart-line' + (r.priced ? '' : ' is-off') + '" data-sku="' + esc(sku) + '">' +
      '<div class="cart-thumb">' + (CART_IMG[sku] ? cartThumbImg(CART_IMG[sku]) : '') + '</div>' +
      '<div class="cart-meta">' +
        '<div class="cart-name serif">' + esc(r.name) + '</div>' +
        (r.variation ? '<div class="cart-var">' + esc(r.variation.charAt(0).toUpperCase() + r.variation.slice(1)) + '</div>' : '') +
        '<div class="cart-unit">' + esc(status) + '</div>' +
        '<div class="cart-qty">' +
          '<button type="button" class="qty-btn" data-dec="' + esc(sku) + '"' +
            (r.line.qty <= 1 ? ' disabled' : '') +
            ' aria-label="One fewer ' + esc(said) + '">&minus;</button>' +
          '<span class="qty-n" aria-live="polite">' + r.line.qty + '</span>' +
          '<button type="button" class="qty-btn" data-inc="' + esc(sku) + '"' +
            (r.line.qty >= r.limit ? ' disabled' : '') +
            ' aria-label="One more ' + esc(said) + '">+</button>' +
          '<button type="button" class="cart-rm" data-rm="' + esc(sku) + '"' +
            ' aria-label="Remove ' + esc(said) + ' from your cart">Remove</button>' +
        '</div>' +
        /* Why plus has stopped working, and why a number changed that the
           customer did not change. Only while the line is at the stock:
           a piece restocked since is neither "all we have" nor "only". */
        (r.priced && r.full
          ? '<div class="cart-cap">' + (r.cutFrom > r.line.qty
              ? 'Only ' + r.line.qty + ' left, so this has come down from ' + r.cutFrom + '.'
              : 'That is all we have in stock.') + '</div>'
          : '') +
      '</div>' +
      '<div class="cart-sub serif">' + (r.priced ? esc(formatPrice(r.sub)) : '&mdash;') + '</div>' +
    '</div>';
  }

  /* The name is already beside it, so the photo is decoration and is left
     unnamed rather than read out twice. */
  function cartThumbImg(src) { return '<img alt="" src="' + esc(src) + '">'; }

  function bindCartChrome(body) {
    var c = $('#ctClose', body);
    if (c) c.addEventListener('click', closeCart);
    var s = $('#ctShop', body);
    if (s) s.addEventListener('click', function () { closeCart(); goShop('All'); });
    var g = $('#ctGo', body);
    if (g) g.addEventListener('click', startCartCheckout);
  }
  function bindCartLines(body) {
    $all('[data-inc]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var sku = b.getAttribute('data-inc');
        setCartQty(sku, cartQty(sku) + 1);
      });
    });
    $all('[data-dec]', body).forEach(function (b) {
      b.addEventListener('click', function () {
        var sku = b.getAttribute('data-dec');
        /* One is the floor. Removing is its own button, so that a customer
           tapping minus quickly cannot delete a line by overshooting. */
        if (cartQty(sku) > 1) setCartQty(sku, cartQty(sku) - 1);
      });
    });
    $all('[data-rm]', body).forEach(function (b) {
      b.addEventListener('click', function () { removeFromCart(b.getAttribute('data-rm')); });
    });
  }

  // ------------------------------------------------------------------ shop grid
  /* ------------------------------------------------------ ONE PIECE, NOT THREE

     BUILD 409. The platform splits a piece that arrived in several colours or
     sizes into a separate product for each combination, each with its own code
     and its own stock. That is right, and it stays: a Black Large and a Red
     Small are different things to count, and sometimes to price.

     What was wrong is that the shop drew one card per COMBINATION, so a jacket
     in three colours filled the grid three times with the same photograph.

     Grouped by CATEGORY AND NAME, at the shop owner's choosing: "grouping by
     category and name is better so that products are not scattered". The
     platform also stamps a variantGroup onto pieces it split, and this feed has
     carried it since build 382 — but only pieces that went through Product
     Setup have one. Anything entered through Itemised or Consignment carries an
     empty string, and those are exactly the pieces that would otherwise be left
     scattered. Name and category catch both.

     NOTHING ABOUT BUYING CHANGES. The basket, the checkout and the stock are
     keyed on the individual code exactly as they were; only the shelf is drawn
     differently. */
  function groupKey(p) {
    return String((p && p.category) || '').trim().toLowerCase()
         + '\u0001' + String((p && p.name) || '').trim().toLowerCase();
  }

  /* Every variation of the piece, in the order the feed sent them. Read from
     PRODUCTS rather than from whatever list is on screen, because the picker on
     a product page must offer the sizes a filter is currently hiding. */
  function variantsOf(p) {
    if (!p) return [];
    var k = groupKey(p);
    return PRODUCTS.filter(function (x) { return groupKey(x) === k; });
  }

  /* One entry per group, keeping the order the list arrived in.

     The one kept is the first that can actually be bought. A card that opens on
     a sold-out Small while the Large is on the shelf reads as a shop with
     nothing in it, which is the opposite of true. */
  function collapseVariants(list, wholeFamily) {
    var seen = {}, out = [];
    list.forEach(function (p) {
      var k = groupKey(p);
      if (seen[k]) return;
      seen[k] = 1;
      var kin = list.filter(function (x) { return groupKey(x) === k; });
      var pick = null;
      for (var i = 0; i < kin.length; i++) { if (kin[i].available) { pick = kin[i]; break; } }
      /* A row such as New Arrivals holds only the variations flagged for
         it, and that may be the one colour that has sold out. One sold-out
         colour is not a sold-out piece: the card shows a colour that is on
         the shelf. Not where the shopper chose a colour or size to filter
         by -- there they asked for that one. */
      if (!pick && wholeFamily) pick = inStockSibling(kin[0]);
      out.push(pick || kin[0]);
    });
    return out;
  }

  /* The piece itself if it can be bought, else the first of its variations
     that can (same size first), else null.
     Build 101: the same size AND colour before that, for a piece entered
     twice (two consignors' identical belts, say), where the one left on the
     shelf is the very same thing. A piece entered once per size and colour,
     as Product Setup enters them, has no such twin, so nothing else moves. */
  function inStockSibling(p) {
    if (!p) return null;
    if (p.available) return p;
    var kin = variantsOf(p), i, size = p.size || '', colour = p.color || '';
    for (i = 0; i < kin.length; i++) { if (kin[i].available && (kin[i].size || '') === size && (kin[i].color || '') === colour) return kin[i]; }
    for (i = 0; i < kin.length; i++) { if (kin[i].available && (kin[i].size || '') === size) return kin[i]; }
    for (i = 0; i < kin.length; i++) { if (kin[i].available) return kin[i]; }
    return null;
  }

  /* BUILD 101 · WHICH ONE, IN WORDS. What sets this variation apart from the
     rest of its piece: the colour where the colours differ, the size where
     the sizes do. The checkout names a piece by the same rule
     (netlify/functions/_pay.js, variationNamer), so the cart, the payment
     and a "has just sold out" all call it the same thing. Empty for a piece
     that comes one way only. */
  function variationOf(p) {
    var kin = p ? variantsOf(p) : [];
    if (kin.length < 2) return { text: '', colors: false, sizes: false };
    var cs = {}, ss = {};
    kin.forEach(function (x) { cs[x.color || ''] = 1; ss[x.size || ''] = 1; });
    var colors = Object.keys(cs).length > 1, sizes = Object.keys(ss).length > 1, bits = [];
    if (colors && p.color) bits.push(p.color);
    if (sizes && p.size) bits.push(/^size\b/i.test(p.size) ? p.size : 'size ' + p.size);
    return { text: bits.join(', '), colors: colors, sizes: sizes };
  }
  /* The name of one line of an order: "Kitenge Wrap Dress (Black, size S)". */
  function lineNameOf(sku, name) {
    var v = variationOf(bySku(sku)).text;
    return (name || '') + (v ? ' (' + v + ')' : '');
  }
  /* What of the piece is still on the shelf, seen from one sold-out
     variation of it: another size, another colour, or the very same size
     and colour entered a second time. */
  function othersInStock(p) {
    var o = { sizes: false, colours: false, same: false };
    variantsOf(p).forEach(function (x) {
      if (!x.available || x === p) return;
      var s = (x.size || '') !== (p.size || ''), c = (x.color || '') !== (p.color || '');
      if (s) o.sizes = true;
      if (c) o.colours = true;
      if (!s && !c) o.same = true;
    });
    return o;
  }
  /* What a product page says when the variation on it is sold out. Another
     colour or size on the shelf means the piece is not sold out, and the
     words must not say it is: the piece is sold out only when every one of
     its variations is. They name only what is on the shelf: "Other sizes"
     when another size is, "Other colours" when another colour is. */
  function soldOutText(p, short) {
    var plain = short ? 'Sold out' : 'Currently sold out';
    if (!inStockSibling(p)) return plain;
    var o = othersInStock(p), v = variationOf(p);
    if (o.same) return 'This one has sold out. Another just like it is in stock.';
    if (!v.text) return 'This one has sold out. Others are in stock.';
    return 'Sold out in ' + v.text + '. Other ' +
      (o.sizes && o.colours ? 'sizes and colours' : o.colours ? 'colours' : 'sizes') + ' are in stock.';
  }
  /* The same rule for a card's badge, in a badge's few words. A card shows
     a sold-out variation only where the shopper asked for it: a size or a
     colour chosen in the filters, or one saved to the wishlist. "Sold Out"
     there read as the whole piece. Now: "Size Sold Out" while the piece is
     on the shelf in this colour in another size, "Colour Sold Out" while it
     is on the shelf only in other colours, "Another In Stock" while the
     same size and colour is on the shelf under a second entry, and "Sold
     Out" only once every variation is. */
  function cardOutText(p) {
    if (!inStockSibling(p)) return 'Sold Out';
    if (othersInStock(p).same) return 'Another In Stock';
    var c = p.color || '';
    return variantsOf(p).some(function (x) { return x.available && (x.color || '') === c; })
      ? 'Size Sold Out' : 'Colour Sold Out';
  }

  /* WHETHER A PIECE IS ON THE SHELF AT ALL. A piece (all its colours and
     sizes together) leaves the shop, the homepage and search when every
     variation is sold out and either Settings > Shopping hides sold-out
     pieces, or they have been sold out longer than its "hide after" days.
     The date comes from the feed (soldOutSince); a piece without one is
     kept, as before. Worked out once per product list. */
  var GONE = null, GONE_FOR = null;
  function goneGroups() {
    if (GONE && GONE_FOR === PRODUCTS) return GONE;
    var days = Number(SHOP.soldOutDays);
    var cut = isFinite(days) && days > 0 ? Date.now() - days * 86400000 : 0;
    var groups = {};
    PRODUCTS.forEach(function (p) {
      var k = groupKey(p);
      var g = groups[k] || (groups[k] = { stock: false, latest: 0, undated: false });
      if (p.available) { g.stock = true; return; }
      var t = p.soldOutSince ? new Date(p.soldOutSince).getTime() : NaN;
      if (isNaN(t)) g.undated = true; else if (t > g.latest) g.latest = t;
    });
    GONE = {}; GONE_FOR = PRODUCTS;
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      if (g.stock) return;
      if (!SHOP.showOutOfStock) GONE[k] = 1;
      else if (cut && !g.undated && g.latest && g.latest < cut) GONE[k] = 1;
    });
    return GONE;
  }
  function onShelf(p) { return !!p && !goneGroups()[groupKey(p)]; }

  /* The chips on a product page, which become a CHOICE the moment the piece has
     more than one variation. A shop with one Black Large still shows a plain
     chip, exactly as before — nothing gains a control it has no use for.

     Size and colour are chosen independently, so picking a size keeps the
     colour where it can and falls back to the first piece in that size when the
     pairing does not exist. A shop does not stock every combination and a
     picker that offers ones it has not got is worse than no picker. */
  function pickSibling(kin, size, color) {
    var exact = kin.filter(function (x) {
      return (x.size || '') === (size || '') && (x.color || '') === (color || '');
    });
    /* Build 101: a size and colour entered twice opens on the one still on
       the shelf, not on whichever was entered first. */
    for (var e = 0; e < exact.length; e++) { if (exact[e].available) return exact[e]; }
    if (exact.length) return exact[0];
    var bySize = kin.filter(function (x) { return (x.size || '') === (size || ''); });
    if (bySize.length) {
      for (var i = 0; i < bySize.length; i++) { if (bySize[i].available) return bySize[i]; }
      return bySize[0];
    }
    var byColor = kin.filter(function (x) { return (x.color || '') === (color || ''); });
    if (byColor.length) {
      for (var j = 0; j < byColor.length; j++) { if (byColor[j].available) return byColor[j]; }
      return byColor[0];
    }
    return null;
  }

  function optionBlock(label, values, current, build) {
    if (!values.length) return '';
    if (values.length === 1 && values[0] === current) {
      return '<div class="opt-block"><div class="lbl">' + esc(label) + '</div>' +
             '<span class="opt-chip">' + esc(current) + '</span></div>';
    }
    return '<div class="opt-block"><div class="lbl">' + esc(label) + '</div>' +
      values.map(function (v) {
        var target = build(v);
        if (!target) return '';
        var on = (v === current);
        var out = !target.available;
        return '<button type="button" class="opt-chip opt-pick' + (on ? ' on' : '') + (out ? ' gone' : '') +
               '" data-vsku="' + esc(target.sku) + '"' + (on ? ' aria-current="true"' : '') + '>' +
               esc(v) + '</button>';
      }).join('') + '</div>';
  }

  function variantOptionsHtml(p) {
    var kin = variantsOf(p);
    if (kin.length < 2) {
      return (p.size ? '<div class="opt-block"><div class="lbl">Size</div><span class="opt-chip">' + esc(p.size) + '</span></div>' : '') +
             (p.color ? '<div class="opt-block"><div class="lbl">Colour</div><span class="opt-chip">' + esc(p.color) + '</span></div>' : '');
    }
    var uniq = function (arr) {
      var seen = {}, out = [];
      arr.forEach(function (v) { if (v && !seen[v]) { seen[v] = 1; out.push(v); } });
      return out;
    };
    var sizes  = uniq(kin.map(function (x) { return x.size || ''; }));
    var colors = uniq(kin.map(function (x) { return x.color || ''; }));
    return optionBlock('Size', sizes, p.size || '', function (v) { return pickSibling(kin, v, p.color || ''); }) +
           optionBlock('Colour', colors, p.color || '', function (v) { return pickSibling(kin, p.size || '', v); });
  }

  function currentList() {
    var term = searchTerm.toLowerCase().trim();
    var list = PRODUCTS.filter(function (p) {
      if (mode === 'wishlist' && !isWished(p.sku)) return false;
      var catOk = filterCat === 'All' || p.category === filterCat;
      if (filterColor !== 'All' && (p.color || '') !== filterColor) return false;
      if (filterSize !== 'All' && (p.size || '') !== filterSize) return false;
      if (mySizes && SHOPPING && !SHOPPING.fitsMe(p)) return false;     // build 90
      if (inStockOnly && !p.available) return false;
      if (!SHOP.showOutOfStock && !p.available) return false;
      if (!onShelf(p)) return false;
      var s = !term ||
        (p.name && p.name.toLowerCase().indexOf(term) > -1) ||
        (p.sku && p.sku.toLowerCase().indexOf(term) > -1) ||
        (p.category && p.category.toLowerCase().indexOf(term) > -1) ||
        (p.color && p.color.toLowerCase().indexOf(term) > -1) ||
        (p.material && p.material.toLowerCase().indexOf(term) > -1) ||
        /* Somebody who types a maker's name is looking for that maker.
           The fifteen details are deliberately NOT searched: "Gender:
           Women" would put every women's piece behind a search for "men",
           which is the sort of result that reads as a broken shop. */
        (p.brand && p.brand.toLowerCase().indexOf(term) > -1);
      return catOk && s;
    });
    /* Sort by what a piece actually costs today, not what the till holds:
       a reduced piece belongs where its reduced price puts it. A piece with
       no price shown sorts last either way, having no figure to place. */
    if (sortBy === 'price-asc') {
      list.sort(function (a, b) { return sortPrice(a, Infinity) - sortPrice(b, Infinity); });
    } else if (sortBy === 'price-desc') {
      list.sort(function (a, b) { return sortPrice(b, -Infinity) - sortPrice(a, -Infinity); });
    }
    else if (sortBy === 'name') list.sort(function (a, b) { return a.name.localeCompare(b.name); });
    else if (sortBy === 'available') list.sort(function (a, b) { return (b.available ? 1 : 0) - (a.available ? 1 : 0); });
    /* Collapsed AFTER filtering and sorting, so a search for "black" still finds
       the piece and opens it on the black one. */
    return collapseVariants(list, mode !== 'wishlist' && filterColor === 'All' && filterSize === 'All');
  }
  /* BUILD 90 · a signed-in customer's own categories first, and "My sizes"
     (their account's Shopping preferences, assets/shopping.js). */
  var mySizes = false;
  function renderChips() {
    var host = $('#chips'); if (!host) return;
    var pref = SHOPPING ? SHOPPING.prefs() : { sizes: [], categories: [] };
    var favs = pref.categories.filter(function (c) { return ALLCATS.indexOf(c) > -1; });
    var cats = ['All'].concat(favs, ALLCATS.filter(function (c) { return favs.indexOf(c) < 0; }));
    if (!pref.sizes.length) mySizes = false;
    host.innerHTML = '';
    cats.forEach(function (c) {
      var isSoon = c !== 'All' && !catHasProducts(c);
      var b = el('button', 'chip' + (c === filterCat && mode !== 'wishlist' ? ' active' : '') + (isSoon ? ' chip-soon' : ''));
      b.textContent = c;
      b.addEventListener('click', function () { mode = 'shop'; filterCat = c; updateShopTitle(); renderChips(); renderGrid(); });
      host.appendChild(b);
    });
    if (pref.sizes.length && mode !== 'wishlist') {
      var mine = el('button', 'chip chip-mine' + (mySizes ? ' active' : ''));
      mine.type = 'button';
      mine.textContent = 'My sizes';
      mine.setAttribute('aria-pressed', mySizes ? 'true' : 'false');
      mine.title = 'Pieces in your sizes (' + pref.sizes.join(', ') + ') and pieces in one size';
      mine.addEventListener('click', function () { mySizes = !mySizes; renderChips(); renderGrid(); });
      host.appendChild(mine);
    }
  }
  function updateShopTitle() {
    var t = $('#shopTitle'); if (!t) return;
    if (mode === 'wishlist') t.textContent = 'Your Wishlist';
    else t.textContent = filterCat === 'All' ? 'The Collection' : filterCat;
  }
  function renderGrid() {
    paintRefine();
    /* No "11 pieces" line: how much the shop holds is the shop's business,
       not the customer's. The admin still counts. */
    var grid = $('#grid'), empty = $('#shopEmpty');
    if (!grid) return;
    var list = currentList();
    if (!list.length) {
      grid.innerHTML = '';
      if (empty) {
        empty.style.display = 'block';
        if (mode === 'wishlist') {
          empty.innerHTML = '<span class="serif">Your wishlist is empty</span>Tap the heart on any piece to save it here.';
        } else if (filterCat !== 'All' && !catHasProducts(filterCat)) {
          empty.innerHTML = '<span class="serif">Coming soon</span>New pieces in ' + esc(filterCat) +
            ' are arriving shortly. Message us to be the first to know.' +
            '<div style="margin-top:18px"><a class="btn btn-wa" target="_blank" rel="noopener" href="' +
            waGeneral('please let me know when ' + filterCat + ' is available.') +
            '">Notify me on WhatsApp</a></div>';
        } else if (!PRODUCTS.length) {
          /* Not a search that found nothing: there is nothing to search. */
          empty.innerHTML = '<span class="serif">The collection is on its way</span>' +
            'New pieces are being added. Message us and we will let you know the moment they land.' +
            '<div style="margin-top:18px"><a class="btn btn-wa" target="_blank" rel="noopener" href="' +
            waGeneral('please let me know when new pieces arrive.') +
            '">' + waIcon() + 'Tell me when</a></div>';
        } else {
          empty.innerHTML = '<span class="serif">Nothing here yet</span>No pieces match your search. Try another category.';
        }
      }
      return;
    }
    if (empty) empty.style.display = 'none';
    grid.innerHTML = '';
    list.forEach(function (p, i) { grid.appendChild(productCard(p, i, false)); });
  }

  // ------------------------------------------------------------------ quick view
  function openQuickView(sku) {
    var p = bySku(sku); if (!p) return;
    /* Opening the quick view IS looking at the piece, and it was not
       being counted -- which is how a piece came to show one add to
       cart and no views at all. */
    if (window.VBP_TRACK) window.VBP_TRACK.event('product_view', { sku: p.sku, label: p.name });
    var modal = $('#qv'); var body = $('#qvBody'); var imgWrap = $('#qvImg');
    /* Build 94: the picture's address escaped too: it comes from the product feed. */
    resolvePrimary(p, function (src) { imgWrap.innerHTML = '<img alt="' + esc(p.name) + '" src="' + esc(src) + '">'; });
    /* The quick view is a glance before deciding whether to open the piece
       properly, so it gains the maker and nothing else. The fifteen belong
       on the full page, which is one button away. */
    var attrs = [
      SHOP.showCategory ? ['Category', p.category] : null,
      ['Brand', p.brand],
      ['Size', p.size], ['Colour', p.color], ['Material', p.material]
    ].filter(function (r) { return r && r[1]; });
    body.innerHTML =
      '<button class="qv-close" aria-label="Close">&times;</button>' +
      (SHOP.showCategory ? '<div class="c">' + esc(p.category) + '</div>' : '') +
      '<h3 class="serif">' + esc(p.name) + '</h3>' +
      priceHtml(p, 'p serif') +
      taxHtml() +
      '<div class="meta">' + attrs.map(function (r) { return '<div><b style="color:#15202e">' + esc(r[0]) + ':</b> ' + esc(r[1]) + '</div>'; }).join('') +
      '<div style="margin-top:6px">' +
        (p.available
          ? ((SHOP.showLowStock && p.lowStock) ? 'In stock — only a few left' : 'In stock')
          : esc(soldOutText(p, true))) + '</div></div>' +
      '<div class="detail-cta" style="max-width:none">' +
      ((canBuy(p) || canAsk(p))
        ? '<a class="btn btn-wa' + (canBuy(p) ? ' btn-buy' : ' btn-chat') + '" id="qvBuy"' + buyTarget(p) + ' href="' + esc(buyHref(p)) + '">' +
          (canBuy(p) ? '' : chatIcon()) + esc(canBuy(p) ? checkoutLabel() : askLabel(p, true)) + '</a>'
        : '') +
      '<span id="qvCartSlot"></span>' +
      '<button class="btn btn-outline" id="qvFull">View full details</button></div>';
    body.querySelector('.qv-close').addEventListener('click', closeQuickView);
    /* The quick view keeps the modal open after an add: the point of it is
       looking at several pieces without leaving the grid. */
    var qcs = body.querySelector('#qvCartSlot');
    if (qcs && canBuy(p)) qcs.parentNode.replaceChild(cartButton(p), qcs);
    else if (qcs) qcs.parentNode.removeChild(qcs);
    var qb = body.querySelector('#qvBuy');
    if (qb && !canBuy(p)) {
      /* The quick view sits above the chat window, so it steps aside
         first; otherwise the chat would open behind it. */
      qb.addEventListener('click', function () {
        var C = window.VBP_CHAT;
        if (C && C.enquire && !(C.state && C.state() === 'off')) closeQuickView();
      });
      enquireLink(qb, pieceEnquiry(p), askLabel(p, true));
    }
    if (qb && canBuy(p)) qb.addEventListener('click', function (e) {
      closeQuickView();
      startOrder(e, p);
    });
    body.querySelector('#qvFull').addEventListener('click', function () { closeQuickView(); openProduct(sku); });
    modal.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeQuickView() { $('#qv').classList.remove('open'); document.body.style.overflow = ''; }

  // ------------------------------------------------------------------ product detail
  function openProduct(sku) { go('product/' + encodeURIComponent(sku)); }
  function pushRecent(sku) {
    recent = recent.filter(function (s) { return s !== sku; });
    recent.unshift(sku);
    if (recent.length > 10) recent = recent.slice(0, 10);
    saveRecent();
  }
  /* The variation the shopper tapped on a product page. Only then does the
     page show a sold-out colour; arriving from a card, a search or a shared
     link, it opens on a colour that is in stock. */
  var chosenSku = null;
  var detailSku = null;        // build 90: the piece on show, for refreshPieceForAccount
  function refreshPieceForAccount() {
    var p = detailSku && bySku(detailSku), host = $('#view-detail');
    if (!p || !host) return;
    if (reviewsShown() && $('#prodReviews')) renderProductReviews(p.sku);
    if (SHOPPING) {
      SHOPPING.forgetAlerts();
      var old = host.querySelector('.alert-line'), fresh = SHOPPING.alertLine(p);
      if (old && fresh) old.parentNode.replaceChild(fresh, old);
      SHOPPING.markSizes(host);
    }
  }
  function renderDetail(sku) {
    var p = bySku(sku); var host = $('#view-detail');
    detailSku = p ? p.sku : null;
    if (!p) { goShop('All'); return; }
    if (!p.available && chosenSku !== sku) {
      var alt = inStockSibling(p);
      if (alt && alt !== p) { go('product/' + encodeURIComponent(alt.sku), true); return; }
    }
    chosenSku = null;
    pushRecent(sku);
    /* The traffic record cannot see which piece this is from the outside,
       so it is told. Guarded and ignored if analytics.js is not loaded. */
    if (window.VBP_TRACK) window.VBP_TRACK.event('product_view', { sku: p.sku, label: p.name });

    var specs = [
      SHOP.showCategory ? ['Category', p.category] : null,
      SHOP.showSku ? ['SKU', p.sku] : null,
      ['Brand', p.brand],
      ['Size', p.size], ['Colour', p.color], ['Material', p.material]
    ]
      /* Then the platform's own fifteen, in the order it sends them. The
         boxes left empty on Product Setup are not in the feed at all, so a
         piece with three of them filled in shows three rows. */
      .concat(detailRows(p))
      .filter(function (r) { return r && r[1]; });
    /* BUILD 409. Its own siblings are not "related pieces" — they are this
       piece, and they are on the picker above. Offering the Large here as
       though it were something else to look at is how a shop of four jackets
       reads as a shop of one. */
    var related = collapseVariants(
      PRODUCTS.filter(function (x) { return x.category === p.category && groupKey(x) !== groupKey(p) && onShelf(x); }), true
    ).filter(function (x) { return x.available || SHOP.showOutOfStock; }).slice(0, 4);
    var recentItems = recent.map(bySku).filter(function (x) { return x && x.sku !== p.sku; }).slice(0, 4);
    /* Three descriptions in order of who knows best. What the website's own
       admin wrote for this piece wins, because it was written for this page.
       Then what the shop typed into the platform, which until now never
       arrived and so was never used. Only with neither does this file make
       a sentence up out of the colour and the material. */
    var desc = p.customDesc || p.description || buildDescription(p);
    var prList = reviewsFor(p.sku);

    host.innerHTML =
      '<div class="wrap">' +
      '<div class="crumbs"><a data-home>Home</a> / <a data-shop>Shop</a> / ' + esc(p.category) + '</div>' +
      '<div class="detail-grid">' +
      '<div class="gallery"><div class="gallery-main" id="galMain"><img id="galImg" alt="' + esc(p.name) + '"><button class="gal-nav prev" id="galPrev" type="button" aria-label="Previous image"><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg></button><button class="gal-nav next" id="galNext" type="button" aria-label="Next image"><svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg></button><div class="gal-count" id="galCount"></div></div>' +
      '<div class="gallery-thumbs" id="galThumbs"></div></div>' +
      '<div class="detail-info">' +
      (SHOP.showCategory ? '<div class="eyebrow">' + esc(p.category) + '</div>' : '') +
      '<h1 class="serif">' + esc(p.name) + '</h1>' +
      priceHtml(p, 'detail-price serif') +
      taxHtml() +
      laybyHtml(p) +
      ((ratingsShown() && prList.length) ? '<div class="detail-rating">' + starsHtml(avgRating(prList)) + ' <a class="rating-link" id="ratingLink">' + avgRating(prList).toFixed(1) + ' (' + prList.length + ' review' + (prList.length > 1 ? 's' : '') + ')</a></div>' : '') +
      '<p class="desc">' + esc(desc) + '</p>' +
      variantOptionsHtml(p) +
      '<div class="avail-line ' + (p.available ? '' : 'out') + '"><span class="dot"></span>' +
        (p.available
          ? ((SHOP.showLowStock && p.lowStock) ? 'In stock — only a few left' : 'In stock — ready to order')
          : esc(soldOutText(p))) + '</div>' +
      '<div class="detail-cta">' +
      /* Buying and the cart side by side on a computer, the two smaller
         things under them in one row: four stacked full-width buttons read
         as a form, not a boutique. */
      '<div class="cta-main">' +
      ((canBuy(p) || canAsk(p))
        ? '<a class="btn btn-wa' + (canBuy(p) ? ' btn-buy' : ' btn-chat') + '" id="buyDetail"' + buyTarget(p) + ' href="' + esc(buyHref(p)) + '">' +
          (canBuy(p) ? '' : chatIcon()) + esc(canBuy(p) ? checkoutLabel() : askLabel(p, true)) + '</a>'
        : '') +
      (canBuy(p) ? '<span id="cartSlot"></span>' : '') +
      '</div><div class="cta-sub">' +
      (SHOP.wishlist
        ? '<button class="btn btn-outline" id="wishDetail">' +
          (isWished(p.sku) ? 'Saved to wishlist' : 'Add to wishlist') + '</button>'
        : '') +
      (SHOP.sharing
        ? '<button class="btn btn-outline" id="shareDetail">' + shareIcon() + 'Share</button>'
        : '') +
      ((SHOPPING && SHOPPING.compareOn()) ? '<span id="cmpSlot"></span>' : '') +
      '</div></div>' +
      (SHOPPING ? '<div id="alertSlot"></div>' : '') +
      '</div></div>' +
      moreDetails(specs) +
      ((p.videos && p.videos.length) ? '<div class="prod-videos"><div class="eyebrow">Watch</div><div class="pv-grid">' + p.videos.slice(0, 2).map(function (u) { return '<video controls preload="metadata" playsinline src="' + esc(u) + '"></video>'; }).join('') + '</div></div>' : '') +
      (reviewsShown() ? '<div id="prodReviews" class="prod-reviews"></div>' : '') +
      (SHOPPING ? '<div id="qaSlot"></div>' : '') +
      (related.length ? relatedBlock('You may also like', 'More in ' + p.category, 'relGrid') : '') +
      (recentItems.length ? relatedBlock('Recently viewed', 'Pieces you looked at', 'recGrid') : '') +
      '</div>';

    // gallery
    resolvePrimary(p, function (primSrc) {
      var list = [primSrc];
      (p.gallery || []).forEach(function (u) { if (u && list.indexOf(u) < 0) list.push(u); });
      var extra = [null, null, null];
      var pend = 3;
      ['-2', '-3', '-4'].forEach(function (suf, k) {
        preload('/images/' + p.sku + suf + '.jpg', function (ok) {
          if (ok) { var u = '/images/' + p.sku + suf + '.jpg'; if (list.indexOf(u) < 0) extra[k] = u; }
          if (--pend === 0) setupGallery(list.concat(extra.filter(Boolean)));
        });
      });
      if (pend === 0) setupGallery(list);
    });

    // crumbs + wishlist + related
    host.querySelector('[data-home]').addEventListener('click', goHome);
    host.querySelector('[data-shop]').addEventListener('click', function () { goShop('All'); });
    /* Choosing a variation opens that piece. Its own page, its own code, its own
       stock line — the basket and the checkout never learn that a picker exists. */
    Array.prototype.forEach.call(host.querySelectorAll('.opt-pick'), function (b) {
      b.addEventListener('click', function () {
        var target = b.getAttribute('data-vsku');
        if (target && target !== p.sku) { chosenSku = target; openProduct(target); }
      });
    });
    /* These two are only drawn when their setting is on, so neither is
       guaranteed to be here. */
    var wd = $('#wishDetail');
    if (wd) wd.addEventListener('click', function () {
      toggleWish(p.sku);
      wd.textContent = isWished(p.sku) ? 'Saved to wishlist' : 'Add to wishlist';
    });
    var sd = $('#shareDetail');
    if (sd) sd.addEventListener('click', function () { shareProduct(p, sd); });
    var bd = $('#buyDetail');
    if (bd && canBuy(p)) bd.addEventListener('click', function (e) { startOrder(e, p); });
    else if (bd) enquireLink(bd, pieceEnquiry(p), askLabel(p, true));
    var cs = $('#cartSlot', host);
    if (cs) cs.parentNode.replaceChild(cartButton(p), cs);
    /* BUILD 90 · Compare, the alert line, questions and answers, and the
       customer's own sizes marked on the picker (assets/shopping.js). */
    if (SHOPPING) {
      var cms = $('#cmpSlot', host), cmb = cms ? SHOPPING.compareButton(p) : null;
      if (cms) { if (cmb) cms.parentNode.replaceChild(cmb, cms); else cms.parentNode.removeChild(cms); }
      var als = $('#alertSlot', host), alb = als ? SHOPPING.alertLine(p) : null;
      if (als) { if (alb) als.parentNode.replaceChild(alb, als); else als.parentNode.removeChild(als); }
      var qas = $('#qaSlot', host), qab = qas ? SHOPPING.questionsBlock(p) : null;
      if (qas) { if (qab) qas.parentNode.replaceChild(qab, qas); else qas.parentNode.removeChild(qas); }
      SHOPPING.markSizes(host);
    }
    if (related.length) { var rg = $('#relGrid'); related.forEach(function (rp, i) { rg.appendChild(productCard(rp, i, false)); }); }
    if (recentItems.length) { var cg = $('#recGrid'); recentItems.forEach(function (rp, i) { cg.appendChild(productCard(rp, i, false)); }); }
    if (reviewsShown()) renderProductReviews(p.sku);
    var rl = $('#ratingLink'); if (rl) rl.addEventListener('click', function () { var t = $('#prodReviews'); if (t) t.scrollIntoView({ behavior: 'smooth' }); });

    showView('detail');
    window.scrollTo(0, 0);
  }
  /* PHOTOS THAT SWIPE BY THEMSELVES (Settings > Shopping, off unless the
     shop switches it on). A piece with several photos moves through them
     at the shop's pace. Pointing at the photo pauses it; touching,
     swiping, tapping an arrow or a thumbnail stops it for good -- the
     customer has taken over. It never runs for somebody whose phone asks
     for less motion, while the tab is in the background, or once they
     have left the piece. */
  var galTimer = null;
  function stopGalleryAuto() { if (galTimer) { clearInterval(galTimer); galTimer = null; } }
  function setupGallery(srcs) {
    stopGalleryAuto();
    var galImg = $('#galImg'), main = $('#galMain'), thumbs = $('#galThumbs');
    var prev = $('#galPrev'), next = $('#galNext'), count = $('#galCount');
    if (!galImg || !srcs.length) return;
    if (!galImg.classList.contains('img-fade')) fadeWhenLoaded(galImg);
    var i = 0, multi = srcs.length > 1;
    /* The first photo simply fades in; every change after that is a
       cross-fade: the new photo is laid over the old one and brought up,
       then becomes the photo itself. Slow when it moves on its own, quick
       when the customer taps. */
    var fading = null;
    function show(n, slow) {
      i = (n + srcs.length) % srcs.length;
      var want = srcs[i];
      if (!galImg.getAttribute('src')) { galImg.src = want; }
      else if (galImg.getAttribute('src') !== want) {
        if (fading && fading.parentNode) fading.parentNode.removeChild(fading);
        var over = document.createElement('img');
        over.className = 'gal-fade' + (slow ? ' is-slow' : '');
        over.alt = '';
        over.setAttribute('aria-hidden', 'true');
        fading = over;
        over.onload = function () {
          over.onload = null;
          void over.offsetWidth;
          over.classList.add('is-on');
          setTimeout(function () {
            if (fading !== over) return;
            /* The photo underneath takes the new picture while the layer
               still covers it, and the layer goes only once it has been
               drawn: no frame without a photo. */
            var gone = false;
            var lift = function () {
              if (gone) return; gone = true;
              if (over.parentNode) over.parentNode.removeChild(over);
              if (fading === over) fading = null;
            };
            galImg.addEventListener('load', function () { requestAnimationFrame(function () { requestAnimationFrame(lift); }); }, { once: true });
            setTimeout(lift, 1500);
            galImg.src = want;
            galImg.classList.add('is-in');
          }, slow ? FADE_MS + 50 : 500);
        };
        over.onerror = function () { if (over.parentNode) over.parentNode.removeChild(over); galImg.src = want; };
        galImg.parentNode.insertBefore(over, galImg.nextSibling);
        over.src = want;
      }
      if (thumbs) $all('#galThumbs button').forEach(function (x, k) { x.classList.toggle('active', k === i); });
      if (count) count.textContent = (i + 1) + ' / ' + srcs.length;
    }
    if (thumbs) {
      if (!multi) { thumbs.style.display = 'none'; }
      else {
        thumbs.style.display = ''; thumbs.innerHTML = '';
        srcs.forEach(function (s, k) {
          var b = el('button', k === 0 ? 'active' : '');
          b.setAttribute('aria-label', 'View image ' + (k + 1));
          b.innerHTML = '<img src="' + esc(s) + '" alt="">';   // build 94: escaped, as every address from the feed
          b.addEventListener('click', function () { show(k); });
          thumbs.appendChild(b);
        });
      }
    }
    if (prev) { prev.style.display = multi ? '' : 'none'; prev.onclick = function (e) { e.stopPropagation(); show(i - 1); }; }
    if (next) { next.style.display = multi ? '' : 'none'; next.onclick = function (e) { e.stopPropagation(); show(i + 1); }; }
    if (count) count.style.display = multi ? '' : 'none';
    // swipe on touch devices
    var sx = 0, sdx = 0;
    main.ontouchstart = function (e) { sx = e.touches[0].clientX; sdx = 0; };
    main.ontouchmove = function (e) { sdx = e.touches[0].clientX - sx; };
    main.ontouchend = function () { if (multi && Math.abs(sdx) > 40) show(sdx < 0 ? i + 1 : i - 1); };
    // click the image (not the arrows) to zoom
    galImg.onclick = function () { openLightbox(galImg.src); };
    show(0);

    if (multi && !calmMotion()) {
      var paused = false;
      var due = Date.now() + swipeMs();
      galTimer = setInterval(function () {
        if (!document.body.contains(main) || $('#view-detail').style.display === 'none') { stopGalleryAuto(); return; }
        if (!SHOP.photoAutoSwipe || paused || document.hidden) { due = Date.now() + swipeMs(); return; }
        if (Date.now() < due) return;
        due = Date.now() + swipeMs();
        show(i + 1, true);
      }, 250);
      main.addEventListener('mouseenter', function () { paused = true; });
      main.addEventListener('mouseleave', function () { paused = false; });
      var takeOver = function () { stopGalleryAuto(); };
      main.addEventListener('touchstart', takeOver, { passive: true });
      [prev, next].forEach(function (b) { if (b) b.addEventListener('click', takeOver); });
      if (thumbs) thumbs.addEventListener('click', takeOver);
    }
  }
  function relatedBlock(eyebrow, title, gridId) {
    return '<div style="margin-top:70px"><div class="section-head" style="text-align:left;margin:0 0 28px;max-width:none">' +
      '<div class="eyebrow">' + esc(eyebrow) + '</div><h2 class="serif" style="font-size:clamp(26px,3.6vw,38px)">' + esc(title) + '</h2></div>' +
      '<div class="grid" id="' + gridId + '"></div></div>';
  }
  function buildDescription(p) {
    var bits = [];
    if (p.material) bits.push('crafted in ' + p.material.toLowerCase());
    if (p.color) bits.push('finished in ' + p.color.toLowerCase());
    var tail = bits.length ? ', ' + bits.join(' and ') + '.' : '.';
    /* The closing sentence used to promise nationwide delivery and
       collection whatever the shop actually offered. */
    var how = deliversAnywhere() && collectsInPerson() ? 'delivery or collection'
            : deliversAnywhere() ? 'delivery'
            : collectsInPerson() ? 'collection' : '';
    var close = how
      ? ' To purchase, arrange payment and ' + how + ' directly with us on WhatsApp.'
      : ' To purchase, message us on WhatsApp.';
    /* The shop's own name, not the one this file was written for. A
       rebrand changes the setting and everything follows; it used to
       leave the old name sitting in every product description. */
    return 'A considered piece from the ' + shopName() + ' edit' + tail +
      ' Thoughtfully selected for quality and quiet sophistication.' + close;
  }
  /* The details the platform sent, as rows for the specification table.
     Each one arrives with its wording already on it rather than as the
     short name the platform stores it under, so this file never holds a
     second copy of those fifteen names to fall out of step with the feed's.
     Anything malformed is skipped rather than drawn as a blank row. */
  function detailRows(p) {
    if (!p || !Array.isArray(p.details)) return [];
    return p.details.map(function (d) {
      return (d && d.label && d.value) ? [d.label, d.value] : null;
    }).filter(Boolean);
  }
  /* THE DETAILS, LAID OUT RATHER THAN LISTED. They used to be one long
     table inside a drop-down in the narrow right-hand column, so a piece
     with a dozen details left a tall empty space beside its photo. They
     now sit under the photo and the price, the full width of the page:
     the details as a grid on the left, delivery and returns as two cards
     on the right. Nothing is hidden behind a tap. */
  function moreDetails(specs) {
    var cards = '';
    /* Was a paragraph typed into this file. It is Settings > Delivery &
       Collection's to say now, and the card disappears entirely for a shop
       that offers neither. */
    if (deliveryPanelHtml()) cards += detailCard(deliveryPanelTitle(), deliveryPanelHtml());
    cards += detailCard('Returns & assistance',
      'If something is not right, message us on WhatsApp within a reasonable time of receipt and we will make it right. Our team is happy to advise on sizing, fit and styling before you buy.');
    return '<section class="pd-more">' +
      (specs.length
        ? '<div class="pd-specs"><div class="eyebrow">The details</div>' +
          '<h2 class="serif">Product details</h2><dl class="spec-table">' +
          specs.map(function (r) {
            return '<div class="spec"><dt class="l">' + esc(r[0]) + '</dt><dd class="r">' + esc(r[1]) + '</dd></div>';
          }).join('') + '</dl></div>'
        : '') +
      '<aside class="pd-side">' + cards + '</aside></section>';
  }
  function detailCard(title, inner) {
    return '<div class="pd-card"><h3>' + esc(title) + '</h3><div class="inner">' + inner + '</div></div>';
  }
  /* A panel called "Delivery & collection" on a shop that only collects
     is a small lie in a heading. */
  function deliveryPanelTitle() {
    if (deliversAnywhere() && collectsInPerson()) return 'Delivery & collection';
    if (deliversAnywhere()) return 'Delivery';
    return 'Collection';
  }

  // ------------------------------------------------------------------ lightbox
  function openLightbox(src) {
    var lb = $('#lightbox'); $('#lbImg').src = src; lb.classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeLightbox() { $('#lightbox').classList.remove('open'); document.body.style.overflow = ''; }

  // ------------------------------------------------------------------ views + routing
  /* Moving from one page to another fades the new one in. Not the first
     page of a visit: that one is drawn as fast as it can be, and a fade
     there would only make it look slower. */
  var viewShown = null;
  /* BUILD 100 · in the app, moving to another tab fades the page in as
     well, where two tabs share one view (Orders and Account); the fade is
     shorter there (styles.css), and there is none with reduce motion. */
  var tabShown = null, tabMoved = false;
  function showView(which) {
    if ((viewShown && viewShown !== which) || (tabMoved && appMode())) {
      var nv = $('#view-' + which);
      if (nv) { nv.classList.remove('view-in'); void nv.offsetWidth; nv.classList.add('view-in'); }
    }
    tabMoved = false;
    viewShown = which;
    $('#view-home').style.display = which === 'home' ? 'block' : 'none';
    $('#view-shop').style.display = which === 'shop' ? 'block' : 'none';
    $('#view-detail').style.display = which === 'detail' ? 'block' : 'none';
    var vp = $('#view-policies'); if (vp) vp.style.display = which === 'policies' ? 'block' : 'none';
    var va = $('#view-account'); if (va) va.style.display = which === 'account' ? 'block' : 'none';
    /* Build 90: comparing pieces, and a gift list behind its link. */
    var vc = $('#view-compare'); if (vc) vc.style.display = which === 'compare' ? 'block' : 'none';
    var vg = $('#view-gift'); if (vg) vg.style.display = which === 'gift' ? 'block' : 'none';
    if (which !== 'compare' && SHOPPING) SHOPPING.leaveCompare();
    document.body.classList.toggle('on-home', which === 'home');
    updateHeader();
  }
  /* ---- addresses -----------------------------------------------------
     The site used to live entirely behind a #, which meant every page
     shared one address. To a search engine that is one page: a sitemap
     would list a single entry, every canonical URL would be identical,
     and per-page titles would describe a page nobody could link to.

     So paths are real now. #/shop still works — anyone with one
     bookmarked, or sitting in a WhatsApp thread from months ago, is
     moved to the real address on arrival rather than shown nothing.

     netlify.toml sends unmatched paths to index.html so /shop is not a
     404, with the assets, the admin and the API listed above the
     catch-all so it cannot swallow them. */

  var BASE = (function () {
    /* Where the site is mounted. On this package that is always '/', and
       this block is what would let it be something else.

       It does not on its own: index.html asks for its stylesheet and its
       twelve scripts by absolute path ("/assets/app.js"), so a copy of
       this folder placed in /shop/ would load nothing at all and never
       reach this code. Moving it takes rewriting those paths in
       index.html and admin.html as well — the comment here used to say a
       subfolder install "still works", which was true of this function
       and of nothing else.

       The reckoning below is right either way, and is what everything
       that builds an address depends on, so it stays.

       It cannot be worked out from location.pathname. On /product/WF-1
       that would read as the folder /product/, and every address after
       it would be wrong: the canonical URL would say /WF-1 and the route
       would never match. The address bar is a page the site drew, not a
       place on disk.

       So it comes from where this script is actually served, which is a
       real file path whatever page is being shown. */
    var src = '';
    try {
      var here = document.currentScript;
      if (!here) {
        var all = document.getElementsByTagName('script');
        for (var i = all.length - 1; i >= 0; i--) {
          if (/\/app\.js(\?|$)/.test(all[i].src || '')) { here = all[i]; break; }
        }
      }
      src = (here && here.src) || '';
    } catch (e) {}
    var m = src && src.match(/^(?:https?:)?\/\/[^/]+(\/.*?)assets\/[^/]*$/);
    if (m) return m[1];
    var rel = src && src.match(/^(\/.*?)assets\/[^/]*$/);
    if (rel) return rel[1];
    return '/';
  })();

  function pathFor(route) {
    return BASE + String(route || '').replace(/^\/+/, '');
  }
  function go(route, replace) {
    var url = pathFor(route) + location.search;
    /* BUILD 100 · a new upload waiting (assets/shop-app.js): the page the
       customer asked for is loaded whole, from the site, instead of drawn
       by this one. Never for a redirect (replace), never over anything
       open, and never while a box is being typed in. */
    if (!replace && window.VBP_APP && typeof window.VBP_APP.freshLoad === 'function' &&
        window.VBP_APP.freshLoad(url)) return;
    if (!replace) keepPlace();
    try {
      history[replace ? 'replaceState' : 'pushState']({}, '', url);
      route_();
    } catch (e) {
      /* No History API, or a file:// page: fall back to the hash, which
         still routes correctly. */
      location.hash = '#/' + String(route || '').replace(/^\/+/, '');
    }
  }
  function goHome() { go(''); }
  function goShop(cat) {
    mode = 'shop';
    go('shop' + (cat && cat !== 'All' ? '/' + encodeURIComponent(cat) : ''));
  }

  /* Where we are, as a plain route with no leading slash: '', 'shop',
     'product/WF-1'. A hash address is read as one and then rewritten. */
  /* What this page says about itself. Google runs JavaScript, so this is
     eventually read; WhatsApp and Facebook do not, which is why the
     static <head> matters and why Settings > SEO hands over a block to
     paste into it. Both are kept saying the same thing. */
  function applySeo(route) {
    if (!SEO) return;
    var extra = {};
    var pm = String(route || '').match(/^product\/(.+)$/);
    if (pm) {
      var p = bySku(decodeURIComponent(pm[1]));
      if (p) extra.product = p;
    }
    var polm = String(route || '').match(/^policies\/(.+)$/);
    if (polm) {
      var want = decodeURIComponent(polm[1]);
      extra.policy = (POLICIES || []).filter(function (x) {
        return x && SEO.slug(x.title) === want;
      })[0];
    }
    try {
      var view = SEO.forRoute(seoContext(), route, extra);
      SEO.apply(SEO.tagsFor(view, seoContext()));
    } catch (e) { /* a page that draws is worth more than a perfect tag */ }
  }

  /* Everything the SEO engine needs, gathered once so the storefront, the
     admin preview and the sitemap all describe a page the same way. */
  function seoContext() {
    return {
      general: SETTINGS,
      seo: SEOSET,
      branding: BRANDING || {},
      categories: ALLCATS || [],
      money: { text: function (p) {
        var v = priceOf(p);
        return v.onRequest ? '' : v.nowText;
      } }
    };
  }

  /* Where the site is mounted, for the files that cannot work it out.
     chat.js builds product links from this; without it every card in a
     conversation pointed at the domain root, which is right on this
     package and wrong the moment the folder is moved. See the note
     above BASE for what moving it actually takes. */
  window.VBP_BASE = BASE;

  function currentRoute() {
    var h = location.hash;
    if (h && h.indexOf('#/') === 0) return h.slice(2);
    var p = location.pathname;
    if (p.indexOf(BASE) === 0) p = p.slice(BASE.length);
    return p.replace(/^\/+/, '').replace(/index\.html?$/i, '');
  }

  function route() {
    /* An old #/ address is swapped for the real one before anything is
       drawn, so the page a visitor lands on and the page they can link
       to are the same page. */
    if (location.hash && location.hash.indexOf('#/') === 0) {
      var r = location.hash.slice(2);
      try {
        history.replaceState({}, '', pathFor(r) + location.search);
      } catch (e) { /* leave the hash alone where history is unavailable */ }
    }
    route_();
  }

  function route_() {
    closeMobile(); closeSearch(); closeRefine();
    var h = currentRoute();
    applySeo(h);
    markTab(h);

    var pm = h.match(/^product\/(.+)$/);
    if (pm) { renderDetail(decodeURIComponent(pm[1])); return; }

    var polm = h.match(/^policies(?:\/([^?]+))?$/);
    if (polm) { renderPolicies(polm[1] ? decodeURIComponent(polm[1]) : null); showView('policies'); window.scrollTo(0, 0); return; }

    if (h === 'payment-return') { showView('home'); showPaymentReturn(); return; }

    /* BUILD 90 · comparing pieces, and a gift list behind its link. */
    if (h === 'compare' && SHOPPING && $('#view-compare')) {
      SHOPPING.renderCompare($('#view-compare')); showView('compare'); window.scrollTo(0, 0); return;
    }
    var gfm = h.match(/^gift\/([A-Za-z0-9_-]{1,80})$/);
    if (gfm && SHOPPING && $('#view-gift')) {
      SHOPPING.renderGift($('#view-gift'), gfm[1]); showView('gift'); window.scrollTo(0, 0); return;
    }

    /* BUILD 78 · an order behind its private link. */
    var olm = h.match(/^order\/(VB-[0-9A-Za-z]{3,10})$/i);
    if (olm) { showView('home'); showOrderLink(olm[1].toUpperCase()); return; }

    if (accountRoute()) {
      /* Asking for the account page on a shop that has none is not an
         error, it is a shop without accounts: show the home page. */
      if (ACCT && ACCT.enabled()) {
        renderAccount(); showView('account'); window.scrollTo(0, 0); return;
      }
      /* BUILD 100 · in the app, the Account tab of a shop without accounts:
         help and chat, the orders, and installing the app. */
      if (appMode() && ACCT && typeof ACCT.renderAppAccount === 'function' && $('#accountBody')) {
        ACCT.renderAppAccount($('#accountBody')); showView('account'); window.scrollTo(0, 0); return;
      }
      showView('home'); return;
    }
    /* BUILD 100 · the Orders tab, /orders: signed in, the customer's
       orders (the account's own page); otherwise how to open an order
       from the link in its emails, and, where there are accounts, signing
       in to see them all. Nothing from the order links is kept here. */
    if (h === 'orders' && ACCT && typeof ACCT.renderOrdersTab === 'function' && $('#accountBody')) {
      ACCT.renderOrdersTab($('#accountBody')); showView('account'); window.scrollTo(0, 0); return;
    }
    if (h === 'faq') {
      /* The FAQ has its own address so it can be linked to and found, but
         it lives on the home page: send them there and scroll to it. */
      showView('home');
      var f = $('#faq');
      if (f && !f.classList.contains('hide')) {
        setTimeout(function () { f.scrollIntoView({ behavior: 'smooth' }); }, 60);
      } else {
        window.scrollTo(0, 0);
      }
      return;
    }
    if (h === 'wishlist') {
      mode = 'wishlist'; filterCat = 'All'; searchTerm = '';
      var si = $('#shopSearch'); if (si) si.value = '';
      updateShopTitle(); renderChips(); renderGrid(); showView('shop'); window.scrollTo(0, 0); return;
    }
    var sm = h.match(/^shop(?:\/(.+))?$/);
    if (sm) {
      mode = 'shop';
      filterCat = sm[1] ? decodeURIComponent(sm[1]) : 'All';
      if (ALLCATS.indexOf(filterCat) === -1 && filterCat !== 'All') filterCat = 'All';
      updateShopTitle(); renderChips(); renderGrid(); showView('shop'); window.scrollTo(0, 0); return;
    }
    showView('home');
    /* BUILD 100 · in the app, Home is a new page like any other: at the
       top (Back still returns to its place: backTo). */
    if (appMode()) window.scrollTo(0, 0);
  }

  // ------------------------------------------------------- build 100 · the app's feel
  /* The customer app (Settings > Shop app on): assets/app-window.js and
     assets/shop-app.js mark the page with vbp-app-on. With the switch off
     everything here stands aside, and the shop moves as it did in build
     99: every page starts at the top. */
  function appMode() {
    return document.documentElement.classList.contains('vbp-app-on');
  }
  function manualScroll() {
    try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) {}
  }

  /* EACH PAGE KEEPS ITS PLACE. "Going back from a product returns to the
     same place in the grid. Only a new page starts at the top." The place
     is kept with the page's own entry in the browser's history, as the
     customer leaves it, and put back when Back (or Forward) returns to
     it, or when the page is loaded again. A new page still starts at the
     top (route_). */
  function keepPlace() {
    if (!appMode()) return;
    manualScroll();
    try {
      var st = history.state && typeof history.state === 'object' ? history.state : {};
      history.replaceState(Object.assign({}, st, { vbpY: Math.round(window.scrollY || 0) }), '');
    } catch (e) { /* the page starts at the top, as before */ }
  }
  /* A page refreshed, or returned to after the app was put away: Chrome
     does not keep a change made to the page's history entry while the
     page is being left, so the place is also put in this window's own
     session store (sessionStorage, which goes when the window is closed):
     the address and how far down, nothing else, and never for an order's
     or the account's pages. It is read once, and only when the page is
     loaded again (reload, Back or Forward), never for a new visit. */
  var PLACE = 'vbp_place';
  function privatePath(p) {
    var r = String(p || '').indexOf(BASE) === 0 ? String(p).slice(BASE.length) : String(p || '');
    return /^\/?(order|account|gift|orders)(\/|$)/.test(r);
  }
  function keepPlaceAway() {
    if (!appMode()) return;
    keepPlace();
    if (privatePath(location.pathname)) return;
    try { sessionStorage.setItem(PLACE, JSON.stringify({ p: location.pathname, y: Math.round(window.scrollY || 0) })); } catch (e) {}
  }
  function placeFromAway() {
    var memo = null, kind = '';
    try { memo = JSON.parse(sessionStorage.getItem(PLACE) || 'null'); sessionStorage.removeItem(PLACE); } catch (e) { return 0; }
    try {
      var nav = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null;
      kind = nav ? nav.type : '';
    } catch (e) {}
    if (kind !== 'reload' && kind !== 'back_forward') return 0;
    return memo && memo.p === location.pathname && typeof memo.y === 'number' && memo.y > 0 ? memo.y : 0;
  }
  var placeBackOnce = false;
  function backTo(firstDrawing) {
    if (!appMode()) return;
    if (firstDrawing) { if (placeBackOnce) return; placeBackOnce = true; }
    var st = history.state;
    var y = st && typeof st === 'object' && typeof st.vbpY === 'number' && st.vbpY > 0 ? st.vbpY : 0;
    if (firstDrawing) { var away = placeFromAway(); if (!y) y = away; }
    if (!y) return;
    /* At once, not with the page's smooth scrolling: the customer is
       put back where they were, not shown the way there. */
    var put = function () {
      try { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, y); }
    };
    put();
    if (window.requestAnimationFrame) window.requestAnimationFrame(put);
    setTimeout(put, 150);
  }

  /* THE TABS (index.html, #appTabs). styles.css shows them only with the
     app on, on a phone or in the installed app on a touch screen. The tab
     of the page shown is marked for screen readers (aria-current) and to
     the eye by a gold dot and heavier words, not by colour alone. The
     Wishlist tab follows the shop's wishlist setting. */
  function tabFor(h) {
    if (h === '' || h === 'faq') return 'home';
    if (/^(shop|product|compare)(\/|$)/.test(h)) return 'shop';
    if (h === 'wishlist' || /^account\/giftlist(\/|$)/.test(h)) return 'wishlist';
    if (h === 'orders' || /^order\//.test(h) || /^account\/orders(\/|$)/.test(h)) return 'orders';
    if (/^account(\/|$)/.test(h)) return 'account';
    return '';
  }
  function markTab(h) {
    var bar = $('#appTabs');
    if (!bar) return;
    var t = tabFor(String(h || ''));
    tabMoved = tabShown !== null && t !== tabShown;
    tabShown = t;
    $all('a[data-tab]', bar).forEach(function (a) {
      if (a.getAttribute('data-tab') === t) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    var w = bar.querySelector('a[data-tab="wishlist"]');
    if (w) w.classList.toggle('hide', SHOP && SHOP.wishlist === false);
  }
  /* THE FILTER SHEET. On a phone in the app, styles.css hides the shop's
     filters and sort in the toolbar and shows one button instead. The
     button moves those same controls into a sheet, and closing the sheet
     puts them back where they were, so each keeps everything it does
     (the grid redraws as they change, as before). The button carries
     the number of filters chosen. With the switch off, none of this is
     seen or used. */
  var refineHome = null;
  function refineCount() {
    return (filterColor !== 'All' ? 1 : 0) + (filterSize !== 'All' ? 1 : 0) + (inStockOnly ? 1 : 0);
  }
  function paintRefine() {
    var btn = $('#refineBtn'), badge = $('#refineN');
    if (!btn || !badge) return;
    var n = refineCount();
    badge.textContent = n ? String(n) : '';
    badge.classList.toggle('hide', !n);
    btn.setAttribute('aria-label', n ? 'Filter and sort, ' + n + (n === 1 ? ' filter' : ' filters') + ' chosen'
                                     : 'Filter and sort');
  }
  function openRefine() {
    var sheet = $('#refineSheet'), body = $('#refineBody'), inner = $('.toolbar-inner');
    if (!sheet || !body || !inner || sheet.classList.contains('open')) return;
    var parts = [];
    $all('.filters, .toolbar-end', inner).forEach(function (n) { if (n.parentNode === inner) parts.push(n); });
    refineHome = parts.map(function (n) { return { node: n, next: n.nextSibling }; });
    parts.forEach(function (n) { body.appendChild(n); });
    sheet.classList.add('open');
    document.body.style.overflow = 'hidden';
    $('#refineBtn').setAttribute('aria-expanded', 'true');
    setTimeout(function () { var x = $('#refineClose'); if (x && sheet.classList.contains('open')) x.focus(); }, 60);
  }
  function closeRefine() {
    var sheet = $('#refineSheet'), inner = $('.toolbar-inner');
    if (!sheet || !sheet.classList.contains('open')) return;
    /* Closed from inside the sheet (Done, Close, Escape): the keyboard
       goes back to the button. Closed some other way, focus stays put. */
    var was = document.activeElement;
    var focusBack = !was || was === document.body || sheet.contains(was);
    sheet.classList.remove('open');
    document.body.style.overflow = '';
    (refineHome || []).forEach(function (h) {
      if (!inner) return;
      if (h.next && h.next.parentNode === inner) inner.insertBefore(h.node, h.next);
      else inner.appendChild(h.node);
    });
    refineHome = null;
    var btn = $('#refineBtn');
    if (btn) {
      btn.setAttribute('aria-expanded', 'false');
      if (focusBack && btn.offsetParent !== null) btn.focus();
    }
    paintRefine();
  }
  function initRefine() {
    var btn = $('#refineBtn'), sheet = $('#refineSheet');
    if (!btn || !sheet) return;
    btn.addEventListener('click', openRefine);
    var x = $('#refineClose'); if (x) x.addEventListener('click', closeRefine);
    var done = $('#refineDone'); if (done) done.addEventListener('click', closeRefine);
    sheet.addEventListener('click', function (e) { if (e.target === sheet) closeRefine(); });
    /* The keyboard stays inside the sheet while it is open. */
    sheet.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab') return;
      var f = $all('button, select, input, a[href]', sheet).filter(function (n) {
        return !n.disabled && n.offsetParent !== null;
      });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    window.addEventListener('vbp-app-mode', closeRefine);
    paintRefine();
  }

  /* While a box is being typed in, the tabs step aside, so the phone's
     keyboard does not push them up over what is being typed. */
  function textField(n) {
    if (!n || !n.tagName) return false;
    if (n.isContentEditable) return true;
    var t = n.tagName.toLowerCase();
    if (t === 'textarea') return true;
    /* A list (select) and the date and time boxes open the phone's own
       picker, not its keyboard, and the tabs stay. */
    return t === 'input' && !/^(button|submit|reset|checkbox|radio|range|color|file|image|hidden|date|datetime-local|month|time|week)$/i.test(n.type || 'text');
  }
  function watchTyping() {
    document.addEventListener('focusin', function (e) {
      if (textField(e.target)) document.body.classList.add('vbp-typing');
    });
    document.addEventListener('focusout', function () {
      setTimeout(function () {
        if (!textField(document.activeElement)) document.body.classList.remove('vbp-typing');
      }, 0);
    });
  }

  // ------------------------------------------------------------------ header / scroll
  function updateHeader() {
    var hd = $('#header'); if (!hd) return;
    var onHome = document.body.classList.contains('on-home');
    var scrolled = window.scrollY > 60;
    if (onHome && !scrolled) { hd.classList.add('transparent'); hd.classList.remove('solid'); }
    else { hd.classList.remove('transparent'); hd.classList.add('solid'); }
    var tt = $('#toTop'); if (tt) tt.classList.toggle('show', window.scrollY > 600);
  }

  // ------------------------------------------------------------------ hero slider
  function initHero() {
    var slides = $all('.hero-slide'); var dots = $('#heroDots');
    if (!slides.length) return;
    var cur = 0;
    if (dots) {
      slides.forEach(function (_, i) {
        var b = el('button'); if (i === 0) b.className = 'active';
        b.setAttribute('aria-label', 'Slide ' + (i + 1));
        b.addEventListener('click', function () { go(i); });
        dots.appendChild(b);
      });
    }
    function go(n) {
      slides[cur].classList.remove('active');
      if (dots) dots.children[cur].classList.remove('active');
      cur = (n + slides.length) % slides.length;
      slides[cur].classList.add('active');
      if (dots) dots.children[cur].classList.add('active');
    }
    if (slides.length > 1) {
      var t = setInterval(function () { if (!document.hidden) go(cur + 1); }, 6500);
      window.addEventListener('beforeunload', function () { clearInterval(t); });
    }
  }

  // ------------------------------------------------------------------ search overlay
  function openSearch() { $('#searchOverlay').classList.add('open'); setTimeout(function () { $('#soInput').focus(); }, 80); }
  function closeSearch() { var o = $('#searchOverlay'); if (o) o.classList.remove('open'); }
  function runOverlaySearch(term) {
    var host = $('#soResults'); var t = term.toLowerCase().trim();
    if (!t) { host.innerHTML = ''; return; }
    var res = collapseVariants(PRODUCTS.filter(function (p) {
      if (!onShelf(p)) return false;
      return p.name.toLowerCase().indexOf(t) > -1 || p.category.toLowerCase().indexOf(t) > -1 ||
        (p.sku && p.sku.toLowerCase().indexOf(t) > -1);
    }), true).filter(function (p) { return p.available || SHOP.showOutOfStock; }).slice(0, 8);
    host.innerHTML = '';
    if (!res.length) { host.innerHTML = '<div class="so-result"><span class="nm serif">No matches</span></div>'; return; }
    res.forEach(function (p) {
      var r = el('div', 'so-result');
      r.innerHTML = '<span><span class="nm serif">' + esc(p.name) + '</span> &nbsp;<span style="opacity:.6;font-size:12px;letter-spacing:.1em">' + esc(p.category) + '</span></span><span class="px serif">' + esc(priceOf(p).nowText) + '</span>';
      r.addEventListener('click', function () { closeSearch(); openProduct(p.sku); });
      host.appendChild(r);
    });
  }

  // ------------------------------------------------------------------ mobile menu
  function openMobile() { $('#mobileMenu').classList.add('open'); document.body.style.overflow = 'hidden'; }
  function closeMobile() { var m = $('#mobileMenu'); if (m) m.classList.remove('open'); document.body.style.overflow = ''; }

  // (newsletter now writes to the subscribers table; see initNewsletter below)

  // ------------------------------------------------------------------ reveal animations
  var revObserver;
  function observeReveals() {
    if (!('IntersectionObserver' in window)) { $all('.reveal').forEach(function (e) { e.classList.add('in'); }); return; }
    if (!revObserver) {
      revObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('in'); revObserver.unobserve(en.target); } });
      }, { threshold: 0.12 });
    }
    $all('.reveal:not(.in)').forEach(function (e) { revObserver.observe(e); });
  }

  // ------------------------------------------------------------------ carousels
  function initCarousels() {
    $all('.carousel').forEach(function (car) {
      var track = $('.carousel-track', car);
      var prev = $('.car-btn.prev', car), next = $('.car-btn.next', car);
      function step() { return Math.max(track.clientWidth * 0.8, 260); }
      if (prev) prev.addEventListener('click', function () { track.scrollBy({ left: -step(), behavior: 'smooth' }); });
      if (next) next.addEventListener('click', function () { track.scrollBy({ left: step(), behavior: 'smooth' }); });
    });
  }

  // ------------------------------------------------------------------ icons
  function waIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M.057 24l1.687-6.163a11.867 11.867 0 01-1.587-5.946C.16 5.335 5.495 0 12.05 0a11.817 11.817 0 018.413 3.488 11.824 11.824 0 013.48 8.414c-.003 6.557-5.338 11.892-11.893 11.892a11.9 11.9 0 01-5.688-1.448L.057 24zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"/></svg>';
  }
  /* The live chat's own bubble (index.html, #chatFab), for Enquire. */
  function chatIcon() {
    return '<svg class="ic-chat" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z"/></svg>';
  }
  function heartIcon() { return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.84 4.61a5.5 5.5 0 00-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 00-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 000-7.78z"/></svg>'; }

  // ------------------------------------------------------------------ sample data (preview only)
  var SAMPLE = [
    { name: 'Sussex Tailored Shirt', sku: 'MF-SUCO-BK-M', category: "Men's Fashion", price: 680, size: 'M', color: 'Black', material: 'Cotton', available: true },
    { name: 'Aurelia Silk Blouse', sku: 'WF-AUSI-CR-S', category: "Women's Fashion", price: 920, size: 'S', color: 'Cream', material: 'Silk', available: true },
    { name: 'Monaco Leather Loafers', sku: 'SH-MOLE-TN-42', category: 'Shoes', price: 1450, size: '42', color: 'Tan', material: 'Leather', available: true },
    { name: 'Structured Leather Tote', sku: 'BG-STTO-NV-OS', category: 'Bags', price: 1180, size: 'One size', color: 'Navy', material: 'Leather', available: false },
    { name: 'Gilt Chain Necklace', sku: 'AC-GICH-GD-OS', category: 'Accessories', price: 340, size: '', color: 'Gold', material: 'Brass', available: true },
    { name: 'Riviera Linen Trousers', sku: 'MF-RILI-BG-32', category: "Men's Fashion", price: 740, size: '32', color: 'Beige', material: 'Linen', available: true },
    { name: 'Celeste Wrap Dress', sku: 'WF-CEWR-EM-M', category: "Women's Fashion", price: 980, size: 'M', color: 'Emerald', material: 'Viscose', available: true },
    { name: 'Heritage Suede Belt', sku: 'AC-HESU-BR-L', category: 'Accessories', price: 290, size: 'L', color: 'Brown', material: 'Suede', available: true },
    { name: 'Astoria Cashmere Knit', sku: 'WF-ASCA-CM-M', category: "Women's Fashion", price: 1120, size: 'M', color: 'Camel', material: 'Cashmere', available: true },
    { name: 'Carter Oxford Shoes', sku: 'SH-CAOX-BK-43', category: 'Shoes', price: 1390, size: '43', color: 'Black', material: 'Leather', available: true },
    { name: 'Mirren Pleated Skirt', sku: 'WF-MIPL-NV-S', category: "Women's Fashion", price: 760, size: 'S', color: 'Navy', material: 'Wool', available: true },
    { name: 'Belmont Wool Blazer', sku: 'MF-BEWO-NV-L', category: "Men's Fashion", price: 1680, size: 'L', color: 'Navy', material: 'Wool', available: true }
  ];

  // ------------------------------------------------------------------ init
  /* THE PHILOSOPHY BAND'S PHOTO. The band is half photo, half navy text.
     The photo is the one uploaded in Settings > Homepage > Philosophy band
     or, failing that, a file called images/editorial-1.jpg -- which no shop
     had been asked to supply. Where neither was there, the photo half was an
     empty block: on a phone, 400px of blank between the new arrivals and the
     text. So the photo is tried, and if it does not load its half is taken
     away and the text band stands on its own.

     Called once with no address (the file), and again with the uploaded one
     when the homepage settings arrive. Each try remembers what it was for,
     so a slow failure on the file cannot hide an upload that arrived after. */
  function checkEditorialPhoto(uploaded) {
    $all('.ed-img').forEach(function (box) {
      if (uploaded) box.style.backgroundImage = "url('" + uploaded + "')";
      var m = /url\(['"]?([^'")]+)['"]?\)/.exec(box.style.backgroundImage || '');
      if (!m) { box.classList.add('no-photo'); return; }
      var want = m[1];
      box._photo = want;
      box.classList.remove('no-photo');
      var probe = new Image();
      probe.onerror = function () { if (box._photo === want) box.classList.add('no-photo'); };
      probe.src = want;
    });
  }

  function bindStatic() {
    checkEditorialPhoto();
    $all('[data-go-home]').forEach(function (e) { e.addEventListener('click', goHome); });
    $all('[data-go-shop]').forEach(function (e) { e.addEventListener('click', function () { goShop('All'); }); });
    $all('[data-discover]').forEach(function (e) {
      e.addEventListener('click', function () { discoverRow(e.getAttribute('data-discover')); });
    });
    $all('[data-scroll]').forEach(function (e) {
      e.addEventListener('click', function () {
        var id = e.getAttribute('data-scroll');
        var t = document.getElementById(id);
        /* These point at bands on the home page, so from anywhere else we
           go home first and scroll once it is drawn. */
        if (currentRoute()) {
          go('');
          setTimeout(function () { if (t) t.scrollIntoView({ behavior: 'smooth' }); }, 60);
        } else if (t) t.scrollIntoView({ behavior: 'smooth' });
      });
    });
    $('#menuBtn').addEventListener('click', openMobile);
    $('#mmClose').addEventListener('click', closeMobile);
    $('#searchBtn').addEventListener('click', openSearch);
    $('#soClose').addEventListener('click', closeSearch);
    $('#wishBtn').addEventListener('click', function () { go('wishlist'); });
    var cb = $('#cartBtn');
    if (cb) cb.addEventListener('click', openCart);
    $('#soInput').addEventListener('input', function () { runOverlaySearch(this.value); });
    $('#toTop').addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
    $('#lbClose').addEventListener('click', closeLightbox);
    $('#lightbox').addEventListener('click', function (e) { if (e.target === this) closeLightbox(); });
    $('#qv').addEventListener('click', function (e) { if (e.target === this) closeQuickView(); });

    var ss = $('#shopSearch');
    if (ss) ss.addEventListener('input', function () { searchTerm = this.value; renderGrid(); });
    var sel = $('#sortSelect');
    if (sel) sel.addEventListener('change', function () { sortBy = this.value; renderGrid(); });
    var fc = $('#filterColor');
    if (fc) fc.addEventListener('change', function () { filterColor = this.value; renderGrid(); });
    var fz = $('#filterSize');
    if (fz) fz.addEventListener('change', function () { filterSize = this.value; renderGrid(); });
    var fst = $('#filterStock');
    if (fst) fst.addEventListener('change', function () { inStockOnly = this.checked; renderGrid(); });
    initRefine();

    var srb = $('#siteReviewBtn');
    if (srb) srb.addEventListener('click', function () {
      if (!reviewsOpen()) return;
      openReviewForm(null);
    });
    var rvm = $('#reviewModal');
    if (rvm) rvm.addEventListener('click', function (e) { if (e.target === this) closeReviewModal(); });
    var odm = $('#orderModal');
    if (odm) odm.addEventListener('click', function (e) { if (e.target === this) closeOrderForm(); });
    var ctm = $('#cartModal');
    if (ctm) ctm.addEventListener('click', function (e) { if (e.target === this) closeCart(); });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeSearch(); closeMobile(); closeQuickView(); closeLightbox(); closeReviewModal(); closeOrderForm(); closeCart(); closeRefine(); }
    });

    // WhatsApp / email / Instagram links
    bindWa();
    bindEmailIg();

    // year
    var y = $('#year'); if (y) y.textContent = YEAR;
  }

  /* VAULTIQUE REWARDS (Settings > Shopping). With it on and customer
     accounts open, the homepage band leads to the customer's account,
     where their points are; otherwise it is the WhatsApp message it
     always was. */
  function rewardsLive() {
    return !!SHOP.rewardsOnline && !!ACCT && ACCT.enabled();
  }
  function paintRewards() {
    if (window.VBP_REWARDS) window.VBP_REWARDS.enabled = !!SHOP.rewardsOnline;
    var b = $('#rewards .btn');
    if (!b) return;
    if (rewardsLive()) {
      if (!b.getAttribute('data-rw')) {
        b.setAttribute('data-rw', '1');
        b.addEventListener('click', function (e) {
          if (!rewardsLive()) return;
          e.preventDefault();
          /* Build 86: straight to Rewards & membership, once signed in. */
          go(ACCT.signedIn() ? 'account/rewards' : 'account');
        });
      }
      b.removeAttribute('target');
      b.href = pathFor(ACCT.signedIn() ? 'account/rewards' : 'account');
      b.textContent = (ACCT.signedIn() ? 'See my rewards' : 'Sign in to see your rewards');
    } else if (b.getAttribute('data-wa') != null) {
      b.href = waGeneral(b.getAttribute('data-wa') || '');
      b.textContent = 'Join the rewards programme';
    }
  }

  function bindWa() {
    $all('[data-wa]').forEach(function (a) { a.href = waGeneral(a.getAttribute('data-wa') || ''); });
    $all('[data-enquire]').forEach(function (a) {
      enquireLink(a, { kind: a.getAttribute('data-enquire') || 'enquireShop', num: enquiryNumber() });
    });
    paintRewards();
    $all('[data-wa-enq]').forEach(function (a) { a.href = waEnquiry(a.getAttribute('data-wa-enq') || ''); });
    /* The chat panel needs the same number, and it is a separate file
       with no way to reach these settings. It has always looked for this
       and nothing ever set it, so it fell back to reading a wa.me link
       off whatever page happened to be showing one — and on a page
       showing none, the handover to WhatsApp simply disappeared.

       Refreshed here rather than set once, because this runs after the
       contact settings land and again whenever they change. */
    window.VBP_CHAT_CONTACT = { orderNumber: orderNumber(), whatsapp: orderNumber() };
  }
  function bindEmailIg() {
    $all('[data-email]').forEach(function (a) {
      var addr = a.getAttribute('data-email') || EMAIL;
      a.href = 'mailto:' + addr;
      if (a.hasAttribute('data-email-text')) a.textContent = addr;
    });
    /* [data-ig] links only make sense when there is a handle behind them.
       One used to sit in the footer with a WhatsApp address as its
       fallback, which is where a customer went if no handle was set. */
    var ig = (CONTACT && CONTACT.instagram) || IG_HANDLE;
    var igUrl = (CT && ig) ? CT.socialUrl('instagram', ig) : '';
    $all('[data-ig]').forEach(function (a) {
      if (igUrl) { a.href = igUrl; a.classList.remove('hide'); }
      else { a.removeAttribute('href'); a.classList.add('hide'); }
    });
  }

  // apply admin-editable content over the default page (every field optional)
  function setText(sel, val) { if (val == null || val === '') return; var e = $(sel); if (e) e.textContent = val; }
  function applyContent(c) {
    if (!c) c = {};
    /* c.announce, the retired Site Content tab's strip: applyAnnounce. */
    if (c.hero) {
      setText('#heroEyebrow', c.hero.eyebrow);
      setText('#heroTitle', c.hero.title);
      setText('#heroTitleEm', c.hero.titleEm);
      setText('#heroSub', c.hero.subtitle);
      if (Array.isArray(c.hero.images)) {
        ['#heroPhoto1', '#heroPhoto2', '#heroPhoto3'].forEach(function (id, i) {
          var e = $(id); if (e && c.hero.images[i]) e.style.backgroundImage = "url('" + c.hero.images[i] + "')";
        });
      }
    }
    if (c.story) { setText('#storyHeading', c.story.heading); setText('#storyP1', c.story.p1); setText('#storyP2', c.story.p2); }
    if (Array.isArray(c.values)) {
      $all('#valuesGrid .trust-cell').forEach(function (cell, i) {
        var v = c.values[i]; if (!v) return;
        var t = cell.querySelector('.t'), s = cell.querySelector('.s');
        if (t && v.t) t.textContent = v.t; if (s && v.s) s.textContent = v.s;
      });
    }
    /* Testimonials used to be written into the grid here and then wiped a
       moment later, because renderSiteReviews clears it and rebuilds from
       the reviews customers actually left. They are drawn there now, after
       the real ones. Settings > Homepage owns them. */
    if (Array.isArray(c.testimonials) && !HOME_TESTIMONIALS.length) {
      HOME_TESTIMONIALS = c.testimonials.filter(function (t) { return t && t.quote; });
    }
    /* Moved to Settings > Payments. Still read so a shop that has not
       opened that section keeps the list it already had;
       applyPaymentSettings runs afterwards and wins. */
    if (Array.isArray(c.payments) && c.payments.length) {
      var pr = $('#payRow'); if (pr) pr.innerHTML = c.payments.map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('');
    }
    /* These four moved to Settings > Contact & Social. They are still read
       here so a shop that has not opened that section yet keeps the numbers
       it already had; applyContactSettings runs afterwards and wins. */
    if (c.waShop) { WA_SHOP = String(c.waShop).replace(/[^0-9]/g, ''); setText('#waShopNum', c.waShop); }
    if (c.waEnquiry) { WA_ENQUIRY = String(c.waEnquiry).replace(/[^0-9]/g, ''); setText('#waEnqNum', c.waEnquiry); }
    if (c.email) EMAIL = c.email;
    if (c.ig) IG_HANDLE = String(c.ig).replace(/^@/, '');
    /* The care panels used to be filled from here, and three of them had
       no other home at all. They are Settings > Customer Care's now, and
       a shop that has written none of its own still gets the four the
       site came with. */
    if (c.rewards) { setText('#rewardsTitle', c.rewards.title); setText('#rewardsBody', c.rewards.body); }
    if (Array.isArray(c.lookImages)) {
      for (var li = 0; li < 6; li++) {
        var le = $('#look' + (li + 1));
        if (le && c.lookImages[li]) le.style.backgroundImage = "url('" + c.lookImages[li] + "')";
      }
    }
    bindWa();
    bindEmailIg();
  }


  /* THE MAP IN THE VISIT PANEL.

     THE OWNER: "the red location icon should be where the store is
     currently listed. If 10 places are listed, it should show exactly
     those places." It used to be a map of the word "Zambia", so the pin sat
     in the middle of the country whatever the address said.

     Now it is drawn from the places in Settings > General -- the main
     address and any other shop locations -- whose positions the admin
     looks up when they are saved (mapPoints):
       - one place: Google's map, pinned on exactly that spot;
       - several: an OpenStreetMap map with a red pin on each and every
         one, zoomed to fit them all, each pin naming its shop;
       - none looked up yet (a shop that has not saved General since this
         build): Google's map, searching for the address as written, which
         still puts the pin on the shop rather than on the country. */
  var LEAFLET_JS = '/assets/vendor/leaflet-1.9.4/leaflet.js';     // assets/vendor/README.txt
  var LEAFLET_CSS = '/assets/vendor/leaflet-1.9.4/leaflet.css';
  function applyVisitMap(s) {
    var frame = $('#visitMap');
    if (!frame) return;
    var pts = (Array.isArray(s.mapPoints) ? s.mapPoints : []).filter(function (p) {
      return p && isFinite(Number(p.lat)) && isFinite(Number(p.lng));
    });
    if (pts.length > 1) { drawManyPins(frame, pts); return; }
    if (frame.tagName !== 'IFRAME') {             // was several, now one or none
      var f = document.createElement('iframe');
      f.id = 'visitMap'; f.loading = 'lazy'; f.referrerPolicy = 'no-referrer-when-downgrade';
      frame.parentNode.replaceChild(f, frame);
      frame = f;
    }
    var q = pts.length === 1 ? pts[0].lat + ',' + pts[0].lng
      : [String(s.address || '').replace(/\s*\n\s*/g, ', '), s.city, s.country].filter(Boolean).join(', ');
    if (!q) return;
    frame.src = 'https://www.google.com/maps?q=' + encodeURIComponent(q) + '&z=15&output=embed';
    frame.title = 'Map: ' + (pts.length === 1 ? pts[0].name : q);
  }
  function drawManyPins(frame, pts) {
    var box = el('div', 'visit-pins');
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Map of our ' + pts.length + ' locations');
    frame.parentNode.replaceChild(box, frame);
    box.id = 'visitMap';
    function draw() {
      var L = window.L;
      if (!L) return;
      var map = L.map(box, { scrollWheelZoom: false });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '&copy; OpenStreetMap contributors'
      }).addTo(map);
      var pin = L.divIcon({ className: 'visit-pin', iconSize: [28, 38], iconAnchor: [14, 37], popupAnchor: [0, -32],
        html: "<svg viewBox='0 0 24 32' width='28' height='38' aria-hidden='true'><path d='M12 0C5.4 0 0 5.3 0 11.9 0 20.8 12 32 12 32s12-11.2 12-20.1C24 5.3 18.6 0 12 0z' fill='#d93025'/><circle cx='12' cy='12' r='4.5' fill='#7a1b12'/></svg>" });
      var bounds = [];
      pts.forEach(function (p) {
        var at = [Number(p.lat), Number(p.lng)];
        bounds.push(at);
        L.marker(at, { icon: pin, title: p.name, alt: p.name }).addTo(map)
          .bindPopup('<b>' + esc(p.name) + '</b><br>' + esc(p.address || ''));
      });
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
    if (window.L) { draw(); return; }
    if (!document.querySelector('link[href="' + LEAFLET_CSS + '"]')) {
      var css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = LEAFLET_CSS;
      document.head.appendChild(css);
    }
    var js = document.createElement('script');
    js.src = LEAFLET_JS; js.onload = draw;
    document.head.appendChild(js);
  }

  // Put Settings > General on the page. Runs after applyContent, so where the
  // two ever overlapped it is General that has the last word.
  function applySettings() {
    MONEY = null;                   // currency or pricing may just have changed
    var s = SETTINGS;

    if (s.tagline) setText('#footTagline', s.tagline);

    // Location: the address when there is one, otherwise city and country.
    var place = [];
    if (s.address) place.push(s.address.replace(/\s*\n\s*/g, ', '));
    else {
      if (s.city) place.push(s.city);
      if (s.country) place.push(s.country);
    }
    var placeLine = place.join(' · ');
    if (placeLine) {
      setText('#locVal', placeLine);
      setText('#footLocation', s.city && s.country ? s.city + ', ' + s.country : placeLine);
    }
    /* Any other shops listed in Settings > General, one to a line under
       the main address. */
    var others = (Array.isArray(s.locations) ? s.locations : []).filter(function (l) { return l && (l.name || l.address); });
    var locEl = $('#locVal');
    if (locEl && others.length) {
      locEl.innerHTML = esc(placeLine) + others.map(function (l) {
        return '<br>' + esc(l.name || '') + (l.name && l.address ? ' · ' : '') + esc(l.address || '');
      }).join('');
    }
    applyVisitMap(s);

    /* Two timetables, and they are not the same question. Trading hours
       say when the shop is open; support hours say when somebody answers
       WhatsApp. The site used to show one row that quietly became the
       other, so a shop whose support ran later than its doors had no way
       to say so.

       The second row only appears when the two actually differ. Printing
       the same line twice under two headings tells a customer nothing and
       makes them read it twice to find that out. */
    if (FMT && s.businessHours) {
      var trading = FMT.summariseHours(s.businessHours);
      if (trading) {
        setText('#footHours', trading);
        writeHours('#hoursVal', trading, FMT.openState(s.businessHours, s.timezone));
      }
    }

    var supportRow = $('#supportRow');
    var support = (CONTACT && CONTACT.supportHoursOverride && CONTACT.supportHours)
      ? CONTACT.supportHours : null;
    if (supportRow) {
      var supportLine = (support && FMT) ? FMT.summariseHours(support) : '';
      if (supportLine) {
        writeHours('#supportVal', supportLine, FMT.openState(support, s.timezone));
        supportRow.classList.remove('hide');
      } else {
        supportRow.classList.add('hide');
      }
    }

    /* The title and the description used to be assembled here. They are
       Settings > SEO's now — it falls back to exactly this when nothing
       has been written there, so the wording is unchanged, but only one
       place decides it and the two cannot drift apart. */
  }


  // Settings > Contact & Social on the page: the numbers, the addresses,
  // the social icons and the directions link.
  function applyContactSettings() {
    if (!CT) return;
    var c = CONTACT || {};

    // Email. What customers see is the support address, falling back to
    // the business one, falling back to whatever Site Content had.
    var mail = c.supportEmail || c.email || EMAIL;
    if (mail) EMAIL = mail;

    // The numbers shown in the Visit panel, where they are set.
    if (c.orderNumber || c.whatsapp) setText('#waShopNum', c.orderNumber || c.whatsapp);
    if (c.enquiryNumber || c.orderNumber || c.whatsapp) {
      setText('#waEnqNum', c.enquiryNumber || c.orderNumber || c.whatsapp);
    }
    $all('[data-email][data-email-text]').forEach(function (a) { a.textContent = EMAIL; });

    // Phone, shown only when there is one.
    var phoneRow = $('#phoneRow'), phoneVal = $('#phoneVal');
    if (phoneRow && phoneVal) {
      var href = CT.telHref(c.phone);
      if (href) {
        phoneVal.href = href;
        phoneVal.textContent = c.phone;
        phoneRow.classList.remove('hide');
      } else {
        phoneRow.classList.add('hide');
      }
    }

    // Directions. A pasted Google link is used as it is; with none, the
    // address from General is searched for instead.
    var maps = $('#mapsLink');
    if (maps) {
      var where = [SETTINGS.address, SETTINGS.city, SETTINGS.country]
        .filter(Boolean).join(', ').replace(/\s*\n\s*/g, ', ');
      var url = CT.mapsUrl(c.mapsUrl, where);
      if (url) { maps.href = url; maps.classList.remove('hide'); }
      else { maps.classList.add('hide'); }
    }

    buildSocial(c);
  }

  /* The footer row of icons. Only the networks with a handle appear:
     an icon that goes nowhere, or somewhere unrelated, is worse than
     no icon at all. */
  function buildSocial(c) {
    var host = $('#footSocial');
    if (!host) return;
    host.innerHTML = '';

    function icon(paths) {
      return "<svg viewBox='0 0 24 24' aria-hidden='true'>" + paths + "</svg>";
    }
    function add(href, label, paths, opts) {
      var a = el('a');
      a.href = href;
      a.setAttribute('aria-label', label);
      if (opts && opts.blank) { a.target = '_blank'; a.rel = 'noopener'; }
      a.innerHTML = icon(paths);
      host.appendChild(a);
    }

    CT.SOCIALS.forEach(function (net) {
      var url = CT.socialUrl(net.id, c[net.id]);
      if (url) add(url, net.name, net.icon, { blank: true });
    });

    var wa = waEnquiry('I have an enquiry.');
    if (wa) add(wa, 'WhatsApp',
      "<path d='M12 2a10 10 0 00-8.6 15L2 22l5.2-1.4A10 10 0 1012 2zm0 18a8 8 0 01-4.1-1.1l-.3-.2-3.1.8.8-3-.2-.3A8 8 0 1112 20zm4.4-5.8c-.2-.1-1.4-.7-1.6-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.6.1a6.6 6.6 0 01-1.9-1.2 7.3 7.3 0 01-1.4-1.7c-.1-.3 0-.4.1-.5l.4-.5a1.8 1.8 0 00.3-.4.5.5 0 000-.5c0-.1-.6-1.4-.8-1.9s-.4-.4-.6-.4h-.5a1 1 0 00-.7.3 2.9 2.9 0 00-.9 2.2 5 5 0 001.1 2.7 11.5 11.5 0 004.4 3.9 8.3 8.3 0 001.5.5 3.5 3.5 0 001.6.1 2.6 2.6 0 001.7-1.2 2.1 2.1 0 00.1-1.2c0-.1-.2-.2-.4-.3z'/>",
      { blank: true });

    /* A filled envelope, not an outlined one: .foot-social svg fills every
       path, which turned the outline version into a solid square. */
    if (EMAIL) add('mailto:' + EMAIL, 'Email',
      "<path d='M2 6.5A2.5 2.5 0 014.5 4h15A2.5 2.5 0 0122 6.5v11a2.5 2.5 0 01-2.5 2.5h-15A2.5 2.5 0 012 17.5zm2.35-.4L12 12.35l7.65-6.25a.5.5 0 00-.15-.03h-15a.5.5 0 00-.15.03zM20 8.03l-7.63 6.23a.6.6 0 01-.74 0L4 8.03V17.5c0 .28.22.5.5.5h15c.28 0 .5-.22.5-.5z'/>");
  }

  // ---------------- website REST helpers ----------------
  function webBase() { return WEB.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/'; }
  function webHeaders(extra) {
    var h = { apikey: WEB.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + WEB.SUPABASE_ANON_KEY };
    if (extra) { for (var k in extra) h[k] = extra[k]; }
    return h;
  }
  /* The same REST endpoint the Supabase client would call, for the shops
     that never download it. A database function is addressed under rpc/,
     and unlike webPost the answer is wanted: place_order hands back the
     order's id and its reference. */
  function webRpc(name, args) {
    if (!WEB) return Promise.reject(new Error('not configured'));
    return fetch(webBase() + 'rpc/' + name, {
      method: 'POST',
      headers: webHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(args || {})
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(t || ('HTTP ' + r.status)); });
      return r.json();
    });
  }
  function webPost(table, obj) {
    if (!WEB) return Promise.reject(new Error('not configured'));
    return fetch(webBase() + table, {
      method: 'POST', headers: webHeaders({ 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
      body: JSON.stringify(obj)
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(t || ('HTTP ' + r.status)); });
      return true;
    });
  }

  // ---------------- stars + reviews ----------------

  /* Whether reviews appear, and whether new ones may be written.

     Both moved from Settings > Shopping to Settings > Reviews. A shop
     that never opens the new section, or that switched one off in the
     old one and has not saved the new one yet, keeps the answer it gave:
     the Reviews row wins only once it exists. */
  function reviewsShown() {
    if (REVIEW_ROW) return REVIEWSET.showReviews !== false;
    return SHOP.showReviews !== false;
  }
  function reviewsOpen() {
    if (!reviewsShown()) return false;
    if (REVIEW_ROW) return REVIEWSET.customerReviews !== false;
    return SHOP.customerReviews !== false;
  }
  /* The score and the count, which a shop can drop while still showing
     what people wrote. */
  function ratingsShown() { return reviewsShown() && REVIEWSET.showRatings !== false; }

  /* Whether a review of this rating publishes itself. The database asks
     the same question of the same settings before it accepts the row -
     this is only so the page can tell the customer the truth about what
     just happened. */
  function autoPublishes(rating) {
    if (!REVIEWSET.autoPublish) return false;
    return Number(rating) >= (Number(REVIEWSET.minAutoRating) || 1);
  }

  function starsHtml(rating, cls) {
    var r = Math.round(rating || 0), out = '';
    for (var i = 1; i <= 5; i++) out += '<span class="' + (i <= r ? 'on' : '') + '">\u2605</span>';
    return '<span class="' + (cls || 'stars') + '">' + out + '</span>';
  }
  function avgRating(list) { if (!list.length) return 0; var s = 0; list.forEach(function (r) { s += Number(r.rating) || 0; }); return s / list.length; }
  function reviewsFor(sku) { return REVIEWS.filter(function (r) { return r.sku === sku; }); }
  function siteReviews() { return REVIEWS.filter(function (r) { return !r.sku; }); }

  function renderSiteReviews() {
    var host = $('#testiGrid'); if (!host) return;
    var list = siteReviews();
    /* The score is a separate decision from the words: a shop may want
       what people wrote without a mark out of five on everything. */
    var avgEl = $('#reviewsAvg');
    if (avgEl) {
      avgEl.innerHTML = (ratingsShown() && list.length)
        ? starsHtml(avgRating(list), 'stars lg') + ' <span class="avg-n">' + avgRating(list).toFixed(1) + ' / 5 · ' + list.length + ' review' + (list.length > 1 ? 's' : '') + '</span>'
        : '';
      avgEl.classList[ratingsShown() && list.length ? 'remove' : 'add']('hide');
    }
    host.innerHTML = '';
    var quotes = HOME_TESTIMONIALS || [];
    if (!list.length && !quotes.length) {
      host.innerHTML = '<div class="reviews-empty"><p class="serif">No reviews yet</p><p>Be the first to share your experience.</p></div>';
      return;
    }
    list.slice(0, 6).forEach(function (r) {
      var d = el('div', 'testi reveal');
      var when = r.created_at ? formatDate(r.created_at) : '';
      d.innerHTML = '<div class="mark serif">&ldquo;</div><p>' + esc(r.comment || '') + '</p>' +
        (ratingsShown() ? starsHtml(r.rating) : '') +
        '<div class="who"><b>' + esc(r.name) + '</b>' + (r.verified ? ' · <span class="verified">Verified</span>' : '') +
        (when ? ' · <span class="when">' + esc(when) + '</span>' : '') + '</div>';
      host.appendChild(d);
    });

    /* The shop's own quotes fill whatever room is left. A review someone
       actually left is worth more than one the shop wrote down, so those
       come first and these never push one out. */
    quotes.slice(0, Math.max(0, 6 - Math.min(list.length, 6))).forEach(function (t) {
      var d = el('div', 'testi reveal');
      d.innerHTML = '<div class="mark serif">&ldquo;</div><p></p>' +
        '<div class="who"><b></b></div>';
      d.querySelector('p').textContent = t.quote || '';
      var who = d.querySelector('.who b');
      who.textContent = t.name || '';
      if (t.city) {
        d.querySelector('.who').appendChild(document.createTextNode(' \u00b7 ' + t.city));
      }
      host.appendChild(d);
    });
    observeReveals();
  }
  function renderProductReviews(sku) {
    var host = $('#prodReviews'); if (!host) return;
    var list = reviewsFor(sku), avg = avgRating(list);
    host.innerHTML =
      '<div class="pr-head"><div><div class="eyebrow">Reviews</div><h2 class="serif" style="font-size:clamp(24px,3.4vw,34px)">Customer reviews</h2></div>' +
      (reviewsOpen()
        ? (buyersReview() ? '<span class="pr-who" id="prWho"></span>'
                          : '<button class="btn btn-outline btn-sm" id="prWrite">Write a review</button>')
        : '') + '</div>' +
      (list.length
        ? (ratingsShown()
            ? '<div class="pr-avg">' + starsHtml(avg, 'stars lg') + ' <span class="avg-n">' + avg.toFixed(1) + ' / 5 · ' + list.length + ' review' + (list.length > 1 ? 's' : '') + '</span></div>'
            : '')
        : '<p class="pr-none">No reviews yet for this piece.' + (buyersReview() ? '' : ' Be the first to review it.') + '</p>') +
      '<div class="pr-list">' + list.map(function (r) {
        return '<div class="pr-item">' + (ratingsShown() ? starsHtml(r.rating) : '') + '<p>' + esc(r.comment || '') + '</p><div class="who"><b>' + esc(r.name) + '</b>' + (r.verified ? ' · <span class="verified">Verified buyer</span>' : '') + '</div></div>';
      }).join('') + '</div>';
    var w = $('#prWrite'); if (w) w.addEventListener('click', function () { openReviewForm(sku); });
    if (reviewsOpen() && buyersReview()) whoMayReview(sku, $('#prWho'));
  }
  /* BUILD 90 · "reviews only from customers who bought the piece, marked
     so" (the customer portal's plan). Settings > Reviews can open it to
     anyone again; the database holds the same rule either way
     (supabase-shopping.sql). */
  function buyersReview() { return REVIEWSET.whoReviews !== 'anyone'; }
  function whoMayReview(sku, slot) {
    if (!slot) return;
    function write(asBuyer) {
      slot.innerHTML = '';
      var b = el('button', 'btn btn-outline btn-sm');
      b.id = 'prWrite';
      b.type = 'button';
      b.textContent = 'Write a review';
      b.addEventListener('click', function () { openReviewForm(sku, asBuyer); });
      slot.appendChild(b);
    }
    function say(text, signIn) {
      slot.innerHTML = '';
      if (signIn) {
        slot.appendChild(document.createTextNode('Bought this piece? '));
        var a = el('a', 'pr-signin');
        a.href = pathFor('account');
        a.textContent = 'Sign in';
        a.addEventListener('click', function (e) { e.preventDefault(); go('account'); });
        slot.appendChild(a);
        slot.appendChild(document.createTextNode(' to review it.'));
        return;
      }
      slot.textContent = text;
    }
    if (!ACCT || !ACCT.enabled()) { say('Reviews are written by customers who bought the piece.'); return; }
    var c = webClient();
    if (!ACCT.signedIn() || !c) { say('', true); return; }
    say('');
    Promise.resolve(c.rpc('review_can', { p_sku: sku })).then(function (r) {
      if (r && r.error) {
        /* Before supabase-shopping.sql the database has no such question,
           and the review is written as it always was. */
        if (/PGRST202|Could not find the function/i.test(String(r.error.message || r.error.code || ''))) write(false);
        return;
      }
      var d = (r && r.data) || {};
      if (d.can) write(true);
      else if (d.why === 'already') say('You have reviewed this piece. Thank you.');
      else if (d.why === 'signin') say('', true);
      else say('Reviews are written by customers who bought this piece.');
    }, function () { say(''); });
  }
  function openReviewForm(sku, asBuyer) {
    var modal = $('#reviewModal'), body = $('#reviewBody'); if (!modal) return;
    body.innerHTML =
      '<button class="qv-close" id="rvClose" aria-label="Close">&times;</button>' +
      '<div class="c">' + (sku ? 'Your feedback' : 'Tell others about us') + '</div>' +
      '<h3 class="serif">' + (sku ? 'Write a review' : 'Review ' + shopName()) + '</h3>' +
      '<div class="rv-stars" id="rvStars">' + [1, 2, 3, 4, 5].map(function (i) { return '<span data-v="' + i + '">\u2605</span>'; }).join('') + '</div>' +
      '<label class="rv-lbl">Your name' +
        ((REVIEWSET.anonymous || asBuyer) ? '<span class="od-opt">optional</span>' : '') +
        '</label><input type="text" id="rvName" maxlength="60" autocomplete="name"' +
        (asBuyer ? ' placeholder="Your first name, if you leave this empty"' : '') + '>' +
      (asBuyer ? '<p class="rv-wait">Shown as a verified buyer: you bought this piece.</p>' : '') +
      '<label class="rv-lbl">Your review</label><textarea id="rvComment" maxlength="1000" rows="4"></textarea>' +
      /* Said before they write, not after they submit. Somebody who
         would rather not be read straight away should know that. */
      (REVIEWSET.autoPublish ? '' :
        '<p class="rv-wait">Reviews are read before they appear, so yours will not show ' +
        'straight away.</p>') +
      '<div class="rv-actions"><button class="btn btn-navy" id="rvSubmit">Submit review</button><span class="rv-msg" id="rvMsg"></span></div>';
    var rating = 5, stars = $all('#rvStars span');
    function paint() { stars.forEach(function (s, i) { s.classList.toggle('on', i < rating); }); }
    stars.forEach(function (s) { s.addEventListener('click', function () { rating = Number(s.getAttribute('data-v')); paint(); }); });
    paint();
    $('#rvClose').addEventListener('click', closeReviewModal);
    $('#rvSubmit').addEventListener('click', function () {
      var name = $('#rvName').value.trim(), comment = $('#rvComment').value.trim(), msg = $('#rvMsg');
      /* The table needs a name, so an unsigned review carries the word
         the shop chose rather than an empty one. */
      if (asBuyer) { submitAsBuyer(sku, rating, name, comment, msg); return; }
      if (!name && REVIEWSET.anonymous) name = REVIEWSET.anonymousLabel || 'A customer';
      if (!name) { msg.textContent = 'Please enter your name.'; msg.className = 'rv-msg err'; return; }
      if (!WEB) { msg.textContent = 'Reviews are not enabled yet.'; msg.className = 'rv-msg err'; return; }
      msg.textContent = 'Submitting…'; msg.className = 'rv-msg';

      /* Sent explicitly, and checked again by the database, which asks
         the same settings before it will accept a published one. */
      var live = autoPublishes(rating);
      var rec = { name: name, rating: rating, comment: comment, approved: live };
      if (sku) rec.sku = sku;

      webPost('reviews', rec).then(function () {
        if (live) {
          /* Only shown at once when it really did publish at once.
             Telling somebody their review is up when it is waiting is
             how they come back, not find it, and write again. */
          REVIEWS.unshift({ sku: sku || null, name: name, rating: rating, comment: comment,
                            verified: false, created_at: new Date().toISOString() });
          msg.textContent = 'Thank you! Your review is posted.';
          if (sku) renderProductReviews(sku); else renderSiteReviews();
        } else {
          msg.textContent = 'Thank you. We read every review before it appears, so yours ' +
                            'will show shortly.';
        }
        msg.className = 'rv-msg ok';
        setTimeout(closeReviewModal, live ? 1100 : 2200);
      }).catch(function (e) {
        /* Since build 76 the database limits how many reviews one
           connection can send in an hour; that is said as what it is. */
        msg.textContent = /Too many/i.test(String((e && e.message) || ''))
          ? 'Thank you, but that is a lot of reviews from here in a short time. Please try again later.'
          : 'Could not submit. Please try again.';
        msg.className = 'rv-msg err';
      });
    });
    modal.classList.add('open'); document.body.style.overflow = 'hidden';
  }
  function closeReviewModal() { var m = $('#reviewModal'); if (m) m.classList.remove('open'); document.body.style.overflow = ''; }
  /* A buyer's review: the database checks the purchase and marks it
     (review_by_buyer, supabase-shopping.sql). */
  function submitAsBuyer(sku, rating, name, comment, msg) {
    var c = webClient();
    if (!c) { msg.textContent = 'Please sign in again.'; msg.className = 'rv-msg err'; return; }
    msg.textContent = 'Submitting\u2026'; msg.className = 'rv-msg';
    Promise.resolve(c.rpc('review_by_buyer', { p_sku: sku, p_rating: rating, p_comment: comment, p_name: name }))
      .then(function (r) {
        var d = r && !r.error ? r.data : null;
        if (!d || !d.ok) {
          var why = d && d.why;
          msg.textContent = why === 'already' ? 'You have already reviewed this piece.'
            : why === 'not_bought' ? 'This piece is not on one of your orders that has arrived, so it cannot be reviewed yet.'
            : why === 'too_long' ? 'That is a little long: up to 1,000 letters, please.'
            : why === 'signin' ? 'Please sign in again.'
            : /Too many/i.test(String((r && r.error && r.error.message) || '')) ? 'Thank you, but that is a lot of reviews from here in a short time. Please try again later.'
            : 'Could not submit. Please try again.';
          msg.className = 'rv-msg err';
          return;
        }
        if (d.published) {
          REVIEWS.unshift({ sku: sku, name: d.name || name, rating: rating, comment: comment,
                            verified: true, created_at: new Date().toISOString() });
          msg.textContent = 'Thank you! Your review is posted.';
        } else {
          msg.textContent = 'Thank you. We read every review before it appears, so yours will show shortly.';
        }
        msg.className = 'rv-msg ok';
        renderProductReviews(sku);
        setTimeout(closeReviewModal, d.published ? 1100 : 2200);
      }, function () { msg.textContent = 'Could not submit. Please try again.'; msg.className = 'rv-msg err'; });
  }

  // ---------------- shop filters ----------------
  function uniqueVals(field) {
    var set = [];
    PRODUCTS.forEach(function (p) { var v = (p[field] || '').trim(); if (v && set.indexOf(v) < 0) set.push(v); });
    return set.sort();
  }
  function buildFilters() {
    var cs = $('#filterColor'), ss = $('#filterSize');
    if (cs) {
      cs.innerHTML = '<option value="All">All colours</option>' + uniqueVals('color').map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
      cs.value = filterColor;
    }
    if (ss) {
      ss.innerHTML = '<option value="All">All sizes</option>' + uniqueVals('size').map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');
      ss.value = filterSize;
    }
  }

  // ---------------- newsletter -> subscribers ----------------

  /* The band's wording. index.html still carries the same words, so a
     visitor whose scripts never arrive reads the shop's own invitation
     rather than an empty box - these overwrite them once the settings
     are in, and the two agree until somebody edits the settings. */
  function applyNewsletter() {
    var n = NEWSLETTER;

    /* A shop that is not running a list should not be asking anybody to
       join one. This is the switch in Settings > Newsletter, and it wins
       over the homepage's own ordering: Homepage decides where the band
       sits, this decides whether there is a band at all. */
    var band = $('#newsletter');
    if (band) band.classList[n.enabled === false ? 'add' : 'remove']('hide');
    if (n.enabled === false) return;

    setText('#nlEyebrow', n.eyebrow);
    setText('#nlHeading', n.heading);
    setText('#nlBlurb', n.blurb);
    setText('#nlBtn', n.buttonLabel);
    setText('#nlSuccess', n.welcome);

    var box = $('#nlEmail');
    if (box && n.placeholder) box.placeholder = n.placeholder;

    /* An empty note is no note, rather than an empty line under the box. */
    var note = $('#nlNote');
    if (note) {
      note.textContent = n.privacyNote || '';
      note.classList[n.privacyNote ? 'remove' : 'add']('hide');
    }
  }

  function initNewsletter() {
    var form = $('#nlForm'); if (!form) return;
    var nlBusy = false;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (NEWSLETTER.enabled === false) return;   // not running a list
      if (nlBusy) return;                         // build 97: one join at a time
      var email = $('#nlEmail').value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('#nlEmail').focus(); return; }
      /* BUILD 97 · the welcome email goes before the answer comes back
         (a few seconds at most), so the button says it is working. */
      var nlBtn = $('#nlBtn');
      var nlLabel = nlBtn ? nlBtn.textContent : '';
      var settle = function () { nlBusy = false; if (nlBtn) { nlBtn.disabled = false; nlBtn.textContent = nlLabel; } };
      nlBusy = true;
      if (nlBtn) { nlBtn.disabled = true; nlBtn.textContent = 'One moment…'; }
      /* An address already on the list comes back as a conflict. That is
         still a success as far as the person is concerned, and saying so
         also avoids telling a stranger who is on the list. */
      var err = $('#nlError');
      var done = function () {
        settle();
        if (err) { err.textContent = ''; err.classList.remove('show'); }
        form.classList.add('hide');
        $('#nlSuccess').classList.add('show');
      };
      /* Told the truth, both ways, and nobody put back on the list but
         by themselves.

         Build 76: the website's newsletter function decides. A new
         address joins at once, and one already on the list is still a
         plain "you are on the list", which says nothing about who is on
         it. An address that unsubscribed earlier is no longer put back
         by being typed here: a link goes to that inbox, and following it
         is what puts it back, so a stranger cannot undo somebody's "stop
         sending me these". A real failure reaches the person who can do
         something about it. Before supabase-hardening.sql has been run
         the function joins the old way, and without the function at all
         (no service key in Netlify) the form does. */
      var failed = function (msg) {
        settle();
        if (!err) return;
        err.textContent = msg || 'That did not go through. Please check your connection and try again.';
        err.classList.add('show');
      };
      var said = function (text) {
        done();
        if (text) $('#nlSuccess').textContent = text;
      };
      var oldWay = function () {
        webRpc('subscribe_email', { p_email: email, p_rejoin: true }).then(function () { done(); }, function () { failed(); });
      };
      if (!WEB) { done(); return; }
      fetch('/.netlify/functions/newsletter', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email })
      }).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (b) {
          if (r.status === 503 && b && b.fallback) return oldWay();
          if (r.status === 404) return oldWay();     // the function is not there
          if (!r.ok) return failed(b && b.error);
          if (b.state === 'confirm') {
            return said('Nearly done: we have emailed a link to ' + email + '. Open it to confirm, and check the spam or junk folder if it is not there in a few minutes.');
          }
          if (b.state === 'wait') {
            return said('We emailed a link to ' + email + ' a little while ago. Open it to confirm, and check the spam or junk folder.');
          }
          if (b.state === 'contact') {
            return failed('We could not send the email to confirm that address just now. Please try again later, or contact us.');
          }
          done();
        });
      }, function () { failed(); });
    });
  }

  // ---------------- policies ----------------
  function policyBodyHtml(body) {
    var lines = String(body || '').split('\n'), html = '', inUl = false;
    lines.forEach(function (ln) {
      ln = ln.trim(); if (!ln) return;
      var isBullet = ln.charAt(0) === '\u2022' || ln.indexOf('- ') === 0;
      if (isBullet) {
        if (!inUl) { html += '<ul>'; inUl = true; }
        html += '<li>' + esc(ln.replace(/^\u2022\s?/, '').replace(/^-\s?/, '')) + '</li>';
      } else {
        if (inUl) { html += '</ul>'; inUl = false; }
        html += '<p>' + esc(ln) + '</p>';
      }
    });
    if (inUl) html += '</ul>';
    return html;
  }
  function renderPolicies(focus) {
    var host = $('#view-policies'); if (!host) return;
    var order = [], groups = {};
    POLICIES.slice().sort(function (a, b) { return (a.sort || 0) - (b.sort || 0); }).forEach(function (p) {
      var s = p.section || 'Policies';
      if (!groups[s]) { groups[s] = []; order.push(s); }
      groups[s].push(p);
    });
    var html = '<div class="wrap policies-wrap">' +
      '<div class="crumbs"><a data-home>Home</a> / Policies</div>' +
      '<div class="policies-head"><div class="eyebrow">Customer information</div><h1 class="serif">Policies &amp; Customer Information</h1>' +
      '<p>Our terms, policies and customer information for shopping with ' + esc(shopName()) +
      '. If anything is unclear, message us and we will gladly help.</p></div>';
    if (!order.length) { html += '<p class="pr-none">Policies are being updated. Please check back soon.</p>'; }
    order.forEach(function (s) {
      html += '<section class="pol-section"><h2 class="serif pol-sec-title">' + esc(s) + '</h2><div class="pol-list">';
      groups[s].forEach(function (p) {
        var sg = slug(p.title);
        html += '<details class="pol-item" id="pol-' + sg + '" data-slug="' + sg + '"><summary>' + esc(p.title) + '<span class="pol-ar" aria-hidden="true">+</span></summary><div class="pol-body">' + policyBodyHtml(p.body) + '</div></details>';
      });
      html += '</div></section>';
    });
    html += '<div class="pol-help"><p class="serif">Still have a question?</p><a class="btn btn-wa btn-chat" data-enquire="enquirePolicies">Enquire</a></div></div>';
    host.innerHTML = html;
    var hb = host.querySelector('[data-home]'); if (hb) hb.addEventListener('click', goHome);
    bindWa();
    if (focus) focusPolicy(host, focus);
  }
  function focusPolicy(host, focus) {
    var items = host.querySelectorAll('.pol-item'), match = null;
    function pick(test) { items.forEach(function (it) { if (!match && test(it.getAttribute('data-slug') || '')) match = it; }); }
    pick(function (s) { return s === focus; });
    if (!match) pick(function (s) { return s.indexOf(focus) === 0; });
    if (!match) pick(function (s) { return s.indexOf(focus) > -1; });
    if (match) {
      match.open = true;
      match.classList.add('pol-focus');
      setTimeout(function () { match.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 80);
    }
  }

  /* BUILD 90 · shopping (assets/shopping.js): compare, alerts, questions and
     answers, a gift list, sizes. Handed the shop's own ways of doing things,
     so it never prices or sells anything itself. */
  var SHOPPING = window.VBP_SHOPPING || null;
  function startShopping() {
    if (!SHOPPING) return;
    SHOPPING.init({
      settings: function () { return { shop: SHOP, accounts: ACCOUNTS, reviews: REVIEWSET }; },
      bySku: bySku,
      productCard: productCard,
      cartButton: cartButton,
      canBuy: canBuy,
      priceOf: priceOf,
      detailRows: detailRows,
      imgChain: attachImgChain,
      go: go,
      enquire: function (a, text, label) { return enquireLink(a, { text: text }, label); },
      client: webClient,
      rpc: webRpc,
      restUrl: function (q) { return WEB ? { href: webBase() + q, headers: webHeaders({}) } : null; }
    });
    SHOPPING.paintCompareBar();
  }

  function init() {
    preApplyAnnounce();     // build 100: the strip this browser last showed, until the settings answer
    startShopping();
    preHideIfLastGated();   // only hides when this browser was gated last time
    preApplyCachedTheme();  // the colours from last time, until the real ones land
    startBranding();        // and the real ones now, rather than behind the catalogue
    bindStatic();
    /* The badge is drawn from the cart alone, so it is right before the
       feed answers. A returning customer sees what they left in it
       straight away rather than after the products land. */
    updateCartCount();
    initHero();
    initCarousels();
    initNewsletter();
    observeReveals();
    window.addEventListener('scroll', updateHeader, { passive: true });
    /* Back and forward now move through real addresses, so popstate is
       what carries navigation. hashchange stays for the old #/ links,
       which are still typed, bookmarked and pasted into WhatsApp. */
    /* BUILD 100 · Back and Forward: with a new upload waiting, the page
       is loaded whole; otherwise drawn, and in the app returned to the
       place it was scrolled to. */
    window.addEventListener('popstate', function () {
      if (window.VBP_APP && typeof window.VBP_APP.freshLoad === 'function' && window.VBP_APP.freshLoad(null)) return;
      route();
      backTo(false);
    });
    window.addEventListener('hashchange', route);
    watchTyping();
    if (appMode()) manualScroll();
    /* The place is kept as the app is left, or put away by the phone, so
       the page loaded again (refreshed, or the app reopened) comes back to
       it (keepPlaceAway, above). */
    window.addEventListener('pagehide', keepPlaceAway);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') keepPlaceAway();
    });
    /* The switch read after the page was drawn, and found to differ from
       what this phone remembered (assets/shop-app.js): the tabs are marked
       again, and an Account or Orders page drawn again for it. */
    window.addEventListener('vbp-app-mode', function () {
      if (appMode()) manualScroll();
      else { try { if ('scrollRestoration' in history) history.scrollRestoration = 'auto'; } catch (e) {} }
      var h = currentRoute();
      markTab(h);
      if (h === 'orders' || /^account(\/|$)/.test(h)) route_();
    });

    /* Any link to a page of this site is followed without a reload. The
       browser would otherwise fetch the whole page again for something
       the shop can already draw. Anything else — another site, a file, a
       new tab, a modified click — is left alone. */
    document.addEventListener('click', function (e) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      var href = a.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#' || /^[a-z]+:/i.test(href)) return;
      var url;
      try { url = new URL(a.href); } catch (err) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname.indexOf(BASE) !== 0) return;
      if (/\.[a-z0-9]+$/i.test(url.pathname) && !/\.html?$/i.test(url.pathname)) return;
      e.preventDefault();
      go(url.pathname.slice(BASE.length) + url.hash);
    });
    updateHeader();
    load();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
