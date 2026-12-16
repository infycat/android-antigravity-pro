# Antigravity Pro

[繁體中文](README.md) · [简体中文](README.zh-CN.md)

[![Android 7.0+](https://img.shields.io/badge/Android-7.0%2B-3DDC84.svg?style=flat-square&logo=android&logoColor=white)](docs/COMPATIBILITY.md)
[![Latest release](https://img.shields.io/github/v/release/infycat/android-antigravity-pro?include_prereleases&style=flat-square)](https://github.com/infycat/android-antigravity-pro/releases)
[![Apache-2.0 Licensed](https://img.shields.io/badge/license-Apache--2.0-brightgreen.svg?style=flat-square)](LICENSE)

**A more complete AI workspace for Android: multi-account switching, model role configuration, manageable system prompts, and a compact professional workbench.**

Antigravity Pro is an unofficial, community-developed enhanced Android client that brings multi-account management, Orchestrator role configuration, system prompts, usage analytics, and a workbench together in a single interface. "Pro" refers to the client feature upgrade; it is not a server-side Pro subscription and does not grant any paid model or quota entitlements.

> [!IMPORTANT]
> This is an unofficial community project with no affiliation, endorsement, or association with Google LLC or the official Antigravity team. Features such as multi-account switching and automatic account switching when quota runs out may affect account eligibility. Please read the "Disclaimer" at the end of this document before downloading or using it.

![Multi-account management and quota overview (private content redacted)](docs/images/accounts-failover-e00a36a5-redacted.png)

## Download and versions

The currently published builds are preview candidates (Pre-release), not a stable release (Stable); the release gates for the complete APK remain open. Download the APK from the Release Assets; GitHub's "Source code" ZIP is not an installer.

| Version | Status | Who it is for |
|---|---|---|
| [v2.5.0-e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687) | Latest public preview candidate | Users who want to try the latest features and layout fixes |
| v2.5.0-5755f472 | Previous public preview candidate | Users who need to compare against the previous candidate's behavior |
| v2.5.0-2a78213e | Local fixed baseline | Users who need a fixed baseline for comparison |

See [Releases](https://github.com/infycat/android-antigravity-pro/releases) for other versions. Older versions are retained and will not be deleted when a new candidate is published.

<details>
<summary>Checksum information (SHA-256)</summary>

- Latest candidate APK: `Antigravity-Pro-v2.5.0-e4392687-android.apk`, 165,069,920 bytes
- APK SHA-256: `e4392687f2a16d2fbcb4a32e94e6f946201b5373291f2dec386477b84428c283`
- Core SHA-256: `427d898571875366fa5ab061916ed8715ca6f11a511641170d831cd647ee1669`
- Fixed baseline 2a78213e SHA-256: `2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`

After downloading, verify the file with the attached `.sha256` file and only install it if the checksum matches.

</details>

## Requirements

| Item | Requirement |
|---|---|
| Android version | Android 7.0 / API 24 or later (targetSdk 28) |
| Architecture | The core and runtime use ARM64 and x86_64 adaptation/translation paths; there is no claim of generic ARMv7/32-bit support, and the installer accepting an ABI does not guarantee the core will run |
| WebView and system limits | Android WebView, available storage/memory, and system restrictions on subprocesses and background execution affect startup and tools |
| Account | A sign-in-capable Antigravity account is required; plan, models, quota, and regional entitlements are determined by the server |
| Root / Shizuku | Optional. Used only for additional Android system operations; not a prerequisite for sign-in, chat, prompts, or the workbench |
| Verified scope | The main on-device evidence comes from a designated rooted MuMu instance, x86_64/ARM64 translation, and Android 15 / API 35; native ARM64, non-root devices, and all OEM/Android versions remain to be verified |

See the [compatibility and permissions guide](docs/COMPATIBILITY.md) for details.

## Quick start

1. **Download the APK**: Download the APK and the `.sha256` file from the Assets of the [latest public preview candidate](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687), and verify that the SHA-256 matches. Do not download the "Source code" ZIP; it is not an installer.
2. **Install**: Follow the Android system prompts to install. When upgrading, back up your data first and install over the existing app with the same package name and official signing certificate to preserve your sign-in state; do not uninstall first.
3. **Sign in and add accounts**: Open the app and sign in. In the account entry in Settings you can add or switch signed-in accounts, and use "Refresh all" to batch-update saved accounts' names, avatars, email addresses, plan tiers, and available quota. Accounts whose authorization has expired may fail to update.
4. **First use**: Choose a model and start a conversation. When needed, add rules under "System prompts", or configure the architect/engineer roles in Orchestrator. Whether the official Orchestrator is available depends on your account entitlements; the local role configuration does not unlock paid models.
5. **Optional features**: "Automatically switch accounts and continue when quota runs out" is off by default; read the "Disclaimer" before enabling it. Root / Shizuku only need to be enabled when additional system operations are required.

See the [product guide](docs/PRODUCT_GUIDE.md) for full operating instructions.

## What makes Pro different?

- **Multi-account management** — Manage and switch signed-in accounts within a single app; batch-update saved accounts' basic details, plan tiers, and available model quota without switching one by one. Results depend on server data and the availability of existing authorizations.
- **Automatic switching when quota runs out** — An optional toggle, off by default. After the server explicitly reports long-term quota exhaustion, it selects a signed-in account with confirmable quota for the same model and continues the original conversation using native retry; at most 3 accounts are used per task. Cross-account generation after real quota exhaustion has not yet been tested.
- **System prompt management** — Add, name, edit, and enable or disable prompts; apply dedicated rules by model family, shared across reasoning levels, with global prompts layered on top. Conflicting dedicated rules for the same model produce a warning.
- **Orchestrator role configuration** — Choose the models and reasoning levels available to the architect and the engineer separately; the engineer defaults to the lowest supported level initially. The models actually available depend on account service entitlements; the two roles cannot use the same model enum.
- **Usage analytics** — View available historical usage for the last 7 / 30 days, daily totals, and per-model breakdowns; different reasoning levels of the same model are aggregated. Historical token usage and remaining server quota are different data and are not converted or inferred from one another.
- **Professional workbench** — Workspace, tasks, changes, and Git tabs are concentrated in the main content area, with scrolling and local search, reducing floating-window clutter.
- **Conversation organization** — Pin, archive, and restore-from-archive entries make everyday conversations and in-progress work easier to organize.
- **Upgraded interface and runtime status** — Unified menus, buttons, model icons, and compact spacing for both wide landscape screens and narrow screens; light/dark appearance and toggleable seasonal effects; Root / Shizuku and built-in toolchain status presented in one place.

Plan and model entitlements are determined by the service provider; this app does not grant paid entitlements. Quota shown in the interface reflects only data available from the server; percentages are not converted into token totals that were not provided.

## What's new in this version (v2.5.0-e4392687)

- Fixed responsive layouts for phone portrait, phone landscape, tablets, and short viewports.
- Batch refresh can now sync the subscription plan tiers available for saved accounts; the previously reported 23/23 plan requests returning HTTP 200 were not re-run this time.
- After Refresh Token sign-in/import, the current user's avatar cache is hydrated immediately and an update event is emitted.
- The reasoning slider restores the two-layer starfield, fixed full-track width, and separate click/drag handling.
- Published the r6 partial-source snapshot; it cannot build the complete APK, and the Stable-only release gates remain open.

See the [CHANGELOG](CHANGELOG.md) for the full record.

## Interface preview

The interface screenshots show a development build, with avatars, names, email addresses, private prompts, and conversation titles redacted. Redaction may alter local visual details; the screenshots are for feature and appearance preview only and are not acceptance evidence for the official APK. The Xiaomi 11T in-place upgrade result was reported by the developer earlier and was not retested when the latest candidate was published.

**Main interface and appearance (snow theme)**

![Main interface and appearance, private content redacted](docs/images/appearance-redacted.png)

**System prompt management**

![System prompt management, private content redacted](docs/images/system-prompts-redacted.png)

**Multiple accounts and usage**

![Multiple accounts and usage, private content redacted](docs/images/accounts-redacted.png)

## Usage and feature details

- [Product guide: accounts, official/local Orchestrator, prompts, workbench, usage, and notifications](docs/PRODUCT_GUIDE.md)
- [Android compatibility, ABI, Root / Shizuku, and verified scope](docs/COMPATIBILITY.md)
- [Changelog](CHANGELOG.md)
- [Architecture](docs/ARCHITECTURE.md) · [Partial open-source scope](docs/PARTIAL_SOURCE.md) · [Release process](docs/RELEASING.md) · [r6 partial source](r6/README.md)

If the app fails to start, first record the app version, Android version, ABI, whether the device is rooted, the WebView version, and any error code; if tools are not ready, check the runtime environment status first; account entitlement errors are governed by the server's response.

## Repository structure

```text
android-antigravity-pro/
├── docs/          # Product guide, compatibility guide, architecture documents, and preview images
├── r3/            # Historical partial-source snapshot (nine client code/test files and provenance statement)
├── r4/            # Historical partial-source snapshot (quota-switching incremental implementation/tests)
├── r5/            # Historical partial-source snapshot (multilingual copy and synthetic tests)
├── r6/            # Latest partial-source snapshot (371 allowlist-exported files)
├── tools/         # Maintenance and checking tools
├── CHANGELOG.md   # Changelog
├── LICENSE        # Apache-2.0 license
└── NOTICE         # Upstream attribution and license scope notes
```

## Open-source scope and verification

The r3, r4, and r5 historical snapshots and the r6 partial-source snapshot are currently public. r6 contains 371 source/test files exported via an allowlist plus the necessary verification documents; it is still not a complete Android project and cannot build the complete APK on its own. This repository therefore does not provide build instructions for the complete APK.

Verification performed when the latest candidate was published: APK and core SHA-256 checks, APK hygiene check with 0 errors, Node tests 207/207, Java test suite exit 0, public-release tests 9/9, and partial-source export and pinned-manifest checkout checks exit 0. Four additional tests that depend on unpublished upstream assets were not run and are not counted as passed. Cross-account generation after real quota exhaustion has not yet been verified.

## Sources and acknowledgements

This project is derived from [werdio325-png/antigravity-android](https://github.com/werdio325-png/antigravity-android) (Antigravity for Android), pinned for review at commit `b315e3cf4627de66743ddb5d363a7d56b58d6ade`, retaining its Apache-2.0 license and original author attribution; see [NOTICE](NOTICE) for details. The Antigravity core and service are provided by Google; this project has no affiliation with Google LLC or the official Antigravity team.

## Feedback and support

Please use [GitHub Issues](https://github.com/infycat/android-antigravity-pro/issues) to report interface or functional problems, including the app version, device/Android version, ABI, WebView version, and reproduction steps. Redact avatars, names, email addresses, conversations, prompts, and tokens from screenshots and logs first; do not publish complete sign-in files, credentials, or private keys.

## Disclaimer

> [!IMPORTANT]
> - **Unofficial project**: This project is a community-developed enhanced Android client with no affiliation, endorsement, or association with Google LLC or the official Antigravity team. Third-party names and logos mentioned here are used only to identify the corresponding services; all rights belong to their respective owners.
> - **Use at your own risk**: This project is provided "AS-IS", without warranty of any kind, express or implied. The currently published builds are preview candidates, not a stable release. The developers and contributors accept no responsibility for account restrictions, quota or data loss, or device issues arising from use of this software, including features such as multi-account switching, automatic account switching and continuation when quota runs out, and system prompts.
> - **Accounts and credentials**: Account sign-in state and authorization data are stored on your device. Do not publish email addresses, credentials, prompts, or conversation content in Issues, screenshots, or logs; redact private information before reporting a problem.
> - **Compliance obligations**: Use this project only for learning, research, and lawfully authorized purposes, and strictly comply with the Google Antigravity terms of service and the laws and regulations of your country or region. This app does not grant any paid entitlements; plan and model availability are determined by the service provider. If the upstream project or any rights holder believes this project raises compliance or infringement concerns, please contact us by submitting an Issue.
> - **Open-source scope**: The public source code is a partial snapshot and cannot rebuild the complete APK on its own; see "License and attribution" for the license scope. The core, runtime, and third-party assets that are not included are not covered by this repository's licenses.

## License and attribution

r3 / r4 are provided under the root Apache-2.0 [LICENSE](LICENSE) / [NOTICE](NOTICE); the two first-party code/test files listed in r5 may alternatively be used under MIT (see [r5/LICENSE-MIT](r5/LICENSE-MIT)), while the existing Apache-2.0 grant remains in place. Neither license covers the core, runtime, third-party assets, or service entitlements that are not included. Third-party names and logos in the interface preview are used to identify the corresponding services and do not imply official endorsement.

[LICENSE](LICENSE) · [NOTICE](NOTICE) · [Upstream](https://github.com/werdio325-png/antigravity-android)
