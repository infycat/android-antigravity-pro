> Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution.

# Executable checks for this copy

Prerequisites: an existing Node.js installation (Node 22 or newer with `import.meta.dirname`) and Python 3.10+ for a trusted external manifest verifier. No package installation, network, login or model request is needed.

From this directory, the following PowerShell command performs syntax checks on exactly the nine included JS/MJS files:

```powershell
Get-ChildItem web/src,web/tests -Recurse -File | Where-Object { $_.Extension -in '.js','.mjs' } | ForEach-Object { node --check $_.FullName; if ($LASTEXITCODE -ne 0) { throw 'Syntax check failed' } }
```

Run only the existing settings component tests whose dependencies are included:

```powershell
node --test --test-concurrency=1 --test-name-pattern='SettingsUI renders all 6|SettingsUI wraps native|software WebView safety|zh-Hant / zh-Hans / en i18n|createSettingsUI caches|ActionButton Node fallback|DetailSection with native|WebView 110 safe semantic badges' web/tests/settings_ui.test.mjs
if ($LASTEXITCODE -ne 0) { throw 'Selected source tests failed' }
```

Expected scope: eight runnable settings tests; two named integration cases are excluded, not passed. The other two suite files are source examples only until their omitted dependencies are separately approved. Their syntax is still checked.

To verify exact allowlist/hashes, use the separate trusted `verify-conservative-subset.py` with the SOURCE_EXPORT.json SHA-256 from the producer receipt kept outside this copy:

```text
python -I <TRUSTED_CHECKER> --root <SOURCE_COPY> --manifest-sha256 <PRODUCER_PIN> --output <NEW_RESULT_JSON>
```

That verifier must reject changed/extra files, indirection, forbidden paths and known secret patterns before executing any tests, then recheck hashes afterwards. A hash pin verifies reviewed bytes, not independent publisher identity or a sandbox. The expected pin must come from the producer receipt, not a newly computed value from an untrusted replacement tree.

The full APK, Android/native integration, live sign-in, model routing/generation, MuMu, omitted suites and all-device validation are outside this source-copy check. No command here builds, installs, promotes or publishes anything.
