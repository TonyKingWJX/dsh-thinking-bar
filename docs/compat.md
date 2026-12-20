# 兼容策略（DSH `0.3.0-rc.4` 基线及以后）

## 目标

插件只做视觉与动画，模型/档位选择及其状态全部来自官方 DSH。同时，DSH 升级不能把插件变成一个会拖垮会话的故障点：接口不匹配时**让位给官方选择器**，而不是崩溃、空白或循环报错。

## 版本声明

- `package.json` 的 `engines.dsh` 为 `>=0.3.0-rc.4`。
- 这是**最低基线**，不是上限。DSH 更新到 `0.3.x`、`0.4.x` 等后续版本时，宿主仍会加载插件，是否可用由运行时契约探测决定。
- 已实测基线：`0.3.0-rc.4`。其它版本即使通过 `engines` 检查，也代表“尝试可用，不保证渲染细节”，失败时安全降级。

## 运行时探测（`lib/compat.js`）

在接管 `conversation.input.model` 座位前，只验证本视图真正依赖的最小公开契约：

1. 注入作用域提供 `modelDirectories.directoryFor(sessionId)`、`sessions.subagentAddress(sessionId)`、`slots.inject/register/entriesOfSlot/subscribe`。
2. `directoryFor(sessionId)` 返回的 `ModelDirectory` 具备 `store.subscribe`、`store.getSnapshot`、`load`、`select`。
3. 初始/渲染快照是对象，`groups` 是数组，`current` 为 `null`/`undefined`/对象。

未知的新增字段一律忽略（向前兼容）；不满足以上特征的形状视为不兼容。

## 失败路径

| 情况 | 行为 |
|---|---|
| 插件未启用 / 形态为官方 | 不注册座位，官方选择器原样工作 |
| 服务或目录形状不兼容 | `inject` 抛出带 `DSH_THINKING_BAR_INCOMPATIBLE` 标记的错误，宿主把本条目判为弃权，官方 priority 0 选择器接管；`compatBlocked` 阻止自愈重试，只告警一次 |
| 会话目录暂时未就绪（`directoryFor` 抛错但形状正常） | 视为瞬态：抛出错误让位，带配额的自愈定时器在会话就绪后重新注册 |
| 渲染期异常（包含快照形状在运行中变坏） | 交给宿主 `SlotErrorBoundary`：本条目弃权并回落到官方选择器，不把页面打崩 |
| 官方 `conversation.input.model.*` 子槽贡献使用本地 outlet 无法承载的 `inject.hooks/keyedHooks` 或 store 座位 | 渲染期抛错让宿主弃权，官方 `ModelSelect` 接管并完整渲染该贡献 |
| 插件更新修复兼容性 | 重新加载页面 / 重载插件后按新契约再次探测 |

## 维护规则

- 新增对官方字段的读取前，先更新 `lib/compat.js` 的最小校验和 `docs/compat.md`，并补测试。
- 不直接访问私有/未公开字段（例如 `directory.catalog`）；只使用官方服务公开的方法与 store 状态。
- 每次 DSH 升级：先跑全部 smoke 测试，再在真实运行版本上验证普通会话、可继续子代理、`/model` 同步、扩展槽与失败路径。
- 发布新版本时更新基线说明；除非故意舍弃旧版本，不要把 `engines.dsh` 写成精确版本。
