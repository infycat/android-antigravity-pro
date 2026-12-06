<h1><img src="docs/images/antigravity-mark-title-v2.png" width="32" align="bottom" alt="Antigravity" /> Antigravity Pro</h1>

[繁體中文](README.md) · [English](README.en.md)

**为 Android 打造更完整的 AI 工作界面。**

多账号切换、模型角色配置、可管理的系统提示词，以及紧凑的专业工作台。

[下载最新公开预览候选版 v2.5.0-e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687) · [前一候选 v2.5.0-5755f472](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-5755f472) · [固定基准候选 v2.5.0-2a78213e](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-2a78213e) · [Issues](https://github.com/infycat/android-antigravity-pro/issues)

## 下载与版本

**目前本机固定基准仍为 2.5.0／2a78213e**（SHA-256 `2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`）；最新公开预览候选为 `e4392687`（SHA-256 `e4392687f2a16d2fbcb4a32e94e6f946201b5373291f2dec386477b84428c283`），没有升级固定基准。`v2.5.0-e4392687` 是 Public Pre-release，不是 Stable；Stable 专用发布闸门仍未结案。公开 r3/r4/r5/r6 部分源码不能重建完整 APK。APK 与 SHA-256 sidecar 文件名相符。

## Pro 有什么不同？

- **多账号管理** — 管理及切换已登录账号，并批次刷新已保存账号的基本资料、可取得额度与可获取的方案等级，无需逐一切换；数据取决于服务端及已保存授权。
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

r3、r4、r5 历史快照保持不变；新增 [r6／e4392687 部分源代码快照](r6/README.md)，含 371 个 allowlist 源码／测试档及必要核对文件。它不是完整 Android 项目，不能单独构建完整 APK。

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
