<h1><img src="docs/images/antigravity-mark.png" width="36" height="36" align="center" alt="Antigravity" /> Antigravity Pro</h1>

[繁體中文](README.md) · [简体中文](README.zh-CN.md)

**A more complete AI workspace for Android.**

Multiple accounts, configurable model roles, managed system prompts and a compact professional workbench.

[Download public preview candidate v2.5.0-5755f472](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-5755f472) · [Earlier candidate v2.5.0-2a78213e](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e) · [Issues](https://github.com/infycat/android-antigravity-pro/issues)

## Downloads and versions

**The local fixed baseline remains 2.5.0/2a78213e** (SHA-256 `2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`); this publication does not promote it. v2.5.0-5755f472 is a public pre-release preview candidate, not a stable release. Complete-APK provenance, authentication, licensing and cross-device release gates remain open. Public r3/r4/r5 partial-source snapshots cannot rebuild the full APK. The new APK and SHA-256 sidecar use matching clean filenames and digest. GitHub’s “Source code” ZIP is not an installer.

## What makes it Pro?

- **Multiple accounts** — Manage and switch between signed-in accounts, and batch refresh saved profile details and available model quota without switching into each account. Plan tier is not included in this batch refresh.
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

The account list supports **Refresh all** to update saved account names, avatars, email addresses and server-provided quota without switching accounts or signing in again. It uses each account’s already-saved authorization data; expired credentials may prevent an update. Plan tier is not included. Candidate `5755f472` passed a five-account batch-refresh check on MuMu without switching the active account or sending a model request.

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

New: [r4 quota-failover source and tests](r4/README.md) and [r5 2a78213e locale source and tests](r5/README.md). The original r3 and r4 snapshots remain unchanged.

The public **r3 subset contains nine client source/test files: six interface modules and three tests**. The original snapshot remains under `r3/`. This is not a complete Android project and cannot build the full APK on its own.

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
