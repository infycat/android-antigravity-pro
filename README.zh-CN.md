<h1><img src="docs/images/antigravity-mark-title-v2.png" width="48" height="48" align="absmiddle" alt=""> Antigravity Pro</h1>

[繁體中文](README.md) · [English](README.en.md)

[![Android 7.0+](https://img.shields.io/badge/Android-7.0%2B-3DDC84.svg?style=flat-square&logo=android&logoColor=white)](docs/COMPATIBILITY.md)
[![Latest release](https://img.shields.io/github/v/release/infycat/android-antigravity-pro?include_prereleases&style=flat-square)](https://github.com/infycat/android-antigravity-pro/releases)
[![Apache-2.0 Licensed](https://img.shields.io/badge/license-Apache--2.0-brightgreen.svg?style=flat-square)](LICENSE)

**为 Android 打造更完整的 AI 工作界面：多账号切换、模型角色配置、可管理的系统提示词，以及紧凑的专业工作台。**

Antigravity Pro 是非官方社区开发的 Android 客户端增强版本，把多账号管理、Orchestrator 角色配置、系统提示词、用量分析与工作台整合在同一界面。「Pro」指客户端功能升级，不等同服务端 Pro 订阅，也不授予任何付费模型或额度权益。

> [!IMPORTANT]
> 本项目是非官方社区项目，与 Google LLC 或 Antigravity 官方团队无任何关联、背书或从属关系。多账号切换与额度不足自动切换等功能可能影响账号资格，请先阅读文末「免责声明」再下载使用。

![多账号管理与额度概览（私人内容已遮蔽）](docs/images/accounts-failover-e00a36a5-redacted.png)

## 下载与版本

目前公开版本为预览候选版（Pre-release），并非稳定正式版（Stable）；完整 APK 发布门禁仍未结案。请从 Releases 的 Assets 下载 APK，GitHub 的「Source code」ZIP 不是安装包。

| 版本 | 状态 | 适合谁 |
|---|---|---|
| [v2.5.0-e4392687](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687) | 最新公开预览候选 | 想试最新功能与布局修正的用户 |
| v2.5.0-5755f472 | 前一公开预览候选 | 需要对照上一候选版行为的用户 |
| v2.5.0-2a78213e | 本机固定基准 | 需要固定基准作对照的用户 |

其他版本见 [Releases](https://github.com/infycat/android-antigravity-pro/releases)。旧版会保留，不会因新候选版发布而删除。

<details>
<summary>校验信息（SHA-256）</summary>

- 最新候选 APK：`Antigravity-Pro-v2.5.0-e4392687-android.apk`，165,069,920 bytes
- APK SHA-256：`e4392687f2a16d2fbcb4a32e94e6f946201b5373291f2dec386477b84428c283`
- 核心 SHA-256：`427d898571875366fa5ab061916ed8715ca6f11a511641170d831cd647ee1669`
- 固定基准 2a78213e SHA-256：`2a78213e1c815988daa9b6551e53fb018f81905ece0d403ee74fe5b3658d2cea`

下载后请使用随附的 `.sha256` 文件验证，核对一致才安装。

</details>

## Requirements

| 项目 | 要求 |
|---|---|
| Android 版本 | Android 7.0／API 24 或以上（targetSdk 28） |
| 架构 | 核心与 runtime 使用 ARM64 及 x86_64 适配／翻译路径；不支持通用 ARMv7／32 位宣称，安装器接受某个 ABI 不代表核心一定可执行 |
| WebView 与系统限制 | Android WebView、可用存储／内存、系统对子进程及后台的限制会影响启动与工具 |
| 账号 | 需要可登录的 Antigravity 账号；方案、模型、配额与地区权益由服务端决定 |
| Root／Shizuku | 可选。只用于额外的 Android 系统操作，不是登录、聊天、提示词或工作台的前提 |
| 已验证范围 | 主要实机证据来自指定 Root MuMu、x86_64／ARM64 翻译、Android 15／API 35；原生 ARM64、非 Root 及全部 OEM／Android 版本仍待验证 |

详见[兼容性与权限说明](docs/COMPATIBILITY.md)。

## Quick start

1. **下载 APK**：到 [最新公开预览候选版](https://github.com/infycat/android-antigravity-pro/releases/tag/v2.5.0-e4392687) 的 Assets 下载 APK 与 `.sha256` 文件，核对 SHA-256 一致。不要下载「Source code」ZIP，那不是安装包。
2. **安装**：按 Android 系统提示安装。升级时先备份数据，使用同包名与正式签名覆盖安装保留登录状态，不要先卸载。
3. **登录与新增账号**：打开应用后登录；在设置的账号入口可新增或切换已登录账号，并用「刷新全部」批量更新已保存账号的名称、头像、Email、方案等级与可取得额度。授权已失效的账号可能无法更新。
4. **首次使用**：选择模型开始对话；需要时在「系统提示词」新增规则，或在 Orchestrator 设置架构师／工程师角色。官方 Orchestrator 是否可用由账号权益决定；本地角色配置不解锁付费模型。
5. **可选功能**：「额度不足自动切换账号并续跑」默认关闭，开启前请先阅读「免责声明」；Root／Shizuku 只在需要额外系统操作时才启用。

完整操作说明见[产品使用指南](docs/PRODUCT_GUIDE.md)。

## Pro 有什么不同？

- **多账号管理** — 在同一应用中管理及切换已登录账号；批量更新已保存账号的基本数据、方案等级与可取得的模型额度，不必逐一切换。结果依服务端数据与既有授权可用性而定。
- **额度不足自动切换** — 可选开关，默认关闭。服务端明确回报长期额度不足后，挑选同模型有可确认额度的已登录账号，沿用原生重试接续原对话；同任务最多使用 3 个账号。尚未实测真实耗尽额度后的跨账号生成。
- **系统提示词管理** — 新增、命名、编辑与启停提示词；依模型族群套用专用规则，跨推理等级共用，并可叠加全局提示词。相同模型的专用规则设有冲突提示。
- **Orchestrator 角色配置** — 分别选择架构师与工程师可用的模型及推理等级，工程师以最低支持等级作为初始默认。实际可选模型依账号服务权益决定；两角色不能使用相同模型 enum。
- **用量分析** — 查看可取得的最近 7 天／30 天历史用量、每日总量及模型明细；同模型的不同推理等级合并统计。历史 token 用量与服务端剩余额度是不同数据，不作换算推测。
- **专业工作台** — 工作区、任务、变更与 Git 页签集中在主内容区，支持滚动与本机搜索，减少浮动窗口占用。
- **对话整理** — 钉选、封存与封存还原入口，让日常对话和进行中的工作更容易整理。
- **升级界面与运行环境状态** — 统一菜单、按钮、模型图标与紧凑间距，兼顾横向大画面与窄屏；明暗外观与可开关的季节效果；集中呈现 Root／Shizuku 及内置工具链状态。

方案与模型权益由服务提供者决定；本应用不授予付费权益。画面中的额度只显示服务端可取得的数据，不将百分比换算为未提供的 token 总额。

## 本版更新（v2.5.0-e4392687）

- 修正手机直屏、横屏、平板与短视口的响应式布局。
- 批量刷新可同步已保存账号可取得的订阅方案等级；先前回报的 23/23 方案请求 HTTP 200 本次未重跑。
- Refresh Token 登录／导入后即时补载目前用户头像缓存并发出更新事件。
- 推理强度滑杆恢复双层星空、固定全轨宽度及分离的点击／拖拽处理。
- 公开 r6 部分源码快照；不能构建完整 APK，Stable 专用门禁仍未结案。

完整记录见 [CHANGELOG](CHANGELOG.md)。

## 界面预览

界面截图为开发版本画面，已遮蔽头像、姓名、邮箱、私人提示词与对话标题。遮蔽处理可能改变局部画面细节；供功能及外观预览，并非正式 APK 验收证据。小米 11T 覆盖升级结果为开发者先前回报，最新候选版发布时未重测。

**主界面与外观（雪景主题）**

![主界面与外观，私人内容已遮蔽](docs/images/appearance-redacted.png)

**系统提示词管理**

![系统提示词管理，私人内容已遮蔽](docs/images/system-prompts-redacted.png)


## 使用与功能详解

- [产品使用指南：账号、官方／本地 Orchestrator、提示词、工作台、用量与通知](docs/PRODUCT_GUIDE.md)
- [Android 兼容性、ABI、Root／Shizuku 与已验证范围](docs/COMPATIBILITY.md)
- [更新记录](CHANGELOG.md)
- [架构说明](docs/ARCHITECTURE.md) · [部分开源范围](docs/PARTIAL_SOURCE.md) · [发布流程](docs/RELEASING.md) · [r6 部分源码](r6/README.md)

无法启动时，先记录应用版本、Android 版本、ABI、是否 Root、WebView 版本与错误码；工具未 ready 时先查看运行环境状态；账号权益错误以服务端回报为准。

## 仓库结构

```text
android-antigravity-pro/
├── docs/          # 产品指南、兼容性说明、架构文件与预览图片
├── r3/            # 历史部分源码快照（九档客户端程序／测试与来源声明）
├── r4/            # 历史部分源码快照（额度切换增量实现／测试）
├── r5/            # 历史部分源码快照（多语言文案与合成测试）
├── r6/            # 最新部分源码快照（371 个 allowlist 导出文件）
├── tools/         # 维护与检查工具
├── CHANGELOG.md   # 更新记录
├── LICENSE        # Apache-2.0 许可证
└── NOTICE         # 上游归属与许可证范围说明
```

## 开源范围与验证方式

目前公开 r3、r4、r5 历史快照及 r6 部分源码快照。r6 含 371 个由 allowlist 导出的源码／测试档与必要核对文件，仍不是完整 Android 项目，不能单独构建完整 APK；因此本仓库不提供完整 APK 的构建指令。

最新候选版发布时已执行的验证：APK 与核心 SHA-256 核对、APK 卫生检查 0 errors、Node 测试 207/207、Java 测试套件 exit 0、公开发布测试 9/9、部分源码导出与固定清单 checkout 检查 exit 0。另有四个依赖未公开上游资产的测试未执行，不计为通过。真实额度耗尽后的跨账号生成尚未验证。

## 来源与致谢

本项目衍生自 [werdio325-png/antigravity-android](https://github.com/werdio325-png/antigravity-android)（Antigravity for Android），审查时固定于 commit `b315e3cf4627de66743ddb5d363a7d56b58d6ade`，保留其 Apache-2.0 许可证及原作者归属，详见 [NOTICE](NOTICE)。Antigravity 核心与服务由 Google 提供；本项目与 Google LLC 或 Antigravity 官方团队无关联。

## 反馈与支持

请用 [GitHub Issues](https://github.com/infycat/android-antigravity-pro/issues) 回报界面或功能问题，附上应用版本、设备／Android 版本、ABI、WebView 版本与复现步骤。截图与日志请先遮蔽头像、姓名、邮箱、对话、提示词与令牌，不要公开完整登录档、凭证或私钥。

## 免责声明

> [!IMPORTANT]
> - **非官方项目**：本项目为社区开发的 Android 客户端增强版本，与 Google LLC 或 Antigravity 官方团队无任何关联、背书或从属关系。文中第三方名称及标志仅用于识别相应服务，权利归其权利人所有。
> - **使用风险自负**：本项目按「原样」（AS-IS）提供，不附带任何明示或暗示的担保。目前公开版本为预览候选版，并非稳定正式版；因使用本软件（包括多账号切换、额度不足自动切换账号续跑、系统提示词等功能）而导致的账号受限、额度或数据丢失、设备异常，开发者与贡献者不承担任何责任。
> - **账号与凭证**：账号登录状态与授权数据存储在你的设备上。请勿在 Issue、截图或日志中公开邮箱、凭证、提示词或对话内容；回报问题前请先遮蔽私人信息。
> - **合规义务**：请仅在学习、研究及合法授权的场景下使用本项目，并严格遵守 Google Antigravity 服务条款及所在国家／地区的法律法规。本应用不授予任何付费权益，方案与模型可用性由服务提供者决定。如上游或权利方认为本项目存在任何合规或侵权问题，请提交 Issue 联络处理。
> - **开源范围**：公开源码为部分快照，不能单独重建完整 APK；许可证范围见「许可证与归属」。未包含的核心、runtime 与第三方资产不受本仓库许可证涵盖。

## 许可证与归属

r3／r4 依根目录 Apache-2.0 [LICENSE](LICENSE)／[NOTICE](NOTICE) 提供；r5 列出的两个自有程序／测试档另可选用 MIT（见 [r5/LICENSE-MIT](r5/LICENSE-MIT)），既有 Apache-2.0 许可证仍保留。任何一种许可证都不涵盖未包含的核心、runtime、第三方资产或服务权益。界面预览中的第三方名称及标志用于识别相应服务，不代表官方背书。

[LICENSE](LICENSE) · [NOTICE](NOTICE) · [Upstream](https://github.com/werdio325-png/antigravity-android)
