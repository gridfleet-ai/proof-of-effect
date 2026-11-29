# proof-of-effect

**Governance primitives for AI agents. No dependencies. Node 20+.**

> Status: early release, version 0.1.0. Maintained by GridFleet LLC. Feedback and issues are welcome.

When an AI agent sends an email, ships a file or moves a record, three questions matter afterwards: *what did it actually do, did a human really approve exactly that, and would the guard have stopped it if something was wrong?* Logs and exit codes answer none of them well. This kit gives you four small, auditable building blocks that do:

| Module | What it gives you | Fails closed when |
|---|---|---|
| **Effect receipts** | Append-only, hash-chained JSONL log. Each receipt records the action, *evidence of effect* (content SHA-256, provider ID, URL) and the previous receipt's hash. | A line is edited, deleted, inserted, reordered or torn; the tail is truncated below a recorded anchor; a keyed log is checked without its key or downgraded to unkeyed; an effect has no checkable evidence. |
| **Byte-bound approvals** | A human approval bound to the SHA-256 of the exact bytes reviewed, with the approver's own words, an expiry, an optional scope, and single use via an exclusive one-shot marker. | One byte differs, the approval is expired, issued in the future, stretched past the max lifetime, used for another scope, used twice, edited (keyed mode), or the one-shot store is missing or unreadable. |
| **Fail-closed gates** | `check(item) -> null \| 'reason'`. A gate returns `{ admitted, refused: [{ index, reason }] }`. | Any exception, boolean, Promise or empty string inside a check refuses the **whole batch**. |
| **Mutation harness** | Runs your GREEN and RED fixtures against the gate and against generated mutants (`admit-all`, `refuse-all`, `invert`, `admit-on-error`, `ignore-field:<f>`) and reports the kill rate. | There is no GREEN or no RED fixture, any fixture fails, or the kill rate is below your threshold (default 100%). |

## 60-second example

```js
import {
  defineGate, mutationTest, formatReport,
  createApproval, assertApproved,
  appendReceipt, verifyReceipts, sha256Hex,
} from 'proof-of-effect';

// 1. A fail-closed gate.
const recipientGate = defineGate({
  name: 'recipient-allowlist',
  check: (msg, ctx) => (ctx.allow.includes(msg.to) ? null : 'recipient_not_allowed'),
});
const ctx = { allow: ['ops@customer.example'] };

// 2. Prove the gate can fail: every generated mutant must be killed.
console.log(formatReport(mutationTest(recipientGate, [
  { name: 'allowed', expect: 'admit', item: { to: 'ops@customer.example' } },
  { name: 'unknown', expect: 'refuse', reason: 'recipient_not_allowed', item: { to: 'x@else.example' } },
  { name: 'malformed', expect: 'refuse', reason: 'gate_error', item: null },
], { ctx })));
// gate recipient-allowlist: fixtures 3/3 pass, mutants killed 5/5 (100%) -> OK

// 3. A human approves the exact bytes (in your UI, not in the agent).
const draft = JSON.stringify({ to: 'ops@customer.example', subject: 'Weekly report' });
const approval = createApproval(draft, { approver: 'release-manager', words: 'approved, send it', scope: 'send-email' });

// 4. The agent acts only if every guard holds.
if (recipientGate([JSON.parse(draft)], ctx).admitted.length !== 1) throw new Error('refused');
assertApproved(draft, approval, { store: './approvals', scope: 'send-email' }); // throws on any mismatch
const providerId = await sendEmail(draft); // your side effect

// 5. Record the effect, then verify the chain.
appendReceipt('./receipts.jsonl', { action: 'email.send', actor: 'report-agent', effect: { providerId, sha256: sha256Hex(draft) } });
console.log(verifyReceipts('./receipts.jsonl')); // { ok: true, count: 1, head: { seq: 0, hash: '...' }, errors: [] }
```

A runnable version is in [`examples/quickstart.mjs`](examples/quickstart.mjs) (`node examples/quickstart.mjs`), and the test suite runs it.

## API

### Effect receipts
- `appendReceipt(file, { action, effect, actor?, meta? }, { now?, key? })` returns the receipt. It verifies the existing chain first and refuses to extend a broken one (`CHAIN_BROKEN`). It takes an exclusive `<file>.lock` and refuses if the lock is held (`LOCKED`), so a crashed writer needs a human to look before the lock is removed.
- `verifyReceipts(file, { key?, anchor? })` and `verifyReceiptText(text, opts)` return `{ ok, count, head, errors: [{ line, seq?, reason }] }`. A missing or unreadable file is `ok: false`, never an empty success.
- `checkEffect(effect)` returns `null` or a reason. Evidence means at least one of `sha256` (64 hex), `providerId` (non-empty string) or `url` (http/https), and no malformed evidence field. `{ exitCode: 0 }` is not evidence.
- **Anchors.** A bare hash chain cannot detect truncation of its own tail, or a complete rewrite by someone with write access. Record `verifyReceipts(file).head` somewhere the writer cannot change (another system, a signed commit, a ticket) and pass it back as `anchor`.
- **Keys.** Pass `key` to make receipts HMAC-SHA256. Verification with a key refuses unkeyed receipts (`unkeyed_receipt`), so a forger cannot downgrade the log.

