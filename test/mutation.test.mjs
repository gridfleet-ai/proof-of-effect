import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defineGate, mutationTest, formatReport } from '../src/index.js';
import { verifiedSourceGate } from '../examples/verified-source-gate.mjs';

const ctx = {
  now: Date.parse('2027-01-15T00:00:00Z'),
  verified: {
    'alpha.example': { verifiedAt: '2027-01-10T00:00:00Z' },
    'beta.example': { verifiedAt: '2026-09-01T00:00:00Z' },
  },
};

const FULL = [
  { name: 'GREEN verified domain', expect: 'admit', item: { domain: 'alpha.example', testFixture: false } },
  { name: 'GREEN url form', expect: 'admit', item: { domain: 'https://www.alpha.example/x', testFixture: false } },
  { name: 'RED test fixture', expect: 'refuse', reason: 'test_fixture', item: { domain: 'alpha.example', testFixture: true } },
  { name: 'RED unverified', expect: 'refuse', reason: 'not_verified', item: { domain: 'zeta.example', testFixture: false } },
  { name: 'RED stale', expect: 'refuse', reason: 'verification_stale', item: { domain: 'beta.example', testFixture: false } },
  { name: 'RED missing domain', expect: 'refuse', reason: 'no_domain', item: { testFixture: false } },
  { name: 'RED null item errors and refuses', expect: 'refuse', reason: 'gate_error', item: null },
];

test('GREEN: a full fixture set kills every generated mutant', () => {
  const r = mutationTest(verifiedSourceGate, FULL, { ctx });
  assert.equal(r.fixtures.failed, 0, formatReport(r));
  assert.deepEqual(r.mutants.survived, [], formatReport(r));
  assert.equal(r.mutants.killRate, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.mutants.results.map((m) => m.mutant), ['admit-all', 'refuse-all', 'invert', 'admit-on-error', 'ignore-field:domain', 'ignore-field:testFixture']);
  assert.match(formatReport(r), /-> OK$/);
});

test('RED: a suite with only GREEN fixtures is not OK (admit-all survives)', () => {
  const r = mutationTest(verifiedSourceGate, FULL.filter((f) => f.expect === 'admit'), { ctx });
  assert.equal(r.ok, false);
  assert.ok(r.mutants.survived.includes('admit-all'));
  assert.ok(r.problems.some((p) => p.startsWith('no RED fixture')));
});

test('RED: a suite with only unpinned RED fixtures is not OK (refuse-all survives)', () => {
  const reds = FULL.filter((f) => f.expect === 'refuse').map(({ reason, ...f }) => f);
  const r = mutationTest(verifiedSourceGate, reds, { ctx });
  assert.equal(r.ok, false);
  assert.ok(r.mutants.survived.includes('refuse-all'));
  assert.ok(r.problems.some((p) => p.startsWith('no GREEN fixture')));
});

test('pinned refusal reasons kill refuse-all even without GREENs, but the suite is still not OK', () => {
  const r = mutationTest(verifiedSourceGate, FULL.filter((f) => f.expect === 'refuse'), { ctx });
  assert.ok(!r.mutants.survived.includes('refuse-all'));
  assert.equal(r.ok, false, 'a GREEN fixture is always required');
});

test('RED: dropping the test-fixture RED lets ignore-field:testFixture survive', () => {
  const r = mutationTest(verifiedSourceGate, FULL.filter((f) => f.reason !== 'test_fixture'), { ctx });
  assert.equal(r.ok, false);
  assert.deepEqual(r.mutants.survived, ['ignore-field:testFixture']);
});

test('RED: without an error-path fixture, admit-on-error survives', () => {
  const r = mutationTest(verifiedSourceGate, FULL.filter((f) => f.reason !== 'gate_error'), { ctx });
  assert.equal(r.ok, false);
  assert.deepEqual(r.mutants.survived, ['admit-on-error']);
});

test('RED: a broken gate that forgot a check fails its own fixtures', () => {
  const forgetful = defineGate({ name: 'forgetful', check: (item, c) => (item.domain && c.verified[item.domain] ? null : 'not_verified') });
  const r = mutationTest(forgetful, FULL, { ctx });
  assert.equal(r.ok, false);
  assert.ok(r.fixtures.failed > 0);
});

test('skipFields declares a field the gate does not read; it is reported, not mutated', () => {
  const fx = FULL.map((f) => (f.item ? { ...f, item: { ...f.item, note: 'free text' } } : f));
  const noisy = mutationTest(verifiedSourceGate, fx, { ctx });
  assert.ok(noisy.mutants.survived.includes('ignore-field:note'), 'an unread field shows up as a survivor');
  const declared = mutationTest(verifiedSourceGate, fx, { ctx, skipFields: ['note'] });
  assert.equal(declared.ok, true);
  assert.deepEqual(declared.declaredIgnored, ['note']);
});

test('threshold lets a team ratchet up from a partial kill rate', () => {
  const r = mutationTest(verifiedSourceGate, FULL.filter((f) => f.reason !== 'gate_error'), { ctx, threshold: 0.8 });
  assert.equal(r.ok, true);
  assert.ok(r.mutants.killRate >= 0.8 && r.mutants.killRate < 1);
});

test('RED: mutationTest refuses a plain function and malformed fixtures', () => {
  assert.throws(() => mutationTest(() => ({}), FULL));
  const r = mutationTest(verifiedSourceGate, [...FULL, { name: 'typo', expect: 'admitt', item: {} }], { ctx });
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.startsWith('malformed fixture')));
});
