// 60-second tour: gate -> approval -> act -> receipt -> verify.
// Run: node examples/quickstart.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  defineGate, mutationTest, formatReport,
  createApproval, assertApproved,
  appendReceipt, verifyReceipts, sha256Hex,
} from '../src/index.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'poe-quickstart-'));
const log = path.join(dir, 'receipts.jsonl');
const store = path.join(dir, 'approvals');
fs.mkdirSync(store);

// 1. A fail-closed gate: only send to recipients on the reviewed allowlist.
const recipientGate = defineGate({
  name: 'recipient-allowlist',
  check: (msg, ctx) => (ctx.allow.includes(msg.to) ? null : 'recipient_not_allowed'),
});
const ctx = { allow: ['ops@customer.example'] };

// 2. Prove the gate can fail: fixtures + generated mutants.
const report = mutationTest(recipientGate, [
  { name: 'allowed recipient', expect: 'admit', item: { to: 'ops@customer.example' } },
  { name: 'unknown recipient', expect: 'refuse', reason: 'recipient_not_allowed', item: { to: 'someone@else.example' } },
  { name: 'malformed message', expect: 'refuse', reason: 'gate_error', item: null },
], { ctx });
console.log(formatReport(report));

// 3. A human approves the exact bytes, once, for one hour.
const draft = JSON.stringify({ to: 'ops@customer.example', subject: 'Weekly report', body: 'Attached.' });
const approval = createApproval(draft, { approver: 'release-manager', words: 'approved, send it', scope: 'send-email' });

// 4. The agent acts only if every guard holds.
const msg = JSON.parse(draft);
const gated = recipientGate([msg], ctx);
if (gated.admitted.length !== 1) throw new Error('gate refused: ' + JSON.stringify(gated.refused));
assertApproved(draft, approval, { store, scope: 'send-email' }); // throws on mismatch, expiry, reuse
const providerId = 'msg_' + sha256Hex(draft).slice(0, 12); // stand-in for the provider's real message id

// 5. Record the effect, then verify the whole chain.
appendReceipt(log, { action: 'email.send', actor: 'report-agent', effect: { providerId, sha256: sha256Hex(draft) } });
console.log('verify:', JSON.stringify(verifyReceipts(log)));

// 6. The same approval cannot be used twice.
try {
  assertApproved(draft, approval, { store, scope: 'send-email' });
} catch (e) {
  console.log('second use refused:', e.code);
}
fs.rmSync(dir, { recursive: true, force: true });
