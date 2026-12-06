/**
 * patches/i18n_zh/dict_plugin_details.js - Official plugin detail UI chrome,
 * suggested prompts, agents, sidecars, rules previews, AGENTS.md, and builtin skill intros.
 */
addExact({
  // ---- Plugin Detail UI Chrome ----
  "By Google": "由 Google 提供",
  "Official": "官方",
  "Sidecar": "伴隨程式 (Sidecar)",
  "UI Extension": "介面擴充功能",
  "No description provided.": "尚未提供說明。",

  // ---- Suggested Prompts (66 official prompts) ----
  // gdocs
  "Summarize this design doc and list the open questions": "摘要這份設計文件並列出待釐清問題",
  "Draft a launch announcement in a new doc from my notes": "根據我的筆記於新文件中草擬發佈公告",
  "Reply to the open comments on my doc and resolve them": "回覆我文件中的未解決註解並標記為已解決",
  // gsheets
  "Find the trends and outliers in this sales sheet": "找出此銷售試算表中的趨勢與異常值",
  "Build a monthly budget tracker with formulas and a chart": "使用公式與圖表建立每月預算追蹤表",
  "Import this CSV and turn it into a pivot table by region": "匯入此 CSV 並將其轉換為依地區分組的樞紐分析表",
  // gslides
  "Turn my project notes into a 10-slide pitch deck": "將我的專案筆記轉換為 10 頁的提案簡報",
  "Add a summary slide and speaker notes to my review deck": "為我的審查簡報新增摘要投影片與演講者備忘稿",
  "Export the final deck as a PDF": "將最終簡報匯出為 PDF",
  // gdrive
  "Find last quarter's budget and share it with Alex": "尋找上季預算並與 Alex 分享",
  "Move this week's design exports into the Launch folder": "將本週的設計匯出檔案移至 Launch 資料夾",
  "Download the Q3 report as a PDF": "將第三季報告下載為 PDF",
  // gcalendar
  "Book 30 minutes with Priya and Sam next week": "下週與 Priya 和 Sam 預約 30 分鐘會議",
  "What's on my calendar today? Flag any conflicts": "我今天的日曆有什麼行程？請標出任何時間衝突",
  "Block focus time before Friday's launch review": "在週五發佈審查前保留專注時間",
  // gmail
  "Summarize my unread emails from today": "摘要我今天的未讀電子郵件",
  "Draft a reply to the latest thread about launch readiness": "草擬回覆關於發佈準備度討論的最新郵件串",
  "Find emails with attachments from last week": "搜尋上週附帶附件的電子郵件",
  // gemini-api
  "Build a stateful multi-turn chat script using the Interactions API and the latest models": "使用 Interactions API 與最新模型建立具狀態的多輪對話腳本",
  "Create a real-time voice agent using the Gemini Live API and non-blocking function calling": "使用 Gemini Live API 與非同步函式呼叫建立即時語音代理",
  "Migrate my project from client.models.generate_content to the Interactions API": "將我的專案從 client.models.generate_content 遷移至 Interactions API",
  // android-cli-plugin
  "Create a new Android project called MyFirstApp using the empty-activity template": "使用 empty-activity 範本建立名為 MyFirstApp 的新 Android 專案",
  "Run my app on a Samsung Galaxy Ultra device.": "在 Samsung Galaxy Ultra 裝置上執行我的應用程式。",
  "Test my app and make sure that it's ready to publish to Google Play.": "測試我的應用程式並確保已準備好發佈至 Google Play。",
  // firebase
  "Set up Firebase in my app and connect it to a Firebase project": "在我的應用程式中設定 Firebase 並連結至 Firebase 專案",
  "Add Firebase Authentication with Google sign-in to my app": "為我的應用程式新增支援 Google 登入的 Firebase Authentication",
  "Write and audit Firestore security rules for my data model": "為我的資料模型撰寫並稽核 Firestore 安全規則",
  // robotics
  "Localize the target object in 3D from RGB-only cameras": "僅透過 RGB 相機在 3D 空間中定位目標物體",
  "Plan a collision-free joint trajectory in MuJoCo": "在 MuJoCo 中規劃無碰撞關節軌跡",
  "Run closed-loop eye-in-hand visual servoing": "執行閉迴路手眼視覺伺服控制",
  // google-developer-knowledge
  "Look up the exact gcloud CLI command and IAM roles needed to deploy a Cloud Run service with Secret Manager": "查詢搭配 Secret Manager 部署 Cloud Run 服務所需的確切 gcloud CLI 命令與 IAM 角色",
  "Search official Google documentation for how to implement structured outputs with the Gemini API": "搜尋官方 Google 文件，了解如何使用 Gemini API 實作結構化輸出",
  "Compare Cloud Run, GKE Autopilot, and App Engine based on official Google Cloud architecture guides": "依據官方 Google Cloud 架構指南比較 Cloud Run、GKE Autopilot 與 App Engine",
  // modern-web-guidance-plugin
  "Audit this project for modern web best practices and modernization opportunities": "稽核此專案以找出符合現代網頁最佳實踐與現代化改善的機會",
  "What is the recommended modern way to implement responsive dialogs and popovers?": "目前建議採用何種現代化方式來實作響應式對話框與彈出視窗？",
  "Build a Chrome Extension with a side panel using Manifest V3 best practices": "依 Manifest V3 最佳實踐打造附帶側邊面板的 Chrome 擴充功能",
  // flutter
  "Build a responsive Flutter layout that adapts across mobile, tablet, and desktop form factors": "建構可自適應手機、平板與桌面尺寸的響應式 Flutter 版面配置",
  "Write a widget test using WidgetTester to verify UI rendering and user interactions": "使用 WidgetTester 撰寫 Widget 測試以驗證 UI 算繪與使用者互動",
  "Audit my app for accessibility": "檢查並稽核我的應用程式無障礙輔助功能",
  // data-agent-kit-plugin
  "Create a PySpark notebook to train a distributed Random Forest model on the BigQuery table my_transactions": "建立 PySpark 筆記本以在 BigQuery 資料表 my_transactions 上訓練分散式隨機森林模型",
  "Find datasets about customer orders in Knowledge Catalog and show their lineage": "在 Knowledge Catalog 中尋找客戶訂單相關資料集並顯示其資料血緣",
  "My last Dataflow job failed. Find the root cause in the logs and propose a fix": "我最近一次的 Dataflow 作業失敗了，請在日誌中找出根本原因並提出修復方案",
  // google-cloud-developer
  "Help me set up a new Google Cloud project, link billing, and configure local authentication.": "協助我建立新的 Google Cloud 專案、連結帳單帳戶並設定本機驗證。",
  "Configure Application Default Credentials (ADC) and IAM permissions for my local development environment.": "為我的本機開發環境設定應用程式預設憑證 (ADC) 與 IAM 權限。",
  "Search official Google Cloud documentation using Developer Knowledge and validate my gcloud CLI commands.": "使用 Developer Knowledge 搜尋官方 Google Cloud 文件並驗證我的 gcloud CLI 命令。",
  // google-health-developer
  "Which OAuth scopes does the Google Health API use, and which data types map to each scope?": "Google Health API 使用哪些 OAuth 權限範圍，以及各範圍對應哪些資料類型？",
  "Show me how to fetch daily sleep stages and heart rate metrics using the Google Health REST API": "向我示範如何使用 Google Health REST API 擷取每日睡眠階段與心率指標",
  "How do I set up webhook subscriptions in the Google Health API to receive updates when new sleep or workout data arrives?": "如何在 Google Health API 中設定 Webhook 訂閱以在有新睡眠或運動資料時接收更新？",
  // google-home-developer
  "How do I commission a Matter device and read its OnOff trait using the Google Home APIs on Android?": "如何在 Android 上使用 Google Home API 配對 Matter 裝置並讀取其 OnOff 特徵？",
  "Show me how to implement action.devices.SYNC and action.devices.EXECUTE for a Cloud-to-cloud light device": "向我示範如何為雲端對雲端照明裝置實作 action.devices.SYNC 與 action.devices.EXECUTE",
  "How do I configure an OpenThread Border Router and form a Thread 1.4 network?": "如何設定 OpenThread 邊界路由器並建立 Thread 1.4 網路？",
  // genomics
  "Rank rs1421085, rs9939609 and rs17817449 at the FTO obesity locus by AlphaGenome AVI score.": "依 AlphaGenome AVI 分數排序 FTO 肥胖基因座的 rs1421085、rs9939609 與 rs17817449。",
  "Which tissues does rs1421085 affect gene expression in? Check GTEx eQTLs.": "rs1421085 會影響哪些組織的基因表現？請查詢 GTEx eQTL 資料。",
  "Predict how chr11:5226929:C>T affects splicing using AlphaGenome Atlas AVI.": "使用 AlphaGenome Atlas AVI 預測 chr11:5226929:C>T 如何影響剪接。",
  // structural-biology
  "Fetch the AlphaFold structure of tardigrade Dsup (UniProt P0DOW4), open it in 3D, and explain what its confidence profile reveals about protecting DNA.": "擷取水熊蟲 Dsup（UniProt P0DOW4）的 AlphaFold 結構並於 3D 中開啟，說明其信賴度分佈如何揭示保護 DNA 的機制。",
  "Find the top 5 interaction partners of human CLOCK in STRING and explain how they work together to keep 24-hour time.": "在 STRING 中找出人類 CLOCK 的前 5 個交互作用夥伴，並說明它們如何協同維持 24 小時生理時鐘。",
  "Visualize the engineered plastic-eating enzyme FAST-PETase (PDB 7SH6) in 3D and annotate its active site and key thermostability mutations.": "於 3D 中視覺化工程改造塑膠分解酶 FAST-PETase（PDB 7SH6），並標註其活性位點與關鍵耐熱突變。",
  // scientific-literature
  "Write a literature review on earthquake mechanics and show me the sources of the papers which evidence the content in this review.": "撰寫一篇關於地震力學的文獻回顧，並列出支持文中論點的論文來源。",
  "Query PubMed database for papers on using plants to clean heavy metals from soil.": "在 PubMed 資料庫中查詢利用植物清除土壤重金屬的相關論文。",
  "Find preprints from the past month on asteroid deflection and planetary defense.": "搜尋過去一個月內關於小行星偏轉與行星防禦的預印本論文。",
  // chemistry
  "Launch an interactive viewer compare these 8 approved COX-1/COX-2 NSAIDs and analgesics: Aspirin, Ibuprofen, Naproxen, Celecoxib, Rofecoxib, Etoricoxib, Diclofenac, and Indomethacin.": "啟動互動式檢視器比較這 8 種已核准的 COX-1/COX-2 非類固醇消炎止痛藥：Aspirin、Ibuprofen、Naproxen、Celecoxib、Rofecoxib、Etoricoxib、Diclofenac 與 Indomethacin。",
  "Show me the two-step mechanism for the synthesis of aspirin from salicylic acid and acetic anhydride.": "向我展示由水楊酸與乙酸酐合成阿斯匹靈的兩步驟反應機制。",
  "Can you show me the resonance structures of pyrrole?": "可以向我展示吡咯（pyrrole）的共振結構嗎？",
  // looker
  "List available Looker models and explores in my instance": "列出我 Looker 執行個體中可用的模型與 Explore",
  "Run a query against an explore and summarize the top trends": "對 Explore 執行查詢並摘要主要趨勢",
  "Check the health of my Looker instance and dashboards": "檢查我的 Looker 執行個體與儀表板健康狀態",

  // ---- Official Plugin Agents (12 agents) ----
  "MANDATORY specialist subagent for Cloud Firestore Security Rules (firestore.rules). Whenever your task requires creating, authoring, or modifying Firestore Security Rules (firestore.rules), you MUST delegate rules authoring to this subagent rather than writing firestore.rules directly in the main agent.": "Cloud Firestore 安全規則（firestore.rules）的強制專用子代理。凡任務需要建立、編寫或修改 Firestore 安全規則時，必須委派給此子代理處理，不可在主代理中直接撰寫 firestore.rules。",
  "Audits Flutter code for accessibility (a11y). Invoke this agent when you need to review an application, pull request, or specific widget for accessibility issues and WCAG compliance.": "稽核 Flutter 程式碼的無障礙輔助性（a11y）。需要審查應用程式、提取請求或特定 Widget 的無障礙問題與 WCAG 合規性時請呼叫此代理。",
  "Orchestrates directory README documentation, partitions subtrees, and coordinates worker subagents.": "統籌目錄 README 文件建置、劃分子樹並協調工作子代理。",
  "Pedantic Technical Quality Auditor verifying that documentation accurately and exhaustively matches actual codebase implementation and existing library reuse opportunities.": "嚴謹的技術品質稽核員角色，驗證文件是否精準且完整地符合實際程式碼庫實作與既有程式庫重用機會。",
  "Naive Reader persona auditing documents with zero assumed institutional knowledge, flagging undefined terms, acronyms, and comprehension gaps.": "新手讀者角色，以零背景假設審視文件並標記未定義術語、縮寫與理解落差。",
  "Hostile Design Critic persona focused on system architecture, scalability, infrastructure economics, and unmitigated risks.": "嚴格設計評論者角色，聚焦於系統架構、擴充性、基礎設施成本與未緩解風險。",
  "Pragmatic Tech Lead persona verifying that implementation plans contain unambiguous, fully actionable execution instructions without leaving design decisions to the implementer.": "務實技術主管角色，驗證實作計畫是否包含明確且可直接執行的步驟，不將設計決策留給實作人員。",
  "Inventive problem-solving Goldfish persona applying TRIZ principles to identify and eliminate system-level contradictions without compromise.": "具創新解決問題能力的金魚審查者角色，運用 TRIZ 原則辨識並消除系統層級矛盾。",
  "Structural Layout Validator and Document Architect persona focused on symmetry, heading hierarchy, formatting, and template compliance.": "結構版面驗證與文件架構師角色，專注於對稱性、標題層級、格式與範本合規性。",
  "Technical Copy Editor persona focused on clarity, precision, brevity, objective framing, and stripping fluff.": "技術文字編輯角色，專注於清晰度、精準度、簡潔性、客觀表述並去除贅字。",
  "Intermediate Swarm Compiler and Aggregator coordinating parallel Goldfish reviewers, deduplicating findings, and compiling deliverable reports.": "中繼蜂群彙整與整合者，負責協調平行運作的金魚審查者、去除重複發現並編纂可交付報告。",
  "Skeptical Architect persona focused on high-altitude simplicity, minimalism, YAGNI, and codebase reuse.": "保持懷疑態度的架構師角色，聚焦於高層次簡潔性、極簡主義、YAGNI 原則與程式碼庫重用。",

  // ---- Official Plugin Sidecars (4 sidecars + display names) ----
  "Android Compose Preview": "Android Compose 預覽",
  "Renders Jetpack Compose previews with `android preview` and shows them in a pane.": "透過 `android preview` 算繪 Jetpack Compose 預覽並顯示於側邊窗格中。",
  "Android Device Hub": "Android 裝置中心",
  "Sidecar for managing Android Virtual Devices (list, start, stop, create, remove) via the android emulator CLI, and for mirroring and controlling emulators and physical devices connected to adb.": "透過 android emulator CLI 管理 Android 虛擬裝置（列出、啟動、停止、建立、移除），並鏡像與控制連接至 adb 的模擬器與實體裝置。",
  "MuJoCo Studio": "MuJoCo 工作室",
  "Live 3D MuJoCo Studio Web viewer and simulation context bridge.": "即時 3D MuJoCo Studio 網頁檢視器與模擬脈絡橋接介面。",
  "Biomolecular Structure Viewer": "生物分子結構檢視器",
  "Interactive 3D biomolecular structure viewer via Mol*": "透過 Mol* 提供互動式 3D 生物分子結構檢視功能",

  // ---- Official Plugin Rules Previews (7 Fmb strings) ----
  "# Proactive Flutter Hot Reload Rule Whenever you edit or modify any `.dart` file under `lib/` in this project: 1. **Wh…": "# 主動式 Flutter 熱重載規則 每次編輯或修改此專案 `lib/` 目錄下的任何 `.dart` 檔案後：1. **主動觸發熱重載…",
  "# Google Cloud Skill Routing This plugin bundles a small subset of the Google Cloud skills. Check which ones are actual…": "# Google Cloud 技能路由 此插件僅隨附少部分 Google Cloud 技能。請先檢查實際已安裝的項目…",
  "--- trigger: always_on description: Ground Google Health and Fitbit tasks in Health Developer MCP. --- # Google Health …": "--- trigger: always_on description: 以 Health Developer MCP 作為 Google Health 與 Fitbit 任務之依據。 --- # Google Health …",
  "# Google Home Developer When writing, refactoring, debugging, or reviewing code—or answering technical questions—involv…": "# Google Home 開發人員 撰寫、重構、除錯或審查程式碼，或回答涉及 Google Home、Matter、OpenThread 的技術問題時…",
  "<!-- disableFinding(LINK_RELATIVE_G3DOC) --> # MuJoCo Asset Construction & Best Practices > [!IMPORTANT] > > **Context…": "# MuJoCo 資產建構與最佳實踐 > [!IMPORTANT] > 規範 MJCF XML 與 MjSpec 3D 資產的建構與驗證標準…",
  "# MuJoCo Studio Workflow Rules When asked to author, modify, control, debug, or visualize an interactive MuJoCo simulat…": "# MuJoCo Studio 工作流程規則 當要求建立、修改、控制、除錯或視覺化互動式 MuJoCo 模擬時…",
  "# Science Visualization Priority Rules For any science visualization task, **prefer the interactive sidecar viewers** (…": "# 科學視覺化優先順序規則 執行科學視覺化任務時，**請優先使用互動式 Sidecar 檢視器**…",

  // ---- AGENTS.md Builtin Global Rule Preview & Headings ----
  "# Antigravity Android Agent Rules & Environment Guidelines > [!NOTE] > This rule is automatically loaded into every con…": "# Antigravity Android 代理規則與環境指南（每次對話自動載入）…",
  "Antigravity Android Agent Rules & Environment Guidelines": "Antigravity Android 代理規則與環境指南",
  "This rule is automatically loaded into every conversation in Antigravity for Android (AGY v2). It defines the operating environment, execution rules, package management, elevated permissions, and development standards.": "此規則會在 Antigravity for Android (AGY v2) 的每次對話中自動載入，定義了作業環境、命令執行規範、套件管理、提權操作以及開發標準。",
  "This rule is automatically loaded into every conversation in Antigravity for Android (AGY v2).": "此規則會在 Antigravity for Android (AGY v2) 的每次對話中自動載入。",
  "It defines the operating environment, execution rules, package management, elevated permissions, and development standards.": "它定義了作業環境、命令執行規範、套件管理、提權操作以及開發標準。",
  "1. Platform & Environment Identity": "1. 平台與環境識別",
  "2. Terminal Execution Rules": "2. 終端機執行規範",
  "3. Package Management (": "3. 套件管理 (",
  "3. Package Management (pkg)": "3. 套件管理 (pkg)",
  "4. Elevated Operations via Shizuku (": "4. 透過 Shizuku 進行提權操作 (",
  "4. Elevated Operations via Shizuku (rish)": "4. 透過 Shizuku 進行提權操作 (rish)",
  "5. Development & Server Guidelines": "5. 開發與伺服器規範",
  "6. Background Daemon & AI Task Manager (": "6. 背景守護程序與 AI 任務管理員 (",
  "6. Background Daemon & AI Task Manager (agy-daemon)": "6. 背景守護程序與 AI 任務管理員 (agy-daemon)",
  "Service Lifecycle": "服務生命週期",
  "AI Task Management (": "AI 任務管理 (",
  "Android Status Notifications (": "Android 狀態列通知 (",
  "7. Project Architecture & Sync Rules (Documentation-First)": "7. 專案架構與文件同步規範（文件優先）",

  // ---- Builtin Skills Headings & Intro Paragraphs ----
  "Antigravity Customization System Guide": "Antigravity 自訂系統指南",
  "The Antigravity Customization System allows you to tailor the agent's behavior, teach it new workflows, enforce guidelines, and integrate it with external tools. By customizing the agent, you can transition it from a general-purpose assistant to an expert pair programmer specialized in your project's codebase and processes.": "Antigravity 自訂系統可讓您調整代理行為、教導新工作流程、執行開發規範並整合外部工具，將代理從通用助理轉變為熟悉您專案程式碼庫與流程的專業結對程式設計夥伴。",
  "Customization Types: Quick Reference": "自訂項目類型：快速參考",
  "Choose the right customization type based on your goal:": "根據您的目標選擇合適的自訂類型：",
  "Customization Discovery and Locations": "自訂項目的探索機制與存放位置",
  "Loading Priority and Precedence": "載入優先順序與覆寫規則",
  "How Customizations are Applied": "自訂項目的套用方式",
  "Progressive Disclosure (Skills and Rules)": "漸進式揭露機制（技能與規則）",
  "Deduplication": "重複項目去重",
  "Advanced Management: JSON Configs": "進階管理：JSON 組態檔",

  "Google Antigravity (AGY) Guide & Sitemap": "Google Antigravity (AGY) 指南與功能導覽",
  "1. Surfaces Sitemap (Offline Subdocs)": "1. 平台介面導覽（離線子文件）",

  "Scheduled Automations": "排程自動化任務",
  "Interactive Creation Workflow": "互動式建立流程",
  "Turn 1: Ask for the Cadence": "第 1 步：詢問執行週期",
  "Turn 2: Confirm the Specific Time / Day": "第 2 步：確認具體時間／星期",
  "Turn 3: Ask What the Task Should Do": "第 3 步：詢問任務執行內容",

  "Generative UI": "生成式 UI (Generative UI)",
  "You can render custom, rich, interactive user interfaces (inline widgets or larger artifacts) directly in the chat. This is a great way to communicate complex information to the user, generate rich visualizations, and even create small interactive experiences for the user.": "您可以直接在對話中算繪自訂的豐富互動式使用者介面（內嵌小工具或大型獨立產物），用於清楚傳達複雜資訊、產生資料視覺化或打造小型互動體驗。",
  "Workflow": "工作流程",
  "Constraints & Theming": "限制與主題配色",
  "Deciding on Placement (Inline vs. Standalone)": "決定呈現位置（內嵌 vs. 獨立產物）",
  "Designing Inline Widgets (Cards & Transparency)": "設計內嵌小工具（卡片與背景透明）",
  "Sizing Inline Embeds": "設定內嵌元件尺寸",

  "Migrate Workflows to Skills": "將工作流程遷移至技能",
  "Use this skill to autonomously migrate legacy workflow files to modern skills.": "使用此技能自動將舊版工作流程檔案遷移至新版技能。",
  "Instructions for the Agent": "代理執行指示",
  "Step 1: Discover Existing Workflows": "步驟 1：搜尋現有工作流程",
  "Step 2: Convert Each Workflow to a Skill (Idempotent Execution)": "步驟 2：將每個工作流程轉換為技能（冪等執行）",
  "Step 3: Verify and Confirm": "步驟 3：驗證並確認",

  "GitHub Skill": "GitHub 技能",
  "This skill describes how to interact with GitHub and request the permissions to perform actions that are not authorized by default in the agent environment.": "本技能說明如何與 GitHub 互動，並在代理環境預設未授權特定操作時向使用者請求權限。",
  "How to Interact with GitHub": "如何與 GitHub 互動",
  "Asking for Permissions": "如何請求權限",
  "Permission Format": "權限格式",
  "How and When to Ask for Permissions": "請求權限的方式與時機",

  "Step 0: Preflight and inventory": "步驟 0：預先檢查與盤點現有外掛",
  "Step 1: Decide the kind": "步驟 1：決定操作類型",
  "Step 2A: Lifecycle operations": "步驟 2A：外掛生命週期操作",
  "Step 2B: Decide where the functionality belongs": "步驟 2B：決定功能歸屬位置",
  "Consolidating loose customizations": "整合零散的自訂項目",
  "Step 3: Author the bundle": "步驟 3：編寫外掛套件包",
  "Step 4: Verify and hand back": "步驟 4：驗證並回報結果",
  "Constraints & Tips": "限制與提示",

  "UI Plugin Navigation": "介面外掛面板導覽",
  "When to surface a pill": "何時顯示快速按鈕 (Pill)",
  "Step 1: Find UI plugin panes and their views": "步驟 1：尋找介面外掛窗格與檢視",
  "Step 2: Emit the pill link": "步驟 2：輸出快速按鈕連結"
});
