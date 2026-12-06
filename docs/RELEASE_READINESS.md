# Release readiness

## Current public state — 2026-12-07

- `v2.5.0-5755f472` and `v2.5.0-e4392687` are public GitHub Pre-releases. The latest candidate is a preview, not a Stable release.
- The local fixed baseline remains `2a78213e`; publication does not promote it. Existing release tags and old fixed copies remain intact.
- The e439 candidate APK and r6 partial source are published separately. The public source cannot reproduce the complete APK.
- The e439 verification record and bilingual release notes are in [`docs/releases/20261207-e4392687`](releases/20261207-e4392687/RELEASE_NOTES.md). The Xiaomi 11T result and tier-request count are developer-reported earlier results, not re-tested this round.

## Stable release state

`BLOCKED_PUBLIC_RELEASE` applies to Stable release only. Stable-specific PUB-01..PUB-07 receipts, complete-APK provenance/redistribution review, and broader release evidence remain outstanding. This status does not negate this explicitly authorized Public Pre-release.

## Source snapshot

[`r6`](../r6/README.md) contains a pinned partial-source export with 371 allowlisted source/test files and review records. The source checker passed available tests and syntax checks. Four suites requiring withheld upstream assets remain unavailable and are not counted as passed. r3/r4/r5 snapshots and historical hashes are unchanged.
