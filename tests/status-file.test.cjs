/* ===========================================================================
   THE REPORT OF WHAT THE DATABASE HAS, READ AS A FILE (website build 98)

   supabase-status.sql is pasted into Supabase's SQL Editor by hand, so it
   must stay one question that only reads, and it must keep up with the
   folder: a website SQL file added later and left out of it would never be
   reported missing. This reads it without a database (tests/status-report.js
   runs it on real ones, from tools/db-check.sh) and checks:

     1. one statement, a single SELECT (WITH ... SELECT), nothing that writes,
        and none of the words that make the SQL Editor ask "destructive
        operation?" for a file that only reads;
     2. every supabase-*.sql in the folder listed once, in SETUP.md's order
        as tools/db-check.sh runs it, with the safety check last, each of the
        right kind, and every "run again" list naming later files only;
     3. every file but the safety check looked for by at least one thing,
        and each thing named in the file it is looked for in (and, for the
        four files whose work is in a newer copy of an earlier file, in that
        file too);
     4. the six live-update tables, the nine picture-storage rules and pg_net
        each made by the file the report says they come with;
     5. the same report wired in where build 98 promised it: tools/db-check.sh
        (step 12, its last), each backup copy (tools/backup/backup.cjs) and Admin >
        Infrastructure Health (assets/admin/infra.js).
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

const FILE = 'supabase-status.sql';
const SRC = read(FILE);

/* The text with its comments taken out and every quoted string or name
   emptied, so what is left is only the SQL's own words; and the strings. */
function split(text) {
  let code = '', i = 0;
  const strings = [];
  while (i < text.length) {
    const c = text[i], two = text.slice(i, i + 2);
    if (two === '--') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (two === '/*') { const e = text.indexOf('*/', i + 2); i = e < 0 ? text.length : e + 2; code += ' '; continue; }
    if (c === "'") {
      let j = i + 1, s = '';
      while (j < text.length) {
        if (text[j] === "'" && text[j + 1] === "'") { s += "'"; j += 2; continue; }
        if (text[j] === "'") break;
        s += text[j++];
      }
      strings.push(s); code += "''"; i = j + 1; continue;
    }
    if (c === '"') { const e = text.indexOf('"', i + 1); code += '""'; i = e < 0 ? text.length : e + 1; continue; }
    const d = /^\$[A-Za-z_]*\$/.exec(text.slice(i));
    if (d) { const e = text.indexOf(d[0], i + d[0].length); strings.push(text.slice(i + d[0].length, e)); code += "''"; i = e < 0 ? text.length : e + d[0].length; continue; }
    code += c; i++;
  }
  return { code, strings };
}
const { code, strings } = split(SRC);

/* ------------------------------------------------------------ 1. one SELECT */
console.log('1. One question that only reads');
is(/WHAT THIS DATABASE HAS \(website build 98\)/.test(SRC) && /IT ONLY READS/.test(SRC), 'its heading: what this database has, build 98, and that it only reads');
const semis = (code.match(/;/g) || []).length;
is(semis === 1 && /;\s*$/.test(code), 'one statement: a single semicolon, at the end', semis + ' semicolons');
is(/^\s*with\b/i.test(code) && /\) select num as "", area, item, status, todo as "" from \(/.test(code.replace(/\s+/g, ' ')),
   'WITH ... then one SELECT of the five columns (#, area, item, status, do this)');
