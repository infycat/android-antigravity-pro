# 產品使用指南 / 产品使用指南 / Product guide

[繁體中文首頁](../README.md) · [简体中文](../README.zh-CN.md) · [English](../README.en.md)

## 繁體中文

### Pro 的定位

Antigravity Pro 是 Android 客戶端的功能與工作流程升級。「Pro」不等同購買 Google AI Pro、Ultra 或其他服務訂閱，也不向帳戶授予原本沒有的模型、配額或地區權益。它把多帳戶、模型角色、提示詞規則、歷史分析與工作台整合在同一介面。

### Orchestrator：官方與本地角色配置

官方 Orchestrator 由服務端帳戶權益決定，通常面向符合正式付費 Pro 或以上條件的帳戶；有訂閱仍須看實際後端可用性，不能只靠畫面的 Pro 標籤判定。官方選項可用時可直接使用原生流程及角色設定；既有使用者明確選用的本地配置不應被背景操作覆蓋。

本應用另提供按帳戶保存的本地角色配置，讓沒有官方 Orchestrator 選項但仍有可用一般模型的帳戶，選擇目前可用的架構師和工程師。它使用同一原生模型／委派機制，不冒充官方訂閱權益。架構師規劃與審查；工程師在原生判斷需委派時執行。不是每個問題都會交接，沒呼叫工程師不直接等於故障。

初次建立配置時，工程師選該模型可用的最低推理等級；使用者已有設定會保留。兩角色不能使用相同模型 enum；同一模型族群的不同推理等級若是不同有效 enum，可按目錄選擇。若帳戶只剩一個有效 enum，或任一角色模型停用，不能產生有效角色組合。程式不解鎖 Paid Pro、停用或未知模型。

```mermaid
flowchart TD
  A[目前帳戶的服務端模型目錄] --> B{官方 Orchestrator 可用?}
  B -->|是，未明確選本地配置| C[官方原生 Orchestrator]
  B -->|否或明確使用本地配置| D[篩選目前可用模型 enum]
  D --> E{可組成兩個不同 enum?}
  E -->|是| F[架構師與工程師角色配置]
  E -->|否| G[保留一般單模型聊天]
  C --> H[原生流程按任務判斷是否委派]
  F --> H
```

### 多帳戶與額度切換

在設定的帳戶入口新增或切換已登入帳戶，查看服務端可取得的方案與 Gemini／Claude-GPT 額度組；灰色／未知不是有可用額度。5小時與每週比例分開顯示，不能從34%推算剩餘token或方案倍率。歷史7／30天token統計則是已發生的消耗，與剩餘權益池不同。

「額度不足自動切換帳戶並續跑」預設關閉；手動開啟後只處理原生明確分類的長期額度不足，不把登入、地區、過濾、網路或超額點數錯誤當成切換理由。候選帳戶需有新鮮、有效且為正的對應額度資訊；原模型／兩角色必須仍可用。同任務最多三個帳戶，包含原帳戶。會保留同一對話與原生重試，不重新貼送原問題。未知狀態、背景工作衝突或續跑是否送出不明就停止，避免重複送出。真實耗盡額度後跨帳戶生成仍未實測。

### 提示詞規則

在「系統提示詞」新增名稱與內容，使用勾選／啟停控制生效。專用條件按模型族群匹配，Low／Medium／High／XHigh共用該族群規則；同一模型最多一條專用提示詞，可疊加多條全局提示詞。Orchestrator是角色流程，不是單獨提示詞模型條件；按實際架構師／工程師模型套用。原位編輯可取消或儲存，版本紀錄與本機生效預覽方便核對；預覽不發送模型請求。

### 工作台、對話與用量

工作台在主內容區開啟，工作區／任務／變更與Git分頁可捲動；搜尋使用可取得的本機索引。沒有可存取工作區時顯示限制，沒有即時事件來源時不假裝執行中。對話可釘選、封存與從封存入口還原；永久刪除與封存不同。歷史分析可切7／30天、按日查看準確與簡化token數，按模型族群合併推理等級；來源缺漏不當成零或完整帳務。

