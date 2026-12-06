<h1><img src="docs/images/antigravity-mark-title-v2.png" width="32" align="bottom" alt="Antigravity" /> Antigravity Pro</h1>

[简体中文](README.zh-CN.md) · [English](README.en.md)

**為 Android 打造更完整的 AI 工作介面。**

多帳戶切換、模型角色配置、可管理的系統提示詞，以及緊湊的專業工作台。

[下載最新公開預覽候選版 v2.5.0-e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687) · [前一候選 v2.5.0-5755f472](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-5755f472) · [固定基準候選 v2.5.0-2a78213e](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e) · [Issues](https://github.com/infycat/android-antigravity-pro/issues)

## 下載與版本

**目前本機固定基準仍為 2.5.0／2a78213e**（SHA-256 `2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`）；最新公開預覽候選為 `e4392687`（APK SHA-256 `e4392687f2a16d2fbcb4a32e94e6f946201b5373291f2dec386477b84428c283`，165,069,920 bytes），沒有升級固定基準。`v2.5.0-e4392687` 是 Public Pre-release，並非 Stable；Stable 專用發布閘門仍未結案。公開 r3/r4/r5/r6 部分源碼不能重建完整 APK。APK 與 SHA-256 sidecar 使用相符的乾淨檔名。GitHub「Source code」ZIP 不是安裝包。

## Pro 有什麼不同？

- **多帳戶管理** — 在同一應用中管理及切換已登入帳戶；可批次更新已儲存帳戶的基本資料與可取得的模型額度，不必逐一切換帳戶。方案等級可在本候選批次更新；結果依服務端資料與既有授權可用性而定。
- **系統提示詞管理** — 新增、命名、編輯與啟停提示詞；依模型族群套用專用規則，跨推理等級共用，並可疊加全局提示詞。相同模型的專用規則設有衝突提示。
- **升級介面** — 統一選單、按鈕、模型圖示與緊湊間距，兼顧橫向大畫面與窄屏；提供明暗外觀與可開關的季節飄雪、積雪及霜花效果。
- **Orchestrator 角色配置** — 分別選擇架構師與工程師可用的模型及推理等級，工程師以最低支援等級作為初始預設。實際可選模型依帳戶服務權益決定。
- **用量分析** — 查看可取得的最近 7 天／30 天歷史用量、每日總量及模型明細；同模型的不同推理等級合併統計。歷史 token 用量與服務端剩餘額度是不同資料。
- **專業工作台** — 工作區、任務、變更與 Git 三個頁籤集中在主內容區，支援捲動與本機搜尋，減少浮動視窗佔用。
- **對話整理** — 釘選、封存與封存還原入口，讓日常對話和進行中的工作更容易整理。
- **執行環境狀態** — 集中呈現 Root／Shizuku 及內建工具鏈狀態，協助定位環境尚未就緒或工具缺漏。

方案與模型權益由服務提供者決定；本應用不授予付費權益。畫面中的額度只顯示服務端可取得的資料，不將百分比換算為未提供的 token 總額。

## 介面預覽

以下為開發版本的 MuMu 介面截圖，已使用圖像編輯服務遮蔽頭像、姓名、郵箱、私人提示詞與對話標題。遮蔽處理可能改變局部畫面細節；供功能及外觀預覽，並非正式 APK 驗收證據。

### 多帳戶管理與額度概覽

帳戶清單支援「刷新全部」：批次更新已儲存帳戶的名稱、頭像、Email、服務端可取得的額度與方案等級，不必逐一切換帳戶或重新登入；它使用各帳戶既有的已儲存授權資料，已失效憑證可能無法更新。方案資料 23/23 HTTP 200 與小米 11T 覆蓋升級結果均為開發者先前回報，本次發布未重測。

另有「**額度不足自動切換帳戶並續跑**」開關（預設關閉）：服務端明確回報額度不足後，挑選同模型有可確認額度的已登入帳戶，沿用原生重試接續原對話；同任務最多使用 3 個帳戶，保留 Orchestrator 架構師／工程師配置。資料未知、其他錯誤或續跑結果不明時停止。**尚未實測真實耗盡額度後的跨帳戶生成**；零生成驗收不代表真實續跑已驗證。

![多帳戶管理與額度概覽](docs/images/accounts-failover-e00a36a5-redacted.png)

### 系統提示詞與模型條件管理（私人內容已遮蔽）

![系統提示詞與模型條件管理（私人內容已遮蔽）](docs/images/system-prompts-redacted.png)

### 明亮外觀與季節效果

![明亮外觀與季節效果](docs/images/appearance-redacted.png)

## 使用與功能詳解

- [產品使用指南：帳戶、官方／本地 Orchestrator、提示詞、工作台、用量與通知](docs/PRODUCT_GUIDE.md)
- [Android 系統、ABI、Root／Shizuku與已驗證範圍](docs/COMPATIBILITY.md)
- [架構圖、功能腦圖、提示詞與額度切換流程](docs/ARCHITECTURE.md)

**這個 Pro 是 Android 客戶端升級，不等同服務端 Pro 訂閱。** 官方 Orchestrator 通常供符合正式付費 Pro 或以上權益的帳戶使用，以服務端實際可用性為準；可用時直接使用官方原生流程。其他仍有可用模型的方案，可使用本地架構師／工程師角色配置，不解鎖付費模型。工程師初次配置採最低可用推理等級，既有配置保留；兩角色相同 enum 會被阻擋。

**Android 支援目標包含有 Root 和無 Root 裝置**，不是只支援模擬器。當前APK最低Android7.0／API24；核心ABI、WebView及ROM仍有要求，既有主要驗收是MuMu／API35，不能宣稱全部裝置已驗證。Root／Shizuku只影響額外系統工具權限。

## 開源範圍

目前公開 r3、r4、r5 歷史快照及 [r6／e4392687 部分源碼快照](r6/README.md)。r6 含 371 個由 allowlist 匯出的源碼／測試檔與必要核對文件，仍不是完整 Android 專案，不能單獨建置完整 APK。

- [部分源碼、相依省略與已執行檢查](docs/PARTIAL_SOURCE.md)
- [來源聲明](r3/source/SOURCE_PROVENANCE.md)
- [後續版本發佈方式](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)

## 回饋與支援

請用 Issues 回報介面或功能問題。附上版本、裝置／Android 版本與重現步驟；截圖請先遮蔽身分與私人內容。

[GitHub Issues](https://github.com/infycat/android-antigravity-pro/issues) · [infycat](https://github.com/infycat)

## 授權與歸屬

r3／r4 依根目錄 Apache-2.0 LICENSE／NOTICE 提供；r5 列出的兩個自有程式／測試檔另可選用 MIT（見 [r5/LICENSE-MIT](r5/LICENSE-MIT)），既有 Apache-2.0 授權仍保留。任何一種授權都不涵蓋未包含的核心、runtime、第三方資產或服務權益。介面預覽中的第三方名稱及標誌用於識別相應服務，不代表官方背書。

[LICENSE](LICENSE) · [NOTICE](NOTICE) · [Upstream](https://github.com/werdio325-png/antigravity-android)
