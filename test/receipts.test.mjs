import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { appendReceipt, verifyReceipts, verifyReceiptText, checkEffect, sha256Hex, canonicalize } from '../src/index.js';

const T0 = Date.parse('2027-01-15T12:00:00Z');
const KEY = 'test-only-hmac-key-not-a-secret';

function tmpLog() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poe-receipts-'));
  return path.join(dir, 'receipts.jsonl');
}

function seed(file, n = 3, opts = {}) {
  for (let i = 0; i < n; i++) {
    appendReceipt(file, {
      action: 'file.publish',
      actor: 'agent-' + i,
      effect: { sha256: sha256Hex('artifact ' + i), url: 'https://artifacts.example/build/' + i },
    }, { now: T0 + i * 1000, ...opts });
  }
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
}

const reasons = (r) => r.errors.map((e) => e.reason);

test('GREEN: a clean chain of 3 receipts verifies', () => {
  const f = tmpLog();
  seed(f);
  const r = verifyReceipts(f);
  assert.equal(r.ok, true);
  assert.equal(r.count, 3);
  assert.equal(r.head.seq, 2);
  assert.deepEqual(r.errors, []);
});

test('GREEN: an HMAC-keyed chain verifies with the key', () => {
  const f = tmpLog();
  seed(f, 3, { key: KEY });
  assert.equal(verifyReceipts(f, { key: KEY }).ok, true);
});

test('GREEN: a matching external anchor verifies', () => {
  const f = tmpLog();
  seed(f);
  const head = verifyReceipts(f).head;
  assert.equal(verifyReceipts(f, { anchor: head }).ok, true);
});

test('GREEN: an empty log is valid and has no head', () => {
  const r = verifyReceiptText('');
  assert.equal(r.ok, true);
  assert.equal(r.head, null);
});

test('RED: an edited field is detected (hash_mismatch)', () => {
  const f = tmpLog();
  const lines = seed(f);
  const r1 = JSON.parse(lines[1]);
  r1.action = 'file.delete';
  lines[1] = JSON.stringify(r1);
  const r = verifyReceiptText(lines.join('\n') + '\n');
  assert.equal(r.ok, false);
  assert.ok(reasons(r).includes('hash_mismatch'));
});

test('RED: an edited line whose own hash was recomputed breaks the next link (prev_mismatch)', () => {
  const f = tmpLog();
  const lines = seed(f);
  const { hash, ...body } = JSON.parse(lines[1]);
  body.effect = { url: 'https://attacker.example/' };
  // attacker recomputes this line's sha256 (no key needed for an unkeyed chain)
  lines[1] = JSON.stringify({ ...body, hash: sha256Hex(canonicalize(body)) });
  const r = verifyReceiptText(lines.join('\n') + '\n');
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map((e) => [e.line, e.reason]), [[3, 'prev_mismatch']]);
});

test('RED: a deleted middle receipt is detected', () => {
  const f = tmpLog();
  const lines = seed(f, 4);
  lines.splice(1, 1);
  const r = verifyReceiptText(lines.join('\n') + '\n');
  assert.equal(r.ok, false);
  assert.ok(reasons(r).includes('seq_mismatch'));
  assert.ok(reasons(r).includes('prev_mismatch'));
});

test('RED: a deleted first receipt is detected', () => {
  const f = tmpLog();
  const lines = seed(f);
  const r = verifyReceiptText(lines.slice(1).join('\n') + '\n');
  assert.equal(r.ok, false);
  assert.equal(r.errors[0].line, 1);
});

test('RED: reordered receipts are detected', () => {
  const f = tmpLog();
  const lines = seed(f);
  [lines[0], lines[1]] = [lines[1], lines[0]];
  const r = verifyReceiptText(lines.join('\n') + '\n');
  assert.equal(r.ok, false);
  assert.ok(reasons(r).includes('seq_mismatch'));
});

test('RED: tail truncation is caught by an external anchor', () => {
  const f = tmpLog();
  const lines = seed(f, 4);
  const anchor = verifyReceipts(f).head;
  const truncated = lines.slice(0, 2).join('\n') + '\n';
  assert.equal(verifyReceiptText(truncated).ok, true, 'a bare chain cannot see truncation (documented limit)');
  const r = verifyReceiptText(truncated, { anchor });
  assert.deepEqual(reasons(r), ['truncated_below_anchor']);
});

test('RED: a fully rewritten chain is caught by an external anchor', () => {
  const f = tmpLog();
  seed(f);
  const anchor = verifyReceipts(f).head; // recorded elsewhere when receipt #2 was written
  // attacker with write access rebuilds a complete, internally valid chain with different history
  const g = tmpLog();
  for (let i = 0; i < 3; i++) appendReceipt(g, { action: 'file.publish', effect: { providerId: 'forged-' + i } }, { now: T0 + i });
  const rewritten = fs.readFileSync(g, 'utf8');
  assert.equal(verifyReceiptText(rewritten).ok, true, 'a rebuilt unkeyed chain is internally valid (documented limit)');
  const r = verifyReceiptText(rewritten, { anchor });
  assert.deepEqual(reasons(r), ['anchor_mismatch']);
});

