/* =====================================================================
   WHAT THE DATABASE HAS: supabase-status.sql, from Node (website build 98)

   supabase-status.sql is the report the shop runs in Supabase's SQL
   Editor: each of the website's 46 SQL files present, MISSING or PART
   MISSING, with what to run, and what a restore of an older copy can leave
   out. It is one SELECT, so it only reads.

   Each backup copy runs the very same file against the live database
   (backup.cjs, copyRun) and keeps a short form of the answer with the
   run, in backup_runs.detail.status. Admin > Infrastructure Health shows
   it from there: the GitHub job is the one thing that can ask the
   database's own lists (a page or a Netlify function can only ask the
   tables Supabase's API offers). The short form keeps every line that is
   not present, word for word, and the counts; a line that is present
   adds nothing to keep.
   ===================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const PG = require('./pgtools.cjs');

const FILE = path.join(__dirname, '..', '..', 'supabase-status.sql');

/* The report as one JSON array, in the report's own order. */
function reportSql(text) {
  const body = String(text == null ? fs.readFileSync(FILE, 'utf8') : text).replace(/;\s*$/, '');
  return 'select coalesce(json_agg(json_build_object(\'n\', r."#", \'area\', r.area, \'item\', r.item, ' +
         '\'status\', r.status, \'todo\', r."do this")), \'[]\'::json) from (\n' + body + '\n) as r';
}

async function rows(conn, prefix, text) {
  const got = await PG.sqlJson(reportSql(text), conn, prefix);
  return Array.isArray(got) ? got : [];
}

const isFile = (r) => /^supabase-[a-z0-9-]+\.sql$/.test(r.area || '');
const EXTRA = ['Live updates', 'Picture storage', 'Extensions'];

/* The short form kept with each copy. */
function compact(list, at) {
  const files = list.filter(isFile);
  const counted = files.filter((r) => r.status !== 'not needed');
  const extra = list.filter((r) => EXTRA.indexOf(r.area) > -1);
  const of = (area) => {
    const xs = extra.filter((r) => r.area === area);
    return [xs.filter((r) => r.status === 'present').length, xs.length];
  };
  const pg = extra.filter((r) => r.area === 'Extensions' && /^pg_net\b/.test(r.item))[0];
  return {
    at: at || new Date().toISOString(),
    files: counted.length,
    present: counted.filter((r) => r.status === 'present').length,
    missing: counted.filter((r) => r.status === 'MISSING').length,
    partial: counted.filter((r) => /^PART MISSING/.test(r.status)).length,
    realtime: of('Live updates'),
    rules: of('Picture storage'),
    pgNet: pg ? pg.status : 'not known',
    lines: list.filter((r) => (isFile(r) || EXTRA.indexOf(r.area) > -1) && r.status !== 'present' && r.status !== 'not needed')
               .map((r) => ({ n: r.n || '', area: r.area, item: r.item, status: r.status, todo: r.todo })),
  };
}

/* One line for GitHub's summary of a run. */
function line(s) {
  if (!s) return 'not asked';
  if (s.error) return 'could not be asked: ' + s.error;
  const head = s.present === s.files ? 'all ' + s.files + ' present'
    : s.present + ' of ' + s.files + ' present (' + s.missing + ' missing, ' + s.partial + ' part missing)';
  return head + '; live updates ' + s.realtime.join(' of ') + ', picture-storage rules ' + s.rules.join(' of ') + ', pg_net ' + s.pgNet;
}

/* Asked of the live database with each copy. Never fails the copy: a
   report that cannot be asked says why instead. */
async function ofDatabase(conn, prefix) {
  try {
    return compact(await rows(conn, prefix));
  } catch (e) {
    return { at: new Date().toISOString(), error: String((e && e.message) || e).slice(0, 300) };
  }
}

module.exports = { FILE, reportSql, rows, compact, line, ofDatabase, isFile };