is(/order by sort;\s*$/.test(code), 'in the report\'s own order (order by sort)');
const WRITES = /\b(insert|update|delete|merge|drop|truncate|alter|create|grant|revoke|comment|copy|vacuum|analyze|cluster|reindex|refresh|lock|call|do|into|set|reset|notify|listen|prepare|execute|begin|commit|rollback|savepoint|discard|security|import)\b/ig;
const writeWords = (code.match(WRITES) || []).map((w) => w.toLowerCase());
const WRITE1 = new RegExp(WRITES.source, 'i');
is(writeWords.length === 0, 'none of the words that write or change a setting, outside quoted text', writeWords.join(', '));
const SIDE = /\b(set_config|nextval|setval|pg_terminate_backend|pg_cancel_backend|pg_sleep|pg_advisory\w*|pg_notify|pg_reload_conf|pg_rotate_logfile|pg_switch_wal|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|lo_\w+|dblink\w*|txid_current|pg_current_xact_id|pg_create\w*|pg_drop\w*|pg_logical\w*|pg_promote|pg_backup\w*)\s*\(/i;
is(!SIDE.test(code), 'none of the functions that change something or wait (set_config, nextval, pg_sleep, dblink and the like)');
const asked = [];
code.replace(/query_to_xml\s*\(\s*''/g, () => { asked.push(1); return ''; });
const xmlQueries = strings.filter((s) => /\bschema_migrations\b/.test(s) && /^\s*select\b/i.test(s));
is(asked.length === 1 && xmlQueries.length === 1 && !/;/.test(xmlQueries[0]) && !WRITE1.test(xmlQueries[0]),
   'its one question asked through query_to_xml is a SELECT too: ' + (xmlQueries[0] || '?'));
const scary = [/;\s*(drop|truncate|delete)\b/i, /\bdelete\s+from\b/i, /\btruncate\b/i,
               /\bdrop\s+(table|function|policy|trigger|schema|view|index|extension|publication|database|role|type|sequence|owned)\b/i];
const hits = scary.filter((r) => r.test(SRC)).map(String);
is(hits.length === 0, 'none of the words that make the SQL Editor warn of a destructive operation, even in its texts', hits.join(' '));

/* ------------------------------------------------- 2. the files, in order */
console.log('\n2. Every SQL file in the folder, in SETUP.md\'s order');
const cte = (name) => ((new RegExp('^' + name + ' \\([^)]*\\) as \\(values\\n([\\s\\S]*?)\\n\\),', 'm')).exec(SRC) || [])[1] || '';
const arr = (t) => (t === "'{}'::text[]" ? [] : (t.match(/'([^']+)'/g) || []).map((x) => x.slice(1, -1)));
const rows = [];
for (const m of cte('files').matchAll(/^\s*\((\d+), '([^']+)', '((?:[^']|'')*)', '(old|hardening|new|check)', ('\{\}'::text\[\]|array\[[^\]]*\]::text\[\]), ('\{\}'::text\[\]|array\[[^\]]*\]::text\[\])\),?$/gm)) {
  rows.push({ n: +m[1], file: m[2], what: m[3], kind: m[4], againOld: arr(m[5]), againNew: arr(m[6]) });
}
const folder = fs.readdirSync(ROOT).filter((f) => /^supabase-.*\.sql$/.test(f) && f !== FILE).sort();
const dbcheck = read('tools/db-check.sh');
const list = (name) => { const m = new RegExp('^' + name + '="([^"]*)"', 'm').exec(dbcheck); return m ? m[1].split(/\s+/).filter(Boolean) : []; };
const FILES = list('FILES'), AFTER = list('AFTER');
const ORDER = FILES.concat(['supabase-hardening.sql'], AFTER);
const names = rows.map((r) => r.file);
is(rows.length === folder.length && rows.length === cte('files').split('\n').length, 'it lists ' + rows.length + ' files, as many as the folder has besides itself (' + folder.length + ')');
is(names.slice().sort().join() === folder.join(), 'exactly the folder\'s files, each once',
   'not listed: ' + folder.filter((f) => names.indexOf(f) < 0).join(', ') + '; not in the folder: ' + names.filter((f) => folder.indexOf(f) < 0).join(', '));
is(rows.every((r, i) => r.n === i + 1), 'numbered 1 to ' + rows.length + ', with no gap');
is(ORDER.length === 45 && names.join() === ORDER.concat(['supabase-safety-check.sql']).join(),
   'in the order tools/db-check.sh runs them (SETUP.md\'s), with the safety check last');
const kindOf = (f) => (f === 'supabase-hardening.sql' ? 'hardening' : f === 'supabase-safety-check.sql' ? 'check' : FILES.indexOf(f) > -1 ? 'old' : 'new');
is(rows.every((r) => r.kind === kindOf(r.file)), 'each of the right kind: the 28 older files, the hardening, the ' + AFTER.length + ' made after it, and the check',
   rows.filter((r) => r.kind !== kindOf(r.file)).map((r) => r.file + ' ' + r.kind).join(', '));
const badAgain = [];
rows.forEach((r) => {
  const at = names.indexOf(r.file);
  r.againOld.forEach((g, i) => { if (kindOf(g) !== 'old' || names.indexOf(g) <= at || (i && names.indexOf(g) < names.indexOf(r.againOld[i - 1]))) badAgain.push(r.file + ': ' + g); });
  r.againNew.forEach((g, i) => { if (kindOf(g) !== 'new' || names.indexOf(g) <= at || (i && names.indexOf(g) < names.indexOf(r.againNew[i - 1]))) badAgain.push(r.file + ': ' + g); });
});
is(badAgain.length === 0, 'every "then again" list names files of the right kind, later than the file, in order', badAgain.join(', '));
is(new RegExp('each of the website\'s ' + rows.length + ' SQL files').test(SRC) && new RegExp("The website''s " + rows.length + ' SQL files').test(SRC),
   'its heading and its summary line give the same count (' + rows.length + ')');

/* ----------------------------------------------- 3. what it looks for */
console.log('\n3. What it looks for, file by file');
const CONTAINED = {
  'supabase-fixes.sql': 'supabase-setup.sql', 'supabase-cart-pieces.sql': 'supabase-analytics.sql',
  'supabase-browsing-towns.sql': 'supabase-analytics-live.sql', 'supabase-test-orders.sql': 'supabase-pos-orders.sql',
};
const marks = [];
for (const m of cte('marks').matchAll(/^\s*\('(supabase-[a-z0-9-]+\.sql)', '([tcfgkbr])', (null|'[^']*'), (null|'(?:[^']|'')*'), '((?:[^']|'')*)'\),?$/gm)) {
  marks.push({ file: m[1], kind: m[2], a: m[3] === 'null' ? null : m[3].slice(1, -1), b: m[4] === 'null' ? null : m[4].slice(1, -1).replace(/''/g, "'") });
}
is(marks.length === cte('marks').split('\n').length && marks.length >= 120, 'it looks for ' + marks.length + ' things in all, each read here');
const without = names.filter((f) => f !== 'supabase-safety-check.sql' && !marks.some((k) => k.file === f));
is(without.length === 0 && !marks.some((k) => k.file === 'supabase-safety-check.sql'), 'at least one for every file but the safety check, which needs none', without.join(', '));
is(marks.filter((k) => k.kind === 'r').map((k) => k.file).join() === 'supabase-hardening.sql', 'the hardening\'s own record is looked for in the hardening alone');
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const like = (p) => new RegExp(String(p).split('').map((ch) => (ch === '%' ? '[\\s\\S]*' : ch === '_' ? '.' : esc(ch))).join(''));
function found(k, text) {
  const n = esc(k.kind === 'c' || k.kind === 'g' || k.kind === 'k' ? k.b : k.a);
  switch (k.kind) {
    case 't': return new RegExp('create table (if not exists )?(public\\.)?' + n + '\\b', 'i').test(text);
    case 'c': return new RegExp('\\b' + n + '\\b', 'i').test(text) && new RegExp('\\b' + esc(k.a) + '\\b', 'i').test(text);
    case 'f': return new RegExp('function (public\\.)?' + n + '\\s*\\(', 'i').test(text);
    case 'g': return new RegExp('create (or replace )?(constraint )?trigger ' + n + '\\b', 'i').test(text);
    case 'k': return new RegExp('constraint ' + n + '\\b', 'i').test(text);
    case 'b': return new RegExp('function (public\\.)?' + esc(k.a) + '\\s*\\(', 'i').test(text) && like(k.b).test(text);
    case 'r': return /insert into public\.schema_migrations/i.test(text);
    default: return false;
  }
}
const texts = {};
const textOf = (f) => (texts[f] = texts[f] || read(f));
const lost = marks.filter((k) => !found(k, textOf(k.file)) || (CONTAINED[k.file] && !found(k, textOf(CONTAINED[k.file]))));
is(lost.length === 0, 'each thing is made in the file it is looked for in, and, for the four whose work is in a newer copy, in that copy too',
   lost.map((k) => k.file + ' ' + k.kind + ' ' + (k.b || k.a)).join(', '));
is(Object.keys(CONTAINED).every((f) => new RegExp(esc(f) + '( is)? in ' + esc(CONTAINED[f]) + '\\b').test(SRC.replace(/\n-- /g, ' '))),
   'its heading names those four, each with the file that contains its work');

/* --------------------------------- 4. what a restore can leave out */
console.log('\n4. What a restore can leave out, and the file each comes with');
const live = [...cte('live').matchAll(/^\s*\((\d+), '([a-z_]+)', '(?:[^']|'')*', '(supabase-[a-z0-9-]+\.sql)'\),?$/gm)].map((m) => ({ tbl: m[2], with: m[3] }));
const rules = [...cte('rules').matchAll(/^\s*\((\d+), '([a-z_]+)', '(?:[^']|'')*', '(supabase-[a-z0-9-]+\.sql)', '((?:[^']|'')*)'\),?$/gm)]
  .map((m) => ({ name: m[2], with: m[3], statement: m[4].replace(/''/g, "'") }));
is(live.length === 6 && live.every((l) => new RegExp('alter publication supabase_realtime add table public\\.' + l.tbl + '\\b').test(textOf(l.with))),
   'the 6 live-update tables: each added to the list by the file named with it', live.filter((l) => !new RegExp('add table public\\.' + l.tbl + '\\b').test(textOf(l.with))).map((l) => l.tbl + ' / ' + l.with).join(', '));
is(rules.length === 9 && rules.every((r) => new RegExp('create policy "?' + r.name + '"?\\s', 'i').test(textOf(r.with))),
   'the 9 picture-storage rules: each made by the file named with it', rules.filter((r) => !new RegExp('create policy "?' + r.name + '"?\\s', 'i').test(textOf(r.with))).map((r) => r.name + ' / ' + r.with).join(', '));
is(rules.every((r) => r.statement.indexOf('create policy ' + r.name + ' on storage.objects for ') === 0 && /\);$/.test(r.statement)),
   'each rule\'s statement makes that rule, on storage.objects, whole');
const pgNet = (/then 'Comes with (supabase-[a-z0-9-]+\.sql) \(its line above\)\.'/.exec(SRC) || [])[1];
is(!!pgNet && /create extension if not exists pg_net\b/.test(textOf(pgNet)), 'pg_net: made by the file named with it (' + pgNet + ')');
is(/In a new query, run:  create extension if not exists pg_net with schema extensions;/.test(SRC), 'and its statement, if missing: create extension if not exists pg_net with schema extensions;');

/* --------------------------------------------------- 5. where it is used */
console.log('\n5. The same report wherever build 98 shows it');
const status = require(path.join(ROOT, 'tools', 'backup', 'status.cjs'));
is(path.resolve(status.FILE) === path.join(ROOT, FILE), 'tools/backup/status.cjs reads this file');
const wrapped = split(status.reportSql(SRC));
is(!/;/.test(wrapped.code) && /\) as r\s*$/.test(wrapped.code), 'and asks it whole, as one question with no semicolon left over');
is(/^out=\$\(STATUS_TEST_DB=\S+ node "\$here\/tests\/status-report\.js" 2>&1\)$/m.test(dbcheck) && /^echo "\d+\. What the database has/m.test(dbcheck),
   'tools/db-check.sh runs it on real databases (its last step)');
const backup = read('tools/backup/backup.cjs');
is(/require\('\.\/status\.cjs'\)/.test(backup) && /run\.detail\.status = await ST\.ofDatabase\(/.test(backup), 'each backup copy asks it, and keeps the answer with the run');
const infra = read('assets/admin/infra.js');
is(/detail->status/.test(infra) && /function statusOf\(/.test(infra) && /All SQL files/.test(infra), 'Admin > Infrastructure Health shows what the newest copy found');

console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  The report of what the database has, as a file: all ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
