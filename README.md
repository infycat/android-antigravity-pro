<h1><img src="docs/images/antigravity-mark-title-v2.png" width="48" height="48" align="absmiddle" alt=""> Antigravity Pro</h1>

[简体中文](README.zh-CN.md) · [English](README.en.md)

[![Android 7.0+](https://img.shields.io/badge/Android-7.0%2B-3DDC84.svg?style=flat-square&logo=android&logoColor=white)](docs/COMPATIBILITY.md)
[![Latest release](https://img.shields.io/github/v/release/infycat/android-antigravity-pro?include_prereleases&style=flat-square)](https://github.com/infycat/android-antigravity-pro/releases)
[![Apache-2.0 Licensed](https://img.shields.io/badge/license-Apache--2.0-brightgreen.svg?style=flat-square)](LICENSE)

**為 Android 打造更完整的 AI 工作介面：多帳戶切換、模型角色配置、可管理的系統提示詞，以及緊湊的專業工作台。**

Antigravity Pro 是非官方社群開發的 Android 客戶端增強版本，把多帳戶管理、Orchestrator 角色配置、系統提示詞、用量分析與工作台整合在同一介面。「Pro」指客戶端功能升級，不等同服務端 Pro 訂閱，也不授予任何付費模型或額度權益。

> [!IMPORTANT]
> 本項目是非官方社群項目，與 Google LLC 或 Antigravity 官方團隊無任何關聯、背書或從屬關係。多帳戶切換與額度不足自動切換等功能可能影響帳戶資格，請先閱讀文末「免責聲明」再下載使用。

![多帳戶管理與額度概覽（私人內容已遮蔽）](docs/images/accounts-failover-e00a36a5-redacted.png)

## 下載與版本

目前公開版本為預覽候選版（Pre-release），並非穩定正式版（Stable）；完整 APK 發布閘門仍未結案。請從 Releases 的 Assets 下載 APK，GitHub 的「Source code」ZIP 不是安裝包。

| 版本 | 狀態 | 適合誰 |
|---|---|---|
| [v2.5.0-e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687) | 最新公開預覽候選 | 想試最新功能與佈局修正的使用者 |
| v2.5.0-5755f472 | 前一公開預覽候選 | 需要對照上一候選版行為的使用者 |
| v2.5.0-2a78213e | 本機固定基準 | 需要固定基準作對照的使用者 |

其他版本見 [Releases](https://github.com/infycat/android-antigravity-pro/releases)。舊版會保留，不會因新候選版發佈而刪除。

<details>
<summary>校驗資訊（SHA-256）</summary>

- 最新候選 APK：`Antigravity-Pro-v2.5.0-e4392687-android.apk`，165,069,920 bytes
- APK SHA-256：`e4392687f2a16d2fbcb4a32e94e6f946201b5373291f2dec386477b84428c283`
- 核心 SHA-256：`427d898571875366fa5ab061916ed8715ca6f11a511641170d831cd647ee1669`
- 固定基準 2a78213e SHA-256：`2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`

下載後請使用隨附的 `.sha256` 檔案驗證，核對一致才安裝。

</details>

## Requirements

| 項目 | 要求 |
|---|---|
| Android 版本 | Android 7.0／API 24 或以上（targetSdk 28） |
| 架構 | 核心與 runtime 使用 ARM64 及 x86_64 適配／翻譯路徑；不支援通用 ARMv7／32 位宣稱，安裝器接受某個 ABI 不代表核心一定可執行 |
| WebView 與系統限制 | Android WebView、可用儲存／記憶體、系統對子程序及後台的限制會影響啟動與工具 |
| 帳戶 | 需要可登入的 Antigravity 帳戶；方案、模型、配額與地區權益由服務端決定 |
| Root／Shizuku | 可選。只用於額外的 Android 系統操作，不是登入、聊天、提示詞或工作台的前提 |
| 已驗證範圍 | 主要實機證據來自指定 Root MuMu、x86_64／ARM64 翻譯、Android 15／API 35；原生 ARM64、非 Root 及全部 OEM／Android 版本仍待驗證 |

詳見[相容性與權限說明](docs/COMPATIBILITY.md)。

## Quick start

1. **下載 APK**：到 [最新公開預覽候選版](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687) 的 Assets 下載 APK 與 `.sha256` 檔案，核對 SHA-256 一致。不要下載「Source code」ZIP，那不是安裝包。
2. **安裝**：按 Android 系統提示安裝。升級時先備份資料，使用同包名與正式簽章覆蓋安裝保留登入狀態，不要先解除安裝。
3. **登入與新增帳戶**：開啟應用後登入；在設定的帳戶入口可新增或切換已登入帳戶，並用「刷新全部」批次更新已儲存帳戶的名稱、頭像、Email、方案等級與可取得額度。授權已失效的帳戶可能無法更新。
4. **首次使用**：選擇模型開始對話；需要時在「系統提示詞」新增規則，或在 Orchestrator 設定架構師／工程師角色。官方 Orchestrator 是否可用由帳戶權益決定；本地角色配置不解鎖付費模型。
5. **可選功能**：「額度不足自動切換帳戶並續跑」預設關閉，開啟前請先閱讀「免責聲明」；Root／Shizuku 只在需要額外系統操作時才啟用。

完整操作說明見[產品使用指南](docs/PRODUCT_GUIDE.md)。

## Pro 有什麼不同？

- **多帳戶管理** — 在同一應用中管理及切換已登入帳戶；批次更新已儲存帳戶的基本資料、方案等級與可取得的模型額度，不必逐一切換。結果依服務端資料與既有授權可用性而定。
- **額度不足自動切換** — 可選開關，預設關閉。服務端明確回報長期額度不足後，挑選同模型有可確認額度的已登入帳戶，沿用原生重試接續原對話；同任務最多使用 3 個帳戶。尚未實測真實耗盡額度後的跨帳戶生成。
- **系統提示詞管理** — 新增、命名、編輯與啟停提示詞；依模型族群套用專用規則，跨推理等級共用，並可疊加全局提示詞。相同模型的專用規則設有衝突提示。
- **Orchestrator 角色配置** — 分別選擇架構師與工程師可用的模型及推理等級，工程師以最低支援等級作為初始預設。實際可選模型依帳戶服務權益決定；兩角色不能使用相同模型 enum。
- **用量分析** — 查看可取得的最近 7 天／30 天歷史用量、每日總量及模型明細；同模型的不同推理等級合併統計。歷史 token 用量與服務端剩餘額度是不同資料，不作換算推測。
- **專業工作台** — 工作區、任務、變更與 Git 頁籤集中在主內容區，支援捲動與本機搜尋，減少浮動視窗佔用。
- **對話整理** — 釘選、封存與封存還原入口，讓日常對話和進行中的工作更容易整理。
- **升級介面與執行環境狀態** — 統一選單、按鈕、模型圖示與緊湊間距，兼顧橫向大畫面與窄屏；明暗外觀與可開關的季節效果；集中呈現 Root／Shizuku 及內建工具鏈狀態。

方案與模型權益由服務提供者決定；本應用不授予付費權益。畫面中的額度只顯示服務端可取得的資料，不將百分比換算為未提供的 token 總額。

## 本版更新（v2.5.0-e4392687）

- 修正手機直屏、橫屏、平板與短視口的響應式佈局。
- 批次刷新可同步已儲存帳戶可取得的訂閱方案等級；先前回報的 23/23 方案請求 HTTP 200 本次未重跑。
- Refresh Token 登入／匯入後即時補載目前使用者頭像快取並發出更新事件。
- 推理強度滑桿恢復雙層星空、固定全軌寬度及分離的點擊／拖曳處理。
- 公開 r6 部分源碼快照；不能建置完整 APK，Stable 專用閘門仍未結案。

完整紀錄見 [CHANGELOG](CHANGELOG.md)。

## 介面預覽

介面截圖為開發版本畫面，已遮蔽頭像、姓名、郵箱、私人提示詞與對話標題。遮蔽處理可能改變局部畫面細節；供功能及外觀預覽，並非正式 APK 驗收證據。小米 11T 覆蓋升級結果為開發者先前回報，最新候選版發佈時未重測。

**主介面與外觀（雪景主題）**

![主介面與外觀，私人內容已遮蔽](docs/images/appearance-redacted.png)

**系統提示詞管理**

![系統提示詞管理，私人內容已遮蔽](docs/images/system-prompts-redacted.png)


## 使用與功能詳解

- [產品使用指南：帳戶、官方／本地 Orchestrator、提示詞、工作台、用量與通知](docs/PRODUCT_GUIDE.md)
- [Android 相容性、ABI、Root／Shizuku 與已驗證範圍](docs/COMPATIBILITY.md)
- [更新紀錄](CHANGELOG.md)
- [架構說明](docs/ARCHITECTURE.md) · [部分開源範圍](docs/PARTIAL_SOURCE.md) · [發布流程](docs/RELEASING.md) · [r6 部分源碼](r6/README.md)

無法啟動時，先記錄應用版本、Android 版本、ABI、是否 Root、WebView 版本與錯誤碼；工具未 ready 時先查看執行環境狀態；帳戶權益錯誤以服務端回報為準。

## 倉庫結構

```text
android-antigravity-pro/
├── docs/          # 產品指南、相容性說明、架構文件與預覽圖片
├── r3/            # 歷史部分源碼快照（九檔客戶端程式／測試與來源聲明）
├── r4/            # 歷史部分源碼快照（額度切換增量實作／測試）
├── r5/            # 歷史部分源碼快照（多語系文案與合成測試）
├── r6/            # 最新部分源碼快照（371 個 allowlist 匯出檔案）
├── tools/         # 維護與檢查工具
├── CHANGELOG.md   # 更新紀錄
├── LICENSE        # Apache-2.0 授權
└── NOTICE         # 上游歸屬與授權範圍說明
```

## 開源範圍與驗證方式

目前公開 r3、r4、r5 歷史快照及 r6 部分源碼快照。r6 含 371 個由 allowlist 匯出的源碼／測試檔與必要核對文件，仍不是完整 Android 專案，不能單獨建置完整 APK；因此本倉庫不提供完整 APK 的建置指令。

最新候選版發佈時已執行的驗證：APK 與核心 SHA-256 核對、APK 衛生檢查 0 errors、Node 測試 207/207、Java 測試套件 exit 0、公開發佈測試 9/9、部分源碼匯出與固定清單 checkout 檢查 exit 0。另有四個依賴未公開上游資產的測試未執行，不計為通過。真實額度耗盡後的跨帳戶生成尚未驗證。

## 來源與致謝

本項目衍生自 [werdio325-png/antigravity-android](https://github.com/werdio325-png/antigravity-android)（Antigravity for Android），審查時固定於 commit `b315e3cf4627de66743ddb5d363a7d56b58d6ade`，保留其 Apache-2.0 授權及原作者歸屬，詳見 [NOTICE](NOTICE)。Antigravity 核心與服務由 Google 提供；本項目與 Google LLC 或 Antigravity 官方團隊無關聯。

## 回饋與支援

請用 [GitHub Issues](https://github.com/infycat/android-antigravity-pro/issues) 回報介面或功能問題，附上應用版本、裝置／Android 版本、ABI、WebView 版本與重現步驟。截圖與日誌請先遮蔽頭像、姓名、郵箱、對話、提示詞與權杖，不要公開完整登入檔、憑證或私鑰。

## 免責聲明

> [!IMPORTANT]
> - **非官方項目**：本項目為社群開發的 Android 客戶端增強版本，與 Google LLC 或 Antigravity 官方團隊無任何關聯、背書或從屬關係。文中第三方名稱及標誌僅用於識別相應服務，權利歸其權利人所有。
> - **使用風險自負**：本項目按「原樣」（AS-IS）提供，不附帶任何明示或暗示的擔保。目前公開版本為預覽候選版，並非穩定正式版；因使用本軟體（包括多帳戶切換、額度不足自動切換帳戶續跑、系統提示詞等功能）而導致的帳號受限、額度或數據丟失、設備異常，開發者與貢獻者不承擔任何責任。
> - **帳戶與憑證**：帳戶登入狀態與授權資料儲存在你的裝置上。請勿在 Issue、截圖或日誌中公開郵箱、憑證、提示詞或對話內容；回報問題前請先遮蔽私人資訊。
> - **合規義務**：請僅在學習、研究及合法授權的場景下使用本項目，並嚴格遵守 Google Antigravity 服務條款及所在國家／地區的法律法規。本應用不授予任何付費權益，方案與模型可用性由服務提供者決定。如上游或權利方認為本項目存在任何合規或侵權問題，請提交 Issue 聯絡處理。
> - **開源範圍**：公開源碼為部分快照，不能單獨重建完整 APK；授權範圍見「授權與歸屬」。未包含的核心、runtime 與第三方資產不受本倉庫授權涵蓋。

## 授權與歸屬

r3／r4 依根目錄 Apache-2.0 [LICENSE](LICENSE)／[NOTICE](NOTICE) 提供；r5 列出的兩個自有程式／測試檔另可選用 MIT（見 [r5/LICENSE-MIT](r5/LICENSE-MIT)），既有 Apache-2.0 授權仍保留。任何一種授權都不涵蓋未包含的核心、runtime、第三方資產或服務權益。介面預覽中的第三方名稱及標誌用於識別相應服務，不代表官方背書。

[LICENSE](LICENSE) · [NOTICE](NOTICE) · [Upstream](https://github.com/werdio325-png/antigravity-android)
