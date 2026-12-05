# r4 — 額度不足自動切換帳戶 / Quota failover

新版增量部分源碼，對應內部 APK 2.5.0／e00a36a5。保留 r3 原始快照，這不是完整 Android 專案，也不能從此子集重建完整 APK。

- 四檔：原創控制器／原生持久化政策／兩份測試；完整雜湊見 [PACKAGE_MANIFEST.json](PACKAGE_MANIFEST.json)。
- [來源與相依省略](SOURCE_PROVENANCE.md) · [可執行檢查及範圍](CHECKS.md) · [LICENSE](LICENSE)／[NOTICE](NOTICE)
- 僅明確的模型額度不足會輪換。預設關閉，同任務最多三個帳戶，保留原模型／Orchestrator 角色；未知額度、其他錯誤或續跑送出結果不明時停下。
- 尚未實測真實耗盡額度後的跨帳戶生成。模擬與設定／隔離持久化檢查不等於真實服務端生成結果。

This incremental, four-file partial-source snapshot accompanies internal APK 2.5.0/e00a36a5. It is not a complete APK build tree. The original r3 snapshot remains immutable. See the manifest, provenance, dependency omissions and checks above. Quota-only handoff is opt-in, bounded to three accounts per task and retains the original model/roles. Actual cross-account generation after real quota exhaustion has not been tested.
