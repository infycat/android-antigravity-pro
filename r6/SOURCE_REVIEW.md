# r6 source review

This review covers the 41 source files whose pinned SHA-256 changed since the prior allowlist, plus four newly added test files. Each reviewed path and current SHA-256 is recorded in `SOURCE_REVIEW.json`; the export policy is `SOURCE_ALLOWLIST.json`.

The review checked for private-key blocks, API/access-key patterns, personal Windows paths, personal email, and non-text/native payloads. GitHub push protection identified embedded OAuth client identifiers/secrets in `GoogleOAuthClient.java`; that file is excluded entirely from the public snapshot. No credential literal from it is included. No non-text/native payload is included. Token-shaped values appear only in two Java test fixtures; their seven exact hashes are pinned as synthetic fixtures in the allowlist. Three changed documentation files containing public-contact details and `GoogleOAuthClient.java` were reviewed and excluded from this snapshot. The OAuth source exclusion follows GitHub push-protection findings; no values are reproduced here.

This is a content-hygiene review of a partial source package. It does not claim complete APK build reproducibility, third-party binary redistribution approval, or Stable release clearance.

## Changed pinned paths

| Path | Current SHA-256 | Decision |
| --- | --- | --- |
| `app/src/main/java/com/agy/accounts/AccountManager.java` | `350e129043c4310fd1ff7c1895d802b4991f84af6379deda6971ee121cc4f124` | included-reviewed |
| `app/src/main/java/com/agy/accounts/AccountOAuthServer.java` | `f6b97a71cb9e7d63e6699de9f391d2a8e2bb0ecd7d4afe68045ffa5929f333ac` | included-reviewed |
| `app/src/main/java/com/agy/accounts/AccountVault.java` | `52241991342c9b0bd0b5750f2d302346be79b0c73349617ec226f402196ac3ab` | included-reviewed |
| `app/src/main/java/com/agy/accounts/GoogleOAuthClient.java` | `d016cab5d33052a960b7b38a571fb6e82041e2ddd9418340bedb9cc30e03cfef` | excluded-github-secret-scanning |
| `app/src/main/java/com/agy/bridge/AndroidBridge.java` | `db675b5ed1de76f5ac7fb8eda549efbf76c4b7f72d1cadef11ddc00b1f892c7c` | included-reviewed |
| `app/src/main/java/com/agy/core/CoreLauncher.java` | `e9abc95599eba0ec1c249fef066482e7291fc0ef422701e41f73e20e0068384d` | included-reviewed |
| `app/src/main/java/com/agy/core/CoreProcessSupervisor.java` | `b6063b2b2a54362dc82b0c9c86ffadcd174bfb0d6302b3d5477985546939a722` | included-reviewed |
| `app/src/main/java/com/agy/oauth/OAuthTokenStore.java` | `9cdbff33c1e2e35bd10492e4f0ada9506cec88a3994569818cf5ad07830d13f9` | included-reviewed |
| `app/src/main/java/com/agy/runtime/CoreInstaller.java` | `4aabeeb245444068d329d89afda33b32fbad02900baee669f4d165c1c474fc02` | included-reviewed |
| `app/src/main/java/com/agy/runtime/EmulatorCoreCompat.java` | `5fc13298591a5f08e3e956152910be2d6639696c08696eb75dbfaad68100469f` | included-reviewed |
| `app/src/main/java/com/agy/runtime/RuntimeManager.java` | `b6a89a3e7cc5a6ca5ffeb7cfd44f634ae40b5e47010cd22c21fda8b7a4fe5108` | included-reviewed |
| `app/src/main/java/com/agy/ui/splash/LogExporter.java` | `79fc8e2ca9ae339cd26b0ba42b707bb77658fa41cdc1683228255587ee4d6489` | included-reviewed |
| `app/src/main/java/com/agy/ui/webview/WebViewFactory.java` | `a9f2fa92a9ee1af867ec678e01ec254c1f3735ddacedf3357b707ac8af37aec2` | included-reviewed |
| `docs/public/PRIVACY.md` | `5d2de57a9b8a1a05a7885e5d5af8c67d51a6a69616d5cfe301200ac79a2c3c69` | excluded-public-contact |
| `modules/builder/build_apk.sh` | `304d45541d5876979b549326bb440cbd057a18f19f097b14bcc092d5cce3ce58` | included-reviewed |
| `tools/java_tests/run_tests.ps1` | `f50f3a95e68f72a1c078779597b11bf943e4c14b33aaca335623b788b3a0655d` | included-reviewed |
| `tools/java_tests/shims/android/app/AlertDialog.java` | `cb751fec4c5f0e7eab9c41a7e23a3a75909bffef543cfe7197d347339a7ad679` | included-reviewed |
| `tools/java_tests/shims/android/content/ClipData.java` | `7c164e7f0b8411a1b16e802d2bfe968c4ce58c30cd7b5443ea0dcda90d458aa2` | included-reviewed |
| `tools/java_tests/shims/android/content/Intent.java` | `f983ad5a0ba3c10847c68d9a4542a5b74f7b2fc82523f54f7b169a0973e2d6c7` | included-reviewed |
| `tools/java_tests/shims/com/agy/R.java` | `2ae653649d5494020950c9ef2746bde8ebef7127e826600931af019bae8b819b` | included-reviewed |
| `tools/java_tests/src/M3VaultBackupTestSuite.java` | `53bce0d3d3a5231fb735c90726a7383d394566edf1ac34bced74355e76e44be5` | included-reviewed |
| `tools/public_source/export_public_source.py` | `1c3b75f38fab7974c9542e2773629a4f2be98f1b7d39a2b45c8a519cea37cc00` | included-reviewed |
| `tools/public_source/NOTICE` | `3dd723cdadf40ac1e07e5975c4df6b08e28e85daebaf1aef290aaa6a33756d07` | included-reviewed |
| `tools/public_source/README.md` | `e1e1274a77939f5afaeb500c3e4f4407d4ab5b4117beca12cdaa9ae773875270` | excluded-public-contact |
| `tools/public_source/README.zh-Hant.md` | `1a2050a0c9ab6f4171c6981dcbf59af820b3cda37a524eb397d723f342d7949f` | excluded-public-contact |
| `tools/public_source/test_export_public_source.py` | `2b8f1c45610684d74f6bdd22a51206382601a93347e9bc51f52cfa7a9af56fc2` | included-reviewed |
| `tools/public_source/verify_source_checkout.py` | `b2fe4a9e3f8c154914a46aa5db05c23d9bdae3ef4dc8606cba42b0ccfccac8a1` | included-reviewed |
| `tools/test_public_release_gate.py` | `ce3ff655657c598ef5c3be30fc9cb3f8b05c6ba6afd19f6b23603046af42e1a4` | included-reviewed |
| `tools/verify_public_release.py` | `0531317e4b27c0781a1a794127763a812675de2cde4c6c030eda44ee5a631e25` | included-reviewed |
| `web/patch_main.py` | `73074352e0115916614f1b246f6eae97ed761a5e1c0b72794c860513b29d3a6d` | included-reviewed |
| `web/src/patches/touch_model_menu/prism_model_selector.js` | `8d146379a540e1afd3c846968e5f600273e2c2f48da0994aedda7b90738cafde` | included-reviewed |
| `web/src/patches/web_optimizations/account_switcher.js` | `10fc81f1efe61eded9e9c2729a73d3182b322d06dd98b5ed3c22abe02cf551b2` | included-reviewed |
| `web/src/patches/web_optimizations/desktop_visuals.js` | `a7430ff2e4df537a37793c4d94b2b85aa8763b49f7663e2fda8723b5688b8498` | included-reviewed |
| `web/src/patches/web_optimizations/pro_workbench.js` | `80e58107ca73789c6651bd7705ac6179cd9c083af6e106deb01c1412e4bac476` | included-reviewed |
| `web/src/patches/web_optimizations/settings_ui.js` | `6be43c7c4933fcf253a8cc2fd530c39741b195b6359175898f2b44be0d8fe293` | included-reviewed |
| `web/src/patches/web_optimizations/swipe_nav.js` | `36552a0b3c4d77e28d7a531d7696180f5fba3cef9e241aa6bec4365f2adb7e24` | included-reviewed |
| `web/src/patches/web_optimizations/system_prompts.js` | `671bc259075ac5d7f05302c299a0024f1a8174f90d4672de1be26181b67de335` | included-reviewed |
| `web/src/patches/web_optimizations/taps.js` | `bf60d0cd99a049ad3faefbb02812ca86a2cd64d61359deed9441c11be7bd3393` | included-reviewed |
| `web/src/patches/web_optimizations/viewport.js` | `614a71573babaa82fd0a9a6ca2603c32c72e997dd8796be449cbd427a726b333` | included-reviewed |
| `web/src.manifest` | `5ee3e1a5eab8d46e609bb75b243e47130539c22e180881ed62f478f5b1db0f95` | included-reviewed |
| `web/tests/account_quota_missing.test.mjs` | `633112d8b3207bedb75a5dc0cb7ad9c5de05962a4d9b4712212c8a4f7441ca9e` | included-reviewed |
| `tools/java_tests/src/LoadCodeAssistTierTestSuite.java` | `7bd56c7f014a9ce80bc6714db6c8eab817f023ebd6a6e6ec188856270b05aea3` | new-test-included-reviewed |
| `web/tests/account_avatar_hydration.test.mjs` | `828e5dc151579f4f7c4b6d4c7be9eb41901bc72a8f7f30b021beb5e9473faba0` | new-test-included-reviewed |
| `web/tests/layout_responsive.test.mjs` | `b96e313f10be4ea9fb883b10a6308d58846cc6cbb67fce58065e18483af9556f` | new-test-included-reviewed |
| `web/tests/prism_slider_physics.test.mjs` | `2fc1bf6d292a75b3870e189ac740e6da726e08df93416b9a091c4d7041c191c5` | new-test-included-reviewed |
