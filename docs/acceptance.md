# 验收记录（2026-12-20，DSH `0.3.0-rc.4`）

环境：Windows、DSH profile `desktop`、插件以 `link:D:/VibeCoding/DSH/DSH Thinking Plugin` 安装在当前 profile。助手没有使用 CUA、键鼠或窗口操作；下面区分自动验证与用户通过界面实测的项。

## 自动验证（本次会话实际运行）

| 项目 | 命令 | 结果 |
|---|---|---|
| 8 套 smoke（95 条断言） | `node test/run-smoke.mjs` | 全部通过 |
| 构建 | `node tools/build-plugin.mjs` | 生成 `client.js`（22 个素材内联） |
| 构建产物语法 | `node --check client.js` | 通过 |
| Node 载入模拟 | VM 载入 `client.js` | factory 返回 `{inject, apply}`，registration id `dsh-thinking-bar` |

smoke 分布：compat 11、corner-shape 8、effort-levels 8、extension-slots 8、level-mapping 9、official-actions 18、seat-compat 6、slider-visual 27。

## 用户实测记录

- 修复构建拼接缺少分号导致的 import failed 后：插件在真实页面加载并成功接管模型栏、显示皮肤（用户截图与反馈）。
- latest-wins 单飞 + 不锁控件 + 不转圈版本：用户反馈「现在快了」。
- 1.0.8 动画：真实 DSH 页面已重新加载并实际点击验证弹出动画逐帧展开、触发器 chevron 旋转；关闭/换页动画逻辑由 smoke 断言覆盖（截图采样达不到 150ms 级精度）。
- 1.0.8 的搜索框描边、鲸鱼娘/梁圣分组标题（最终改为静态纯文字，不吸顶）、设置导航自定义图标只做了文件与构建验证；按用户要求没有再次操作界面，需用户刷新后目视确认。
- 其余真实页面细节（键盘 Tab / Shift+Tab / Esc 焦点回归、英文文案、浅色宿主下的梁圣 / 鲸鱼娘与 Agent Teams options/pane）已在代码与 smoke 中验证，等待用户在下一次刷新 / 重启后目视确认。
- 助手未通过界面验证项：移动端 / 窄视口、真实 DSH 缩放与软键盘重排、真实扩展贡献的视觉排版、`/model` 双向同步、可继续子代理提交、卸载后官方选择器恢复。这些属于上线前的人工抽检项。

## 复验步骤

1. `node test/run-smoke.mjs`，确认 8/8、95 checks。
2. `node tools/build-plugin.mjs`，确认 `client.js` 更新；`node --check client.js`。
3. 刷新或重启 DSH，检查输入框右下角插件是否显示最新皮肤。
4. 普通会话里分别切模型与档位；键盘 `Tab` 聚焦触发器、`Enter` 打开、`↑/↓`、`Enter/Tab` 选定、`Esc` 归还焦点；切换 `zh` / `en` 查看菜单文案。
5. 浅色宿主下切到 `梁圣` 与 `鲸鱼娘`，打开模型列表并查看 Agent Teams 开关 / 详情页文字与背景。
6. 如有条件，在真实扩展或 DSH 升级后复验 `options` / `pane` / `label` 贡献；若无法承载，插件应让位给官方选择器而不是空白。
