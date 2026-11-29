// Example gate: an agent may act on a record only if the record's domain was
// independently verified recently, and the record is not a test fixture.
// "An AI said so" is not verification; a dated, sourced lookup is.
import { defineGate } from '../src/index.js';

export function normDomain(d) {
  return String(d || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
}

export const verifiedSourceGate = defineGate({
  name: 'verified-source',
  check(item, ctx) {
    const verified = ctx.verified;
    if (!verified || typeof verified !== 'object') throw new Error('no verification list loaded');
    const domain = normDomain(item.domain);
    if (!domain) return 'no_domain';
    if (item.testFixture === true) return 'test_fixture';
    const v = verified[domain];
    if (!v) return 'not_verified';
    const at = Date.parse(v.verifiedAt);
    if (!Number.isFinite(at)) return 'verification_undated';
    if (ctx.now - at > (ctx.maxAgeDays ?? 45) * 86400000) return 'verification_stale';
    return null;
  },
});
