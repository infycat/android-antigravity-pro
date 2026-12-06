# Antigravity Pro

[繁體中文](README.md) · [简体中文](README.zh-CN.md)

**A more complete AI workspace for Android.**

Multiple accounts, configurable model roles, managed system prompts and a compact professional workbench.

[View public candidate pre-release v2.5.0](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e) · [Issues](https://github.com/infycat/android-antigravity-pro/issues)

## Downloads and versions

**The current local fixed baseline is 2.5.0/2a78213e** (SHA-256 `2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`). GitHub currently has a public pre-release candidate with an APK asset, but it is not a stable release; complete-APK provenance and release gates remain open. Its incremental partial source is in [r5](r5/README.md); like r3 and r4, it cannot rebuild the APK. The APK and archived-APK checksum sidecars record filenames that do not match their respective assets; the current APK sidecar also includes an internal build label. The r4 source ZIP sidecar filename matches its asset. Do not rely on the two APK sidecars for filename-based verification until corrected. GitHub’s “Source code” ZIP is not an installer.

## What makes it Pro?

- **Multiple accounts** — Manage and switch between signed-in accounts in one app, with available plan and model quota status for each account.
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

New **automatic account switching and resume on quota exhaustion** toggle (off by default): after an explicit server quota-exhaustion error, select a signed-in account with verifiable quota for the same model and invoke the native retry for the original conversation. Up to three accounts per task; retain the Orchestrator architect/executor configuration. Stop on unknown quota, unrelated errors or an uncertain retry result. **Actual cross-account generation following real quota exhaustion has not been tested.** Completed checks cover zero-generation simulation, settings and isolated preference persistence through cold restart.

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
