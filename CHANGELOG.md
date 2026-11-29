# Changelog

## 0.1.0 (unreleased)

First version, not yet published.
- Effect receipts: hash-chained JSONL with optional HMAC keys, external anchors, evidence checks, a writer lock, and a refusal to extend a broken chain.
- Byte-bound approvals: SHA-256 content binding, approver words, expiry, a max-lifetime cap, scope, optional HMAC, and an exclusive one-shot marker.
- Fail-closed gates: `defineGate`, `runGate` and `composeGates`. Any error or ambiguous verdict refuses the batch.
- Mutation harness: admit-all, refuse-all, invert, admit-on-error and ignore-field mutants, with a kill-rate report.
- Self-mutation script, secret and PII scanner, and CI for Node 20, 22 and 24 on Linux and Windows.
