# Test results

Recorded 2026-11-29T02:24:47.831Z on the build whose file hashes are listed at the end of this file.

How it was run: `node scripts/run-hidden.mjs --out <file>`. That script runs each step as a child process with `windowsHide: true`, so no console window opened. The output below is that file, byte for byte. Node v24.22.1 on win32.

## Summary

| Check | Result |
|---|---|
| `node --test` | **68 tests, 68 pass, 0 fail** (50 named RED fixtures, 14 named GREEN, the rest behavior and contract tests) |
| Self-mutation (`scripts/mutate-self.mjs`) | **30/30 mutants killed (100%)**, unmutated control PASS. Each mutant disables one guard in `src/`, and the suite must fail. |
| Gate mutation harness (example gate, in-suite) | 6/6 generated mutants killed (admit-all, refuse-all, invert, admit-on-error, ignore-field:domain, ignore-field:testFixture) |
| Secret and PII scan (`scripts/scan-secrets.mjs`) | **CLEAN, 0 findings** over 27 text files. A rescan after this file was written (28 files) was also CLEAN. |
| Scanner negative fixture | The scanner run on a decoy folder (fake values only, outside the package) reported 10/10 planted patterns: Windows user path, non-allowlisted email, private IPv4, `.local` hostname, phone number, secret assignment, GitHub-style token, JWT, `sk-` key, private-key block. Allowed addresses (`hello@gridfleet.ai`, `*.example`) were not flagged. Exit 1, as designed. |

**The harness caught a real gap during development.** The first self-mutation run reported 29/30: removing the "store must be a string" check survived, because `fs.statSync` also accepts `URL` and `Buffer` values. A RED fixture now pins that contract, and the run is 30/30.

**Not run locally:** Node 20 and 22, and Linux. Only Node 24 on Windows was available. The CI workflow (`.github/workflows/ci.yml`) covers Node 20, 22 and 24 on ubuntu-latest and windows-latest.

## Full output

