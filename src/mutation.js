// Mutation harness for gates. A test suite that passes is a claim; a suite that
// also FAILS when the gate is broken is evidence. Given a gate and fixtures
// (GREEN real-like inputs that must be admitted, RED negatives that must be
// refused) it runs the fixtures against the real gate and against generated
// mutants, and reports how many mutants the fixtures kill.
import { runGate, GateError } from './gates.js';

/**
 * fixture: { name, expect: 'admit' | 'refuse', item, reason?, ctx? }
 *   reason pins the exact refusal reason for a RED fixture (recommended).
 *
 * opts: {
 *   ctx?        default context passed to the check
 *   threshold?  minimum kill rate for ok (default 1, i.e. every mutant killed)
 *   fields?     dot paths to mutate with ignore-field (default: top-level keys seen in fixtures)
 *   skipFields? fields the gate is declared NOT to read; no ignore-field mutant is made for them
 * }
 */
export function mutationTest(gate, fixtures, opts = {}) {
  if (typeof gate !== 'function' || typeof gate.check !== 'function') throw new GateError('mutationTest needs a gate made by defineGate');
  if (!Array.isArray(fixtures)) throw new GateError('fixtures must be an array');
  const { ctx = {}, threshold = 1, skipFields = [] } = opts;
  const problems = [];
  for (const f of fixtures) {
    if (!f || typeof f.name !== 'string' || (f.expect !== 'admit' && f.expect !== 'refuse')) {
      problems.push('malformed fixture: ' + JSON.stringify(f && f.name));
    }
  }
  const greens = fixtures.filter((f) => f && f.expect === 'admit');
  const reds = fixtures.filter((f) => f && f.expect === 'refuse');
  if (!greens.length) problems.push('no GREEN fixture: a gate that refuses everything would pass');
  if (!reds.length) problems.push('no RED fixture: a gate that admits everything would pass');

  const name = gate.gateName;
  const base = runAll(name, gate.check, fixtures, ctx);

  const fields = (opts.fields ?? topLevelFields(fixtures)).filter((p) => !skipFields.includes(p));
  const mutants = [
    { name: 'admit-all', check: () => null },
    { name: 'refuse-all', check: () => 'mutant_refuse_all' },
    { name: 'invert', check: (item, c) => (gate.check(item, c) == null ? 'mutant_inverted' : null) },
    {
      name: 'admit-on-error',
      check: (item, c) => {
        try {
          return gate.check(item, c);
        } catch {
          return null;
        }
      },
    },
    ...fields.map((p) => ({ name: 'ignore-field:' + p, check: ignoreField(gate.check, p, greens) })),
  ];

  const results = mutants.map((m) => {
    const r = runAll(name, m.check, fixtures, ctx);
    const killedBy = r.results.filter((x) => !x.pass).map((x) => x.name);
    return { mutant: m.name, killed: killedBy.length > 0, killedBy };
  });
  const killed = results.filter((r) => r.killed).length;
  const killRate = results.length ? killed / results.length : 0;
  const ok = problems.length === 0 && base.failed === 0 && killRate >= threshold;

  return {
    gate: name,
    ok,
    problems,
    fixtures: { total: base.results.length, passed: base.results.length - base.failed, failed: base.failed, results: base.results },
    mutants: {
      total: results.length,
      killed,
      survived: results.filter((r) => !r.killed).map((r) => r.mutant),
      killRate,
      results,
    },
    declaredIgnored: skipFields,
  };
}

function runAll(name, check, fixtures, defaultCtx) {
  const results = [];
  let failed = 0;
  for (const f of fixtures) {
    if (!f || (f.expect !== 'admit' && f.expect !== 'refuse')) continue;
    const r = runGate(name, check, [f.item], f.ctx ?? defaultCtx);
    let pass;
    let got;
    if (r.admitted.length === 1) got = 'admit';
    else got = 'refuse:' + (r.refused[0] ? r.refused[0].reason : 'none');
    if (f.expect === 'admit') pass = r.ok && r.admitted.length === 1;
    else pass = r.refused.length === 1 && (f.reason === undefined || r.refused[0].reason === f.reason);
    if (!pass) failed++;
    results.push({ name: f.name, expect: f.expect + (f.reason ? ':' + f.reason : ''), got, pass });
  }
  return { results, failed };
}

function topLevelFields(fixtures) {
  const set = new Set();
  for (const f of fixtures) {
    if (f && isPlainObject(f.item)) Object.keys(f.item).forEach((k) => set.add(k));
  }
  return [...set].sort();
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// The mutant behaves as if the gate never looked at `path`: the field is pinned
// to the value it has in the first GREEN fixture that sets it (or removed if no
// GREEN fixture sets it), so the decision can no longer depend on it.
function ignoreField(check, path, greens) {
  const keys = path.split('.');
  let pinned;
  let hasPinned = false;
  for (const g of greens) {
    const v = getPath(g.item, keys);
    if (v.found) {
      pinned = v.value;
      hasPinned = true;
      break;
    }
  }
  return (item, c) => {
    if (!isPlainObject(item)) return check(item, c);
    const copy = structuredClone(item);
    setPath(copy, keys, hasPinned, pinned);
    return check(copy, c);
  };
}

function getPath(obj, keys) {
  let cur = obj;
  for (const k of keys) {
    if (!isPlainObject(cur) || !Object.prototype.hasOwnProperty.call(cur, k)) return { found: false };
    cur = cur[k];
  }
  return { found: true, value: cur };
}

function setPath(obj, keys, has, value) {
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!isPlainObject(cur[keys[i]])) {
      if (!has) return;
      cur[keys[i]] = {};
    }
    cur = cur[keys[i]];
  }
  const last = keys[keys.length - 1];
  if (has) cur[last] = structuredClone(value);
  else delete cur[last];
}

/** One-line human summary, e.g. for CI logs. */
export function formatReport(report) {
  const m = report.mutants;
  const pct = Math.round(m.killRate * 1000) / 10;
  const lines = [
    `gate ${report.gate}: fixtures ${report.fixtures.passed}/${report.fixtures.total} pass, mutants killed ${m.killed}/${m.total} (${pct}%) -> ${report.ok ? 'OK' : 'NOT OK'}`,
  ];
  for (const p of report.problems) lines.push('  problem: ' + p);
  for (const r of report.fixtures.results.filter((x) => !x.pass)) lines.push(`  fixture FAIL ${r.name}: expected ${r.expect}, got ${r.got}`);
  for (const s of m.survived) lines.push('  survived: ' + s + ' (no fixture notices this break)');
  return lines.join('\n');
}
