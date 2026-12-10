/* =====================================================================
   WHAT A COPY OF THE SHOP'S TABLES DOES NOT CARRY (website build 98)

   pg_dump, asked for the shop's schema (public), leaves out three things
   the website needs, because they belong to the database as a whole
   rather than to that schema:

     - the live-update list: the tables whose changes Supabase Realtime
       sends to open pages (the publication supabase_realtime): the chat,
       its notes, the analytics' live view and the product pulse;
     - the picture-storage rules: who may read, add, change and remove
       files in Supabase Storage (the policies on storage.objects);
     - pg_net, the extension the database calls the web with (the chat's
       and the orders' notifications).

   A restore without them gives a shop whose tables and rows are all
   there, whose chat does not update by itself, whose uploads are refused
   and whose database cannot send its notifications. Until build 98 the
   copy did not carry them and the check did not look for them.

   From build 98 each copy records the three (RECORD_SQL, kept with the
   copy's counts), and the restore check, the drill and a real restore
   (tools/backup/restore.cjs into) put them back (sql) and compare what
   came back with what was recorded (compare). Nothing here runs on the
   shop's own database except RECORD_SQL, which only reads.
   ===================================================================== */
'use strict';

/* The extensions the website's own SQL files make (supabase-chat-phase7.sql
   makes pg_net; supabase-chat.sql and supabase-fixes.sql make pgcrypto). A
   new Supabase project has pgcrypto and uuid-ossp already; pg_net it does
   not. Supabase's own extensions are Supabase's to make, and are left be. */
const OURS = ['pg_net', 'pgcrypto', 'uuid-ossp'];
/* The Storage tables the website's rules are on. Supabase's own Storage
   tables carry none of the shop's rules. */
const RULE_TABLES = ['objects', 'buckets'];

/* Read with an empty search path, so that every function a rule calls is
   written with its schema (public.may(...), not may(...)), and the rule
   means the same in whatever database it is put back into. Only reads. */
const RECORD_SQL = `set search_path = '';
select json_build_object(
  'realtimeThere', exists (select 1 from pg_publication where pubname = 'supabase_realtime'),
  'realtime', (select coalesce(json_agg(schemaname || '.' || tablename order by schemaname, tablename), '[]')
                 from pg_publication_tables where pubname = 'supabase_realtime'),
  'storagePolicies', (select coalesce(json_agg(json_build_object('table', tablename, 'name', policyname,
                        'permissive', permissive, 'roles', roles, 'cmd', cmd, 'qual', qual, 'check', with_check)
                        order by tablename, policyname), '[]')
                 from pg_policies where schemaname = 'storage' and tablename in ('objects', 'buckets')),
  'extensionsAt', (select coalesce(json_object_agg(e.extname, n.nspname), '{}')
                     from pg_extension e join pg_namespace n on n.oid = e.extnamespace),
  'available', (select coalesce(json_object_agg(name, true), '{}') from pg_available_extensions
                 where name in ('pg_net', 'pgcrypto', 'uuid-ossp')))`;

const OLD_COPY = 'this copy was made before build 98: it does not carry the live-update list, the picture-storage rules ' +
                 'or pg_net. After a restore, run supabase-status.sql in the new project\'s SQL editor: each of them that is ' +
                 'missing has a line giving the statement that puts it back (RECOVERY.md).';

