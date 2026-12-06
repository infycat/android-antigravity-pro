## Antigravity Pro 2.5.0 — Public preview candidate

This is a public **pre-release preview**, not a stable release.

### What changed
- Refresh saved account profile details (name, avatar and email) and available model quota for all saved accounts from the account list, without switching into each account. The refresh uses authorization data already stored for each account; an expired or rejected credential can leave that account unchanged. Plan tier is not part of this refresh.
- The candidate was checked on MuMu Android API 35: five saved accounts returned HTTP 200 and their available profile/quota data refreshed; the active account, saved account IDs and active authorization file remained unchanged. No model request was sent.

### Known limits
- Real cross-account generation after actual quota exhaustion has not been tested.
- Validation was performed on MuMu only; broad Android device compatibility is not established.
- Public r3/r4/r5 source snapshots are partial and cannot reproduce or build this APK. This asset comes from a separate full-source candidate build; the public repository commit/tag is not the APK build source.
- Complete-APK provenance, authentication-security, redistribution-licensing and broader device-release reviews remain open. Do not treat this preview as a stable release.

### Asset verification
- `Antigravity-Pro-v2.5.0-5755f472-android.apk` — 165,061,728 bytes
- SHA-256: `5755f47281df5074a8754081ee238a1ac5d64a49c33032b9485d9aabdbd918f3`
- Verify with the attached `.sha256` file after download.

---

## Antigravity Pro 2.5.0 — 公開預覽候選版

這是公開 **Pre-release 預覽候選版**，不是穩定正式版。

### 本版更新
- 帳戶清單可批次刷新所有已儲存帳戶的名稱、頭像、Email 與可取得的模型額度，不必逐一切換帳戶。刷新使用各帳戶現有的已儲存授權資料；憑證失效或被拒時，該帳戶資料可能維持原狀。方案等級不屬於本次刷新欄位。
- 候選版在 MuMu Android API 35 驗收：五個已儲存帳戶均回傳 HTTP 200，基本資料與可取得額度完成更新；目前帳戶、帳戶 ID 及目前授權檔保持不變，沒有送出模型請求。

### 已知限制
- 尚未測試真實額度耗盡後的跨帳戶生成。
- 只在 MuMu 完成驗收，不能據此宣稱已支援所有 Android 裝置。
- 公開的 r3/r4/r5 是部分源碼，不能重現或建置此 APK。APK 來自獨立的完整源碼候選建置；公開儲存庫的提交／tag 並非 APK 建置來源。
- 完整 APK 來源、認證安全、再分發授權與更廣泛裝置發布審查仍未結案，請勿當成穩定正式版。

### 附件校驗
- `Antigravity-Pro-v2.5.0-5755f472-android.apk` — 165,061,728 bytes
- SHA-256：`5755f47281df5074a8754081ee238a1ac5d64a49c33032b9485d9aabdbd918f3`
- 下載後請使用隨附 `.sha256` 檔案驗證。