```text
===== $ node --test --test-reporter=spec
✔ GREEN: the exact reviewed bytes pass once and leave a one-shot marker (6.8242ms)
✔ GREEN: binary content (Buffer) is supported (1.5104ms)
✔ GREEN: a keyed approval verifies with the key (0.8657ms)
✔ GREEN: a scoped approval passes for its own scope (1.1529ms)
✔ RED: one changed byte fails (HASH_MISMATCH) (1.1949ms)
✔ RED: a failed check does not burn the approval (1.1238ms)
✔ RED: non-byte content fails closed (0.5295ms)
✔ RED: an expired approval fails (EXPIRED) (1.0819ms)
✔ RED: a second use fails (REUSED) (1.5986ms)
✔ RED: a keyed approval re-issued under a fresh id to dodge the one-shot marker fails (BAD_MAC) (1.2189ms)
✔ RED: a missing one-shot store fails closed (STORE_UNREADABLE) (0.3938ms)
✔ RED: a non-string store (URL or Buffer) is refused even if it points at a real directory (0.6758ms)
✔ RED: a store path that is a file fails closed (STORE_UNREADABLE) (0.7486ms)
✔ RED: an approval issued in the future fails (NOT_YET_VALID) (0.2426ms)
✔ RED: an approval whose expiry was stretched past maxTtl fails (TTL_TOO_LONG) (0.2337ms)
✔ RED: an approval for another action fails (SCOPE_MISMATCH) (0.322ms)
✔ RED: approver words are required at creation and at check (0.3059ms)
✔ RED: malformed approval objects fail (MALFORMED) (0.315ms)
✔ RED: a path-traversal id is refused before touching the store (0.6859ms)
✔ RED: a keyed approval that was edited fails (BAD_MAC) (0.3093ms)
✔ RED: an unkeyed approval fails where a key is required (BAD_MAC) (0.3171ms)
✔ GREEN: a gate splits items into admitted and refused with reasons and indexes (1.5718ms)
✔ GREEN: gate results are frozen (0.1695ms)
✔ RED: an exception inside the check refuses the whole batch (0.2692ms)
✔ RED: a boolean verdict is ambiguous and refuses the batch (0.1906ms)
✔ RED: an async check refuses the batch (no silent pass on an unresolved Promise) (0.1931ms)
✔ RED: an empty-string reason refuses the batch (0.1914ms)
✔ RED: non-array input admits nothing (0.3353ms)
✔ RED: invalid gate definitions are rejected (0.6837ms)
✔ composeGates: every gate must admit; the first refusal is tagged with its gate (0.3579ms)
✔ RED: composeGates refuses everything if any member gate errors (0.2789ms)
✔ example gate GREEN: a recently verified domain is admitted (URL forms normalised) (0.243ms)
✔ example gate RED: each refusal reason (0.1845ms)
✔ example gate RED: no verification list loaded admits nobody (0.1245ms)
✔ canonicalize: key order does not change the bytes; unsupported values throw (0.4111ms)
✔ GREEN: a full fixture set kills every generated mutant (3.562ms)
✔ RED: a suite with only GREEN fixtures is not OK (admit-all survives) (0.3518ms)
✔ RED: a suite with only unpinned RED fixtures is not OK (refuse-all survives) (0.6358ms)
✔ pinned refusal reasons kill refuse-all even without GREENs, but the suite is still not OK (0.4457ms)
✔ RED: dropping the test-fixture RED lets ignore-field:testFixture survive (0.471ms)
✔ RED: without an error-path fixture, admit-on-error survives (0.2682ms)
✔ RED: a broken gate that forgot a check fails its own fixtures (0.483ms)
✔ skipFields declares a field the gate does not read; it is reported, not mutated (0.9656ms)
✔ threshold lets a team ratchet up from a partial kill rate (0.3367ms)
✔ RED: mutationTest refuses a plain function and malformed fixtures (0.9823ms)
✔ README quickstart runs end to end and refuses the second use (93.8201ms)
✔ GREEN: a clean chain of 3 receipts verifies (10.1567ms)
✔ GREEN: an HMAC-keyed chain verifies with the key (6.4324ms)
✔ GREEN: a matching external anchor verifies (5.7775ms)
✔ GREEN: an empty log is valid and has no head (0.1731ms)
✔ RED: an edited field is detected (hash_mismatch) (4.8822ms)
✔ RED: an edited line whose own hash was recomputed breaks the next link (prev_mismatch) (4.8961ms)
✔ RED: a deleted middle receipt is detected (6.153ms)
✔ RED: a deleted first receipt is detected (5.1168ms)
✔ RED: reordered receipts are detected (4.9047ms)
✔ RED: tail truncation is caught by an external anchor (6.7342ms)
✔ RED: a fully rewritten chain is caught by an external anchor (9.5394ms)
✔ RED: a torn (partial) last write is detected (5.3117ms)
✔ RED: an inserted blank line is detected (4.8782ms)
✔ RED: a missing log file fails, never verifies as empty (0.3208ms)
✔ RED: a keyed chain verified without the key fails (key_required) (4.3432ms)
✔ RED: the wrong key fails (3.9903ms)
✔ RED: downgrade to an unkeyed chain fails when a key is required (4.0158ms)
✔ RED: an effect with no checkable evidence is refused at append (0.8598ms)
✔ RED: malformed evidence is refused (0.1526ms)
✔ RED: an invalid action is refused (0.435ms)
✔ RED: a broken chain is never extended (CHAIN_BROKEN) (7.1754ms)
✔ RED: a held lock refuses a second writer (LOCKED) and leaves the log unchanged (5.3219ms)
ℹ tests 68
ℹ suites 0
ℹ pass 68
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 245.8866
===== exit 0

===== $ node scripts/mutate-self.mjs
control (unmutated): PASS
KILLED   receipts.js: hash check skipped
KILLED   receipts.js: prev link not checked
KILLED   receipts.js: sequence not checked
KILLED   receipts.js: evidence not required
KILLED   receipts.js: torn tail ignored
KILLED   receipts.js: anchor truncation ignored
KILLED   receipts.js: key downgrade accepted
KILLED   receipts.js: missing key accepted
KILLED   receipts.js: broken chain extended
KILLED   receipts.js: writer lock ignored
KILLED   receipts.js: missing file verifies empty
KILLED   approvals.js: content hash not compared
KILLED   approvals.js: expiry not enforced
KILLED   approvals.js: one-shot marker overwritable
KILLED   approvals.js: missing store fails open
KILLED   approvals.js: no store configured fails open
KILLED   approvals.js: scope ignored
KILLED   approvals.js: max TTL ignored
KILLED   approvals.js: future issue accepted
KILLED   approvals.js: MAC not compared
KILLED   approvals.js: approver words not required at check
KILLED   approvals.js: id not validated (path traversal)
KILLED   gates.js: exception admits the item
KILLED   gates.js: non-string verdict admits
KILLED   gates.js: non-array input treated as ok
KILLED   gates.js: compose ignores member error
KILLED   mutation.js: GREEN fixture not required
KILLED   mutation.js: every mutant counted as killed
KILLED   mutation.js: refusal reason not compared
KILLED   canonical.js: keys not sorted
self-mutation: 30/30 mutants killed (100%)
OK
===== exit 0

===== $ node scripts/scan-secrets.mjs
scanned 27 text files under agent-receipts
CLEAN: 0 findings
===== exit 0

node v24.22.1 on win32, finished 2026-11-29T02:24:28.372Z
```