const q = (id) => '"' + String(id).replace(/"/g, '""') + '"';
const lit = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const dollar = (body) => {
  let tag = 'vqb98';
  while (body.indexOf('$' + tag + '$') > -1) tag += 'x';
  return '$' + tag + '$';
};
const splitName = (t) => { const i = String(t).indexOf('.'); return [String(t).slice(0, i), String(t).slice(i + 1)]; };
const isRecord = (rec) => !!(rec && Array.isArray(rec.realtime) && Array.isArray(rec.storagePolicies) && rec.extensionsAt);

/* The tables of the live-update list a copy can put back: those in the
   schema the copy restores (public). */
function realtimeOurs(rec) { return (rec.realtime || []).filter((t) => splitName(t)[0] === 'public'); }

function policySql(p) {
  const roles = (p.roles || []).map((r) => (r === 'public' ? 'public' : q(r))).join(', ') || 'public';
  return 'create policy ' + q(p.name) + ' on storage.' + q(p.table) +
    ' as ' + (String(p.permissive).toUpperCase() === 'RESTRICTIVE' ? 'restrictive' : 'permissive') +
    ' for ' + String(p.cmd || 'ALL').toLowerCase() + ' to ' + roles +
    (p.qual != null ? ' using (' + p.qual + ')' : '') +
    (p.check != null ? ' with check (' + p.check + ')' : '');
}
function block(body) {
  const d = dollar(body);
  return 'do ' + d + ' begin\n' + body + '\nend ' + d + ';';
}

/* The SQL that puts the three back. Every statement looks first, so it
   can be run again, and changes nothing that is already there. '' for a
   copy made before build 98. */
function sql(rec) {
  if (!isRecord(rec)) return '';
  const out = ['-- Put back by the website\'s backup tools (build 98): what a copy of the tables does not carry.',
               'set client_min_messages = warning;'];
  OURS.filter((x) => rec.extensionsAt[x]).forEach((x) => {
    const at = rec.extensionsAt[x];
    out.push(block('  if not exists (select 1 from pg_extension where extname = ' + lit(x) + ')\n' +
                   '     and exists (select 1 from pg_available_extensions where name = ' + lit(x) + ') then\n' +
                   '    execute ' + lit('create schema if not exists ' + q(at)) + ';\n' +
                   '    execute ' + lit('create extension ' + q(x) + ' with schema ' + q(at)) + ';\n' +
                   '  end if;'));
  });
  const tables = realtimeOurs(rec);
  if (rec.realtimeThere || tables.length) {
    out.push(block('  if not exists (select 1 from pg_publication where pubname = \'supabase_realtime\') then\n' +
                   '    create publication supabase_realtime;\n' +
                   '  end if;'));
  }
  tables.forEach((t) => {
    const [s, n] = splitName(t);
    out.push(block('  if not exists (select 1 from pg_publication_tables where pubname = \'supabase_realtime\'\n' +
                   '                 and schemaname = ' + lit(s) + ' and tablename = ' + lit(n) + ') then\n' +
                   '    execute ' + lit('alter publication supabase_realtime add table ' + q(s) + '.' + q(n)) + ';\n' +
                   '  end if;'));
  });
  rec.storagePolicies.filter((p) => RULE_TABLES.indexOf(p.table) > -1).forEach((p) => {
    out.push(block('  if not exists (select 1 from pg_policies where schemaname = \'storage\'\n' +
                   '                 and tablename = ' + lit(p.table) + ' and policyname = ' + lit(p.name) + ') then\n' +
                   '    execute ' + lit(policySql(p)) + ';\n' +
                   '  end if;'));
  });
  return out.join('\n') + '\n';
}

/* What came back against what was recorded. `after` is RECORD_SQL's answer
   from the database restored into. problems: something did not come back;
   notes: said, and not a failure (a check database that cannot load
   Supabase's own pg_net, a copy from before build 98). */
const norm = (x) => (x == null ? null : String(x).replace(/[\s()]/g, '').toLowerCase());
function compare(rec, after, where) {
  const problems = [], notes = [];
  if (!isRecord(rec)) { notes.push(OLD_COPY); return { problems, notes, old: true, realtime: 0, rules: 0, pgNet: false }; }
  after = after || { realtime: [], storagePolicies: [], extensionsAt: {}, available: {} };
  const back = after.realtime || [];
  realtimeOurs(rec).forEach((t) => { if (back.indexOf(t) < 0) problems.push('the live-update list: ' + t + ' did not come back'); });
  (rec.realtime || []).filter((t) => realtimeOurs(rec).indexOf(t) < 0)
    .forEach((t) => notes.push('the live-update list also had ' + t + ', which is not the shop\'s own and is not in the copy'));
  const rules = after.storagePolicies || [];
  rec.storagePolicies.filter((p) => RULE_TABLES.indexOf(p.table) > -1).forEach((p) => {
    const b = rules.find((x) => x.table === p.table && x.name === p.name);
    if (!b) { problems.push('the picture-storage rules: ' + p.name + ' did not come back'); return; }
    const same = b.cmd === p.cmd && String(b.permissive) === String(p.permissive) &&
      JSON.stringify((b.roles || []).slice().sort()) === JSON.stringify((p.roles || []).slice().sort()) &&
      norm(b.qual) === norm(p.qual) && norm(b.check) === norm(p.check);
    if (!same) problems.push('the picture-storage rules: ' + p.name + ' came back different');
  });
  const at = after.extensionsAt || {}, can = after.available || {};
  OURS.filter((x) => rec.extensionsAt[x]).forEach((x) => {
    if (at[x]) return;
    if (!can[x]) {
      if (where === 'check') notes.push(x + ': recorded, and put back by a real restore into Supabase; this check\'s database (plain PostgreSQL) cannot load it');
      else problems.push(x + ' could not be put back: this database cannot load it (on Supabase: Database > Extensions)');
    } else problems.push(x + ' did not come back');
  });
  return { problems, notes, old: false, realtime: realtimeOurs(rec).filter((t) => back.indexOf(t) > -1).length,
           rules: rules.length, pgNet: !!at.pg_net };
}

/* The first few errors psql printed, for the run's list of problems. */
function errorsOf(stderr) {
  return String(stderr || '').split('\n').filter((l) => /ERROR/.test(l)).slice(0, 3).map((l) => l.replace(/^.*?ERROR:\s*/, '').slice(0, 200));
}

module.exports = { RECORD_SQL, OURS, OLD_COPY, sql, compare, isRecord, policySql, errorsOf };
