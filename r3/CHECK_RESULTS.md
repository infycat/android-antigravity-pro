# Package check results — conservative r3 source subset

This ZIP contains an independent partial-source publication candidate, not an APK or a complete product source tree. No upload or publication was performed.

## Layout

- `source/`: the exact unchanged r3 directory, including its SOURCE_EXPORT.json; six interface modules, three tests, LICENSE/NOTICE, provenance and source-only instructions.
- `CHECK_RESULTS.json` and this file: sanitized scope/results summary, without private raw logs, device/account snapshots, credentials or signing material.
- `PACKAGE_MANIFEST.json`: exact payload paths, sizes and SHA-256 values. Its own integrity is covered by the externally supplied whole-ZIP SHA-256; it does not pretend to contain a self-hash.

## Actual checks and evidence reuse

The source inventory, 15 payload hashes plus source manifest, known-secret patterns, license/notice retention and lack of indirect inputs were checked for packaging. All nine code/test payloads are byte-identical to r2. Prior nine syntax checks and eight runnable SettingsUI cases therefore remain applicable; Node, APK and MuMu checks were not repeated.

Two SettingsUI integration cases and the complete workbench/usage suites have intentionally omitted dependencies and were not run or counted as passed. See source/DEPENDENCIES.md and source/CHECKS.md for exact limitations and executable commands. Source origins and license scope are recorded in source/SOURCE_PROVENANCE.md, LICENSE and NOTICE.

The packaging verifier reads the ZIP back, checks its exact member set, every member's bytes/hash and regular-file attributes, and runs its CRC check. The original source directory, old copies and 39 protected release files remain unchanged. No real accounts, tokens, original prompts, signing keys/configuration, native .so, private implementation directories, Git history, raw internal evidence or generated binary output is part of the allowlist.

Known-pattern checks and bounded provenance review do not guarantee absence of all unknown secrets or borrowed material. This source-scope readiness does not clear the complete APK or grant third-party service entitlements.
