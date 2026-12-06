# Antigravity Pro 2.5.0 — Public preview candidate

This is a public **Pre-release preview**, not a Stable release. The local fixed baseline remains `2a78213e`; this publication does not promote it.

## Changes
- Responsive layout corrections for phone portrait, phone landscape, tablet and short viewports, including sidebar project-list space and landscape settings header spacing.
- Batch refresh can also update available subscription tier information for saved accounts, using read-only account data sources and sanitized diagnostics. The candidate summary previously reported 23/23 tier-related HTTP 200 responses; that measurement was not re-run for this publication.
- Refresh-token login/import now hydrates the current user's avatar cache and emits an immediate update event.
- Reasoning slider restores the two-layer starfield, fixed full-track width and separate click/drag behavior with pointer-release fallbacks.

## Verification performed for this publication
- APK SHA-256 and bypass-core digest verified.
- APK hygiene scan: 0 errors.
- Node tests: 207/207.
- Java test suite: exit 0.
- Public-release tests: 9/9.
- Partial-source export and pinned checkout checks: exit 0; 67 JavaScript syntax files and 25 available web test files passed. Four upstream-dependent suites remain unavailable and are not counted as passed.

The Xiaomi 11T in-place upgrade result was reported by the developer earlier and was not re-tested in this publication round.

## Limits
- Public r3/r4/r5/r6 snapshots are partial source and cannot build this APK.
- Complete-APK provenance, authentication, redistribution and broad device release gates remain open; this is not a Stable release.
- Real cross-account generation after actual quota exhaustion has not been tested.

## Assets
- `Antigravity-Pro-v2.5.0-e4392687-android.apk` — 165,069,920 bytes
- SHA-256: `e4392687f2a16d2fbcb4a32e94e6f946201b5373291f2dec386477b84428c283`
- Core SHA-256: `427d898571875366fa5ab061916ed8715ca6f11a511641170d831cd647ee1669`
- Verify the download with the attached `.sha256` sidecar.

---

## Antigravity Pro 2.5.0 — 公開預覽候選版

這是公開 **Pre-release 預覽候選版**，不是 Stable 正式版。本機固定基準仍為 `2a78213e`，本次發佈不升級基準。

### 更新內容
- 修正手機直屏、橫屏、平板與短視口的響應式佈局，包括側欄專案清單空間與橫屏設定標頭間距。
- 批次刷新可同步已儲存帳戶可取得的訂閱方案等級，使用唯讀帳戶資料來源與去識別化診斷。先前候選摘要回報 23/23 個方案相關請求 HTTP 200；本次發佈沒有重跑該測量。
- Refresh Token 登入／匯入後會即時補載目前使用者頭像快取並發出更新事件。
- 推理強度滑桿恢復雙層星空、固定全軌寬度及分離的點擊／拖曳處理，並補上 pointer 釋放後備處理。

### 本次發佈驗證
- 已核對 APK SHA-256 與 bypass 核心摘要。
- APK 衛生檢查：0 errors。
- Node：207/207。
- Java 測試套件：exit 0。
- 公開發佈測試：9/9。
- 部分源碼匯出與固定清單 checkout 檢查：exit 0；67 個 JavaScript 語法檔及 25 個可用網頁測試通過。另有四個依賴未公開上游資產的測試未執行，不計為通過。

小米 11T 覆蓋升級結果為開發者先前回報，本次發佈未重測。

### 限制
- 公開 r3/r4/r5/r6 均為部分源碼，不能建置此 APK。
- 完整 APK 來源、認證、再分發與廣泛裝置發布閘門仍未結案；本版不是 Stable。
- 尚未驗證真實額度耗盡後的跨帳戶生成。

### 附件
- `Antigravity-Pro-v2.5.0-e4392687-android.apk` — 165,069,920 bytes
- SHA-256：`e4392687f2a16d2fbcb4a32e94e6f946201b5373291f2dec386477b84428c283`
- 核心 SHA-256：`427d898571875366fa5ab061916ed8715ca6f11a511641170d831cd647ee1669`
- 下載後請使用隨附 `.sha256` 檔案驗證。
