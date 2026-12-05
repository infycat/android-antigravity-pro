> Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution.

# Source provenance and license scope

Recorded: 2026-12-05. Maintainer: infycat. This is the conservative nine-file source subset; it is not the complete Antigravity Pro product.

## Creation and modification record

- `settings_ui.js`: project M2 worker implementation; later component identity, touch-target and styling changes are documented.
- `system_prompts.js`: pre-M2 project module, followed by documented M2 rewrite and revisions. The user confirmed that its earlier version was written by ChatGPT and Antigravity for the user's project requirements, with no external code separately supplied by the user.
- `pro_workbench.js`: documented M4 three-tab shell implementation and later compact-layout, navigation, error-state and natural-wrapping changes.
- `usage_analytics.js`: pre-M2 project chart module, followed by documented M2 model-family and M3 repository/export integration. The user gave the same AI-assisted initial-origin confirmation as above.
- `conversation_actions.js`: pre-M2 project long-press action module, with a recorded 2026-11-28 click-handling fix. The user gave the same AI-assisted initial-origin confirmation as above.
- `workbench_diff_git.js`: documented M4 Git/diff interface implementation and later asynchronous/native-error/worker-timeout revisions. Its referenced diff engine is not included.
- `settings_ui.test.mjs`: project M2 test creation and subsequent component/import/touch regression updates.
- `pro_workbench_m4.test.mjs`: project M4 test implementation and later workbench regression updates.
- `usage_analytics_m3.test.mjs`: explicitly recorded M3 test creation and subsequent usage-contract/deduplication changes.

The six later creation/implementation trails and the user's confirmation of the three earlier files address the previously recorded initial-origin gaps. Private worker reports and conversations are not included here.

## Attribution and review boundary

The project is derived from Antigravity for Android, pinned for review at commit `b315e3cf4627de66743ddb5d363a7d56b58d6ade`:
https://github.com/werdio325-png/antigravity-android

That repository's applicable source license is Apache-2.0; its license text is retained in LICENSE. The selected project-specific source additions and modifications use the included Apache-2.0 license, with applicable original attribution retained in NOTICE. AI assistance is part of the creation record, not a claim that the maintainer manually authored every line or owns omitted third-party components.

The nine selected files have no same-path or full-file blob match in the pinned upstream tree. A local comparison against 48 upstream JS files found no exact continuous match at the configured 48-token/180-character threshold. No specific unattributed external fragment was identified in the scoped review. This is a bounded provenance review, not proof of originality, an exhaustive internet comparison or a warranty about all unidentified fragments. In particular, the user's statement that no external code was supplied by the user is not rewritten as proof that no development tool could ever have retrieved outside material.

Existing file notices are preserved; exported source copies carry the fixed project modification notice. LICENSE is unchanged. NOTICE retains earlier attribution and adds the source-scope clarification. No license to omitted proprietary assets or services is granted.

## What is and is not included

Only the six named interface modules and three named tests are included, together with license/notice and explanatory text. No Android account/sign-in/Vault implementation, credentials, saved user prompts/history, chats, keys, native .so, core/runtime/bootstrap, extracted desktop bundle/icons/seasonal renderer, private dependency or original Git history is included.

Node built-ins, React/native UI primitives and Android bridge/store/diff APIs are dependencies or interface references; their implementations and runtimes are not distributed here. Missing dependencies and unavailable tests remain listed in DEPENDENCIES.md and CHECKS.md. This source subset does not independently build or run the full APK, verify model entitlement, or convey third-party branding/endorsement rights.

## Local publication-readiness decision

The previously known nine-file source-origin gap is closed by the recorded project trails and the user's confirmation. Within this reviewed scope, this directory is ready as an independent partial-source publication candidate under the included LICENSE and NOTICE. This decision does not clear the complete APK, authorize uploading, or assert that publication already occurred. The current task created a local copy only. Newly discovered external material must be handled under its applicable terms before it is added or represented as cleared.
