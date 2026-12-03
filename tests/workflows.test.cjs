/* ===========================================================================
   THE WORKFLOWS FOLLOW GITHUB'S RULES (website build 95)
   .github/workflows/*.yml

   GitHub reads a workflow file before it runs anything in it. A value it
   does not allow in a place makes the whole file invalid: the workflow
   never runs, and every push shows a failed run named after the file.
   That is what happened to the backups from build 92 to 94: the job's
   settings (jobs.backup.env) named the PostgreSQL container by
   ${{ job.services.scratch.id }}, and GitHub gives the "job" context to
   steps only. Nothing here noticed, because the checks looked for the
   line's words, not for where it stood.

   This file checks every ${{ … }} in every workflow, and every if:, against
   GitHub's table of which contexts each place may use ("Context
   availability", docs.github.com, Contexts reference). A place this check
   does not know is a failure too, so a new kind of setting is looked at
   before it is trusted. Build 95 also checked the files with actionlint
   1.7.12, GitHub's rules as a program; this file keeps that one rule
   checked in every deploy, with nothing to install.
   =========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');

let checks = 0, failures = 0;
const ok = (m) => { checks++; console.log('  ✓ ' + m); };
const fail = (m, x) => { checks++; failures++; console.log('  ✗ ' + m + (x ? '\n      ' + String(x).replace(/\n/g, '\n      ') : '')); };
const is = (c, m, x) => (c ? ok(m) : fail(m, x));

const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, '.github', 'workflows');

/* GitHub's table, for the places these workflows use. */
const STEP_ALL = ['github', 'needs', 'strategy', 'matrix', 'job', 'runner', 'env', 'vars', 'secrets', 'steps', 'inputs'];
const ALLOWED = [
  [/^run-name$/, ['github', 'inputs', 'vars']],
  [/^concurrency(\.|$)/, ['github', 'inputs', 'vars']],
  [/^env\./, ['github', 'secrets', 'inputs', 'vars']],
  [/^jobs\.[^.]+\.if$/, ['github', 'needs', 'vars', 'inputs']],
  [/^jobs\.[^.]+\.name$/, ['github', 'needs', 'strategy', 'matrix', 'vars', 'inputs']],
  [/^jobs\.[^.]+\.runs-on(\.|$)/, ['github', 'needs', 'strategy', 'matrix', 'vars', 'inputs']],
  [/^jobs\.[^.]+\.env\./, ['github', 'needs', 'strategy', 'matrix', 'vars', 'secrets', 'inputs']],
  [/^jobs\.[^.]+\.concurrency(\.|$)/, ['github', 'needs', 'strategy', 'matrix', 'vars', 'inputs']],
  [/^jobs\.[^.]+\.timeout-minutes$/, ['github', 'needs', 'strategy', 'matrix', 'vars', 'inputs']],
  [/^jobs\.[^.]+\.continue-on-error$/, ['github', 'needs', 'strategy', 'matrix', 'vars', 'inputs']],
  [/^jobs\.[^.]+\.defaults\.run\./, ['github', 'needs', 'strategy', 'matrix', 'env', 'vars', 'inputs']],
  [/^jobs\.[^.]+\.services\./, ['github', 'needs', 'strategy', 'matrix', 'vars', 'secrets', 'inputs']],
  [/^jobs\.[^.]+\.container\./, ['github', 'needs', 'strategy', 'matrix', 'vars', 'secrets', 'inputs']],
  [/^jobs\.[^.]+\.outputs\./, STEP_ALL],
  [/^jobs\.[^.]+\.steps\.if$/, ['github', 'needs', 'strategy', 'matrix', 'job', 'runner', 'env', 'vars', 'steps', 'inputs']],
  [/^jobs\.[^.]+\.steps\.(name|run|working-directory|shell|timeout-minutes|continue-on-error)$/, STEP_ALL],
  [/^jobs\.[^.]+\.steps\.(env|with)\./, STEP_ALL],
];
const CONTEXTS = ['github', 'env', 'vars', 'job', 'jobs', 'steps', 'runner', 'secrets', 'strategy', 'matrix', 'needs', 'inputs'];

/* The contexts an expression reads: each name that starts a property
   chain or stands alone, outside quotes, that is not a function. */
function contextsOf(expr) {
  const bare = String(expr).replace(/'(?:[^']|'')*'/g, "''");
  const out = [];
  const re = /(^|[^\w.$-])([A-Za-z_][\w-]*)/g;
  let m;
  while ((m = re.exec(bare))) {
    const name = m[2];
    const after = bare.slice(m.index + m[0].length);
    if (/^\s*\(/.test(after)) continue;                     // a function: contains(, format(, success(
    if (['true', 'false', 'null'].indexOf(name) > -1) continue;
    if (/^\d/.test(name)) continue;
    out.push(name);
  }
  return out;
}