### Byte-bound approvals
- `createApproval(content, { approver, words, ttlMs = 1h, scope?, now?, id?, key? })`
- `verifyApproval(content, approval, { now?, scope?, key?, maxTtlMs = 24h, skewMs = 5m })` checks the approval without consuming it.
- `assertApproved(content, approval, { store, ...verifyOptions })` verifies the approval, then consumes it by creating `<store>/<id>.used` with an exclusive create. **The approval is consumed before you act.** If the action crashes afterwards, the approval stays spent and a human decides about a retry. A failed check does not consume it.
- Error codes (`err.code`): `MALFORMED`, `HASH_MISMATCH`, `SCOPE_MISMATCH`, `TTL_TOO_LONG`, `NOT_YET_VALID`, `EXPIRED`, `BAD_MAC`, `REUSED`, `STORE_UNREADABLE`.

### Fail-closed gates
- `defineGate({ name, check(item, ctx) })` returns a gate `(items, ctx) => { gate, ok, admitted, refused, error? }`. Results are frozen.
- `composeGates(name, ...gates)`: every gate must admit. The first refusal is tagged `gateName:reason`. A member error refuses everything.
- Checks are synchronous on purpose. Do I/O first and pass the results in `ctx`. An async check is refused as a gate error rather than silently treated as "admit".

### Mutation harness
- `mutationTest(gate, fixtures, { ctx?, threshold = 1, fields?, skipFields? })` returns a report. `formatReport(report)` returns a summary line plus survivors.
- Fixture: `{ name, expect: 'admit' | 'refuse', item, reason?, ctx? }`. Pin `reason` on RED fixtures. A suite whose REDs only check "refused for some reason" lets a refuse-everything gate pass.
- `ignore-field:<f>` pins field `f` to its value in the first GREEN fixture, simulating a gate that never reads it. If your gate genuinely does not read a field, declare it in `skipFields`, which the report lists as `declaredIgnored`, instead of lowering the threshold.
- A surviving `admit-on-error` means no fixture exercises the gate's error path. Add one.

## Threat model

**Protects against**
- An agent, or a bug, claiming an effect that left no checkable evidence.
- After-the-fact edits, deletions, insertions or reordering of receipts by anyone who cannot also rewrite the whole chain and your anchors. With a key, this extends to anyone who does not hold the key.
- An approval being stretched to cover different bytes, a different action, a later time or a second use.
- Gates that fail open on exceptions, ambiguous return values, async mistakes or unreadable inputs.
- Test suites that cannot fail: green tests on a gate that admits or refuses everything, or ignores a field.

**Assumptions**
- The approval is minted by a component a human actually operates (a button, a signed CLI prompt). It is never minted by the agent that wants the approval.
- The one-shot store and receipt files live on a filesystem with atomic exclusive create (`O_EXCL`), which holds for local disks. Network filesystems may not provide this.
- Clocks are roughly correct. Approvals allow 5 minutes of skew by default.
- HMAC keys are kept out of the agent's reach. A key the agent can read protects nothing against that agent.

**Non-goals**
- **Not identity or authentication.** `approver` and `words` are recorded, not proven. Bind them to your own identity system (SSO, signed sessions) if you need non-repudiation.
- **Not a digital signature scheme.** HMAC is a shared-secret check. Use asymmetric signatures (for example Ed25519) if third parties must verify without the key. This is a candidate for a future version.
- **Not tamper-proof storage.** A bare chain is tamper-evident, not tamper-proof. An attacker with write access can delete the whole file or rebuild a valid chain. Anchors and keys narrow this, and external, append-only storage closes it.
- **Not a sandbox or policy engine.** Gates decide; they do not contain a process that ignores them. Enforce the gate at the only path to the side effect.
- **Not a secret store.** Do not put secrets or personal data in `action`, `effect`, `meta` or approval `words`. Receipts are meant to be shown to auditors.
- **Not concurrent-writer safe beyond a lock file.** One writer at a time per log; a held lock refuses rather than waits.
- **Mutation testing is a floor, not a proof.** Killing these mutants shows the fixtures can notice common breaks. It does not show the gate's policy is correct.

## Development

```sh
npm test               # node --test
npm run mutate:self    # breaks each guard in src/ and proves the suite fails
npm run scan           # pre-release secret and PII scan
npm run check          # all three
```

No runtime or development dependencies. Tested on Node 24 locally; CI covers Node 20, 22 and 24 on Linux and Windows.

## Project
- License: [Apache-2.0](LICENSE)
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md) · Code of conduct: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- Security: [SECURITY.md](SECURITY.md) · Governance: [GOVERNANCE.md](GOVERNANCE.md)
- Maintainer: GridFleet LLC, hello@gridfleet.ai
