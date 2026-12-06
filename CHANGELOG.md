## 2026-12-07 — e4392687 public pre-release preview

- Published `v2.5.0-e4392687` as a Public Pre-release; the local fixed baseline remains `2a78213e` and older releases are retained.
- Added portrait/landscape/tablet/short-viewport layout corrections, saved-account tier refresh and avatar hydration, and reasoning-slider interaction/starfield refinements.
- Published the reviewed r6 partial-source snapshot; it cannot build the full APK. Stable-only release gates remain open.
- This publication round verified APK/core hashes, APK hygiene, 207 Node tests, Java suite exit 0, 9 public-release tests, source export and source-checkout exit 0. Four upstream-dependent suites remain unavailable.
- The Xiaomi 11T upgrade result and 23/23 tier HTTP 200 result were previously reported by the developer and were not retested in this publication round. Real quota-exhaustion cross-account generation remains untested.

## 2026-12-07 — e4392687 公開預覽候選版

- 發佈 `v2.5.0-e4392687` Public Pre-release；本機固定基準仍為 `2a78213e`，舊版保留。
- 更新直屏／橫屏／平板／短視口佈局、已儲存帳戶方案等級刷新與頭像補載，以及推理滑桿互動／星空效果。
- 公開 r6 部分源碼快照，不能建置完整 APK；Stable 專用閘門仍未結案。
- 本輪核對 APK／核心雜湊、APK 衛生、207 項 Node、Java suite exit 0、9 項公開發佈測試、源碼匯出及 checkout exit 0。四個依賴未公開上游資產的測試仍未執行。
- 小米 11T 升級與 23/23 方案 HTTP 200 為開發者先前回報，本輪未重測；真實額度耗盡跨帳戶生成未測。

## 2026-12-07 — 公開預覽候選與多帳戶批次刷新 / Public preview and batch account refresh

- 公開 Pre-release `v2.5.0-5755f472`，新增已儲存帳戶基本資料與可取得額度的批次刷新，不必逐一切換帳戶。方案等級不在此刷新範圍。
- MuMu/API 35 驗收 5 個帳戶更新成功，活躍帳戶與其授權檔未變，未送模型請求。真實額度耗盡後跨帳戶生成未測。
- 本機固定基準維持 `2a78213e`；本倉庫公開的 r3/r4/r5 是部分源碼，不能重建完整 APK。此版本是預覽候選，不是穩定正式版。

Published public pre-release `v2.5.0-5755f472` with batch refresh of saved account profile details and available quota, without switching accounts. Plan tier is not included. Five accounts passed on MuMu/API 35; the active account and its authorization file remained unchanged, and no model request was sent. Real cross-account generation after quota exhaustion remains untested. The local fixed baseline stays `2a78213e`. Public r3/r4/r5 are partial source and cannot rebuild the full APK. This is a preview candidate, not a stable release.

# Changelog / 更新紀錄

## 2026-12-06 — Pre-release checksum correction / 預覽版校驗修正

- 修正現有公開 Pre-release 的雙語狀態文字，明確標示它是公開預覽候選而非穩定正式版；保留 APK、舊版封存 APK、r4 源碼及 Pre-release 標記。
- 重傳 APK 與封存 APK 的 SHA-256 sidecar，檔名與附件一致、移除內部建置標籤；對三個 sidecar（含 r4 ZIP）及實際下載附件重新核對。
- Corrected the bilingual release status and both APK checksum sidecars. The public candidate remains a pre-release; APK files and the r4 source archive were retained. All three sidecar hashes and filenames were checked against downloaded assets.

## 2026-12-06 — 公開倉庫維護 / Public repository maintenance

- 對齊三語首頁、產品指南、架構圖及發布說明：遠端存在公開 Pre-release APK 候選，但不是穩定正式版；截至該提交，Release 文字誤稱「草稿／尚未公開」，APK 與封存 APK 的 checksum sidecar 檔名均不符各自附件並含內部建置識別；r4 ZIP sidecar 檔名相符。以上 Release 問題已由後續項目修正。
- 新增 r3／r4／r5 封存快照雜湊驗證與 GitHub Actions；檢查 `.js`／`.mjs` 語法及可獨立測試，不偽裝成完整 APK 建置。
- Workflow 採用支援 Node.js 24 的官方 Actions 版本，消除舊版執行環境棄用警告。
- 對四張公開預覽 PNG 作無損重新編碼，像素完全相同，連結名稱不變。

