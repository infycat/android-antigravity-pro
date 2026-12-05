## 2026-12-06 更新 / Update

新增 [r4 額度切換增量](../r4/README.md)：兩份原創實作與兩份測試；原 r3 不變。內部 APK 版本為 2.5.0/e00a36a5，完整 APK 公開條件仍未結案；目前沒有公開 APK 下載。尚未實測真實耗盡額度後的跨帳戶生成，請勿把零生成／設定／隔離持久化 PASS 當成真實生成結果。下方 r3 的九檔說明保持原快照範圍，不是整個儲存庫目前新增檔案數。

Added the four-file r4 incremental source snapshot; original r3 is unchanged. Internal APK version: 2.5.0/e00a36a5. APK public-release gates remain open, and there is no public APK download. Actual cross-account generation after real quota exhaustion is untested. Zero-generation simulation, settings and isolated persistence results are narrower evidence.

# APK 版本與下載 / APK releases and downloads

本儲存庫是 Antigravity Pro 的正式版本入口。目前尚無已發佈 APK；[Releases](https://github.com/infycat/android-antigravity-pro/releases) 是完整版本列表。

## 給使用者

首個正式版本發佈後，從 Releases 的 Assets 下載 APK，並依該版本說明核對 SHA-256、Android／架構需求及已驗證裝置。Source code ZIP 只包含本儲存庫的部分源碼與文件，不是安裝包。

穩定版發佈後，最新穩定版入口使用 `https://github.com/infycat/android-antigravity-pro/releases/latest`；首版之前不把這個尚無目標的網址當成可下載連結。

## 後續維護流程

1. 每個正式版本先完成獨立的來源／再分發、認證安全、簽章與相應裝置驗收；本次產品首頁更新不代表上述條件已通過。
2. 以實際建置來源提交及版本建立新 tag，使用 `Antigravity-Pro-vX.Y.Z-android-ARCH.apk` 這類明確檔名。公開部分源碼的提交與完整 APK 建置來源若不同，需清楚分列，不得暗示此部分源碼能重現完整 APK。
3. 建立包含繁體中文及 English 的 Release 說明，列出更新、需求、支援範圍、已知限制、檔名、位元組大小及 SHA-256；附 APK 和 checksum 檔，不附私人診斷或簽章材料。
4. 上傳後重新下載核對檔案、大小及 SHA-256，確認 Release 已公開且 Assets 齊全，再更新 README 的最新穩定版入口與 CHANGELOG。
5. 保留歷史版本；不覆寫舊 tag 或既有版本。公開發佈需明確授權，不以提交文件或候選驗收自動觸發。

本部分源碼倉庫不含完整 APK 建置相依，因此未配置偽裝成完整建置流程的 Actions，也不自動下載私有核心或 runtime。

## English

No official APK is currently published. The Releases index is the canonical version list. After the first stable release, `/releases/latest` will point to the newest stable release; it is not advertised as a working download before that exists.

Each future release must clear its provenance/redistribution, authentication security, signing and applicable device checks. Identify the actual build revision separately from this partial-source snapshot when they differ. Publish a new version/tag with bilingual notes, platform requirements, verified support, limitations, filename, byte size and SHA-256. Attach the APK and checksum, then independently download and verify the assets before updating stable links and the changelog. Keep older versions intact and require explicit publication authorization.

This partial-source repository cannot build the full APK and has no automatic full-app build or private-binary download workflow.
