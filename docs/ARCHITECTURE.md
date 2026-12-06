# 架構、腦圖與工作流程 / Architecture and workflows

這是目前產品的概念結構，不表示公開倉庫包含全部實作。設計呈現參考 [McpNet README](https://github.com/infycat/McpNet#readme) 的功能總覽、流程圖與分層文件；內容依本產品重寫。公開r3／r4範圍不變。

This conceptual overview does not turn the partial-source repository into a complete APK build tree. Documentation structure follows McpNet's overview/flow/detail approach; the content describes this product.

## 功能腦圖 / Feature mind map

```mermaid
mindmap
  root((Antigravity Pro))
    帳戶 Accounts
      多帳戶切換
      五小時與每週額度
      額度不足自動切換
      未知資料明示
    模型 Models
      官方 Orchestrator
      本地角色配置
      架構師與工程師
      推理等級與供應商圖示
    提示詞 Prompts
      模型族群條件
      全局疊加
      衝突保護
      編輯與版本預覽
    工作台 Workbench
      工作區
      任務
      變更與 Git
      本機搜尋
    介面 Interface
      桌面與窄屏
      明暗外觀
      飄雪積雪霜花
      通知與音量
    發佈 Delivery
      Android 有無 Root
      部分源碼 r3 與 r4
      APK 與 SHA256
      來源及安全閘門
```

## 系統分層 / System layers

```mermaid
flowchart LR
  U[使用者 User] --> UI[Android WebView UI]
  UI <--> B[原生橋接 Native bridge]
  B <--> A[帳戶與私有設定 Accounts and preferences]
  B <--> C[本機核心 Local core]
  C <--> S[服務端模型與權益 Model services]
  C <--> T[本機工作區與工具 Workspace and tools]
  UI --> V[本機預覽與歷史 Local preview and history]
  R[Root or Shizuku 可選] --> T
```

UI、橋接與帳戶儲存屬不同層；本機預覽不表示發送模型請求。Root只是可選工具權限，不創造服務端訂閱。摘要額度不是精確token總額。These boundaries separate local settings, optional privileged operations and backend entitlements.

## 提示詞路由 / Prompt routing

```mermaid
flowchart LR
  M[實際執行模型 Actual model] --> F[正規化模型族群 Family]
  F --> D[最多一條啟用專用規則 Dedicated rule]
  G[啟用全局規則 Global rules] --> P[提示詞組合 Prompt composition]
  I[內建身份核心 Built-in identity] --> P
  D --> P
  P --> Q[既有原生請求路徑 Existing request path]
```

Orchestrator按兩個實際角色模型走相同條件解析，不以Orchestrator當獨立族群。規則編輯／預覽本身不觸發Q。Role models use their own families; editing/preview does not issue a request.

## 額度切換 / Quota failover

```mermaid
flowchart TD
  E[原生任務回報錯誤 Native error] --> K{啟用且是明確額度不足?}
  K -->|否 No| STOP[停止自動切換 Stop]
  K -->|是 Yes| A{候選額度新鮮且角色可用?}
  A -->|否 No| STOP
  A -->|是 Yes| N{同任務未達三帳戶?}
  N -->|否 No| STOP
  N -->|是 Yes| SW[持久化交接並切換帳戶]
  SW --> C[核心恢復後重新核對模型與角色]
  C --> CL[先持久化一次性 claim]
  CL --> RT[同對話原生 retry]
  RT --> END[不確定就停止 不重貼原問題]
```

此圖描述實作與防重送機制，並非真實額度耗盡後生成測試證明。This is an implementation flow, not evidence of real exhausted-quota generation.

## 發佈與開源邊界 / Delivery and source scope

```mermaid
flowchart TB
  SRC[私有完整建置來源 Private build inputs] --> APK[本機固定 APK 2a78213e]
  APK --> G[來源 安全 相容性與完整性閘門]
  G --> WAIT[穩定正式版閘門未結案]
  APK -->|目前遠端存在公開候選版| PRE[公開 Pre-release APK 候選]
  G -->|全部結案後 After clearance| REL[穩定正式版 Release]
  SUB[部分源碼快照 r3 r4 r5] --> GH[公開部分源碼與文件]
  LOCAL[帳戶 憑證 提示詞 簽章私鑰] --> KEEP[只留本機 Never publish]
```

公開源碼提交與 APK 建置來源分開記錄，不宣稱此子集能重現完整 APK。GitHub 目前有公開的 v2.5.0／2a78213e Pre-release APK 候選，但不是穩定正式版，完整 APK 的來源、認證安全及再分發閘門仍未結案。APK 與舊版封存 APK 的 checksum sidecar 內檔名均與各自附件不符；APK sidecar 另含內部建置標籤。r4 部分源碼 ZIP sidecar 檔名相符。修正前不能依賴兩個 APK sidecar 作檔名式驗證。APK 含必要核心／runtime 時，須另核資產授權，不能沿用部分源碼的授權結論。
