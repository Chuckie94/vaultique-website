THIRD-PARTY LIBRARIES, KEPT IN THE WEBSITE'S OWN FOLDER (from build 75)
=======================================================================
Until build 74 the admin and the storefront loaded these from public CDNs
at the moment each page opened: supabase-js as "@2", meaning whichever 2.x
release was newest that day, with nothing checking what arrived. The admin
holds full database access, so a bad release, or a bad copy on the CDN,
would have run inside it at once. Kept here, they change only when a build
changes them, and they come from this website and nowhere else.

  supabase-js-2.120.0.js
      @supabase/supabase-js 2.120.0 from npm, file dist/umd/supabase.js,
      byte for byte (build 96; it was 2.118.0 from build 75 to 95).
      Published 30 November 2026, npm's newest on 3 December 2026 (after
      build 94 Dependabot proposed 2.119.2; this is the release after it).
      Its npm package carries npm's integrity
      fingerprint (sha512, checked by npm as it installs, the same in
      tests/package-lock.json) and a provenance statement (SLSA v1); the
      provenance itself could not be verified on the computer that made the
      build (npm audit signatures needs a server that computer cannot reach),
      so it is not claimed. MIT licence: LICENSE-supabase-js.txt
      sha256 41d8bb734a812c41b876a55beb410fe817b5f3910effa2c0cae5199efdd1e474

  leaflet-1.9.4/  (leaflet.js, leaflet.css, images/)
      Leaflet 1.9.4 from npm, folder dist/; only the source-map line was
      removed from leaflet.js. BSD-2-Clause: leaflet-1.9.4/LICENSE.txt
      leaflet.css and LICENSE.txt with plain line endings (build 95): npm's
      have Windows ones (CR LF), which Git on Windows (GitHub Desktop)
      turns into plain ones as it commits, so the copy on GitHub was not
      the one named here and the deploy stopped (build 94). Nothing else
      in them differs from npm's.
      leaflet.js  sha256 dc71f8a6880bc3ca1bd9fa8dc5f1af48c702dc510b0a78240a07c5feed7ce935
      leaflet.css sha256 337bfca5cabd03b39815b2700febe2b3b7edf55921c59cd49f88ecb328212303

To upgrade one: put the new file beside the old with its version in the
name, change the one place each is named (admin.html, assets/app.js,
assets/chat.js, assets/admin/analytics.js), and delete the old file.
Since build 94 also: write the new file's sha256 above, and put the same
version in tests/package.json (npm install in tests/, which updates its
package-lock.json too). Since build 95: a file npm gives with Windows line
endings (CR LF) is kept with plain ones (LF), before its sha256 is taken;
tests/dependencies.test.cjs names any that still has them.

WHO NOTICES A NEW VERSION (build 94)
tests/package.json names both libraries at the versions served here, so
Dependabot (.github/dependabot.yml) opens a pull request when npm has a
newer one. That proposal stays red until a person does the upgrade above:
  tests/dependencies.test.cjs  each file here has the sha256 written above,
                               one copy of each is served, at the version
                               tests/package.json names, and every page that
                               loads one names a file that is here. It runs
                               in Netlify's deploy step too: a changed copy
                               is never published.
  tests/vendor-npm.test.cjs    each file is npm's own, byte for byte
                               (leaflet.js less its source-map line), where
                               npm ci has been run in tests/ (GitHub, or by
                               hand).
