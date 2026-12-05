> Modified for Antigravity Pro by infycat (2026); see NOTICE for upstream attribution.

# Dependencies intentionally omitted

The allowlist is six JS modules and three existing tests. No dependency is silently fetched, installed, stubbed into production, or copied from the private tree.

- `settings_ui.js`: React-compatible `E` and optional native UI primitives (`IV`, `dV`, `aV`, `bV`, `$U`, `lJ`), host CSS/theme and `__agI18n`. The existing test supplies mock React/native primitives; this tests local component contracts, not rendered Android accessibility.
- `system_prompts.js`: omitted `model_catalog.js`, injected SettingsUI/React/native components and Android prompt persistence bridge. It displays/edit profiles returned by the host; no saved profile JSON, identity-core implementation, original custom prompt or prompt history is included.
- `pro_workbench.js`: omitted `workspace_store.js`, `model_catalog.js`, `task_store.js`; included `settings_ui.js` and `workbench_diff_git.js`; host React, navigation, workspace/task event and native filesystem bridges. It cannot provide a full running workbench alone.
- `usage_analytics.js`: omitted `model_catalog.js`, `usage_repository.js`, `usage_export.js`; host SettingsUI/React/i18n and authenticated usage-summary/usage-index interfaces. No live usage records, account configuration or backend credentials are supplied. Offline source checks never call these interfaces.
- `workbench_diff_git.js`: omitted `web/diff_worker.js` (relative require `../../../diff_worker.js`), native Android/AndroidBridge, filesystem and Git/worker interfaces. No executable worker/native Git path is supplied.
- `conversation_actions.js`: host DOM with existing conversation-row/action selectors and the application's styles. It does not contain conversations or a standalone chat application.

## Existing test coverage in this subset

- `web/tests/settings_ui.test.mjs`: 10 existing cases. Eight are runnable with included modules and mock React. Two integration cases are deliberately not selected: `patch_main.py passes ...` requires omitted `web/patch_main.py`; `site-wide WebView 110 CSS scan ...` requires all patches plus that omitted patcher. The filtered command in CHECKS.md retains the original tests/assertions and reports excluded cases separately where supported by Node.
- `web/tests/pro_workbench_m4.test.mjs`: unavailable as a whole; eager imports need omitted model_catalog/workspace_store/task_store, and integration checks require `web/src.manifest`, `web/patch_main.py`, `web/generated/main.js` and extracted `web/main.js`. Do not execute it and count a missing-module exit as a product failure or invent passing mocks.
- `web/tests/usage_analytics_m3.test.mjs`: unavailable as a whole; eager imports need omitted model_catalog/usage_repository/usage_export. It also exercises the omitted native SQLite bridge with mocks in the full private project. Not counted as passed here.

No `app/`, `modules/`, `env/`, account/signing/credential files, original prompt data, `.so`, runtime archive, extracted desktop bundle/icons/seasonal renderer, `dist/`, `.git` or generated output is included. This is a partial-source review copy; private host integration and separate third-party evidence are still required for the complete product.