/* Each value in a workflow with the place it stands, as GitHub names it:
   "jobs.backup.env.BACKUP_PG", "jobs.backup.steps.if" (a step's own keys
   under steps). Comments are left out; a block (| or >) is one value. */
function placesOf(text) {
  const lines = String(text).split('\n');
  const out = [];
  const stack = [];          // { indent, key, seq }
  let block = null;          // { indent, place, parts }
  const placeOf = () => stack.map((s) => s.key).filter((k) => k !== null).join('.');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const indent = raw.length - raw.replace(/^ +/, '').length;
    if (block) {
      if (raw.trim() === '' || indent > block.indent) { block.parts.push(raw.trim()); continue; }
      out.push({ place: block.place, value: block.parts.join('\n'), line: block.line });
      block = null;
    }
    if (raw.trim() === '' || /^\s*#/.test(raw)) continue;
    let rest = raw.slice(indent);
    let at = indent;
    while (stack.length && stack[stack.length - 1].indent >= at && !(stack[stack.length - 1].seq && stack[stack.length - 1].indent === at && /^- /.test(rest))) {
      stack.pop();
    }
    if (/^- /.test(rest)) {
      // a list item: its keys belong to the list's key (steps, not steps.0)
      if (!(stack.length && stack[stack.length - 1].seq && stack[stack.length - 1].indent === at)) {
        stack.push({ indent: at, key: null, seq: true });
      }
      rest = rest.slice(2);
      at += 2;
      if (/^- /.test(rest) || !/^[\w.-]+:(\s|$)/.test(rest)) {
        const v = rest.replace(/\s+#.*$/, '');
        out.push({ place: placeOf(), value: v, line: i + 1 });
        continue;
      }
    }
    const m = /^([\w.-]+|"[^"]*"|'[^']*'):(?:\s+(.*))?$/.exec(rest);
    if (!m) { out.push({ place: placeOf(), value: rest, line: i + 1 }); continue; }
    const key = m[1].replace(/^["']|["']$/g, '');
    let value = (m[2] || '').replace(/\s+#(?![^'"]*['"]\s*$).*$/, '');
    stack.push({ indent: at, key: key, seq: false });
    if (/^[|>][-+]?\d*$/.test(value.trim())) {
      block = { indent: at, place: placeOf(), parts: [], line: i + 1 };
      continue;
    }
    if (value.trim() !== '') out.push({ place: placeOf(), value: value.trim(), line: i + 1 });
  }
  if (block) out.push({ place: block.place, value: block.parts.join('\n'), line: block.line });
  return out;
}

/* Every expression in a workflow, with what is wrong with it, if anything. */
function problemsOf(text) {
  const problems = [];
  let count = 0;
  for (const v of placesOf(text)) {
    const exprs = [];
    const re = /\$\{\{([\s\S]*?)\}\}/g;
    let m;
    while ((m = re.exec(v.value))) exprs.push(m[1]);
    if (/(^|\.)if$/.test(v.place) && !exprs.length) exprs.push(v.value);   // an if: is an expression without ${{ }} too
    if (!exprs.length) continue;
    const rule = ALLOWED.find((r) => r[0].test(v.place));
    for (const e of exprs) {
      count++;
      const used = contextsOf(e);
      const unknown = used.filter((c) => CONTEXTS.indexOf(c) < 0);
      if (unknown.length) { problems.push('line ' + v.line + ', ' + v.place + ': ' + unknown.join(', ') + ' is not a context: ' + e.trim()); continue; }
      if (!rule) { problems.push('line ' + v.line + ', ' + v.place + ': a place this check does not know (an expression here must be checked by hand, then added to the table): ' + e.trim()); continue; }
      const refused = used.filter((c) => rule[1].indexOf(c) < 0);
      if (refused.length) problems.push('line ' + v.line + ', ' + v.place + ': "' + refused.join('", "') + '" is not allowed here (only ' + rule[1].join(', ') + '): ' + e.trim());
    }
  }
  return { problems, count };
}

/* ---- 1. the check itself, on what went wrong and on what is right -------- */
console.log('\n1. The check itself');
const BUILD_94_BACKUP = [
  'name: Backup',
  'on:',
  '  workflow_dispatch:',
  'jobs:',
  '  backup:',
  '    runs-on: ubuntu-latest',
  '    services:',
  '      scratch:',
  '        image: postgres:17',
  '    env:',
  '      SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}',
  '      BACKUP_PG: docker exec -i ${{ job.services.scratch.id }}',
  '    steps:',
  '      - uses: actions/checkout@v4',
  '      - name: A copy',
  '        if: ${{ !inputs.drill }}',
  '        run: node tools/backup/backup.cjs copy',
].join('\n');
const was = problemsOf(BUILD_94_BACKUP);
is(was.problems.length === 1 && /jobs\.backup\.env\.BACKUP_PG: "job" is not allowed here/.test(was.problems[0]),
   'the backup workflow of builds 92 to 94 is refused, for the reason GitHub gave ("job" in the job\'s settings)', was.problems.join('\n'));
const moved = BUILD_94_BACKUP.replace('      BACKUP_PG: docker exec -i ${{ job.services.scratch.id }}\n', '')
  .replace('        run: node tools/backup/backup.cjs copy', '        env:\n          BACKUP_PG: docker exec -i ${{ job.services.scratch.id }}\n        run: node tools/backup/backup.cjs copy');
const now = problemsOf(moved);
is(now.problems.length === 0 && now.count === 3, 'the same line in a step\'s settings is accepted, as GitHub accepts it', now.problems.join('\n') + ' (' + now.count + ' expressions)');
const secretIf = problemsOf('on: push\njobs:\n  a:\n    if: secrets.X != \'\'\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo\n');
is(secretIf.problems.length === 1 && /"secrets" is not allowed/.test(secretIf.problems[0]),
   'a secret in a job\'s if: is refused (GitHub allows none there), even without ${{ }}', secretIf.problems.join('\n'));
const quoted = problemsOf('on: push\njobs:\n  a:\n    if: github.event_name == \'job.services\' && contains(github.ref, \'steps.x\')\n    runs-on: ubuntu-24.04\n    steps:\n      - run: echo\n');
is(quoted.problems.length === 0, 'words inside quotes and the names of functions are not taken for contexts', quoted.problems.join('\n'));
const block = problemsOf('on: push\njobs:\n  a:\n    if: >-\n      github.event_name == \'push\' &&\n      runner.os == \'Linux\'\n    runs-on: ubuntu-24.04\n    steps:\n      - run: |\n          echo "${{ job.status }}"\n          # ${{ steps.x.outputs.y }} (GitHub reads this one too)\n');
is(block.problems.length === 1 && /jobs\.a\.if: "runner"/.test(block.problems[0]) && block.count === 3,
   'a folded if: is read whole, and a script\'s lines are read even where the shell would skip them', block.problems.join('\n') + ' (' + block.count + ' expressions)');
const unknownPlace = problemsOf('on: push\njobs:\n  a:\n    runs-on: ubuntu-24.04\n    strategy:\n      matrix:\n        n: ${{ fromJSON(vars.N) }}\n    steps:\n      - run: echo\n');
is(unknownPlace.problems.length === 1 && /does not know/.test(unknownPlace.problems[0]), 'an expression in a place the table does not cover is a failure, to be looked at by hand', unknownPlace.problems.join('\n'));

/* ---- 2. this repository's workflows ------------------------------------- */
console.log('\n2. The workflows in .github/workflows/');
const files = fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /\.ya?ml$/.test(f)).sort() : [];
is(['backup.yml', 'release-tag.yml', 'tests.yml'].every((f) => files.indexOf(f) > -1), 'the three are there: tests, release tag and backup', files.join(', '));
let total = 0;
const none = [];
for (const f of files) {
  const text = fs.readFileSync(path.join(DIR, f), 'utf8');
  const r = problemsOf(text);
  total += r.count;
  if (!r.count) none.push(f);
  is(r.problems.length === 0, f + ': every expression (' + r.count + ') uses only what GitHub allows where it stands', r.problems.join('\n'));
  is(!/\t/.test(text), f + ': no tab characters (YAML refuses them)', 'a tab on line ' + (text.split('\n').findIndex((l) => /\t/.test(l)) + 1));
  is(!/\r/.test(text), f + ': plain line endings', 'it has Windows line endings (CR LF)');
}
const backup = fs.existsSync(path.join(DIR, 'backup.yml')) ? fs.readFileSync(path.join(DIR, 'backup.yml'), 'utf8') : '';
const bp = placesOf(backup).filter((v) => /\bjob\.services\.scratch\.id\b/.test(v.value)).map((v) => v.place);
is(bp.length === 2 && bp.every((p) => p === 'jobs.backup.steps.env.BACKUP_PG'),
   'the backup names the PostgreSQL container in its two steps (the copy, the drill), where GitHub allows it', bp.join(', '));
is(none.length === 0 && total >= 10, 'the expressions were found in every file (' + total + ' in all)', (none.length ? 'none in ' + none.join(', ') : 'only ' + total) + ': the reading of the files may be wrong');

console.log(failures ? '\n  ✗ ' + failures + ' of ' + checks + ' checks FAILED' : '\n  GitHub\'s rules for the workflows: all ' + checks + ' checks passed');
process.exit(failures ? 1 : 0);
