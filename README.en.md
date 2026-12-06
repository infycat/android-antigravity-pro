<h1><img src="docs/images/antigravity-mark-title-v2.png" width="32" align="bottom" alt="Antigravity" /> Antigravity Pro</h1>

[繁體中文](README.md) · [简体中文](README.zh-CN.md)

**A more complete AI workspace for Android.**

Multiple accounts, configurable model roles, managed system prompts and a compact professional workbench.

[Download latest public preview v2.5.0-e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687) · [Previous candidate v2.5.0-5755f472](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-5755f472) · [Fixed baseline candidate v2.5.0-2a78213e](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e) · [Issues](https://github.com/infycat/android-antigravity-pro/issues)

## Downloads and versions

**The local fixed baseline remains 2.5.0/2a78213e** (SHA-256 `2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`); this publication does not promote it. The latest public candidate `v2.5.0-e4392687` has SHA-256 `e4392687f2a16d2fbcb4a32e94e6f946201b5373291f2dec386477b84428c283` and is a Public Pre-release, not a Stable release. Stable-only release gates remain open. Public r3/r4/r5/r6 partial-source snapshots cannot rebuild the full APK. APK and SHA-256 sidecar filenames match. GitHub’s “Source code” ZIP is not an installer.

## What makes it Pro?

- **Multiple accounts** — Manage and switch between signed-in accounts, and batch refresh saved profile details, available model quota and available plan tier without switching accounts. Results depend on server data and each account’s existing saved authorization. The 23/23 tier-request HTTP 200 result and Xiaomi 11T upgrade were developer-reported earlier and not retested this round.
- **System prompt management** — Create, name, edit and enable prompt profiles. Apply one dedicated rule per model family across reasoning levels, combine it with global prompts, and receive a warning for conflicting dedicated rules.
- **Refined interface** — Consistent menus, buttons, model icons and compact spacing for wide and narrow layouts. Light and dark themes include optional seasonal snow, accumulation and frost effects.
- **Orchestrator roles** — Choose available architect and engineer models and their reasoning levels separately. The engineer starts at the lowest supported level. Model availability depends on the account’s service entitlements.
- **Usage analytics** — Explore available 7-day and 30-day history, daily totals and model details. Reasoning levels of the same model are grouped together. Historical token usage and remaining service quota are separate measurements.
- **Professional workbench** — Workspace, Tasks and Changes & Git tabs occupy the main content area, with scrolling and local search instead of another floating window.
- **Conversation organization** — Pin, archive and restore archived conversations to organize daily chats and ongoing work.
- **Execution environment status** — Inspect Root, Shizuku and bundled toolchain status to identify missing tools or an environment that is not ready.

Plans and model entitlements are controlled by the service provider; this app does not grant paid access. Quota displays use available server data and do not infer an undisclosed token total from a percentage.

## Interface previews

These are MuMu development-build screenshots, privacy-masked using an image editing service. Avatars, names, email addresses, private prompts and conversation titles have been concealed. Editing may affect local visual details; these are feature previews, not official APK acceptance evidence.

### Multiple accounts and quota overview

The account list supports **Refresh all** to update saved account names, avatars, email addresses, server-provided quota and available plan tier without switching accounts or signing in again. It uses each account’s existing saved authorization data; expired credentials may prevent an update. The reported 23/23 tier-related HTTP 200 result and Xiaomi 11T upgrade were not re-run for this publication.

The **automatic account switching and resume on quota exhaustion** toggle is off by default. After an explicit server quota-exhaustion error, it selects a signed-in account with verifiable quota for the same model and invokes the native retry for the original conversation. Up to three accounts per task; retain the Orchestrator architect/executor configuration. Stop on unknown quota, unrelated errors or an uncertain retry result. **Actual cross-account generation following real quota exhaustion has not been tested.**

![Multiple accounts and quota overview](docs/images/accounts-failover-e00a36a5-redacted.png)

### System prompts and model conditions (private content concealed)

![System prompts and model conditions (private content concealed)](docs/images/system-prompts-redacted.png)

### Light appearance and seasonal effects

![Light appearance and seasonal effects](docs/images/appearance-redacted.png)

## Usage and detailed documentation

- [Product guide: accounts, native/local Orchestrator, prompts and workbench](docs/PRODUCT_GUIDE.md)
- [Android, ABI, Root/Shizuku and verified coverage](docs/COMPATIBILITY.md)
- [Architecture, mind map, prompt routing and quota failover](docs/ARCHITECTURE.md)

**Pro means an enhanced Android client, not a backend Pro subscription.** Official Orchestrator generally serves eligible paid Pro-or-higher accounts, subject to actual server availability; use its native route when available. Other plans with enabled regular models may configure local architect/engineer roles without unlocking paid models. A new engineer configuration uses the lowest available effort; existing choices are preserved and identical role enums are rejected.

**The product targets rooted and non-rooted Android devices**, not emulators alone. The current minimum is Android7.0/API24; core ABI, WebView and ROM requirements still apply. Existing evidence is primarily MuMu/API35 and does not establish all-device validation. Root/Shizuku only add optional privileged system operations.

## Partial open source

Public source snapshots r3, r4 and r5 remain unchanged. The new [r6/e4392687 partial-source snapshot](r6/README.md) contains 371 allowlisted source/test files plus integrity and provenance records. It is not a complete Android project and cannot build the full APK on its own.

- [Partial source, omitted dependencies and recorded checks](docs/PARTIAL_SOURCE.md)
- [Source provenance](r3/source/SOURCE_PROVENANCE.md)
- [Future release process](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)

## Feedback and support

Report UI and feature issues through Issues. Include the version, device/Android version and reproduction steps; conceal identity and private content in screenshots.

[GitHub Issues](https://github.com/infycat/android-antigravity-pro/issues) · [infycat](https://github.com/infycat)

## License and attribution

r3/r4 use the repository-root Apache-2.0 LICENSE/NOTICE. The two first-party code/test files listed in r5 may additionally be used under MIT (see [r5/LICENSE-MIT](r5/LICENSE-MIT)); the existing Apache-2.0 grant is preserved. Neither license grants rights to omitted core, runtime, third-party assets or service entitlements. Third-party names and marks in previews identify services and do not imply endorsement.

[LICENSE](LICENSE) · [NOTICE](NOTICE) · [Upstream](https://github.com/werdio325-png/antigravity-android)
