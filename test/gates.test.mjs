import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineGate, composeGates, canonicalize } from '../src/index.js';
import { verifiedSourceGate } from '../examples/verified-source-gate.mjs';

const amountGate = defineGate({
  name: 'amount-cap',
  check: (item, ctx) => (item.amount <= ctx.cap ? null : 'over_cap'),
});

test('GREEN: a gate splits items into admitted and refused with reasons and indexes', () => {
  const r = amountGate([{ amount: 5 }, { amount: 50 }, { amount: 10 }], { cap: 10 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.admitted, [{ amount: 5 }, { amount: 10 }]);
  assert.deepEqual(r.refused, [{ index: 1, reason: 'over_cap' }]);
});

test('GREEN: gate results are frozen', () => {
  const r = amountGate([{ amount: 1 }], { cap: 10 });
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.admitted) && Object.isFrozen(r.refused));
});

test('RED: an exception inside the check refuses the whole batch', () => {
  const r = amountGate([{ amount: 1 }, null, { amount: 2 }], { cap: 10 });
  assert.equal(r.ok, false);
  assert.equal(r.admitted.length, 0);
  assert.equal(r.refused.length, 3);
  assert.match(r.error, /^gate_error: /);
});

test('RED: a boolean verdict is ambiguous and refuses the batch', () => {
  const g = defineGate({ name: 'bool', check: () => false });
  const r = g([{}, {}]);
  assert.equal(r.ok, false);
  assert.equal(r.admitted.length, 0);
  assert.match(r.error, /boolean/);
});

test('RED: an async check refuses the batch (no silent pass on an unresolved Promise)', () => {
  const g = defineGate({ name: 'async', check: async () => null });
  const r = g([{}]);
  assert.equal(r.ok, false);
  assert.match(r.error, /Promise/);
});

test('RED: an empty-string reason refuses the batch', () => {
  const g = defineGate({ name: 'empty', check: () => '' });
  assert.equal(g([{}]).ok, false);
});

test('RED: non-array input admits nothing', () => {
  const r = amountGate({ amount: 1 }, { cap: 10 });
  assert.equal(r.ok, false);
  assert.equal(r.admitted.length, 0);
  assert.equal(r.error, 'items_not_array');
});

test('RED: invalid gate definitions are rejected', () => {
  assert.throws(() => defineGate({ name: 'Bad Name', check: () => null }));
  assert.throws(() => defineGate({ name: 'ok-name' }));
});

test('composeGates: every gate must admit; the first refusal is tagged with its gate', () => {
  const nonEmpty = defineGate({ name: 'has-memo', check: (i) => (i.memo ? null : 'no_memo') });
  const both = composeGates('payment-guard', amountGate, nonEmpty);
  const r = both([{ amount: 1, memo: 'a' }, { amount: 99, memo: 'b' }, { amount: 1 }], { cap: 10 });
  assert.equal(r.admitted.length, 1);
  assert.deepEqual(r.refused.map((x) => x.reason), ['amount-cap:over_cap', 'has-memo:no_memo']);
});

test('RED: composeGates refuses everything if any member gate errors', () => {
  const broken = defineGate({ name: 'broken', check: () => { throw new Error('boom'); } });
  const r = composeGates('c', amountGate, broken)([{ amount: 1 }], { cap: 10 });
  assert.equal(r.ok, false);
  assert.equal(r.admitted.length, 0);
});

const NOW = Date.parse('2027-01-15T00:00:00Z');
const verified = {
  'alpha.example': { verifiedAt: '2027-01-10T00:00:00Z' },
  'beta.example': { verifiedAt: '2026-09-01T00:00:00Z' },
  'gamma.example': { verifiedAt: 'unknown' },
};

test('example gate GREEN: a recently verified domain is admitted (URL forms normalised)', () => {
  const r = verifiedSourceGate([{ domain: 'https://www.Alpha.example/pricing' }], { verified, now: NOW });
  assert.equal(r.admitted.length, 1);
});

test('example gate RED: each refusal reason', () => {
  const r = verifiedSourceGate(
    [{ domain: 'alpha.example', testFixture: true }, { domain: 'beta.example' }, { domain: 'gamma.example' }, { domain: 'zeta.example' }, { name: 'no domain' }],
    { verified, now: NOW },
  );
  assert.deepEqual(r.refused.map((x) => x.reason), ['test_fixture', 'verification_stale', 'verification_undated', 'not_verified', 'no_domain']);
});

test('example gate RED: no verification list loaded admits nobody', () => {
  const r = verifiedSourceGate([{ domain: 'alpha.example' }], { now: NOW });
  assert.equal(r.ok, false);
  assert.equal(r.admitted.length, 0);
});

test('canonicalize: key order does not change the bytes; unsupported values throw', () => {
  assert.equal(canonicalize({ b: 1, a: { d: [1, 'x'], c: null } }), canonicalize({ a: { c: null, d: [1, 'x'] }, b: 1 }));
  assert.equal(canonicalize({ b: 1, a: 2 }), '{"a":2,"b":1}');
  assert.throws(() => canonicalize({ n: NaN }));
  assert.throws(() => canonicalize({ d: new Date(0) }));
  const cyc = {};
  cyc.self = cyc;
  assert.throws(() => canonicalize(cyc));
});
