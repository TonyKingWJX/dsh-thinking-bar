# dsh-thinking-bar

为 DeepSeek Harness 会话底部的模型 / 思考等级选择器提供**可切换外观**的纯 UI 插件。

对话输入框右下角那个「模型 · 档位」，可以保留官方外观，也可以变成六种滑杆皮肤之一（首次安装默认是 Codex 滑杆）。推理等级始终来自系统模型目录——插件只改外观，不写配置、不自建档位。

**兼容性：DeepSeek Harness `0.3.0-rc.4` 及以上**（`package.json` 的 `engines.dsh` 已声明，基线为 `0.3.0-rc.4`）。插件不锁死后续版本：运行时会探测官方公开契约，若未来 DSH 改变接口导致插件无法安全接管座位，会自动让位给官方模型选择器而不会让页面崩溃；契约与降级策略见 [`docs/compat.md`](docs/compat.md)。

## 特性

- **六种滑杆视觉**：Codex / 能量充能 / 曲率跃迁 / 量子纠缠 / 鲸鱼娘 / 梁圣，切换即时生效。
- **六套档位配色**：Codex / 极光 / 暖阳 / 深海 / 霓虹 / 莫兰迪，也可以逐档点色板自定义。
- **模型菜单对齐官方规格**：246px 窄卡、带浅黑描边与 focus ring 的搜索框、分组标题吸顶、选中只留勾、悬停纯 CSS（划过不重绘、不卡顿）；鲸鱼娘 / 梁圣的提供商标题改为静态纯文字，不吸顶、不铺底，避免压住滚动行。
- **推理等级吃官方数据**：直接从官方 `ModelDirectory` 快照的 `model.reasoning` 渲染；`Default` 项、off 隐藏、`retainedEffort` 与显示名规则都跟随官方，官方界面里改的自定义档位立即跟上。
- **选择全部走官方，交互不等待往返**：只调用官方 `directory.load()` / `directory.select()`。选择一发出即用最新意图做即时预览；官方单次选择往返较慢时，等待期间仍可继续拖/点，插件只在 UI 侧保留一个在途请求并把中间值合并为最新一次（不设超时，不自建成功/失败状态），确认后由官方 `state.current` 接管，失败自动回退并提示（writer-held 有专用文案）。不显示转圈，只用 `aria-busy`；选模型只发 `{provider, model}`，点击即收起；选档位才带 `reasoningEffort`（Default 省略），切换成功后弹层保持打开。
- **键盘、焦点与无障碍**：打开浮层自动聚焦（搜索框 / 当前模型 / 滑条）；搜索用 `↑/↓` 移高亮、`Enter/Tab` 选定；`Esc`/`Shift+Tab` 先退出详情页再关闭，并把焦点还给对应触发器；触发器 `aria-label` 区分加载中 / 未选择 / 当前模型+档位，`aria-controls`、`aria-expanded`、`aria-busy`、菜单/选项角色与 `aria-checked` 完整。模型菜单的中英文文案走插件 locale（`zh`/`en`）。
- **官方扩展槽与角标兼容**：`conversation.input.model.label`（未提供扩展时按官方语义渲染 `model.badge`）、`options` 与 `pane`（如 Agent Teams 的「使用智能体团队」开关与设置面板）都可在皮肤内使用；遇到无法安全承载的官方贡献会抛错让位给官方选择器，不占着槽位吞功能。
- 浅色 / 深色主题自适应，跟随 DSH 的 `data-ds-dark-theme`。

## 截图

点开输入框右下角的「模型 · 档位」，弹层长这样：

| Codex | 能量充能 | 曲率跃迁 |
|---|---|---|
| ![](docs/screenshots/popup-codex-dark.png) | ![](docs/screenshots/popup-energy-dark.png) | ![](docs/screenshots/popup-warp-dark.png) |

| 量子纠缠 | 鲸鱼娘 | 梁圣 |
|---|---|---|
| ![](docs/screenshots/popup-quantum-dark.png) | ![](docs/screenshots/popup-whale-dark.png) | ![](docs/screenshots/popup-liang-dark.png) |

模型列表（同一弹层的另一页，打开即定位到当前模型）：

| 深色 | 浅色 | 梁圣主题 |
|---|---|---|
| ![](docs/screenshots/popup-model-dark.png) | ![](docs/screenshots/popup-model-light.png) | ![](docs/screenshots/popup-liang-model.png) |

浅色主题：

![](docs/screenshots/popup-codex-light.png)

## 安装

> 前置：DeepSeek Harness **0.3.0-rc.4 及以上**。仓库里带的是**预构建好的 `client.js`**，装完即用，**不需要编译、不需要装 Node**。
>
> 下面四种方式任选其一。

### 方式一：npm 安装

```bash
dsh plugin --profile desktop add dsh-thinking-bar
```

也可以不敲命令：插件 → **添加插件** → 填纯包名 `dsh-thinking-bar`（会从 npm 解析）。

> npm 上是**预构建包**，装完不需要编译。若 `npm view dsh-thinking-bar version` 显示的版本比你期望的旧，改用下面的 GitHub 方式装最新代码。

### 方式二：图形界面

1. 打开 DSH，左侧点 **插件** → 右上角 **添加插件**。
2. 在「包名或地址」里填下面任意一种：
   - 从 npm 装：`dsh-thinking-bar`（最省事）
   - 从 GitHub 装：`github:TonyKingWJX/dsh-thinking-bar`
   - 本地目录绝对路径：先 `git clone`（或下载源码包解压），再填这个文件夹的路径，例如 `D:\Apps\dsh-thinking-bar`
