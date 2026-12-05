# Android 相容性與權限 / Android compatibility

## 支援目標與已驗證範圍

**產品目標是有Root與無Root的Android裝置，不限定Root或MuMu。**「全部Android裝置」是相容性方向，不是目前每個版本、ABI與廠商ROM均已實測的保證；Root不是一般登入／聊天／提示詞／工作台的設計前提。

- 目前固定APK：2.5.0／versionCode18，`com.agy.pro`；Manifest最低API24（Android7.0），targetSdk28。
- 核心與runtime使用ARM64及x86_64適配／翻譯路徑；目前不能把這描述成已提供通用ARMv7／32位或所有架構核心。APK把核心放在assets而非普通JNI庫，安裝器沒有拒絕某個ABI不代表核心一定可執行。
- Android WebView、可用儲存／記憶體、系統對子程序及後台的限制會影響啟動與工具。targetSdk28是當前核心執行架構的既有限制，不表示Google Play上架條件已完成。
- 已有實機證據主要來自指定Root MuMu、x86_64／ARM64翻譯、Android15/API35；不能代替原生ARM64、非Root或全部OEM／Android版本驗收。這些待補，不自行改成「只支援MuMu」縮小目標。

## 權限如何影響功能

一般應用權限：登入、帳戶管理、模型選擇、提示詞、歷史分析與工作台。Root／Shizuku：只用於額外的Android系統操作，需服務可用及使用者授權；未取得不顯示「已授權」。git／Python／Node／Java：取決於內建環境ready與套件安裝，不從Root狀態推定已安裝。服務端模型、配額與地區權益：由帳戶後端決定，與是否Root無關。

## 正式公開前的相容性驗收

原生ARM64無Root是基本路徑，另驗原生ARM64有Root、x86_64適配／模擬器，以及所宣告的Android／WebView與廠商限制；每項綁定同一候選APK的hash。覆蓋首次安裝、啟動／登入、原生核心ready、設定持久化、覆蓋更新、冷重啟、工具鏈及權限拒絕後可用性。不允許拿Root下成功的系統操作證明非Root可用，亦不以可安裝代替可運行。沒有取得某環境證據時標示待驗證。

本輪仍只授權既定MuMu裝置操作；本文件沒有授權操作實體手機、修改Root／ROM或生成模型請求。擴大產品支援目標與擴大可操作測試裝置是兩回事。

## 简体中文

目标覆盖有Root和无Root的Android设备，不限定MuMu。当前APK最低API24／Android7.0、targetSdk28，核心有ARM64与x86_64适配路径；不能据此宣称32位ARMv7、全部架构、OEM和Android版本已通过。主要已有证据是Root MuMu／API35；原生ARM64、非Root及其他环境仍待验证。Root／Shizuku只用于额外系统操作，普通客户端功能不应以Root为必要条件；工具链安装与Root状态分开判断。正式发布需将首次安装、升级、冷启动、权限拒绝及数据保留证据绑定同一候选。扩展支持目标不自动授权操作实体手机或发送模型请求。

## English

The product targets rooted and non-rooted Android devices, not MuMu alone. The current APK declares minSdk24 (Android7.0) and targetSdk28, with ARM64 and x86_64 runtime/adaptation paths. This does not establish support for all ABIs, 32-bit ARMv7, OEM ROMs or Android versions. Existing evidence is primarily rooted MuMu/API35; native ARM64 and non-root validation remain pending. Root/Shizuku are optional privileged-operation channels, separate from ordinary client functionality and tool installation. First install, update, startup, permission-denial handling and data preservation need candidate-bound evidence on declared targets. Broader product goals do not authorize new physical-device operations or model requests.
