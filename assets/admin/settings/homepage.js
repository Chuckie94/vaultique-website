/* =====================================================================
   Vaultique Boutique Point - Admin > Settings > Homepage
   ---------------------------------------------------------------------
   The announcement bar, the hero, the story and the core values: the
   parts of the homepage that are words and pictures rather than
   products. Which sections appear and in what order is the next build.

   This section took over from the Site Content tab, which had been
   emptying out since the first of these builds. A few things people
   look for here are deliberately elsewhere:

     Footer tagline          Settings > General
     Payment information     Settings > Payments
     Customer care panels    Settings > Customer Care
     Newsletter wording      Settings > Newsletter

   Each of those is one value in one place, which is the whole point of
   moving them.
   ===================================================================== */
(function () {
  'use strict';
  if (!window.VBP_ADMIN) return;

  var A = window.VBP_ADMIN;
  var SEC = window.VBP_SECTIONS;
  if (!SEC) return;      // sections.js must load first

  /* Build 100: the announcement bar starts off and empty. Until build 99
     it started with "Nationwide delivery where possible · Shop & buy on
     WhatsApp", which the owner asked to go; the strip carries only the
     shop's own words now (assets/app.js, applyAnnounce). */
  var DEFAULTS = {
    announceEnabled: false,
    announceText: '',

    heroEnabled: true,
    heroImage1: '', heroImage2: '', heroImage3: '',
    heroEyebrow: 'Zambia',
    heroTitle: 'Curated Elegance,',
    heroTitleEm: 'Accessible Luxury',
    heroSubtitle: "A curated edit of women's and men's fashion, footwear, bags and " +
                  'accessories, chosen for quality and quiet sophistication.',
    heroCtaText: 'Shop the collection',
    heroCtaLink: '',

    storyHeading: 'The Vaultique story',
    storyP1: '',
    storyP2: '',

    values: [],

    promoEnabled: false,
    promoTitle: '',
    promoText: '',
    promoCtaText: '',
    promoCtaLink: '',
    promoImage: '',

    philosophyImage: '',

    sections: [],
    newArrivalDays: 30,

    testimonials: [],
    lookImages: [],
    look1: '', look2: '', look3: '', look4: '', look5: '', look6: ''
  };

  A.store.registerDefaults('homepage', DEFAULTS);

  /* A link may be left blank for the shop, or point at a page on this
     site, or go somewhere else entirely. Anything else is a typo. The shop
     front follows exactly these kinds and no others (assets/app.js,
     safeHref, build 78), whatever the database holds. */
  function checkLink(v) {
    if (!v) return '';
    var s = String(v).trim();
    if (/[\u0000-\u001f\u007f]/.test(s)) return 'Take out the line break or tab in it.';
    if (/^#\//.test(s)) return '';
    if (/^\/(?![\/\\])/.test(s)) return '';
    if (/^https?:\/\/[^\/\\\s]/i.test(s)) return '';
    if (/^mailto:[^\s]/i.test(s) || /^tel:\+?[\d\s().-]+$/i.test(s)) return '';
    return 'Start with #/ or / for a page on this site, or https:// for somewhere else. ' +
           'Leave it blank to go to the shop.';
  }

  A.registerSetting({
    key: 'homepage',
    title: 'Homepage',
    summary: 'Which sections appear on the homepage and the order they run in.',
    render: function (host, ctx) {
      /* THE COLLECTION PICTURES.
         ------------------------------------------------------------------
         The homepage shows a card per category, and until now the picture
         on each one could only be changed by putting a file called
         collection-<category>.jpg into the images folder and redeploying
         the site. There was no way to do it from here at all, and nothing
         in the admin said so.

         THE CATEGORIES ARE THE PLATFORM'S, exactly as the pieces are, so
         the fields are built from the catalogue when this page opens
         rather than written out in advance. Add a category to the
         platform and a slot for it appears here; stop stocking it and the
         slot goes with it. Nothing here invents a category, and the
         homepage no longer does either -- it used to show eleven written
         into the code, marked "Coming soon", which advertised departments
         the shop did not have.

         WHAT WAS UPLOADED IS KEPT. A category that goes away takes its
         slot off this page but leaves its picture in the settings row, so
         a category stocked again in three months is still wearing the
         picture it had.

         IF THE CATALOGUE CANNOT BE READ this section is left out and the
         rest of the page opens exactly as it did. A picture is not worth
         a settings page that will not load. */

      var placeholder = document.createElement('p');
      placeholder.className = 'count';
      placeholder.textContent = 'Reading your categories…';
      host.appendChild(placeholder);

      function slug(v) {
        return String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      }

      fetch('/api/products', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : { products: [] }; })
        .catch(function () { return { products: [] }; })
        .then(function (feed) {
          var seen = {}, cats = [];
          (feed && feed.products || []).forEach(function (pr) {
            var c = pr && pr.category;
            if (!c || seen[String(c).trim().toLowerCase()]) return;
            seen[String(c).trim().toLowerCase()] = true;
            cats.push(c);
          });
          cats.sort();
          if (placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
          build(cats.slice(0, 24));
        });

      var stored = null;   // the row as it was loaded, see beforeSave

      /* BUILD 100 · WHAT IS ON THE SITE NOW. A shop that has never saved
         the announcement here shows the strip the retired Site Content tab
         held, if it held one (assets/app.js, applyAnnounce). So that this
         section shows what customers see, those words are put in the
         fields, with a line saying where they came from; Save makes them
         this section's, and switching the bar off takes them down. */
      function seedAnnounce(form) {
        var sb = (ctx && ctx.sb) || A.sb;
        if (!sb || typeof sb.from !== 'function') return;
        Promise.all([
          sb.from('site_settings').select('data').eq('key', 'homepage').maybeSingle(),
          sb.from('site_content').select('data').eq('id', 1).maybeSingle()
        ]).then(function (r) {
          var row = r[0] && !r[0].error && r[0].data ? r[0].data.data : null;
          if (row && typeof row === 'object' && ('announceEnabled' in row || 'announceText' in row)) return;
          var old = r[1] && !r[1].error && r[1].data && r[1].data.data ? r[1].data.data.announce : '';
          old = typeof old === 'string' ? old.trim() : '';
          if (!old) return;
          form.set('announceEnabled', true);
          form.set('announceText', old);
          var group = null, heads = host.querySelectorAll('h3');
          for (var i = 0; i < heads.length; i++) {
            if (/^\s*Announcement bar\s*$/.test(heads[i].textContent || '')) { group = heads[i].parentNode; break; }
          }
          if (!group || group.querySelector('.vbp-announce-was')) return;
          var note = document.createElement('p');
          note.className = 'grp-note vbp-announce-was';
          note.textContent = 'These are the words on your site now, from the older Site Content tab. ' +
            'Change them, or switch the bar off, then Save: from then on this section alone decides.';
          group.insertBefore(note, group.children[2] || null);
        }, function () { /* the fields keep what was loaded */ });
      }

      function build(cats) {
      ctx.ui.form(host, {
        key: 'homepage',
        savedMessage: 'Saved ✓ — the site picks this up within about a minute',

        groups: [
          {
            title: 'Announcement bar',
            note: 'The thin strip along the very top of every page. Off, nothing is shown there; ' +
                  'on, exactly the words below, until you change them.',
            fields: [
              { type: 'toggle', name: 'announceEnabled', label: 'Show the announcement bar' },
              { type: 'text', name: 'announceText', label: 'Announcement text',
                maxLength: 140, showIf: function (v) { return !!v.announceEnabled; },
                validate: function (v, all) {
                  return (all.announceEnabled && !v) ? 'Write something, or switch the bar off.' : '';
                },
                hint: 'Keep it short. <b>bold</b> works if you want to emphasise a word.' }
            ]
          },
          {
            title: 'Hero',
            note: 'The full-height picture and headline at the top of the homepage.',
            fields: [
              { type: 'toggle', name: 'heroEnabled', label: 'Show the hero',
                hint: 'Off starts the page at the collections instead.' },
              { type: 'text', name: 'heroEyebrow', label: 'Small line above the heading',
                half: true, maxLength: 40, showIf: heroOn },
              { type: 'text', name: 'heroCtaText', label: 'Button text', half: true,
                maxLength: 40, showIf: heroOn,
                validate: function (v, all) {
                  return (all.heroEnabled && !v) ? 'The button needs words on it.' : '';
                } },
              { type: 'text', name: 'heroTitle', label: 'Heading, first line', half: true,
                maxLength: 60, showIf: heroOn },
              { type: 'text', name: 'heroTitleEm', label: 'Heading, second line', half: true,
                maxLength: 60, showIf: heroOn,
                hint: 'Set in italics, in the heading typeface.' },
              { type: 'textarea', name: 'heroSubtitle', label: 'Subtitle', rows: 3,
                maxLength: 260, showIf: heroOn },
              { type: 'text', name: 'heroCtaLink', label: 'Button goes to',
                maxLength: 300, showIf: heroOn, validate: checkLink,
                placeholder: 'Leave blank for the shop',
                hint: 'Blank goes to the shop. #/policies or a full https:// address also work.' },
              { type: 'image', name: 'heroImage1', label: 'Hero photo 1', previewOn: 'dark',
                prefix: 'hero/h1', maxSize: 900 * 1024, showIf: heroOn,
                hint: 'Landscape, and large: this fills the screen. The three rotate.' },
              { type: 'image', name: 'heroImage2', label: 'Hero photo 2', previewOn: 'dark',
                prefix: 'hero/h2', maxSize: 900 * 1024, showIf: heroOn },
              { type: 'image', name: 'heroImage3', label: 'Hero photo 3', previewOn: 'dark',
                prefix: 'hero/h3', maxSize: 900 * 1024, showIf: heroOn }
            ]
          },
          {
            title: 'Our story',
            fields: [
              { type: 'text', name: 'storyHeading', label: 'Heading', maxLength: 80 },
              { type: 'textarea', name: 'storyP1', label: 'First paragraph', rows: 4,
                maxLength: 600 },
              { type: 'textarea', name: 'storyP2', label: 'Second paragraph', rows: 4,
                maxLength: 600, hint: 'Leave either blank to drop that paragraph.' }
            ]
          },
          {
            title: 'Philosophy band',
            note: 'The band with "The Vaultique philosophy" in navy beside a photo. ' +
                  'Without a photo the navy text fills the band on its own.',
            fields: [
              { type: 'image', name: 'philosophyImage', label: 'Photo', previewOn: 'light',
                prefix: 'homepage/philosophy', maxSize: 900 * 1024,
                hint: 'Square or portrait works best: it sits beside the text on a computer ' +
                      'and above it on a phone.' }
            ]
          },
          {
            title: 'Core values',
            note: 'The short row of promises under the story. Leave the list empty to keep ' +
                  'the four the site shipped with.',
            fields: [
              { type: 'list', name: 'values', label: 'Values', addLabel: 'Add a value',
                itemName: 'Value', max: 6,
                summary: function (row) { return row.t || 'New value'; },
                blank: function () { return { t: '', s: '' }; },
                fields: [
                  { type: 'text', name: 't', label: 'Value', half: true, maxLength: 40,
                    required: true },
                  { type: 'text', name: 's', label: 'One line about it', half: true,
                    maxLength: 60, required: true }
                ] }
            ]
          },
          {
            title: 'Promotional banner',
            note: 'A band you can drop anywhere on the page: a sale, a new arrival, ' +
                  'a closing date. Position it in the section list below.',
            fields: [
              { type: 'toggle', name: 'promoEnabled', label: 'Show the promotional banner' },
              { type: 'text', name: 'promoTitle', label: 'Headline', maxLength: 70,
                showIf: promoOn,
                validate: function (v, all) {
                  return (all.promoEnabled && !v) ? 'Give the banner a headline, or switch it off.' : '';
                } },
              { type: 'textarea', name: 'promoText', label: 'Supporting line', rows: 2,
                maxLength: 200, showIf: promoOn },
              { type: 'text', name: 'promoCtaText', label: 'Button text', half: true,
                maxLength: 40, showIf: promoOn, placeholder: 'Leave blank for no button' },
              { type: 'text', name: 'promoCtaLink', label: 'Button goes to', half: true,
                maxLength: 300, showIf: promoOn, validate: checkLink,
                placeholder: 'Leave blank for the shop' },
              { type: 'image', name: 'promoImage', label: 'Background photo', previewOn: 'dark',
                prefix: 'promo/banner', maxSize: 900 * 1024, showIf: promoOn,
                hint: 'Optional. Without one the banner uses your brand colours.' }
            ]
          },
          {
            title: 'Testimonials',
            note: 'Quotes shown alongside the reviews customers leave themselves. ' +
                  'Leave the list empty to show only real reviews.',
            fields: [
              { type: 'list', name: 'testimonials', label: 'Quotes',
                addLabel: 'Add a quote', itemName: 'Quote', max: 6,
                summary: function (row) { return row.name || 'New quote'; },
                blank: function () { return { quote: '', name: '', city: '' }; },
                fields: [
                  { type: 'textarea', name: 'quote', label: 'What they said', rows: 3,
                    maxLength: 300, required: true },
                  { type: 'text', name: 'name', label: 'Who said it', half: true,
                    maxLength: 60, required: true },
                  { type: 'text', name: 'city', label: 'Where they are', half: true,
                    maxLength: 60 }
                ] }
            ]
          },
          {
            title: 'Lookbook photos',
            note: 'Six square photos for the lookbook band. Leave any empty and the ' +
                  'band shows the rest.',
            fields: [1, 2, 3, 4, 5, 6].map(function (n) {
              return { type: 'image', name: 'look' + n, label: 'Photo ' + n,
                       previewOn: 'light', prefix: 'look/l' + n, maxSize: 700 * 1024,
                       half: true };
            })
          },
          {
            title: 'New arrivals',
            note: 'A piece shows under New Arrivals, with a New In badge, from the day you tick ' +
                  'New on it in Products & Photos. After this many days it leaves on its own; ' +
                  'you do not have to untick it. To show it as new again, untick and tick New.',
            fields: [
              { type: 'number', name: 'newArrivalDays', label: 'Days a piece stays new', min: 0, max: 365,
                hint: '30 is a month. 0 keeps a piece new until you untick it.' }
            ]
          },
          {
            title: 'Sections',
            note: 'Everything between the hero and the footer. Switch a section off to ' +
                  'hide it, move it with the arrows, and give it your own heading. ' +
                  'Leave a heading blank to keep the wording the site came with.',
            fields: [
              { type: 'list', name: 'sections', label: 'Order and headings',
                fixed: true, reorder: true, itemName: 'Section',
                summary: function (row) {
                  var def = SEC.known(row.id);
                  var name = (def && def.label) || row.id;
                  return name + (row.on === false ? ' — hidden' : '');
                },
                fields: [
                  { type: 'toggle', name: 'on', label: 'Show this section' },
                  { type: 'text', name: 'title', label: 'Heading', half: true, maxLength: 70 },
                  { type: 'text', name: 'desc', label: 'Line underneath', half: true,
                    maxLength: 160 }
                ] }
            ]
          }
        ].concat(cats.length ? [{
          title: 'Collection pictures',
          collapsible: true,
          note: 'One card per category on the homepage. These are your own categories, ' +
                'read from the platform exactly as your pieces are — add one there and ' +
                'a slot for it appears here. Portrait, about 800 by 1000, and a ' +
                'category left empty keeps the navy and gold treatment the site came ' +
                'with.',
          fields: cats.map(function (c) {
            return { type: 'image', name: 'col_' + slug(c), label: c, previewOn: 'dark',
                     prefix: 'homepage/collection-' + slug(c), maxSize: 700 * 1024,
                     hint: 'Shown on the ' + c + ' card.' };
          })
        }] : []),

        afterLoad: function (values, form) {
          stored = values;
          seedAnnounce(form);
          /* The saved list is reconciled against the sections the site
             actually has, so a shop never sees one that has gone and
             always sees one that has arrived. */
          form.set('sections', SEC.reconcile(values.sections));
          var shots = Array.isArray(values.lookImages) ? values.lookImages : [];
          [1, 2, 3, 4, 5, 6].forEach(function (n) { form.set('look' + n, shots[n - 1] || ''); });
        },

        beforeSave: function (values) {
          values.sections = SEC.reconcile(values.sections);
          /* The six photo slots are separate fields so each has its own
             uploader, and one array so the storefront can just walk it. */
          values.lookImages = [1, 2, 3, 4, 5, 6]
            .map(function (n) { return values['look' + n] || ''; });
          /* A save writes the whole row, and the form only holds a slot
             for the categories the catalogue sent this time. Without this,
             saving -- even just the announcement bar -- wiped the picture
             of every category not on screen, and every picture at all on
             a day the catalogue was slow to answer. */
          Object.keys(stored || {}).forEach(function (k) {
            if (/^col_/.test(k) && !(k in values) && stored[k]) values[k] = stored[k];
          });
          return values;
        }
      });
      }
    }
  });

  function heroOn(v) { return !!v.heroEnabled; }
  function promoOn(v) { return !!v.promoEnabled; }
})();
