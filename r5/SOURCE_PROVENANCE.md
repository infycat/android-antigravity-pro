# Source provenance and omissions

The two r5 code files are project-specific, AI-assisted additions created for infycat's requested account-quota UI localization. They contain no separately supplied third-party source. The implementation is the exact post-change file recorded in the 2a78213e localization worktree's `changed-sources.json`; its SHA-256 is also present in that candidate build input manifest. The test file accompanies the source change and uses synthetic fixtures.

This statement applies only to the two manifest-listed code/test files. They are offered under Apache-2.0 or, at the recipient's option, MIT; the MIT text is in `LICENSE-MIT`. The included `LICENSE` and `NOTICE` preserve the repository-root Apache-2.0 terms and attribution. This does not grant rights to omitted upstream Google/Antigravity code, bundled core/runtime, extracted desktop assets, or service access.

## Files intentionally omitted

The r5 increment omits Android account and credential storage, native bridges, React/UI host, extracted upstream bundle and patch pipeline, model catalogue, full project build scripts, signing material, APK, `.so`, runtime/core archives, user accounts, saved prompt content, conversations, and private device evidence. Those omitted components are required to build the complete APK. The public source snapshots r3, r4 and r5 are selected first-party increments, not the complete source tree for all APK behavior.

No source tree here grants Antigravity Pro subscription entitlements or makes the official service available in a region. The complete APK's redistribution and service compatibility reviews remain separate from this partial-source publication.
