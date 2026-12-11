/* ===========================================================================
   WHAT THE DATABASE HAS: supabase-status.sql on real databases (website build 98)

   Run by tools/db-check.sh at its end, on the server it has just used.
   Never against the shop's Supabase: it makes and removes its own
   databases (vbp_status_steps, vbp_status_copy, vbp_status_empty).

     1. An empty stand-in project: every file MISSING, and each part a
        restore can leave out says which file it comes with.
     2. One file at a time, in SETUP.md's order, from an empty stand-in
        project: after each, every file run so far is present, every file
        not run yet is MISSING (not PART MISSING: nothing of it is there
        early), and the four files whose work is in a newer copy of an
        earlier file are present from that earlier file on. Each part a
        restore can leave out is checked against the file the report says
        it comes with: a live-update table and pg_net are present exactly
        from that file on; a picture-storage rule is present from that file
        on and never changes after it (so the file is the one that makes
        its current wording); and while that file has not run, the part
        says "Comes with" it.
     3. A copy of db-check's whole database: all 45 present, the safety
        check "not needed", the live-update list, the nine picture-storage
        rules and pg_net present.
     4. Only reads: the report runs where the database refuses every write.
     5. What a restore of an older copy leaves out (a live-update table, a
        picture-storage rule, pg_net), taken away: each MISSING with one
        statement; the statements run as given; all present again, the rule
        exactly as it was.
     6. A file's work missing after the hardening: the report says what to
        run, and following it word for word (the file's own HINT included)
        brings the file back, with nothing else lost.
     7. (website build 100) supabase-chat-phase6.sql as the live shop ran it,
        in a copy older than website 88, which never made
        chat_staff_set_active: the report says present, all 45, and what
        the website does use (chat_may_answer, user_set_active) is there.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const PG = require('../tools/backup/pgtools.cjs');
const S = require('../tools/backup/status.cjs');

const ROOT = path.join(__dirname, '..');
const DB = process.env.STATUS_TEST_DB || 'postgresql://postgres:roundtrip-local@127.0.0.1:5432/vbp_db_check';

let checks = 0, failures = 0;
const is = (c, m, x) => { checks++; if (c) console.log('  ✓ ' + m); else { failures++; console.log('  ✗ ' + m + (x ? '\n      ' + x : '')); } };

/* Whose work is in a newer copy of an earlier file (the report's own header says the same). */
const CONTAINED = {
  'supabase-fixes.sql': 'supabase-setup.sql',
  'supabase-cart-pieces.sql': 'supabase-analytics.sql',
  'supabase-browsing-towns.sql': 'supabase-analytics-live.sql',
  'supabase-test-orders.sql': 'supabase-pos-orders.sql',
};

/* SETUP.md's order, as tools/db-check.sh runs it. */
function setupOrder() {
  const t = fs.readFileSync(path.join(ROOT, 'tools', 'db-check.sh'), 'utf8');
  const list = (name) => {
    const m = new RegExp('^' + name + '="([^"]*)"', 'm').exec(t);
    return m ? m[1].split(/\s+/).filter(Boolean) : [];
  };
  return list('FILES').concat(['supabase-hardening.sql'], list('AFTER'));
}

async function sql(conn, text) {
  return PG.run('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', text], { conn });
}
async function runFile(conn, file) {
  return PG.run('psql', ['-X', '-q', '-1', '-v', 'ON_ERROR_STOP=1', '-f', '-'], { conn, input: fs.readFileSync(path.join(ROOT, file)) });
}
async function fresh(admin, name, template) {
  await sql(admin, 'drop database if exists ' + name);
  const r = await sql(admin, 'create database ' + name + (template ? ' template ' + template : ''));
  if (r.code !== 0) throw new Error('could not make ' + name + ': ' + r.stderr.split('\n')[0]);
  return PG.withDb(admin, name);
}
async function standIn(conn) {
  const r = await runFile(conn, 'tests/supabase-standin/supabase-standin.sql');
  if (r.code !== 0) throw new Error('the Supabase stand-in did not load: ' + r.stderr.split('\n').filter((l) => /ERROR/.test(l))[0]);
  await sql(conn, "insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-0000000000a1', 'owner@shop.test', now())");
}
/* The parts a restore can leave out, and the file the report says each
   comes with, read from the report itself. */