test('RED: a torn (partial) last write is detected', () => {
  const f = tmpLog();
  seed(f);
  const text = fs.readFileSync(f, 'utf8');
  const r = verifyReceiptText(text.slice(0, -20));
  assert.equal(r.ok, false);
  assert.ok(reasons(r).includes('torn_tail'));
  assert.ok(reasons(r).includes('malformed_json'));
});

test('RED: an inserted blank line is detected', () => {
  const f = tmpLog();
  const lines = seed(f);
  lines.splice(1, 0, '');
  const r = verifyReceiptText(lines.join('\n') + '\n');
  assert.equal(r.ok, false);
  assert.ok(reasons(r).includes('malformed_json'));
});

test('RED: a missing log file fails, never verifies as empty', () => {
  const r = verifyReceipts(path.join(os.tmpdir(), 'poe-does-not-exist', 'none.jsonl'));
  assert.equal(r.ok, false);
  assert.deepEqual(reasons(r), ['missing_file']);
});

test('RED: a keyed chain verified without the key fails (key_required)', () => {
  const f = tmpLog();
  seed(f, 2, { key: KEY });
  const r = verifyReceipts(f);
  assert.equal(r.ok, false);
  assert.ok(reasons(r).includes('key_required'));
});

test('RED: the wrong key fails', () => {
  const f = tmpLog();
  seed(f, 2, { key: KEY });
  const r = verifyReceipts(f, { key: 'another-test-key' });
  assert.ok(reasons(r).includes('hash_mismatch'));
});

test('RED: downgrade to an unkeyed chain fails when a key is required', () => {
  const f = tmpLog();
  seed(f, 2); // forger without the key writes plain sha256 receipts
  const r = verifyReceipts(f, { key: KEY });
  assert.equal(r.ok, false);
  assert.ok(reasons(r).includes('unkeyed_receipt'));
});

test('RED: an effect with no checkable evidence is refused at append', () => {
  const f = tmpLog();
  assert.throws(() => appendReceipt(f, { action: 'deploy', effect: { exitCode: 0, ok: true } }), { code: 'NO_EVIDENCE' });
  assert.equal(fs.existsSync(f), false);
});

test('RED: malformed evidence is refused', () => {
  assert.equal(checkEffect({ sha256: 'abc' }), 'invalid_sha256');
  assert.equal(checkEffect({ url: 'javascript:alert(1)' }), 'invalid_url');
  assert.equal(checkEffect({ url: 'not a url' }), 'invalid_url');
  assert.equal(checkEffect({ providerId: '   ' }), 'invalid_provider_id');
  assert.equal(checkEffect({ providerId: 'ok', sha256: 'zz' }), 'invalid_sha256', 'one bad field poisons the effect');
  assert.equal(checkEffect(null), 'effect_not_object');
  assert.equal(checkEffect([]), 'effect_not_object');
  assert.equal(checkEffect({ providerId: 'msg_123' }), null);
});

test('RED: an invalid action is refused', () => {
  const f = tmpLog();
  assert.throws(() => appendReceipt(f, { action: '', effect: { providerId: 'x' } }), { code: 'INVALID_ENTRY' });
  assert.throws(() => appendReceipt(f, { action: 'a'.repeat(201), effect: { providerId: 'x' } }), { code: 'INVALID_ENTRY' });
});

test('RED: a broken chain is never extended (CHAIN_BROKEN)', () => {
  const f = tmpLog();
  const lines = seed(f);
  const r0 = JSON.parse(lines[0]);
  r0.actor = 'someone-else';
  lines[0] = JSON.stringify(r0);
  fs.writeFileSync(f, lines.join('\n') + '\n');
  const before = fs.readFileSync(f, 'utf8');
  assert.throws(() => appendReceipt(f, { action: 'more', effect: { providerId: 'p' } }), { code: 'CHAIN_BROKEN' });
  assert.equal(fs.readFileSync(f, 'utf8'), before);
});

test('RED: a held lock refuses a second writer (LOCKED) and leaves the log unchanged', () => {
  const f = tmpLog();
  seed(f, 1);
  fs.writeFileSync(f + '.lock', '');
  const before = fs.readFileSync(f, 'utf8');
  assert.throws(() => appendReceipt(f, { action: 'more', effect: { providerId: 'p' } }), { code: 'LOCKED' });
  assert.equal(fs.readFileSync(f, 'utf8'), before);
  fs.rmSync(f + '.lock');
  appendReceipt(f, { action: 'more', effect: { providerId: 'p' } });
  assert.equal(verifyReceipts(f).count, 2);
});
