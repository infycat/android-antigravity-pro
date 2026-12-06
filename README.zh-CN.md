# Antigravity Pro

[繁體中文](README.md) · [English](README.en.md)

**为 Android 打造更完整的 AI 工作界面。**

多账号切换、模型角色配置、可管理的系统提示词，以及紧凑的专业工作台。

[查看公开候选版 Pre-release v2.5.0](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e) · [Issues](https://github.com/infycat/android-antigravity-pro/issues)

## 下载与版本

**目前本机固定基准为 2.5.0／2a78213e**（SHA-256 `2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`）。GitHub 目前有公开 Pre-release 候选版和 APK 附件，但不是稳定正式版；完整 APK 来源与发布闸门尚未结案。增量部分源码见 [r5](r5/README.md)，与 r3、r4 一样不能重建完整 APK。该 Release 的 APK 与旧版封存 APK 校验 sidecar 内档名均与各自附件不符；APK 校验档另含内部建置标签。r4 部分源码 ZIP 校验档名相符。修正前不要依赖两个 APK sidecar 做按文件名比对的校验。GitHub“Source code”ZIP 不是安装包。

## Pro 有什么不同？

- **多账号管理** — 在同一应用中管理及切换已登录账号，查看各账号可取得的方案与模型额度状态。
- **系统提示词管理** — 新增、命名、编辑与启停提示词；按模型家族应用专用规则，跨推理等级共用，并可叠加全局提示词。同模型的专用规则设有冲突提示。
- **升级界面** — 统一菜单、按钮、模型图标与紧凑间距，兼顾横向大屏与窄屏；提供明暗外观与可开关的季节飘雪、积雪及霜花效果。
- **Orchestrator 角色配置** — 分别选择架构师与工程师可用的模型及推理等级，工程师以最低支持等级作为初始默认值。实际可选模型取决于账号服务权益。
- **用量分析** — 查看可取得的最近 7 天／30 天历史用量、每日总量及模型明细；同模型的不同推理等级合并统计。历史 token 用量与服务端剩余额度是不同数据。
- **专业工作台** — 工作区、任务、变更与 Git 三个页签集中在主内容区，支持滚动与本地搜索，减少浮动窗口占用。
- **对话整理** — 置顶、归档与归档还原入口，让日常对话和进行中的工作更容易整理。
- **执行环境状态** — 集中呈现 Root／Shizuku 及内置工具链状态，帮助定位环境未就绪或工具缺失。

方案与模型权益由服务提供者决定；本应用不授予付费权益。界面中的额度只显示服务端可取得的数据，不将百分比换算为未提供的 token 总额。

## 界面预览

以下为开发版本的 MuMu 界面截图，已使用图像编辑服务遮蔽头像、姓名、邮箱、私人提示词与对话标题。遮蔽处理可能改变局部画面细节；供功能及外观预览，并非正式 APK 验收证据。

### 多账号管理与额度概览

新增「**额度不足自动切换账户并续跑**」开关（默认关闭）：服务端明确返回额度不足后，挑选同模型有可确认额度的已登录账户，沿用原生重试接续原对话；每个任务最多使用 3 个账户，保留 Orchestrator 架构师／工程师配置。数据未知、其他错误或续跑结果不明时停止。**尚未实测真实耗尽额度后的跨账户生成**；已通过的范围为零生成模拟、设置与隔离冷重启持久化。

![多账号管理与额度概览](docs/images/accounts-failover-e00a36a5-redacted.png)

### 系统提示词与模型条件管理（私人内容已遮蔽）

![系统提示词与模型条件管理（私人内容已遮蔽）](docs/images/system-prompts-redacted.png)

### 明亮外观与季节效果

![明亮外观与季节效果](docs/images/appearance-redacted.png)

## 使用与功能详解

- [产品指南：账号、官方／本地 Orchestrator、提示词与工作台](docs/PRODUCT_GUIDE.md)
- [Android、ABI、Root／Shizuku与验证范围](docs/COMPATIBILITY.md)
- [架构、脑图、提示词与额度切换流程](docs/ARCHITECTURE.md)

**Pro是Android客户端增强，不等于服务端Pro订阅。** 官方Orchestrator通常面向符合正式付费Pro或以上权益的账号，以后端实际可用性为准，可用时使用官方原生流程。其他有可用模型的方案可配置本地架构师／工程师，不解锁付费模型；首次工程师采用最低可用推理等级，已有配置保留，相同enum阻止保存。

**目标覆盖有Root和无Root的Android设备**，不限定模拟器。当前最低Android7.0／API24，仍受核心ABI、WebView和ROM约束；主要已有验收是MuMu／API35，不能宣称所有设备已实测。Root／Shizuku仅用于额外系统操作。

## 开源范围

新增 [r4 额度切换增量四档源码／测试](r4/README.md) 和 [r5 2a78213e 多语言增量源码／测试](r5/README.md)，原 r3、r4 快照保持不变。

目前公开 **r3 九个部分客户端源码文件（六个界面模块、三个测试）**，原始快照保存在 `r3/`。这不是完整 Android 项目，不能单独构建完整 APK。

- [部分源码、依赖省略与已执行检查](docs/PARTIAL_SOURCE.md)
- [来源声明](r3/source/SOURCE_PROVENANCE.md)
- [后续版本发布方式](docs/RELEASING.md)
- [Changelog](CHANGELOG.md)

## 反馈与支持

请用 Issues 报告界面或功能问题。附上版本、设备／Android 版本与复现步骤；截图请先遮蔽身份与私人内容。

[GitHub Issues](https://github.com/infycat/android-antigravity-pro/issues) · [infycat](https://github.com/infycat)

## 许可与归属

r3／r4 按根目录 Apache-2.0 LICENSE／NOTICE 提供；r5 列出的两个自有程序／测试文件另可选择 MIT（见 [r5/LICENSE-MIT](r5/LICENSE-MIT)），现有 Apache-2.0 授权继续保留。任何一种授权都不涵盖未包含的核心、runtime、第三方资产或服务权益。界面预览中的第三方名称及标志用于识别相应服务，不代表官方背书。

[LICENSE](LICENSE) · [NOTICE](NOTICE) · [Upstream](https://github.com/werdio325-png/antigravity-android)
