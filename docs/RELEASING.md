## 2026-12-07 最新狀態 / Current status

本機固定基準仍為 2.5.0／2a78213e；最新公開預覽候選 [v2.5.0／e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687)，前一版為 [5755f472](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-5755f472)。兩者均為 Public Pre-release，非 Stable；本次不升級固定基準，舊版保留。公開 r3/r4/r5/r6 為部分源碼，不能重建完整 APK。Stable 專用發布閘門仍未結案。e439 的 APK 與 SHA-256 sidecar 使用相符乾淨檔名；本輪已驗證 APK／核心雜湊及指定本機檢查。小米 11T 升級及 23/23 方案請求結果是開發者先前回報、本輪未重測；真實額度耗盡後跨帳戶生成仍未實測。

The local fixed baseline remains 2.5.0/2a78213e. The latest public preview is [v2.5.0/e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687), following [5755f472](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-5755f472). Both are Public Pre-releases, not Stable releases; this publication does not promote the baseline and older releases remain intact. Public r3/r4/r5/r6 are partial source and cannot rebuild the full APK. Stable-only release gates remain open. The e439 APK and SHA-256 sidecar use matching clean filenames; APK/core hashes and the listed local checks passed. The Xiaomi 11T upgrade and 23/23 tier-request results were previously developer-reported and not retested this round. Real cross-account generation after quota exhaustion remains untested.

# APK 版本與下載 / APK releases and downloads

本儲存庫是 Antigravity Pro 的下載入口。最新公開預覽候選 APK 位於 [v2.5.0／e4392687 Pre-release](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687)，前一候選為 [5755f472](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-5755f472)；兩者都不是 Stable。固定基準保持 2a78213e，r6 部分源碼不能重建完整 APK。版本索引見 [Releases](https://github.com/infycat/android-antigravity-pro/releases)。

## 給使用者

公開預覽候選 APK 可在該 Pre-release 的 Assets 下載；它不是穩定正式版。下載後請核對 APK 檔名、大小與 SHA-256 sidecar。Source code ZIP 只包含本儲存庫的部分源碼與文件，不是安裝包。候選版只在 MuMu/API 35 完成此批次刷新驗收，不代表所有 Android 裝置均已驗證。

穩定版發佈後，最新穩定版入口使用 `https://github.com/infycat/android-antigravity-pro/releases/latest`；首版之前不把這個尚無目標的網址當成可下載連結。

## 後續維護流程

1. 每個正式版本先完成獨立的來源／再分發、認證安全、簽章與相應裝置驗收；本次產品首頁更新不代表上述條件已通過。
2. 以實際建置來源提交及版本建立新 tag，使用 `Antigravity-Pro-vX.Y.Z-android-ARCH.apk` 這類明確檔名。公開部分源碼的提交與完整 APK 建置來源若不同，需清楚分列，不得暗示此部分源碼能重現完整 APK。
3. 建立包含繁體中文及 English 的 Release 說明，列出更新、需求、支援範圍、已知限制、檔名、位元組大小及 SHA-256；附 APK 和 checksum 檔，不附私人診斷或簽章材料。
4. 上傳後重新下載核對檔案、大小及 SHA-256，確認 Release 已公開且 Assets 齊全，再更新 README 的最新穩定版入口與 CHANGELOG。
5. 保留歷史版本；不覆寫舊 tag 或既有版本。公開發佈需明確授權，不以提交文件或候選驗收自動觸發。

本部分源碼倉庫不含完整 APK 建置相依，因此 Actions 驗證公開快照的 manifest／SHA-256、發布 metadata 與 sidecar、`.js`／`.mjs` 語法及可獨立執行的 r4／r5／r6 測試；不建置 APK、不下載私有核心或 runtime、不連線驗證 GitHub Release 附件，也不宣稱通過完整 APK 發布閘門。

r3／r4／r5 manifest 保留歷史格式及雜湊；r6 起使用 [統一 manifest 格式](SNAPSHOT_MANIFEST_SCHEMA.md)，不回寫舊快照。

## English

The latest public preview APK is attached to [v2.5.0/e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687), following [v2.5.0/5755f472](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-5755f472). Both are Public Pre-releases, not Stable releases; the local fixed baseline stays 2a78213e and older releases remain intact. The public r3/r4/r5/r6 partial-source snapshots cannot rebuild the APK. Stable-only release gates remain open. The e439 APK and SHA-256 sidecar use matching filenames; this round verified APK/core hashes and the stated local checks. The Xiaomi 11T upgrade and 23/23 tier-request results were previously reported and not retested. Real quota-exhaustion cross-account generation remains untested.

Each future release must clear its provenance/redistribution, authentication security, signing and applicable device checks. Identify the actual build revision separately from this partial-source snapshot when they differ. Publish a new version/tag with bilingual notes, platform requirements, verified support, limitations, filename, byte size and SHA-256. Attach the APK and checksum, then independently download and verify the assets before updating stable links and the changelog. Keep older versions intact and require explicit publication authorization.

This partial-source repository cannot build the full APK. Actions checks snapshot manifests and hashes, committed release metadata and checksum sidecars, `.js`/`.mjs` syntax, and standalone r4/r5/r6 suites. It does not build the APK, download private binaries, validate live GitHub Release assets, or claim complete-APK release clearance.

Existing r3/r4/r5 manifests retain their historical schemas and hashes. r6 and later snapshots use the [uniform manifest format](SNAPSHOT_MANIFEST_SCHEMA.md); older snapshots are not rewritten.
