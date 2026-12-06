## 2026-12-06 最新狀態 / Current status

目前本機固定基準為 2.5.0／2a78213e，對應的增量部分源碼為 [r5](../r5/README.md)。GitHub 有公開的 [v2.5.0／2a78213e Pre-release 候選](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e)，其中含 APK 附件；它不是穩定正式版，完整 APK 的來源、認證安全、授權及裝置發布閘門尚未全部結案。該 tag 指向部分源碼提交 `1098e0b`，不是可重建完整 APK 的來源樹。APK 與舊版封存 APK 的 checksum sidecar 內檔名均與各自附件不符；APK sidecar 另含內部建置識別。r4 部分源碼 ZIP sidecar 檔名相符。修正前勿依賴兩個 APK sidecar 作檔名式驗證。真實耗盡額度後的跨帳戶生成仍未實測。零生成模擬與隔離持久化結果不等於真實生成驗收。

The current local fixed baseline is 2.5.0/2a78213e and its incremental partial-source snapshot is [r5](../r5/README.md). GitHub has a public [v2.5.0/2a78213e pre-release candidate](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e) with an APK asset; it is not a stable release. Complete-APK provenance, authentication, licensing and device-release gates remain open. Its tag points to partial-source commit `1098e0b`, not a complete APK build tree. The APK and archived-APK checksum sidecars record filenames that differ from their respective assets; the APK sidecar also contains an internal build label. The r4 source ZIP sidecar filename matches its asset. Do not rely on the two APK sidecars for filename-based verification until corrected. Real cross-account generation after quota exhaustion is untested; zero-generation simulation and isolated persistence are not substitutes.

# APK 版本與下載 / APK releases and downloads

本儲存庫是 Antigravity Pro 的下載入口。現有公開候選 APK 位於 [v2.5.0／2a78213e Pre-release](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e)；穩定正式版仍未通過完整發布閘門。候選版 tag 與 APK 完整建置來源不同，且 checksum sidecar 目前不適合檔名式驗證。所有版本索引仍見 [Releases](https://github.com/infycat/android-antigravity-pro/releases)。

## 給使用者

目前候選 APK 可在上述 Pre-release 的 Assets 取得，但它不是穩定正式版；checksum sidecar 修正並獨立核對前，勿把其檔名式驗證當成通過。穩定正式版發佈後，再從 Releases Assets 下載 APK，核對版本／SHA-256、Android／架構需求及已驗證裝置。Source code ZIP 只包含本儲存庫的部分源碼與文件，不是安裝包。

穩定版發佈後，最新穩定版入口使用 `https://github.com/infycat/android-antigravity-pro/releases/latest`；首版之前不把這個尚無目標的網址當成可下載連結。

## 後續維護流程

1. 每個正式版本先完成獨立的來源／再分發、認證安全、簽章與相應裝置驗收；本次產品首頁更新不代表上述條件已通過。
2. 以實際建置來源提交及版本建立新 tag，使用 `Antigravity-Pro-vX.Y.Z-android-ARCH.apk` 這類明確檔名。公開部分源碼的提交與完整 APK 建置來源若不同，需清楚分列，不得暗示此部分源碼能重現完整 APK。
3. 建立包含繁體中文及 English 的 Release 說明，列出更新、需求、支援範圍、已知限制、檔名、位元組大小及 SHA-256；附 APK 和 checksum 檔，不附私人診斷或簽章材料。
4. 上傳後重新下載核對檔案、大小及 SHA-256，確認 Release 已公開且 Assets 齊全，再更新 README 的最新穩定版入口與 CHANGELOG。
5. 保留歷史版本；不覆寫舊 tag 或既有版本。公開發佈需明確授權，不以提交文件或候選驗收自動觸發。

本部分源碼倉庫不含完整 APK 建置相依，因此 Actions 只驗證公開快照的 manifest／SHA-256、`.js`／`.mjs` 語法及可獨立執行的 r4／r5 測試；不建置 APK、不下載私有核心或 runtime，也不宣稱這些檢查通過完整 APK 發布閘門。

既有 r3／r4／r5 manifest 保留歷史格式及雜湊；新快照使用 [統一 manifest 格式](SNAPSHOT_MANIFEST_SCHEMA.md)，不回寫舊快照。

## English

GitHub has a public [v2.5.0/2a78213e pre-release candidate](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e) with an APK asset, but it is not a stable release. Complete-APK gates remain open. Its tag points to partial-source commit `1098e0b`, not a complete APK build tree. The checksum sidecar embeds a mismatched filename and an internal build identifier; do not use it for filename-based verification until corrected. The Releases index remains the canonical version list.

Each future release must clear its provenance/redistribution, authentication security, signing and applicable device checks. Identify the actual build revision separately from this partial-source snapshot when they differ. Publish a new version/tag with bilingual notes, platform requirements, verified support, limitations, filename, byte size and SHA-256. Attach the APK and checksum, then independently download and verify the assets before updating stable links and the changelog. Keep older versions intact and require explicit publication authorization.

This partial-source repository cannot build the full APK. Its Actions workflow checks snapshot manifests and hashes, `.js`/`.mjs` syntax, and the standalone r4/r5 suites only; it does not build the APK, download private binaries, or claim complete-APK release clearance.

Existing r3/r4/r5 manifests retain their historical schemas and hashes. New snapshots use the [uniform manifest format](SNAPSHOT_MANIFEST_SCHEMA.md); older snapshots are not rewritten.
