# Security Policy

## Supported versions

The project is pre-1.0. Only the latest released `0.x` version receives fixes.

## Reporting a vulnerability

Please report privately. **Do not open a public issue.**

- Email **hello@gridfleet.ai** with the subject line `SECURITY: proof-of-effect`.
- Once the public repository exists, GitHub private vulnerability reporting will also be enabled.

Include the affected version, a description, and a reproduction. A failing `node:test` case is ideal.

## What to expect

- Acknowledgement within 5 business days.
- An initial assessment (accepted, needs information, or not a vulnerability) within 10 business days.
- For accepted issues: a fix, a RED regression test, a new `mutate-self` entry where a guard was missing, and a release note crediting you unless you prefer otherwise.
- Coordinated disclosure: we ask for up to 90 days before public disclosure and will agree a date with you.

## Scope

In scope: any way to make a guard in this library **pass when it should refuse**. Examples are verifying a tampered receipt chain, using an approval for different bytes, a different scope, after expiry or twice, or making a gate admit after an internal error.

Out of scope: the non-goals listed in the README threat model (identity, tamper-proof storage, sandboxing), and attacks that require the HMAC key or write access to both the receipt log and its external anchor.