3. 点 **安装**，装完按提示刷新页面（或重启 DSH）。
4. 插件列表里确认「思考等级栏 / dsh-thinking-bar」处于**启用**状态。

> 若 `github:` 这种写法在你的版本上解析不了（部分解析器只认包名和本地路径），直接用下面的命令行方式或填本地路径，效果一样。

### 方式三：命令行（从 GitHub 装）

```bash
# 从 GitHub 仓库装（等价于 pnpm add github:TonyKingWJX/dsh-thinking-bar）
dsh plugin --profile desktop add "github:TonyKingWJX/dsh-thinking-bar"

# 或者先 clone 到本地，再从目录装（最稳，不依赖远端解析）
git clone https://github.com/TonyKingWJX/dsh-thinking-bar
dsh plugin --profile desktop add "link:D:/Apps/dsh-thinking-bar"
```

`--profile` 换成你实际在用的 profile（常见是 `desktop` / `web` / `tui`，对应 `~/.dsh/profiles/<名字>/`）。

这两种写法都等价于在 profile 目录里跑 `pnpm add`，装完重启 DSH 即可。若重启后插件列表里没有它，说明只装进了依赖、没进组合列表，把 `~/.dsh/profiles/<profile>/package.json` 的 `dsh.profile.bundles` 补一行 `"dsh-thinking-bar"` 再重启（界面的「添加插件」不会遇到这个问题）。

### 方式四：手动改 profile（离线 / 内网）

1. 把仓库 `git clone`（或下载源码包解压）到任意目录，记下绝对路径。
2. 编辑 `~/.dsh/profiles/<profile>/package.json`：
   - `dependencies` 里加 `"dsh-thinking-bar": "link:D:/Apps/dsh-thinking-bar"`
   - `dsh.profile.bundles` 数组末尾加 `"dsh-thinking-bar"`
3. 在该目录执行 `pnpm install`（会建 `node_modules/dsh-thinking-bar` 链接）。
4. 重启 DSH。

### 装好后

首次安装默认就是 `Codex 滑杆`；如果你之前切到了「官方」，到 **设置 → 思考等级栏** 把「形态」改回 `Codex 滑杆` 即可。输入框右下角的模型边上会变成可点的「模型 · 档位」。

## 卸载

- **图形界面**：插件 → 思考等级栏 → **卸载**（想临时关掉用开关「停用」即可）。
- **命令行**：
  ```bash
  dsh plugin --profile desktop remove dsh-thinking-bar
  ```
- **手动**：从 `~/.dsh/profiles/<profile>/package.json` 的 `dependencies` 和 `dsh.profile.bundles` 里删掉 `dsh-thinking-bar`，执行 `pnpm install`，重启。

> 想升级到新版本：这个插件的安装页不支持直接"更新"，按上面步骤**先卸载再安装**即可。

## 使用

**设置 → 思考等级栏**：

- **形态**：`Codex 滑杆`（默认，接管输入框右侧那个座位）/ `官方`（不接管任何座位）。
- **滑杆视觉**：六选一。
- **档位配色**：六套预设，或逐档点色板自定义。

设置页只保留一张固定模型 `DeepSeek-V4.1-Flash` 的样张，不读写主会话状态。

## 开发

```bash
node tools/build-plugin.mjs    # 由 lib/ui.js + 素材 + plugin-client-body.js 生成 client.js
node --check lib/ui.js         # UI 内核语法检查
node test/run-smoke.mjs        # 8 套 smoke、95 条断言（不需要浏览器）
```

各套测试分别覆盖：`smoke-compat` 运行时契约探测、`smoke-corner-shape` 超椭圆圆角、`smoke-effort-levels` 空档位缓存、`smoke-extension-slots` 官方 label/options/pane、`smoke-level-mapping` 梁圣/鲸鱼娘固定槽位、`smoke-official-actions` 提交语义与键盘/ARIA/搜索/locale、`smoke-seat-compat` 让位与自愈、`smoke-slider-visual` 六套视觉与主题/reduced-motion。

独立 HTML 预览（不需要 DSH）：[`preview/index.html`](preview/index.html)，双击即可。预览与插件共用 `lib/ui.js` 外观内核。

仓库结构：

| 路径 | 作用 |
|---|---|
| `client.js` | 浏览器半侧构建产物（内联 `lib/ui.js` 与主题素材），勿手改 |
| `lib/ui.js` | 共享 UI 内核（预览与插件共用） |
| `plugin-client-body.js` | 插件 client 逻辑（设置页、模型座位、偏好存储） |
| `index.js` | Host 半侧空实现（纯 UI 插件） |
| `preview/` | 独立 HTML 预览 |
| `docs/screenshots/` | README 用截图 |

## 致谢

致谢：本插件的“梁圣”视觉概念与人物图片素材源自 [Lichtspektrum/liang-intensity-calibrator](https://github.com/Lichtspektrum/liang-intensity-calibrator)。

感谢以下项目提供的灵感来源：

- [MuFeng262/dsh-thinking-slider](https://github.com/MuFeng262/dsh-thinking-slider)
- [Lichtspektrum/liang-intensity-calibrator](https://github.com/Lichtspektrum/liang-intensity-calibrator)

「鲸鱼娘」素材由作者使用 Gemini 生成后去白底处理；主题 token 与组件约定来自 DeepSeek Harness。

## 许可

代码以 [MIT](LICENSE) 发布。第三方素材的署名信息见上方致谢。
