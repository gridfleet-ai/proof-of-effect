import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApproval, verifyApproval, assertApproved } from '../src/index.js';

const T0 = Date.parse('2027-01-15T12:00:00Z');
const HOUR = 3600000;
const KEY = 'test-only-approval-key-not-a-secret';
const CONTENT = JSON.stringify({ to: 'ops@customer.example', subject: 'Quarterly report', body: 'Numbers attached.' });

function store() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'poe-approvals-'));
}
function approve(content = CONTENT, extra = {}) {
  return createApproval(content, { approver: 'release-manager', words: 'approved as reviewed', now: T0, ...extra });
}

test('GREEN: the exact reviewed bytes pass once and leave a one-shot marker', () => {
  const s = store();
  const a = approve();
  const r = assertApproved(CONTENT, a, { store: s, now: T0 + 1000 });
  assert.equal(r.id, a.id);
  assert.equal(r.words, 'approved as reviewed');
  assert.ok(fs.existsSync(r.marker));
  assert.equal(JSON.parse(fs.readFileSync(r.marker, 'utf8')).contentSha256, a.contentSha256);
});

test('GREEN: binary content (Buffer) is supported', () => {
  const bytes = Buffer.from([0, 1, 2, 250, 251, 252]);
  const a = approve(bytes);
  assert.equal(assertApproved(Buffer.from(bytes), a, { store: store(), now: T0 }).id, a.id);
});

test('GREEN: a keyed approval verifies with the key', () => {
  const a = approve(CONTENT, { key: KEY });
  assert.equal(verifyApproval(CONTENT, a, { key: KEY, now: T0 }).id, a.id);
});

test('GREEN: a scoped approval passes for its own scope', () => {
  const a = approve(CONTENT, { scope: 'send-email' });
  assert.ok(assertApproved(CONTENT, a, { store: store(), scope: 'send-email', now: T0 }));
});

test('RED: one changed byte fails (HASH_MISMATCH)', () => {
  const a = approve();
  assert.throws(() => assertApproved(CONTENT.replace('Quarterly', 'quarterly'), a, { store: store(), now: T0 }), { code: 'HASH_MISMATCH' });
});

test('RED: a failed check does not burn the approval', () => {
  const s = store();
  const a = approve();
  assert.throws(() => assertApproved(CONTENT + ' ', a, { store: s, now: T0 }), { code: 'HASH_MISMATCH' });
  assert.equal(fs.readdirSync(s).length, 0);
  assert.ok(assertApproved(CONTENT, a, { store: s, now: T0 }));
});

test('RED: non-byte content fails closed', () => {
  const a = approve();
  assert.throws(() => assertApproved(JSON.parse(CONTENT), a, { store: store(), now: T0 }), { code: 'HASH_MISMATCH' });
});

test('RED: an expired approval fails (EXPIRED)', () => {
  const a = approve();
  assert.throws(() => assertApproved(CONTENT, a, { store: store(), now: T0 + HOUR }), { code: 'EXPIRED' });
  assert.throws(() => assertApproved(CONTENT, a, { store: store(), now: T0 + 5 * HOUR }), { code: 'EXPIRED' });
});

test('RED: a second use fails (REUSED)', () => {
  const s = store();
  const a = approve();
  assertApproved(CONTENT, a, { store: s, now: T0 });
  assert.throws(() => assertApproved(CONTENT, a, { store: s, now: T0 + 1 }), { code: 'REUSED' });
});

test('RED: a keyed approval re-issued under a fresh id to dodge the one-shot marker fails (BAD_MAC)', () => {
  const s = store();
  const a = approve(CONTENT, { key: KEY });
  assertApproved(CONTENT, a, { store: s, now: T0, key: KEY });
  // Unkeyed approvals cannot stop this (documented in the threat model); keyed ones do.
  assert.throws(() => assertApproved(CONTENT, { ...a, id: 'copiedapproval01' }, { store: s, now: T0, key: KEY }), { code: 'BAD_MAC' });
});

test('RED: a missing one-shot store fails closed (STORE_UNREADABLE)', () => {
  const a = approve();
  assert.throws(() => assertApproved(CONTENT, a, { now: T0 }), { code: 'STORE_UNREADABLE' });
  assert.throws(() => assertApproved(CONTENT, a, { store: path.join(os.tmpdir(), 'poe-no-such-store-dir', 'x'), now: T0 }), { code: 'STORE_UNREADABLE' });
});