### 外觀、圖示與通知

明／暗外觀、緊湊按鈕、桌面與窄屏版面、模型供應商圖示和Orchestrator彩虹A統一呈現。季節效果包含飄雪、積雪、霜花及設定開關。通知提示音開關與音量可分別設定；調整後儲存在本機，不會發送模型請求。介面預覽經遮蔽處理，不展示真實帳戶／私人提示詞。

### Android 與權限

產品目標涵蓋有Root和無Root的Android裝置，不把Root當成一般聊天的必要條件。Root／Shizuku只提供其獲授權的額外系統操作；兩者都沒有時仍應使用一般應用權限。工具鏈是否安裝完成是另一個狀態；缺少git、Python、Node或Java並不表示裝置沒有Root。請先看[相容性與權限說明](COMPATIBILITY.md)，當前APK的最低系統及核心架構限制仍然適用。

### 安裝、更新與問題回報

GitHub 目前有公開 Pre-release 候選 APK，但不是穩定正式版；完整 APK 公開閘門尚未結案。APK 與舊版封存 APK 的 checksum sidecar 檔名均與各自附件不符，APK sidecar 另含內部建置標籤；r4 部分源碼 ZIP sidecar 檔名相符。修正前不要依賴兩個 APK sidecar 驗證安裝檔。Source code ZIP不是安裝檔。穩定版發布後只從本倉庫 Releases 的 Assets 下載，核對版本與已驗證 SHA-256 後安裝；正常更新使用同包名與正式簽章覆蓋安裝，先備份資料，不透過解除安裝保留登入。

