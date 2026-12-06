## 2026-12-06 最新狀態 / Current status

目前本機固定基準為 2.5.0／2a78213e，對應的增量部分源碼為 [r5](../r5/README.md)。公開 Releases 頁目前沒有已發布版本或 APK 附件；完整 APK 的來源、認證安全、授權及裝置發布閘門尚未全部結案。真實耗盡額度後的跨帳戶生成仍未實測。零生成模擬與隔離持久化結果不等於真實生成驗收。

The current local fixed baseline is 2.5.0/2a78213e and its incremental partial-source snapshot is [r5](../r5/README.md). The public Releases page currently has no published version or APK asset. Complete-APK provenance, authentication, licensing and device-release gates remain open. Real cross-account generation after quota exhaustion is untested; zero-generation simulation and isolated persistence are not substitutes.

# APK 版本與下載 / APK releases and downloads

本儲存庫是 Antigravity Pro 的正式版本入口。目前公開頁面沒有已發佈 APK；[Releases](https://github.com/infycat/android-antigravity-pro/releases) 是完整版本列表。尚未公開的固定基準不代表可下載版本。

## 給使用者

首個正式版本發佈後，從 Releases 的 Assets 下載 APK，並依該版本說明核對 SHA-256、Android／架構需求及已驗證裝置。Source code ZIP 只包含本儲存庫的部分源碼與文件，不是安裝包。

穩定版發佈後，最新穩定版入口使用 `https://github.com/infycat/android-antigravity-pro/releases/latest`；首版之前不把這個尚無目標的網址當成可下載連結。

## 後續維護流程

1. 每個正式版本先完成獨立的來源／再分發、認證安全、簽章與相應裝置驗收；本次產品首頁更新不代表上述條件已通過。
2. 以實際建置來源提交及版本建立新 tag，使用 `Antigravity-Pro-vX.Y.Z-android-ARCH.apk` 這類明確檔名。公開部分源碼的提交與完整 APK 建置來源若不同，需清楚分列，不得暗示此部分源碼能重現完整 APK。
3. 建立包含繁體中文及 English 的 Release 說明，列出更新、需求、支援範圍、已知限制、檔名、位元組大小及 SHA-256；附 APK 和 checksum 檔，不附私人診斷或簽章材料。
4. 上傳後重新下載核對檔案、大小及 SHA-256，確認 Release 已公開且 Assets 齊全，再更新 README 的最新穩定版入口與 CHANGELOG。
5. 保留歷史版本；不覆寫舊 tag 或既有版本。公開發佈需明確授權，不以提交文件或候選驗收自動觸發。

本部分源碼倉庫不含完整 APK 建置相依，因此 Actions 只驗證公開快照的 manifest／SHA-256、JavaScript 語法及可獨立執行的 r4／r5 測試；不建置 APK、不下載私有核心或 runtime，也不宣稱這些檢查通過完整 APK 發布閘門。

既有 r3／r4／r5 manifest 保留歷史格式及雜湊；新快照使用 [統一 manifest 格式](SNAPSHOT_MANIFEST_SCHEMA.md)，不回寫舊快照。

## English

The public Releases page currently has no published APK. The Releases index is the canonical version list. A locally fixed baseline is not a downloadable release. After the first stable release, `/releases/latest` will point to the newest stable release; it is not advertised as a working download before that exists.

Each future release must clear its provenance/redistribution, authentication security, signing and applicable device checks. Identify the actual build revision separately from this partial-source snapshot when they differ. Publish a new version/tag with bilingual notes, platform requirements, verified support, limitations, filename, byte size and SHA-256. Attach the APK and checksum, then independently download and verify the assets before updating stable links and the changelog. Keep older versions intact and require explicit publication authorization.

This partial-source repository cannot build the full APK. Its Actions workflow checks snapshot manifests and hashes, JavaScript syntax, and the standalone r4/r5 suites only; it does not build the APK, download private binaries, or claim complete-APK release clearance.

Existing r3/r4/r5 manifests retain their historical schemas and hashes. New snapshots use the [uniform manifest format](SNAPSHOT_MANIFEST_SCHEMA.md); older snapshots are not rewritten.