## File hashes of the tested build (SHA-256)

```text
1e4e79487a9567c14ea3f6ade41ab0812e2de3c7d7ca30be050ea2cdf351328d  src/approvals.js
288b7a5419f5ec1555d74d7363e7459a689629152846e12ae478c78537ce557f  src/canonical.js
6517b336a4c9b69638678798cec373c7b509bf9324b80c39de5e4884cf701b5e  src/gates.js
a394e2bb3c067f168e6116b0548b1cc650eb246df99bdf56f0b6e11985138d5c  src/index.js
5dcd0975015aeee4e9ff48aa864e7a6ea1fe840dc12e85b2c3721bfccc50d04d  src/mutation.js
c53c6f6d019dc7af057198abe080872dba4ca008098063cb387ebb3aec541da5  src/receipts.js
3bf57e92fdbd8927c770e961a3bf5199b26c7891e7a1c44ef7771ffdb91428c2  test/approvals.test.mjs
e997035392b3764c3fafb2180557990cbb803518f00d12822674e7e82353cff6  test/gates.test.mjs
c7010c947d9d4a29271ae0877fad9eabcbea7ca2ee0bdb2a4cc2bff5a1f88166  test/mutation.test.mjs
f7c260167d693b3b226ba0565d6afc432181afc2fa8da945723d815f37716c1d  test/quickstart.test.mjs
ab4b021ddf1bfe48db87465e2264cec71c75770b92870def66b5fa6b151e5046  test/receipts.test.mjs
67b28414da36e4161c85dce0045dc79b77eb2d98a070ff51c6ba575311c4d0f7  examples/quickstart.mjs
a4d0a443ecbad3a1759e796d9559f4a16e62cda0baa1ffefe5a25a747b73d867  examples/verified-source-gate.mjs
f72de9b1fa8f3bfe90267a99f2235d3b26d810e116278d4a62e15b8ad0e48428  scripts/mutate-self.mjs
fffe1b4d7b6d3da6aece7c176bf7027061896bbe87946136408cbb420aaae6f0  scripts/run-hidden.mjs
658cb4c34c9da8c3022231423b6eac1a6e97f73646226cd65482da4c3fbecd65  scripts/scan-secrets.mjs
85d732f44d9296a6c3ef4cac8f47646a08bee696e03d9f45cab3d954f346c1d6  package.json
2c289b0af4c86e023cddd5736a24b35b9ec7991efd8f3305be9ecd561fd6f8a7  .github/workflows/ci.yml
```
