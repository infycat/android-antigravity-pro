# Partial-source snapshot manifest

## Existing snapshots

The published r3, r4 and r5 snapshots are historical exports. Their manifests use different field names and path roots. Do not rewrite those files to make the schemas look uniform: their recorded hashes and source history are part of the snapshot evidence. `tools/verify_snapshot_manifests.py` adapts each known format and checks the declared file sizes and SHA-256 values.

## Published r6 example

`r6/PACKAGE_MANIFEST.json` uses schema version 2 for candidate `e4392687`, with `baseSnapshot: r5-2a78213e`, the unchanged baseline APK hash and `fullApkBuildSource: false`. It covers every delivered r6 file except the manifest itself. The 371 source-export entries are independently listed in `r6/SOURCE_EXPORT.json`; its export-time `published:false` field records the state when the exporter ran.

## New snapshots

New snapshots should use `schemaVersion: 2` and one `entries` array. Paths are relative to the snapshot directory; list every delivered payload file other than the manifest itself exactly once. Keep legal documents in the payload list, but distinguish their role from source code.

```json
{
  "schemaVersion": 2,
  "snapshot": "r6-example",
  "kind": "incremental-partial-source",
  "baseSnapshot": "r5-2a78213e",
  "baselineApkSha256": "<64 lowercase hex characters>",
  "entries": [
    {
      "path": "source/web/example.js",
      "bytes": 1234,
      "sha256": "<64 lowercase hex characters>",
      "role": "source",
      "licenseExpression": "Apache-2.0 OR MIT"
    },
    {
      "path": "NOTICE",
      "bytes": 321,
      "sha256": "<64 lowercase hex characters>",
      "role": "notice",
      "licenseExpression": "Apache-2.0"
    }
  ],
  "fullApkBuildSource": false
}
```

Rules:

- Use lowercase hex SHA-256 and byte counts from the exact stored file bytes.
- Keep `baselineApkSha256` separate from each source file hash; it identifies the product candidate that motivated the snapshot and does not imply that the partial source can build that APK.
- Use a clear SPDX expression per entry. A dual-license grant applies only to the files whose entry states it.
- Keep provenance, dependency omissions, runnable checks and known untested cases in adjacent human-readable documents; the manifest does not replace those explanations.
- Do not include accounts, credentials, saved prompts, signing material, APKs, native libraries or unreviewed extracted assets.
- Add the new format to the local verifier and CI only when an actual next snapshot is created; never change the meaning or hashes of r3/r4/r5 to retrofit this schema.
