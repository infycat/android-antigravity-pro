# r5 checks and limits

## Source regression

Command from repository root:

```sh
node r5/source/web/tests/quota_failover.test.mjs
```

Result on 2026-12-06: 16 tests passed, 0 failed. The test reports 27 synthetic locale cases, language-event rerender, listener cleanup, retained toggle state, and mocked read-only native initialization. No model request or real account switch occurred.

The pre-change fixture reproduced the English-label failure; the modified fixture passed. A separate rollback copy restored the original behavior. The local `2a78213e` candidate also has existing MuMu zero-generation acceptance receipts; those private receipts are summarized here but are not copied into this public source snapshot. They do not establish cross-account generation after real quota exhaustion.

## Build and release status

This subset cannot build the complete APK. The fixed local APK SHA-256 is `2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`; it is not attached to a public GitHub Release. The public Releases page currently has no published APK. The complete-APK release gate is separate and remains incomplete.