const SRC = fs.readFileSync(S.FILE, 'utf8');
const cte = (name) => ((new RegExp('^' + name + ' \\([^)]*\\) as \\(values\\n([\\s\\S]*?)\\n\\),', 'm')).exec(SRC) || [])[1] || '';
const PARTS = [];
for (const m of cte('live').matchAll(/^\s*\(\d+, '([a-z_]+)', '(?:[^']|'')*', '(supabase-[a-z0-9-]+\.sql)'\)/gm)) {
  PARTS.push({ area: 'Live updates', name: m[1], with: m[2], exact: true });
}
for (const m of cte('rules').matchAll(/^\s*\(\d+, '([a-z_]+)', '(?:[^']|'')*', '(supabase-[a-z0-9-]+\.sql)'/gm)) {
  PARTS.push({ area: 'Picture storage', name: m[1], with: m[2], rule: true });
}
PARTS.push({ area: 'Extensions', name: 'pg_net', with: (/then 'Comes with (supabase-[a-z0-9-]+\.sql) \(its line above\)\.'/.exec(SRC) || [])[1], exact: true });
const POLICIES = "set search_path = ''; select coalesce(json_object_agg(policyname, json_build_object('permissive', permissive, " +
                 "'roles', roles, 'cmd', cmd, 'qual', qual, 'check', with_check)), '{}') from pg_policies " +
                 "where schemaname = 'storage' and tablename = 'objects'";

const byArea = (rows) => rows.reduce((o, r) => { if (S.isFile(r)) o[r.area] = r; return o; }, {});
const line = (rows, area, start) => rows.filter((r) => r.area === area && String(r.item).indexOf(start) === 0)[0] || {};

