# Governance

This document says who decides what in this project and how. It is short on purpose, and it changes as the community grows. Changes to it follow the "Governance changes" rule below.

## Current state (honest)

The project was started by GridFleet LLC, and today all maintainers work there. A one-company project is fragile. The first governance goal is **at least one maintainer from outside GridFleet**, and this document records the path to that.

## Roles

- **Users** run the library and file issues. Their feedback is the main input to the roadmap.
- **Contributors** have had at least one change merged. Anyone can become one.
- **Maintainers** review and merge changes, cut releases, and handle security reports. They are listed in `MAINTAINERS` once the public repository exists.
- **Security responders** are the maintainers who handle private reports under [SECURITY.md](SECURITY.md).

## How decisions are made

1. **Ordinary changes** (docs, tests, refactors, non-guard features) use *lazy consensus*. One maintainer approves, and the change merges if no maintainer objects within 72 hours, or sooner for docs and typos.
2. **Guard changes** are any change to `src/` that can make a refusal into an admission, or that touches hashing, canonical encoding, approval checks or the one-shot store. They need **two maintainer approvals**, from different organizations once that is possible, plus:
   - a RED fixture for the change,
   - a `mutate-self` entry, with `npm run mutate:self` at 100%,
   - CI green on all supported Node versions, and
   - a passing secret scan.
3. **Design principles are binding.** "Fail closed", "no dependencies" and "receipts carry checkable evidence" can be changed only by a governance change, not by a feature PR.
4. **Disagreement.** Maintainers discuss on the issue, in public. If they still disagree after 7 days, they vote. A simple majority of maintainers decides, and on a tie the change does not merge. Nothing ships on silence where a guard is concerned.
5. **Security fixes** may be developed privately and merged by two maintainers without the 72-hour window. Disclosure follows SECURITY.md.

## Becoming a maintainer

A contributor with a sustained record of reviewed contributions (as a guide, five or more merged PRs, including at least one with a RED fixture, or equivalent review work) can be nominated by any maintainer. They become a maintainer if no maintainer objects within 7 days. Maintainers inactive for 12 months move to emeritus status and can return on request.

## Releases

- Every release needs CI green, `npm run check` passing, a CHANGELOG entry, and a signed tag.
- Every release is approved by two maintainers. The release record includes the commit hash and test output.
- npm publication uses provenance (`npm publish --provenance`) from CI, never from a laptop.

## Commercial neutrality

GridFleet LLC uses this library in its own products. To keep the project trustworthy for others:
- The library stays Apache-2.0. No features are moved out of it into a paid edition.
- A GridFleet product need is not, by itself, a reason to merge a change. The same review rules apply.
- Once a maintainer from outside GridFleet exists, a guard change needs an approval from a non-GridFleet maintainer.

## Code of conduct

The [Code of Conduct](CODE_OF_CONDUCT.md) applies everywhere. Maintainers enforce it, and a maintainer who is the subject of a report takes no part in handling it.

## Governance changes

Changes to this file or to the binding design principles need a PR open for at least 14 days and approval from two-thirds of maintainers.
