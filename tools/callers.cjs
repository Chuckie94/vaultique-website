/* ===========================================================================
   WHO MAY CALL EACH FUNCTION: CALLERS.md, read and held to (website build 98)

   CALLERS.md lists each of the website's functions (netlify/functions/, the
   files not starting with _) once: the kind of caller it accepts, in words,
   and the code that checks. This reads that list and the functions, and
   names everything that does not agree:

     - a function not on the list, or a line for a function that does not
       exist, or a function on it twice;
     - a kind that is not one of the eight CALLERS.md explains;
     - a check on the list that the function does not contain, word for
       word (spaces and line breaks aside), in its own file or in a shared
       file (_*.js) it loads itself;
     - for each kind, the check that matters (a sign-in, a right, a
       signature, a key, a secret; for anyone, a limit) missing from the
       function's own file;
     - schedule: no schedule for it in netlify.toml, a handler that reads
       the request, or no least gap; and a function with a schedule that
       the list does not mark as one;
     - "writes nothing": a write in it.

   Used by tools/build-site.cjs (step 11), which stops the deploy on any of
   these, and by tests/callers.test.cjs. Reads files only.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');

const KINDS = ['anyone', 'customer', 'staff', 'owner', 'gateway', 'platform', 'database', 'schedule'];

/* For each kind, the check that must be in the function's own file: one of these. */
const NEEDS = {
  anyone: [/LIM\.over\(event, '/, /p_bucket: '/, /allowed\(fp\(/, /P\.clientAddr\(event\)/, /U\.read\(tok\)/, /PUBLIC_AT < \d+/],
  customer: [/whoIs\((token|event)\)/, /P\.customerFrom\(event\)/],
  staff: [/P\.callerMay\(token, '/, /P\.callerIsAdmin\((token|auth)\)/, /allowed\(token, '/, /S\.checkIn\(event\)/],
  owner: [/P\.ownerFrom\(event\)/, /callerIsOwner\(token, site\)/, /isOwner\(token\)/],
  gateway: [/L\.signedBy\(raw, /, /P\.hashMatches\(/, /P\.signatureMatches\(/],
  platform: [/R\.keyOk\(h\['x-door-key'\]\)/],
  database: [/crypto\.timingSafeEqual\(/],
  schedule: [],
};

/* What counts as a write, for a function on the list as writing nothing. */
const WRITES = /'(POST|PATCH|PUT|DELETE)'|"(POST|PATCH|PUT|DELETE)"|`(POST|PATCH|PUT|DELETE)`|rpc\/|\.(insert|update|upsert|delete)\(/;
const NOTHING = /^None: it writes nothing \(checked\)\.$/;

const squash = (s) => String(s).replace(/\s+/g, ' ').trim();

/* The table in CALLERS.md: | `name` | kinds | who | checks | */
function parse(text) {
  const rows = [];
  const bad = [];
  String(text).split('\n').forEach((line, i) => {
    if (!/^\|\s*`[^`]+`\s*\|/.test(line)) return;
    const cells = line.replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());
    if (cells.length !== 4) { bad.push('CALLERS.md, line ' + (i + 1) + ': ' + cells.length + ' columns, not 4 (a | inside a check?)'); return; }
    const name = cells[0].replace(/`/g, '');
    const kinds = cells[1].split(',').map((k) => k.trim()).filter(Boolean);
    const checks = [];
    cells[3].replace(/`([^`]+)`/g, (m, code) => { checks.push(code); return m; });
    rows.push({ name, kinds, who: cells[2], how: cells[3], checks, nothing: NOTHING.test(cells[3]), line: i + 1 });
  });
  return { rows, bad };
}

/* netlify.toml: the functions that run on a schedule. */
function scheduled(toml) {
  const out = new Set();
  let cur = null;
  String(toml).split('\n').forEach((raw) => {
    const l = raw.replace(/#.*$/, '').trim();
    const head = /^\[functions\."([^"]+)"\]$/.exec(l);
    if (head) { cur = head[1]; return; }
    if (/^\[/.test(l)) { cur = null; return; }
    if (cur && /^schedule\s*=\s*"[^"]+"/.test(l)) out.add(cur);
  });
  return out;
}

/* A function's own source, and the shared files it loads itself. */
function sources(dir, name) {
  const own = fs.readFileSync(path.join(dir, name + '.js'), 'utf8');
  const shared = {};
  own.replace(/require\('\.\/(_[a-z0-9-]+)(?:\.js)?'\)/g, (m, f) => {
    const p = path.join(dir, f + '.js');
    if (!shared[f] && fs.existsSync(p)) shared[f] = fs.readFileSync(p, 'utf8');
    return m;
  });
  return { own, shared };
}

function check(root) {
  const dir = path.join(root, 'netlify', 'functions');
  const problems = [];
  const listFile = path.join(root, 'CALLERS.md');
  if (!fs.existsSync(listFile)) {
    return { rows: [], functions: [], problems: ['CALLERS.md is missing from the website folder: it is the list of who may call each function.'] };
  }
  const { rows, bad } = parse(fs.readFileSync(listFile, 'utf8'));
  problems.push(...bad);
  const functions = fs.readdirSync(dir).filter((f) => /^[a-z0-9][a-z0-9-]*\.js$/.test(f)).map((f) => f.replace(/\.js$/, '')).sort();
  const listed = rows.map((r) => r.name);
  const timed = scheduled(fs.existsSync(path.join(root, 'netlify.toml')) ? fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8') : '');
  let jobs = {};
  try { jobs = require(path.join(dir, '_limits.js')).JOBS || {}; } catch (e) { jobs = {}; }

  functions.filter((f) => listed.indexOf(f) < 0).forEach((f) => problems.push(f + ': not in CALLERS.md. Every function is listed there, with who may call it and how it checks.'));
  listed.filter((f, i) => listed.indexOf(f) !== i).forEach((f) => problems.push(f + ': in CALLERS.md more than once.'));
  rows.filter((r) => functions.indexOf(r.name) < 0).forEach((r) => problems.push(r.name + ': in CALLERS.md (line ' + r.line + '), but there is no netlify/functions/' + r.name + '.js.'));

  rows.filter((r) => functions.indexOf(r.name) > -1).forEach((r) => {
    const at = r.name + ' (CALLERS.md, line ' + r.line + ')';
    const odd = r.kinds.filter((k) => KINDS.indexOf(k) < 0);
    if (!r.kinds.length || odd.length) problems.push(at + ': kind "' + r.kinds.join(', ') + '" is not one of ' + KINDS.join(', ') + '.');
    if (!r.who) problems.push(at + ': says nothing about who may call it.');
    const src = sources(dir, r.name);
    const own = squash(src.own);
    const all = [own].concat(Object.keys(src.shared).map((k) => squash(src.shared[k])));

    if (r.nothing) {
      if (r.kinds.join() !== 'anyone') problems.push(at + ': only a function anyone may call can be listed as writing nothing.');
      if (r.checks.length) problems.push(at + ': listed as writing nothing, and with checks too.');
      const w = WRITES.exec(src.own);
      if (w) problems.push(at + ': listed as writing nothing, but it contains ' + w[0] + '.');
    } else if (!r.checks.length) {
      problems.push(at + ': no check listed. A function that anyone may call and that writes nothing says so ("None: it writes nothing (checked).").');
    }

    r.checks.forEach((c) => {
      const want = squash(c);
      if (!all.some((s) => s.indexOf(want) > -1)) problems.push(at + ': does not contain the check `' + c + '`.');
    });

    r.kinds.forEach((k) => {
      if (k === 'schedule' || (k === 'anyone' && r.nothing) || !NEEDS[k]) return;
      const here = r.checks.filter((c) => own.indexOf(squash(c)) > -1);
      if (!here.some((c) => NEEDS[k].some((re) => re.test(squash(c))))) {
        problems.push(at + ': for "' + k + '", none of its listed checks in its own file is ' +
          (k === 'anyone' ? 'a limit' : 'the check for that kind') + ' (' + NEEDS[k].map(String).join(' or ') + ').');
      }
    });

    const isTimed = timed.has(r.name);
    if (r.kinds.indexOf('schedule') > -1) {
      if (r.kinds.length > 1) problems.push(at + ': a scheduled function is called by nothing else; schedule is its only kind.');
      if (!isTimed) problems.push(at + ': marked schedule, but netlify.toml has no schedule for it.');
      if (own.indexOf("recorded('" + r.name + "', async function () {") < 0) {
        problems.push(at + ': a scheduled function\'s handler is recorded(\'' + r.name + '\', async function () {...}): written down each run, and reading nothing from the request.');
      }
      if (own.indexOf("tooSoon('" + r.name + "')") < 0 || !jobs[r.name]) {
        problems.push(at + ': a scheduled function runs no sooner than its least gap: tooSoon(\'' + r.name + '\'), with ' + r.name + ' in _limits.js JOBS.');
      }
    } else if (isTimed) {
      problems.push(at + ': netlify.toml runs it on a schedule, but CALLERS.md does not mark it schedule.');
    }
  });
  return { rows, functions, problems };
}

module.exports = { KINDS, NEEDS, WRITES, parse, scheduled, check };
