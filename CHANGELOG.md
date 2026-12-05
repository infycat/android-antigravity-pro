## 2.5.0 / 2a78213e — 最新候選與固定基準 / Latest candidate and local baseline

- 已通過既有 MuMu 零生成驗收的 2a78213e 現為本機唯讀固定基準；58b433ed 與其他舊固定副本保留。
- 2a78213e APK 已附加到 GitHub Release 草稿；草稿尚未發布，因此附件不是公開下載。
- 英文介面下額度不足自動切換區塊文案與無障礙名稱即時更新；桌面／窄屏及冷重啟驗收沿用該候選收據。
- 真實額度耗盡後的跨帳戶生成仍未實測，正式公開閘門未全部完成。

2a78213e, covered by the existing MuMu zero-generation acceptance, is now the local read-only fixed baseline; 58b433ed and older fixed copies remain intact. The APK is attached to an unpublished GitHub release draft, so it is not publicly downloadable. Locale-aware quota-failover labels/accessibility text, desktop/narrow layouts and cold-restart checks are included in the existing candidate evidence. Real quota-exhaustion cross-account generation remains untested and public release gates remain open.

## 2026-12-06 Documentation / 文件更新

補充三語Orchestrator官方與本地角色差異、Android有無Root目標與實際API／ABI邊界、產品使用指南、Mermaid腦圖／架構／提示詞與額度切換流程。只更新文件，APK仍為2.5.0/e00a36a5草稿，沒有新增產品驗收或解除公開閘門。

Expanded native/local Orchestrator, rooted/non-rooted Android coverage, usage guidance and Mermaid diagrams. Documentation only; no APK/version or release-clearance change.

# Changelog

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
