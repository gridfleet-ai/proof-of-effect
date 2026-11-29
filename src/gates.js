// Fail-closed gates. A gate decides, item by item, whether an agent may act on
// something. The check returns null to admit or a non-empty reason string to
// refuse. Anything else (a throw, a boolean, a Promise, an empty string) is a
// broken gate, and a broken gate refuses everything in the batch.

export class GateError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GateError';
  }
}

const NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * defineGate({ name, check(item, ctx) => null | 'reason' })
 * Returns a gate function (items, ctx) => GateResult with .gateName and .check.
 */
export function defineGate({ name, check } = {}) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new GateError('gate name must match ' + NAME_RE);
  if (typeof check !== 'function') throw new GateError('check must be a function');
  const gate = (items, ctx) => runGate(name, check, items, ctx);
  Object.defineProperty(gate, 'gateName', { value: name });
  Object.defineProperty(gate, 'check', { value: check });
  return Object.freeze(gate);
}

/**
 * GateResult: { gate, ok, admitted: item[], refused: [{ index, reason }], error? }
 * ok is true only when the gate ran cleanly (it says nothing about how many were admitted).
 */
export function runGate(name, check, items, ctx = {}) {
  if (!Array.isArray(items)) {
    return freeze({ gate: name, ok: false, admitted: [], refused: [], error: 'items_not_array' });
  }
  const admitted = [];
  const refused = [];
  for (let i = 0; i < items.length; i++) {
    let verdict;
    try {
      verdict = check(items[i], ctx);
    } catch (e) {
      return refuseAll(name, items, 'gate_error: ' + (e && e.message ? e.message : String(e)));
    }
    if (verdict === null || verdict === undefined) {
      admitted.push(items[i]);
    } else if (typeof verdict === 'string' && verdict.trim()) {
      refused.push({ index: i, reason: verdict });
    } else {
      if (verdict && typeof verdict.then === 'function') verdict.then(null, () => {}); // never leave a rejection unhandled
      return refuseAll(name, items, 'gate_error: check returned ' + describe(verdict) + ', expected null or a reason string');
    }
  }
  return freeze({ gate: name, ok: true, admitted, refused });
}

function refuseAll(name, items, error) {
  return freeze({ gate: name, ok: false, admitted: [], refused: items.map((_, index) => ({ index, reason: 'gate_error' })), error });
}

function describe(v) {
  if (v && typeof v.then === 'function') return 'a Promise (async checks are not supported)';
  if (v === '') return 'an empty string';
  return typeof v;
}

function freeze(r) {
  Object.freeze(r.admitted);
  Object.freeze(r.refused);
  r.refused.forEach(Object.freeze);
  return Object.freeze(r);
}

/**
 * All gates must admit. The first refusal reason wins, tagged with the gate name.
 * If any member gate errors on an item, the composite refuses everything.
 */
export function composeGates(name, ...gates) {
  if (!gates.length || gates.some((g) => typeof g !== 'function' || typeof g.check !== 'function')) {
    throw new GateError('composeGates needs gates made by defineGate');
  }
  return defineGate({
    name,
    check(item, ctx) {
      for (const g of gates) {
        const r = runGate(g.gateName, g.check, [item], ctx);
        if (!r.ok) throw new GateError(`${g.gateName}: ${r.error}`);
        if (r.refused.length) return `${g.gateName}:${r.refused[0].reason}`;
      }
      return null;
    },
  });
}