無法啟動時先記錄版本、Android版本、ABI、是否Root、WebView版本與錯誤碼；工具未ready先查看環境狀態；額度未知不提供推算值；帳戶權益錯誤以服務端回報為準。回報前遮蔽頭像、名字、郵箱、對話、提示詞及權杖，不公開完整登入檔或私鑰。提交[Issues](https://github.com/infycat/android-antigravity-pro/issues)。

## 简体中文

### 定位与 Orchestrator

Pro表示Android客户端增强，不是Google AI Pro／Ultra订阅，也不增加服务端模型或额度权益。官方Orchestrator通常供符合正式付费Pro或以上条件的账号使用，以后端实际可用性为准；官方选项可用时直接使用原生流程，不强制覆盖用户已明确选择的本地配置。

本地角色配置让没有官方选项、但有可用普通模型的账号选择架构师与工程师，沿用原生委派机制。架构师负责规划／审查；是否交给工程师由任务决定，不是每个问题都会委派。首次配置工程师采用该模型最低可用推理等级，保留已有设置。两个角色不能是同一enum；不同推理等级若对应不同有效enum可以选择。仅一个可用enum或模型被停用时，不组成角色配置，不解锁付费模型。

### 账号、提示词与工作台

账号列表展示后端能提供的方案和5小时／每周额度比例，未知不算可用，也不能换算成剩余token或方案倍率。自动切号默认关闭，仅响应原生明确的长期额度不足；候选须有新鲜正额度、有效登录状态及原模型／角色，同任务最多3个账号，包含原账号。沿用原对话与原生重试，不重新粘贴问题；授权、地区、过滤、网络错误、后台冲突或结果不明时停止。真实耗尽后跨账号生成未实测。

提示词可新增、命名、启停、原位编辑／取消／保存，保留版本历史及不生成的本地预览。专用规则按模型族群覆盖全部推理等级，每个模型最多一条，可叠加全局规则。Orchestrator按实际角色模型应用规则，不单独作为条件。

工作台在主区域显示工作区／任务／变更与Git，支持滚动及本地搜索；无工作区或无事件来源时明确标注。对话支持钉选、封存及还原；永久删除不同于封存。7／30天历史token消耗可按日及模型族群查看，准确数值与简化数值并列，不能当作剩余额度。

### 外观、环境与使用

统一供应商图标、Orchestrator彩虹A、紧凑布局和明暗主题，季节效果包含飘雪／积雪／霜花及开关；提示音与音量独立设置。目标覆盖有Root与无Root的Android设备，Root／Shizuku只用于已授权的额外系统操作；工具链未安装与Root状态是不同问题。当前最低系统及ABI要求见[兼容性](COMPATIBILITY.md)。

GitHub目前有公开Pre-release候选APK，但不是稳定正式版；完整APK发布闸门尚未结案。APK与旧版封存APK的checksum sidecar文件名均与各自附件不符，APK sidecar另含内部构建标签；r4部分源码ZIP sidecar文件名相符。修正前不要依赖两个APK sidecar验证安装包。Source code不是安装包。稳定版发布后从Releases Assets下载并校验已验证的SHA-256；同包名／签名覆盖更新以保留数据，不先卸载。回报问题应包含应用版本、Android／ABI、WebView及错误码，先遮盖身份、对话和提示词，不上传凭证或签名私钥。

## English

### Product and Orchestrator

Pro describes this enhanced Android client, not a Google AI Pro/Ultra subscription. It grants no additional backend entitlement. Official Orchestrator is generally offered to eligible paid Pro-or-higher accounts; actual server availability is authoritative. Use the native route when available, while retaining a user's explicitly selected local configuration.

The account-scoped local role configuration lets accounts without the official option assign currently enabled regular models to architect and engineer roles, using native delegation. The architect plans/reviews; delegation is task-dependent rather than guaranteed on every answer. A new engineer configuration starts at the model's lowest available effort. Existing preferences are preserved. Roles must use distinct valid enums; different efforts in one family may qualify if their enums differ. A single valid enum or a disabled role model prevents a valid role configuration. Paid models are not unlocked.

### Accounts, prompts and workbench

Account cards display available plan and five-hour/weekly quota ratios. Unknown does not mean available, and ratios do not establish remaining tokens or a plan multiplier. Automatic quota failover is off by default. It handles only the native long-term-quota classification, requires fresh positive relevant quota and eligible login/model/role state, and uses at most three accounts including the initial account. It continues the same conversation with native retry instead of replaying the original prompt. Authentication, location, filters, network errors, background-work conflicts and ambiguous submission stop the process. Real cross-account generation after actual quota exhaustion remains untested.

Prompt rules support named profiles, enable controls, in-place editing/cancel/save, history and a local preview without generation. A model-family rule covers all efforts; at most one dedicated rule applies per model, with global rules layered on top. Orchestrator uses the actual role models' rules rather than a separate Orchestrator condition.

The main-area workbench has scrollable workspace, task and changes/Git tabs plus local search. Missing workspaces and live event sources are disclosed. Conversations support pin/archive/restore; permanent deletion is separate. Seven-/30-day history offers exact and abbreviated daily token counts and model-family breakdowns, distinct from remaining service quota.

### Appearance, environment and operation

Provider icons, the rainbow Orchestrator A, compact responsive controls, light/dark themes and optional snow/snow accumulation/frost form the enhanced interface. Sound and volume are separately configurable. The target includes rooted and non-rooted Android devices; Root/Shizuku provide optional privileged system operations, not ordinary-chat prerequisites. Tool installation readiness is separate from root status. See [compatibility](COMPATIBILITY.md) for the actual minimum OS and architecture limits.

GitHub currently has a public pre-release APK candidate, but it is not a stable release and complete-APK release gates remain open. The APK and archived-APK checksum sidecars record filenames that differ from their respective assets; the APK sidecar also contains an internal build label. The r4 source ZIP sidecar filename matches its asset. Do not rely on the two APK sidecars to verify the installer until corrected. Source ZIPs are not installers. After a stable release, download from Release Assets and verify an independently confirmed SHA-256. Preserve data through same-package/same-signer updates, not uninstall/reinstall. Issue reports should include app/Android/ABI/WebView versions and error codes, with identities, conversations, prompts and credentials removed.