Aligned public APK status across the three READMEs, product guide, architecture and release docs: a public pre-release candidate exists, while at that commit its body incorrectly called it a draft/not public. The APK and archived-APK checksum sidecars recorded mismatched filenames; the APK sidecar also contained an internal build label. The r4 source ZIP sidecar filename matched its asset. Those release issues were corrected in the subsequent entry above. Added hash verification for frozen r3/r4/r5 snapshots and a source-only GitHub Actions workflow. Losslessly recompressed four preview PNGs with identical decoded pixels.

## 2.5.0 / 2a78213e — 本機固定基準與 r5 部分源碼 / Local baseline and r5 partial source

- 已通過既有 MuMu 零生成驗收的 2a78213e 現為本機唯讀固定基準；58b433ed 與其他舊固定副本保留。
- r5 的兩個自有程式／測試檔新增 MIT 作為 Apache-2.0 以外的授權選項；根目錄、r3／r4及既有 Apache-2.0 授權保持不變。
- 公開 r5 增量：額度切換區塊多語系文案與對應合成測試。遠端 v2.5.0 Pre-release 附候選 APK，但不是穩定正式版；完整 APK 發布閘門仍未結案。
- 英文介面下額度不足自動切換區塊文案與無障礙名稱即時更新；桌面／窄屏及冷重啟驗收沿用該候選收據。
- 真實額度耗盡後的跨帳戶生成仍未實測，正式公開閘門未全部完成。

2a78213e, covered by existing MuMu zero-generation acceptance, is the local read-only fixed baseline; 58b433ed and older fixed copies remain intact. The two first-party r5 code/test files now offer MIT as an alternative to Apache-2.0; the root license and existing r3/r4 Apache-2.0 grants remain unchanged.

The public r5 increment contains locale-aware quota-failover UI text and synthetic tests. A public v2.5.0 pre-release includes an APK candidate but is not a stable release. Desktop/narrow layouts and cold-restart checks are in the existing candidate evidence. Real quota-exhaustion cross-account generation remains untested and complete-APK release gates remain open.

## 2026-12-06 — 產品文件整理 / Earlier product documentation update

- 補充三語 Orchestrator 官方與本地角色差異、Android 有無 Root 目標與實際 API／ABI 邊界、產品使用指南及 Mermaid 架構文件。
- 本段記錄較早的文件更新；目前基準與公開候選 APK 狀態以首頁及上方最新紀錄為準。

Earlier documentation update covering official/local Orchestrator roles, rooted/non-rooted Android targets and actual API/ABI boundaries, the product guide and Mermaid architecture. Current baseline and public candidate APK status are stated in the latest entry above.

## 2.5.0 / e00a36a5 — r4 部分源碼與額度切換預覽 / Partial source and quota failover preview

- 新增額度不足自動切換帳戶並續跑（預設關閉），保留原模型／Orchestrator 角色，同任務最多三個帳戶。
- 新增四檔 r4 原創增量實作／測試、來源聲明、LICENSE／NOTICE、相依省略與 15 項可執行 JS 測試說明；原 r3 不變。
- 三語 README 更新多帳戶功能與新的打碼帳號頁預覽。
- 真實耗盡額度後的跨帳戶生成未實測；完整 APK 仍未公開發行。

Added opt-in quota-only account handoff and native retry, preserving models/roles and limiting each task to three accounts. Published r4 partial source/test files and updated the multilingual account preview. Real exhaustion/cross-account generation is untested. No public APK release.

## 2026-12-06 — 產品首頁與匿名預覽 / Product page and privacy-masked previews

- 新增繁體中文、简体中文及 English 產品介紹、Pro 功能說明與 Releases 入口。
- 新增三張經圖像編輯服務遮蔽私人內容的開發介面預覽。
- 將部分源碼、相依省略與檢查說明移至獨立文件；r3 原始 19 檔及九檔程式／測試保持不變。
- 未發佈 APK、建立版本 tag 或升級本機固定基準。

Added multilingual product documentation, feature descriptions, the Releases entry and three privacy-edited development screenshots. The original r3 snapshot is unchanged. No APK, version tag or local baseline promotion is included.

## 2026-12-06 — r3 部分源碼首次公開 / Initial r3 partial-source publication

公開九檔客戶端程式／測試、來源聲明、LICENSE／NOTICE、相依省略及既有檢查結果。不是完整 APK 建置樹。

Published the nine-file client source/test subset with provenance, licensing, dependency omissions and recorded checks. This is not a complete APK build tree.
