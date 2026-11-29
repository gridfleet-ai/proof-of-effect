# Contributing

Thanks for helping. This is a small security-relevant library, so the bar for changes that touch a guard is deliberately high, and the bar for everything else is deliberately low.

## Quick start

```sh
node --version          # 20 or newer
npm test                # node --test, no install step: there are no dependencies
npm run mutate:self     # proves the tests catch a broken guard
npm run scan            # secret and PII scan
```

## Ground rules

1. **No dependencies.** Not at runtime, not for development. Use the Node standard library. A proposal to add one needs a written case and maintainer consensus (see [GOVERNANCE.md](GOVERNANCE.md)).
2. **Fail closed.** When in doubt, refuse. Any new failure mode (an I/O error, an unexpected type, a timeout) must end in a refusal or an error, never a silent success.
3. **Every guard ships with a RED.** A change that adds or alters a guard in `src/` must include:
   - a RED test that fails without the guard,
   - a GREEN test on realistic input, and
   - a new entry in `scripts/mutate-self.mjs` that disables the guard, which the suite must kill.
   `npm run mutate:self` must report 100%.
4. **No real data in fixtures.** Use reserved names (`*.example`, `example.com`), obviously fake keys (`test-only-...`) and synthetic content. The scanner runs in CI.
5. **Small pull requests.** One concern per PR. Explain *what would make this guard go RED* in the description.

## Developer Certificate of Origin

Contributions are accepted under the [Developer Certificate of Origin 1.1](https://developercertificate.org/). Sign off each commit:

```
git commit -s -m "receipts: refuse effects with an empty providerId"
```

By signing off you certify that you wrote the change or have the right to submit it under the Apache-2.0 license.

## Reporting bugs and proposing features

- **Security issues: do not open a public issue.** See [SECURITY.md](SECURITY.md).
- Bugs: open an issue with a minimal reproduction, ideally as a failing `node:test` case.
- Features: open an issue first. Say which threat it addresses and which non-goal (README, "Threat model") it does not cross.

## Style

ES modules, two-space indent, single quotes, no build step. Error objects carry a stable `code`. Public API changes need a README update in the same PR.
