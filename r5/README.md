# r5 — 2a78213e language update / 多語系增量

This incremental source snapshot corresponds to the quota-failover localization changes included in the locally verified Antigravity Pro 2.5.0 baseline `2a78213e`. It extends the original r4 quota-failover source; r3 and r4 remain unchanged.

Included:

- `quota_failover.js`: English and Traditional Chinese UI/status text through the app's shared i18n API, live language-change updates, and listener cleanup. Account selection, quota classification, switching and retry behavior are unchanged from r4.
- `quota_failover.test.mjs`: synthetic regression tests for the existing controller and locale updates. It does not call a model or switch a real account.
- `PACKAGE_MANIFEST.json`, `SOURCE_PROVENANCE.md`, `CHECKS.md`, the repository `NOTICE`, the Apache-2.0 license copy, and `LICENSE-MIT`. The two manifest-listed r5 code/test files are dual-licensed under Apache-2.0 or MIT; r3/r4 and other assets retain their existing terms.

From the repository root, run the included checks with Node.js:

```sh
node r5/source/web/tests/quota_failover.test.mjs
```

This is **partial source**, not a complete Android project or reproducible APK build tree. It omits the native and React hosts, account bridge, upstream Antigravity bundle, core/runtime binaries, build/signing inputs and other product source. Do not treat this folder or GitHub's source ZIP as an APK download. The APK is not published in Releases.

Real quota exhaustion followed by cross-account generation has not been tested. See [checks](CHECKS.md), [provenance and omissions](SOURCE_PROVENANCE.md), and [the exact manifest](PACKAGE_MANIFEST.json).
