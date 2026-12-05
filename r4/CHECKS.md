# Checks

From the repository root, with Node.js 22 or newer:

```sh
node --check r4/source/web/src/patches/web_optimizations/quota_failover.js
node --test r4/source/web/tests/quota_failover.test.mjs
```

This snapshot passes the 15 standalone JS cases using synthetic accounts, a fake native adapter and a mock retry callback. No model request, OAuth request or real account switch is performed.

The complete private checkout additionally ran the real native policy against synthetic vault data (17 assertions), APK packaging/signature/bypass checks, four desktop/narrow UI checks and isolated Android preference persistence through an app cold restart. Those are scoped prior results, not tests executable from this subset. The Java suite here is intentionally not run without the omitted host/shims/fixtures. Actual generation across real accounts following real quota exhaustion is NOT tested. No complete public-release clearance is implied.
