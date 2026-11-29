// Self-mutation check: proves this package's own test suite catches a broken
// implementation. Each mutation below disables one guard in src/. For each, the
// package is copied to a temp directory, the guard is broken, and the full test
// suite runs. A mutant is KILLED if the suite fails. Any survivor, any mutation
// whose target text is not found exactly once, or a failing unmutated control
// run makes this script exit 1.
//
// Run: node scripts/mutate-self.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MUTATIONS = [
  ['receipts.js', 'hash check skipped', "if (expected !== null && !safeEqualHex(expected, hash)) fail('hash_mismatch');", ';'],
  ['receipts.js', 'prev link not checked', "if (expectedPrev !== null && r.prev !== expectedPrev) fail('prev_mismatch');", ';'],
  ['receipts.js', 'sequence not checked', "if (r.seq !== i) fail('seq_mismatch');", ';'],
  ['receipts.js', 'evidence not required', "return evidence ? null : 'no_evidence';", 'return null;'],
  ['receipts.js', 'torn tail ignored', "if (text.length && !text.endsWith('\\n')) errors.push", 'if (false) errors.push'],
  ['receipts.js', 'anchor truncation ignored', '} else if (lines.length <= anchor.seq) {', '} else if (false) {'],
  ['receipts.js', 'key downgrade accepted', "if (key) fail('unkeyed_receipt');", ';'],
  ['receipts.js', 'missing key accepted', "if (!key) fail('key_required');", ';'],
  ['receipts.js', 'broken chain extended', 'if (!v.ok) {', 'if (false) {'],
  ['receipts.js', 'writer lock ignored', "fd = fs.openSync(lock, 'wx');", "fd = fs.openSync(lock, 'w');"],
  ['receipts.js', 'missing file verifies empty', "return { ok: false, count: 0, head: null, errors: [{ line: 0, reason: e.code === 'ENOENT'", "return { ok: true, count: 0, head: null, errors: [], _: [{ line: 0, reason: e.code === 'ENOENT'"],
  ['approvals.js', 'content hash not compared', "if (!safeEqualHex(actual, a.contentSha256)) throw", 'if (false) throw'],
  ['approvals.js', 'expiry not enforced', "if (t >= expires) throw new ApprovalError('EXPIRED', 'approval expired');", ';'],
  ['approvals.js', 'one-shot marker overwritable', "fs.writeFileSync(marker, record, { flag: 'wx' });", 'fs.writeFileSync(marker, record);'],
  ['approvals.js', 'missing store fails open', "throw new ApprovalError('STORE_UNREADABLE', 'one-shot store missing or unreadable');", 'return { ...ok, marker: null };'],
  ['approvals.js', 'no store configured fails open', "if (typeof store !== 'string' || !store) throw", 'if (false) throw'],
  ['approvals.js', 'scope ignored', "if (scope !== undefined && a.scope !== scope) throw", 'if (false) throw'],
  ['approvals.js', 'max TTL ignored', 'if (expires - issued > maxTtlMs) throw', 'if (false) throw'],
  ['approvals.js', 'future issue accepted', 'if (issued - t > skewMs) throw', 'if (false) throw'],
  ['approvals.js', 'MAC not compared', 'if (!safeEqualHex(expected, a.mac)) throw', 'if (false) throw'],
  ['approvals.js', 'approver words not required at check', "if (typeof a.words !== 'string' || a.words.trim().length < MIN_WORDS) throw", 'if (false) throw'],
  ['approvals.js', 'id not validated (path traversal)', "if (typeof a.id !== 'string' || !ID_RE.test(a.id)) throw", 'if (false) throw'],
  ['gates.js', 'exception admits the item', "return refuseAll(name, items, 'gate_error: ' + (e && e.message ? e.message : String(e)));", 'verdict = null;'],
  ['gates.js', 'non-string verdict admits', "return refuseAll(name, items, 'gate_error: check returned '", "admitted.push(items[i]); continue; return refuseAll(name, items, 'gate_error: check returned '"],
  ['gates.js', 'non-array input treated as ok', "return freeze({ gate: name, ok: false, admitted: [], refused: [], error: 'items_not_array' });", "return freeze({ gate: name, ok: true, admitted: [], refused: [] });"],
  ['gates.js', 'compose ignores member error', 'if (!r.ok) throw new GateError', 'if (false) throw new GateError'],
  ['mutation.js', 'GREEN fixture not required', "if (!greens.length) problems.push", 'if (false) problems.push'],
  ['mutation.js', 'every mutant counted as killed', 'killed: killedBy.length > 0', 'killed: true'],
  ['mutation.js', 'refusal reason not compared', '(f.reason === undefined || r.refused[0].reason === f.reason)', 'true'],
  ['canonical.js', 'keys not sorted', '.filter((k) => v[k] !== undefined).sort();', '.filter((k) => v[k] !== undefined);'],
];

function copyPackage(dest) {
  for (const dir of ['src', 'test', 'examples']) fs.cpSync(path.join(root, dir), path.join(dest, dir), { recursive: true });
  fs.copyFileSync(path.join(root, 'package.json'), path.join(dest, 'package.json'));
}

function runSuite(cwd) {
  const r = spawnSync(process.execPath, ['--test', '--test-reporter=dot'], { cwd, encoding: 'utf8', windowsHide: true, timeout: 120000 });
  return r.status;
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'poe-mutate-self-'));
let bad = 0;
try {
  const control = path.join(work, 'control');
  copyPackage(control);
  const controlStatus = runSuite(control);
  console.log(`control (unmutated): ${controlStatus === 0 ? 'PASS' : 'FAIL'}`);
  if (controlStatus !== 0) bad++;

  let killed = 0;
  MUTATIONS.forEach(([file, label, find, replace], i) => {
    const dir = path.join(work, 'm' + i);
    copyPackage(dir);
    const target = path.join(dir, 'src', file);
    const src = fs.readFileSync(target, 'utf8');
    const count = src.split(find).length - 1;
    if (count !== 1) {
      console.log(`INVALID  ${file}: ${label} (target found ${count} times)`);
      bad++;
      return;
    }
    fs.writeFileSync(target, src.replace(find, () => replace));
    const status = runSuite(dir);
    if (status !== 0) {
      killed++;
      console.log(`KILLED   ${file}: ${label}`);
    } else {
      bad++;
      console.log(`SURVIVED ${file}: ${label}`);
    }
  });
  const rate = Math.round((killed / MUTATIONS.length) * 1000) / 10;
  console.log(`self-mutation: ${killed}/${MUTATIONS.length} mutants killed (${rate}%)`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
console.log(bad ? `NOT OK (${bad} problem(s))` : 'OK');
process.exit(bad ? 1 : 0);