test('RED: a non-string store (URL or Buffer) is refused even if it points at a real directory', () => {
  const s = store();
  const a = approve();
  assert.throws(() => assertApproved(CONTENT, a, { store: pathToFileURL(s), now: T0 }), { code: 'STORE_UNREADABLE' });
  assert.throws(() => assertApproved(CONTENT, a, { store: Buffer.from(s), now: T0 }), { code: 'STORE_UNREADABLE' });
  assert.equal(fs.readdirSync(s).length, 0);
});

test('RED: a store path that is a file fails closed (STORE_UNREADABLE)', () => {
  const file = path.join(store(), 'not-a-dir');
  fs.writeFileSync(file, '');
  assert.throws(() => assertApproved(CONTENT, approve(), { store: file, now: T0 }), { code: 'STORE_UNREADABLE' });
});

test('RED: an approval issued in the future fails (NOT_YET_VALID)', () => {
  const a = approve(CONTENT, { now: T0 + HOUR });
  assert.throws(() => verifyApproval(CONTENT, a, { now: T0 }), { code: 'NOT_YET_VALID' });
});

test('RED: an approval whose expiry was stretched past maxTtl fails (TTL_TOO_LONG)', () => {
  const a = approve();
  const stretched = { ...a, expiresAt: new Date(T0 + 30 * 24 * HOUR).toISOString() };
  assert.throws(() => verifyApproval(CONTENT, stretched, { now: T0 + 2 * HOUR }), { code: 'TTL_TOO_LONG' });
});

test('RED: an approval for another action fails (SCOPE_MISMATCH)', () => {
  const a = approve(CONTENT, { scope: 'save-draft' });
  assert.throws(() => verifyApproval(CONTENT, a, { scope: 'send-email', now: T0 }), { code: 'SCOPE_MISMATCH' });
  const unscoped = approve();
  assert.throws(() => verifyApproval(CONTENT, unscoped, { scope: 'send-email', now: T0 }), { code: 'SCOPE_MISMATCH' });
});

test('RED: approver words are required at creation and at check', () => {
  assert.throws(() => createApproval(CONTENT, { approver: 'release-manager', words: '' }), { code: 'MALFORMED' });
  assert.throws(() => createApproval(CONTENT, { approver: '', words: 'approved' }), { code: 'MALFORMED' });
  const a = approve();
  assert.throws(() => verifyApproval(CONTENT, { ...a, words: ' ' }, { now: T0 }), { code: 'MALFORMED' });
});

test('RED: malformed approval objects fail (MALFORMED)', () => {
  const a = approve();
  for (const bad of [null, 'yes', [], {}, { ...a, v: 2 }, { ...a, contentSha256: 'abc' }, { ...a, expiresAt: 'soon' }, { ...a, expiresAt: a.issuedAt }]) {
    assert.throws(() => verifyApproval(CONTENT, bad, { now: T0 }), { code: 'MALFORMED' });
  }
});

test('RED: a path-traversal id is refused before touching the store', () => {
  const s = store();
  const a = approve();
  assert.throws(() => assertApproved(CONTENT, { ...a, id: '../../escape-marker' }, { store: s, now: T0 }), { code: 'MALFORMED' });
  assert.throws(() => createApproval(CONTENT, { approver: 'x', words: 'approved', id: '..\\..\\x' }), { code: 'MALFORMED' });
});

test('RED: a keyed approval that was edited fails (BAD_MAC)', () => {
  const a = approve(CONTENT, { key: KEY });
  const edited = { ...a, expiresAt: new Date(T0 + 2 * HOUR).toISOString() };
  assert.throws(() => verifyApproval(CONTENT, edited, { key: KEY, now: T0 }), { code: 'BAD_MAC' });
});

test('RED: an unkeyed approval fails where a key is required (BAD_MAC)', () => {
  assert.throws(() => verifyApproval(CONTENT, approve(), { key: KEY, now: T0 }), { code: 'BAD_MAC' });
  assert.throws(() => verifyApproval(CONTENT, approve(CONTENT, { key: 'other-test-key' }), { key: KEY, now: T0 }), { code: 'BAD_MAC' });
});
