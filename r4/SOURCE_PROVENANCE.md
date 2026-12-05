# 來源與相依 / Provenance and omissions

四個列入 manifest 的檔案由本專案依 infycat 要求進行 AI 輔助開發，作為此次額度切換功能的原創增量；沒有加入使用者另行提供的第三方程式碼。採用本快照的 Apache-2.0 LICENSE，保留 NOTICE。此聲明只限列出的檔案，不宣稱完整 APK 的上游資產已取得再分發許可。

- quota_failover.js：候選篩選、一次性續跑狀態、設定 UI；未嵌入原生圖示或模型提示詞。
- quota_failover.test.mjs：完全假帳戶／假回呼的 15 個可獨立執行案例。
- QuotaFailover.java：原創持久化 metadata 政策；不包含憑證或保存的對話內容。
- QuotaFailoverTestSuite.java：原創假資料案例；依賴未附的測試宿主。

省略：完整 AccountManager／AccountVault／AndroidBridge、上游抽取 bundle 及 patch_main、React／原生 UI 宿主、模型目錄與角色解析器、工具／背景工作探測、Android SharedPreferences、JVM Android／JSON shims、VaultIntegrationTestSuite.Crypto、建置／簽章／核心／runtime／.so。原生整合 hook 在私有專案使用既有同 cascade 的 type7 重試；此快照沒有複製抽取的上游 hook 片段，不能自行呼叫實際模型。

The four manifest-listed files are project-specific AI-assisted additions for infycat. They include no separately supplied third-party code, vendor assets, credentials, saved prompts or chat contents. Apache-2.0 covers only the included files, subject to NOTICE. Omitted Android/React/native-host, vault, bridge, model catalogue, shims, build/signing, core and runtime dependencies prevent building the complete APK. Native JVM tests require omitted fixtures and are not represented as runnable from this subset. The standalone JS tests use only synthetic data and mocked callbacks.
