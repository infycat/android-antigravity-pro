## Latest snapshot — r6 / e4392687 (2026-12-07)

The public r6 partial-source snapshot contains 371 allowlisted exported source/test files plus review, provenance and integrity records. It is not a complete Android build tree and cannot reproduce the APK. The source export and independent checkout verification both exited 0: 67 JavaScript syntax files and 25 available web tests passed; four upstream-dependent suites were unavailable and are not counted as passed. The Xiaomi 11T result is a prior developer report, not a re-test in this publication round. The local fixed baseline remains `2a78213e`; r3/r4/r5 remain unchanged.

## 2026-12-06 最新狀態 / Current status

歷史狀態（5755f472 發佈時）：本機固定基準為 2.5.0／2a78213e；該候選不升級固定基準。GitHub Pre-release 不是穩定正式版；完整 APK 來源、認證安全、授權與跨裝置發布閘門仍未結案。r3/r4/r5 是不同時點的不可變部分源碼快照，不能重建完整 APK。新候選已在 MuMu 驗收五帳戶批次刷新；真實耗盡額度後的跨帳戶生成未實測。

Historical status at the 5755f472 publication: the local fixed baseline was 2.5.0/2a78213e; that candidate did not promote it. The GitHub pre-release is not a stable release; complete-APK provenance, authentication, licensing and cross-device release gates remain open. Immutable r3/r4/r5 partial-source snapshots cannot rebuild the full APK. The new candidate passed a five-account batch-refresh check on MuMu. Real cross-account generation after quota exhaustion is untested.

# 部分源碼說明 / Partial source

儲存庫：[infycat/android-antigravity-pro](https://github.com/infycat/android-antigravity-pro)

維護者：[infycat](https://github.com/infycat) · r3／r4：[Apache-2.0](../LICENSE) · [NOTICE](../NOTICE) · r5 兩個程式／測試檔：Apache-2.0 或 [MIT](../r5/LICENSE-MIT)（二選一）

這是 Antigravity Pro 的 **r3 九檔部分客戶端源碼**：六個介面模組與三個測試，附來源與相依說明。**這不是完整應用程式源碼，不能單獨建置或執行完整 Android APK。GitHub 公開預覽候選 `v2.5.0-5755f472` 不是穩定正式版；完整 APK 發布閘門仍未結案。**

## 公開內容

- 介面：設定元件、系統提示詞編輯器、三頁籤工作台、用量分析、對話操作及 Git／diff 檢視。
- 測試：settings_ui.test.mjs、pro_workbench_m4.test.mjs、usage_analytics_m3.test.mjs。
- 完整清單與準備時的雜湊：[r3/PACKAGE_MANIFEST.json](../r3/PACKAGE_MANIFEST.json)。程式位於 [r3/source/web](../r3/source/web)。

所有九檔程式／測試均保持已核對 r3 的原始位元組。r3/ 目錄完整保存原19檔封裝快照；根目錄提供產品首頁、授權／歸屬副本及 Git 排除／換行設定，docs/ 提供產品文件與經匿名處理的介面預覽。沒有匯入原專案的 Git 歷史、工作目錄或私人驗收紀錄。

## 相依與檢查

此快照省略 React／原生 UI 宿主、模型目錄、workspace/task store、usage repository/export、Android bridge、diff worker、登入／Vault、核心及 runtime 實作。它不是可安裝套件，也沒有自動下載相依或啟動服務的腳本。

- [相依省略與未執行測試](../r3/source/DEPENDENCIES.md)
- [可執行的純本機檢查](../r3/source/CHECKS.md)
- [檢查結果與限制](../r3/CHECK_RESULTS.md)
- [逐檔來源聲明](../r3/source/SOURCE_PROVENANCE.md)

從儲存庫根目錄執行 `python tools/verify_snapshot_manifests.py` 可核對四個快照的列檔大小與 SHA-256。GitHub Actions 檢查 r3/r4/r5/r6 的 `.js`／`.mjs` 語法、r4 回歸，以及 r6 可用的 25 個測試；四個依賴保留上游資產的 suite 不執行、不計為通過。r3 的兩個設定整合案例與兩份缺相依完整 suite **未執行，不算通過**。這些檢查不建置 APK、不操作裝置或呼叫模型。

## 私密資料與發佈界線

不含 .so／APK／core／runtime／抽取桌面 bundle 或圖示、真實帳戶／OAuth 憑證、原提示詞設定／歷史／聊天、簽章材料或私鑰。系統提示詞編輯器的程式碼與測試假資料，不是使用者保存的提示詞或登入資料。

本儲存庫只公開這個已審查的部分源碼範圍；不代表完整 APK 的再分發、全部裝置支援、模型服務權益或安全閘門已通過。不得用本儲存庫的授權替未包含的第三方資產提供許可；沒有 Google 官方背書或商標授權的宣稱。

r3/ 的 README／NOTICE／CHECK_RESULTS 保留封裝準備當時的原文；manifest 的 `published:false`、`local review` 與 `not uploaded` 都描述當時的匯出狀態，不代表目前 GitHub 倉庫沒有公開 r3。為保持快照來源雜湊，這些檔案不在此次維護中改寫。原始本機 r3 ZIP 的 SHA-256 為 `4edd6ce98b158bcf624833eed68f873a727b475a84c42c3c1251d8bd5d89fcc0`；GitHub 自動產生的源碼 ZIP 含本首頁等檔案，雜湊自然不同，不將兩者混用。

## English

This repository publishes immutable partial-source snapshots. r3/r4 use the included Apache-2.0 LICENSE and NOTICE; the two code/test files listed in r5/PACKAGE_MANIFEST.json are dual-licensed Apache-2.0 or MIT, at the recipient's option. See r5/LICENSE-MIT and r5/SOURCE_PROVENANCE.md for scope. This is not a standalone Android application or complete APK build tree. Public pre-release APK candidates are previews, not stable releases; release asset filenames and SHA-256 sidecars are checked separately from the partial-source snapshot manifests.

The original 19-file snapshot is preserved under `r3/`; the nine code/test files are unchanged. See the dependency omissions, runnable source-only checks and per-file provenance linked above. Prior results cover nine syntax checks and eight runnable SettingsUI cases; omitted integration cases and workbench/usage suites are not counted as passed. The r3 manifest's `published:false` and its preparation wording record the export-time state, not the current public visibility of r3; frozen snapshot files remain unchanged.

No native binaries, actual account data, credentials, saved prompts, chats, signing material, private project history, extracted desktop assets or private device evidence are included. Publication of this subset does not clear the complete APK, grant omitted third-party rights or service entitlements, or imply official endorsement.

## 授權與歸屬 / License and attribution

保留 [LICENSE](../LICENSE)、[NOTICE](../NOTICE) 及各檔原有修改聲明。上游來源為 [Antigravity for Android](https://github.com/werdio325-png/antigravity-android)，核對版本與 AI 輔助開發範圍見來源聲明。授權與來源審查限於已識別範圍，不構成對所有未知第三方片段的窮盡原創保證。