(async () => {
  const conn = PG.connFromUrl(DB);
  const there = await sql(conn, 'select count(*) from public.orders');
  if (there.code !== 0) {
    console.log('  status report: skipped — no database at ' + DB.replace(/:[^:@/]+@/, ':…@') + ' (' + there.stderr.split('\n')[0] + ')');
    process.exit(0);
  }
  const source = conn.PGDATABASE;
  const admin = PG.withDb(conn, 'postgres');
  const ORDER = setupOrder();
  is(ORDER.length === 45, 'SETUP.md\'s order, as tools/db-check.sh runs it: 45 files', ORDER.length);

  /* ---------------------------------------------------------------- 1. empty */
  console.log('\n1. An empty stand-in project');
  const empty = await fresh(admin, 'vbp_status_empty');
  await standIn(empty);
  let rows = await S.rows(empty);
  is(rows.length === 64, 'the report: 64 lines (a summary, 46 files, the restore summary, 6 + 9 + 1 parts)', rows.length);
  is(rows.filter(S.isFile).map((r) => r.area).join() === ORDER.concat(['supabase-safety-check.sql']).join(),
     'its 46 files are SETUP.md\'s, in SETUP.md\'s order, and the safety check last');
  is(rows[0].status === '0 of 45 present: 45 missing, 0 part missing', 'summary: ' + rows[0].status);
  let f = byArea(rows);
  is(ORDER.every((x) => f[x].status === 'MISSING'), 'every file MISSING');
  is(f['supabase-setup.sql'].todo === 'Run supabase-setup.sql.', 'the first says: ' + f['supabase-setup.sql'].todo);
  is(f['supabase-pos-orders.sql'].todo === 'Run supabase-hardening.sql first (line 29), then supabase-pos-orders.sql.',
     'a file made after the hardening says the hardening comes first');
  is(f['supabase-safety-check.sql'].status === 'not needed', 'the safety check: not needed');
  const extra = rows.filter((r) => ['Live updates', 'Picture storage', 'Extensions'].indexOf(r.area) > -1);
  is(extra.length === 16 && extra.every((r) => r.status === 'MISSING' && /^Comes with supabase-[a-z0-9-]+\.sql \(its line above\)\.$/.test(r.todo)),
     'each part a restore can leave out: MISSING, and which file it comes with');
  await sql(admin, 'drop database if exists vbp_status_empty');

  /* -------------------------------------------------------- 2. file by file */
  console.log('\n2. One file at a time, in SETUP.md\'s order');
  const steps = await fresh(admin, 'vbp_status_steps');
  await standIn(steps);
  is(PARTS.length === 16 && PARTS.every((p) => ORDER.indexOf(p.with) > -1),
     'the report names, for each of its 16 parts, a file in SETUP.md\'s order', JSON.stringify(PARTS.filter((p) => ORDER.indexOf(p.with) < 0)));
  let wrong = [], wrongParts = [], ran = 0;
  const defs = [];
  for (let k = 0; k < ORDER.length; k++) {
    const r = await runFile(steps, ORDER[k]);
    if (r.code !== 0) { wrong.push(ORDER[k] + ' did not run: ' + r.stderr.split('\n').filter((l) => /ERROR/.test(l))[0]); break; }
    ran++;
    let got, all;
    try { all = await S.rows(steps); got = byArea(all); } catch (e) { wrong.push('after ' + ORDER[k] + ' the report failed: ' + e.message); break; }
    PARTS.forEach((p) => {
      const row = line(all, p.area, p.name + ':');
      const done = ORDER.indexOf(p.with) <= k;
      if (done && row.status !== 'present') wrongParts.push('after ' + ORDER[k] + ': ' + p.name + ' says ' + row.status + ', though ' + p.with + ' has run');
      if (!done && p.exact && row.status !== 'MISSING') wrongParts.push('after ' + ORDER[k] + ': ' + p.name + ' is there before ' + p.with + ' has run');
      if (row.status === 'MISSING' && !done && row.todo !== 'Comes with ' + p.with + ' (its line above).') {
        wrongParts.push('after ' + ORDER[k] + ': ' + p.name + ' says ' + row.todo);
      }
    });
    defs[k] = await PG.sqlJson(POLICIES, steps);
    ORDER.forEach((x, i) => {
      const want = i <= k || (CONTAINED[x] && ORDER.indexOf(CONTAINED[x]) <= k) ? 'present' : 'MISSING';
      if (got[x].status !== want) wrong.push('after ' + ORDER[k] + ': ' + x + ' says ' + got[x].status + ', not ' + want);
    });
  }
  is(ran === ORDER.length, 'all ' + ORDER.length + ' files ran, the report asked after each (' + ran + ' times)');
  is(wrong.length === 0, 'after each file: every file run so far present, every file not run yet MISSING, nothing PART MISSING',
     wrong.slice(0, 6).join('\n      '));
  is(wrongParts.length === 0, 'after each file: the 6 live-update tables and pg_net there exactly from the file each comes with, ' +
     'the 9 picture-storage rules from theirs, and until then each says "Comes with" that file', wrongParts.slice(0, 6).join('\n      '));
  const last = defs[ORDER.length - 1] || {};
  const moved = [];
  PARTS.filter((p) => p.rule).forEach((p) => {
    for (let k = ORDER.indexOf(p.with); k < ORDER.length; k++) {
      if (JSON.stringify((defs[k] || {})[p.name]) !== JSON.stringify(last[p.name])) { moved.push(p.name + ' changes after ' + p.with + ', in ' + ORDER[k]); break; }
    }
  });
  is(Object.keys(last).length >= 9 && moved.length === 0,
     'each picture-storage rule is worded as it ends from the file the report names on: that file makes its current wording', moved.join('; '));
  rows = await S.rows(steps);
  is(rows[0].status === 'all 45 present', 'at the end: ' + rows[0].status);
  await sql(admin, 'drop database if exists vbp_status_steps');

  /* ------------------------------------------------- 3. db-check's database */
  console.log('\n3. A copy of db-check\'s whole database');
  const copy = await fresh(admin, 'vbp_status_copy', source);
  rows = await S.rows(copy);
  f = byArea(rows);
  is(rows[0].status === 'all 45 present' && rows[0].todo === '', 'summary: ' + rows[0].status + ', nothing to do');
  is(f['supabase-safety-check.sql'].status === 'not needed', 'the safety check: not needed');
  const restoreSummary = rows.filter((r) => r.area === 'After a restore')[0] || {};
  is(restoreSummary.status === 'live updates 6 of 6, picture-storage rules 9 of 9, pg_net present', 'after a restore: ' + restoreSummary.status);
  const short = S.compact(rows, '2026-12-09T10:00:00Z');
  is(short.files === 45 && short.present === 45 && short.lines.length === 0 && short.pgNet === 'present'
     && short.realtime.join() === '6,6' && short.rules.join() === '9,9', 'kept with a copy: the counts, and no lines', JSON.stringify(short));
  is(S.line(short) === 'all 45 present; live updates 6 of 6, picture-storage rules 9 of 9, pg_net present', 'GitHub\'s summary line: ' + S.line(short));

  /* -------------------------------------------------------- 4. only reads */
  console.log('\n4. Only reads');
  const ro = Object.assign({}, copy, { PGOPTIONS: '-c default_transaction_read_only=on' });
  const write = await sql(ro, 'create table public.zz_status_write (x int)');
  is(write.code !== 0 && /read-only transaction/.test(write.stderr), 'where the database refuses every write (a write tried: refused)');
  let roRows = [];
  try { roRows = await S.rows(ro); } catch (e) { roRows = []; }
  is(roRows.length === 64 && roRows[0].status === 'all 45 present', 'the whole report still runs there: it only reads');

  /* ----------------------------------------- 5. what a restore leaves out */
  console.log('\n5. What a restore of an older copy leaves out');
  const rule = "set search_path = ''; select row_to_json(p) from (select policyname, permissive, roles, cmd, qual, with_check from pg_policies " +
               "where schemaname = 'storage' and tablename = 'objects' and policyname = 'cu_write') p";
  const ruleBefore = await PG.sqlJson(rule, copy);
  let r = await sql(copy, 'alter publication supabase_realtime drop table public.chat_messages; ' +
                          'drop policy cu_write on storage.objects; drop extension pg_net');
  is(r.code === 0, 'taken away: chat_messages from the live-update list, the rule cu_write, pg_net', r.stderr.split('\n')[0]);
  rows = await S.rows(copy);
  const rt = line(rows, 'Live updates', 'chat_messages:');
  const cw = line(rows, 'Picture storage', 'cu_write:');
  const pn = line(rows, 'Extensions', 'pg_net:');
  is(rt.status === 'MISSING' && rt.todo === 'In a new query, run:  alter publication supabase_realtime add table public.chat_messages;', 'live updates, chat_messages: ' + rt.todo);
  is(cw.status === 'MISSING' && /^In a new query, run:  create policy cu_write on storage\.objects for insert to authenticated with check \(/.test(cw.todo), 'picture storage, cu_write: ' + String(cw.todo).slice(0, 90) + '…');
  is(pn.status === 'MISSING' && pn.todo === 'In a new query, run:  create extension if not exists pg_net with schema extensions;', 'pg_net: ' + pn.todo);
  const rs = rows.filter((x) => x.area === 'After a restore')[0] || {};
  is(rs.status === 'live updates 5 of 6, picture-storage rules 8 of 9, pg_net MISSING', 'after a restore: ' + rs.status);
  is(rows[0].status === 'all 45 present', 'the files themselves are all still present (the restore brought them back)');
  const kept = S.compact(rows);
  is(kept.lines.length === 3 && kept.lines.every((l) => l.status === 'MISSING' && /^In a new query, run:/.test(l.todo)),
     'kept with a copy: those three lines, word for word');
  let ranAll = true;
  for (const l of [rt, cw, pn]) {
    const stmt = l.todo.replace(/^In a new query, run:\s+/, '');
    const g = await sql(copy, stmt);
    if (g.code !== 0) { ranAll = false; console.log('      ' + stmt.slice(0, 80) + ': ' + g.stderr.split('\n')[0]); }
  }
  is(ranAll, 'each statement, run exactly as the report gives it');
  rows = await S.rows(copy);
  const rs2 = rows.filter((x) => x.area === 'After a restore')[0] || {};
  is(rs2.status === 'live updates 6 of 6, picture-storage rules 9 of 9, pg_net present', 'then: ' + rs2.status);
  const ruleAfter = await PG.sqlJson(rule, copy);
  is(JSON.stringify(ruleAfter) === JSON.stringify(ruleBefore), 'cu_write is exactly as it was', JSON.stringify(ruleAfter));

  /* --------------------------- 6. a file's work missing, after the hardening */
  console.log('\n6. A file\'s work missing after the hardening, and the report followed');
  r = await sql(copy, "do $$ declare p regprocedure; begin for p in select oid::regprocedure from pg_proc " +
                      "where proname = 'chat_take' and pronamespace = 'public'::regnamespace loop execute 'drop function ' || p; end loop; end $$");
  is(r.code === 0, 'taken away: the function chat_take (supabase-chat-mentions.sql)', r.stderr.split('\n')[0]);
  rows = await S.rows(copy);
  let cm = byArea(rows)['supabase-chat-mentions.sql'];
  is(cm.status === 'PART MISSING: function chat_take', 'supabase-chat-mentions.sql: ' + cm.status);
  is(cm.todo === 'It refuses to run now that supabase-hardening.sql has. Only if it was never run here, or only in an older version: ' +
                 'paste it and Run; it stops, and its HINT gives one line to run first. Run that line, then supabase-chat-mentions.sql, ' +
                 'then again, in this order: supabase-chat-handover.sql, then supabase-hardening.sql again.', 'it says: ' + cm.todo);
  is(rows[0].status === '44 of 45 present: 0 missing, 1 part missing', 'summary: ' + rows[0].status);
  // Followed, word for word.
  r = await runFile(copy, 'supabase-chat-mentions.sql');
  const hint = /HINT:.*?run\s+(delete from public\.schema_migrations where version >= '076';)/.exec(r.stderr.replace(/\s+/g, ' '));
  is(r.code !== 0 && !!hint, 'pasted and run: it stops, and its HINT gives the line', r.stderr.split('\n').slice(0, 2).join(' | '));
  if (hint) await sql(copy, hint[1]);
  rows = await S.rows(copy);
  const hd = byArea(rows)['supabase-hardening.sql'];
  cm = byArea(rows)['supabase-chat-mentions.sql'];
  is(hd.status === 'PART MISSING: its record of runs (083-hardening)' && hd.todo === 'Run supabase-hardening.sql again: it is safe to run again.',
     'with that line run, the hardening says: ' + hd.status + ' · ' + hd.todo);
  is(cm.todo === 'Run supabase-chat-mentions.sql, then again, in this order: supabase-chat-handover.sql.', 'and the file says: ' + cm.todo);
  let followed = true;
  for (const file of ['supabase-chat-mentions.sql', 'supabase-chat-handover.sql', 'supabase-hardening.sql']) {
    const g = await runFile(copy, file);
    if (g.code !== 0) { followed = false; console.log('      ' + file + ': ' + g.stderr.split('\n').filter((l) => /ERROR/.test(l))[0]); }
  }
  is(followed, 'then supabase-chat-mentions.sql, supabase-chat-handover.sql and supabase-hardening.sql, as it says: each ran');
  rows = await S.rows(copy);
  is(rows[0].status === 'all 45 present', 'and then: ' + rows[0].status);
  const rs3 = rows.filter((x) => x.area === 'After a restore')[0] || {};
  is(rs3.status === 'live updates 6 of 6, picture-storage rules 9 of 9, pg_net present', 'nothing else lost: ' + rs3.status);
  r = await runFile(copy, 'supabase-chat-mentions.sql');
  is(r.code !== 0 && /has already been run on this project/.test(r.stderr), 'and the older file refuses again, as before');

  /* ---------------- 7. BUILD 100 · the live shop's older supabase-chat-phase6.sql */
  console.log('\n7. Live chat phase 6 run in a copy older than website 88 (the live shop\'s, 10 December)');
  r = await sql(copy, "do $$ declare p regprocedure; begin for p in select oid::regprocedure from pg_proc " +
                      "where proname = 'chat_staff_set_active' and pronamespace = 'public'::regnamespace loop execute 'drop function ' || p; end loop; end $$");
  is(r.code === 0, 'taken away: the function chat_staff_set_active, which that copy did not make', r.stderr.split('\n')[0]);
  rows = await S.rows(copy);
  const p6 = byArea(rows)['supabase-chat-phase6.sql'];
  is(p6.status === 'present' && p6.todo === '', 'supabase-chat-phase6.sql: ' + p6.status + ', nothing to do (website 99 said PART MISSING)');
  is(rows[0].status === 'all 45 present', 'summary: ' + rows[0].status);
  const used = (await sql(copy, "select count(*) from pg_proc where proname in ('chat_may_answer', 'user_set_active') " +
                                "and pronamespace = 'public'::regnamespace")).stdout.toString().trim();
  is(used === '2', 'what the website does use is still there: chat_may_answer, and user_set_active for switching staff on and off', used);

  await sql(admin, 'drop database if exists vbp_status_copy');
  console.log('\n  ' + (failures ? failures + ' of ' + checks + ' checks FAILED' : checks + ' checks passed'));
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.log('  ✗ the status report check stopped: ' + (e && e.stack || e)); console.log('  checks FAILED'); process.exit(1); });
