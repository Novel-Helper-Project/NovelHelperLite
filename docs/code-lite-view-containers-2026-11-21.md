# Code 原版侧栏容器接入 Lite（第142批）

Lite 原来把多数扩展树和 Webview 混合放在“角色与扩展视图”选择器中，丢失原清单中的容器归属。本批让通用编辑器宿主直接读取 Code 原版贡献配置；没有增加工程文件或数据库格式。

## 原版来源和实现

- Code `src/compat-core/editorContributions.ts` 增加 `viewsContainers` 清单形状，`scripts/generate-compat-configuration.cjs` 从原 `package.json` 和中文 NLS 生成容器定义。生成文件通过脚本更新，名称、顺序、图标、ID、`when` 不在 Lite 重新维护。
- Lite `codeMenus.ts` 保留每个视图的 `containerId`，解析原容器名称、条件、codicon 和经扩展资源宿主转换的主题图标。ANH 扩展资源适配器提供原 ANH logo。
- 通用 `codeViewContainers.ts` 结合实际树 / Webview 提供器与清单决定可用容器。仅有清单而没有实现的功能不会出现空按钮；未贡献容器的已注册视图保留通用入口。原 Explorer 视图显示在文件资源管理器下方。
- `VscodeSidebar.vue` 使用原容器 ID、标题和图标。原便签 / 大纲容器继续使用已有四棵树和便签看板入口；仍保留汉堡按钮、活动按钮与面板折叠、宽度调整、移动端抽屉的打开事件。
- `CodeExtensionViewsPanel.vue` 始终只有一个实例持有全部 Webview iframe。按容器记住所选视图，切换时保留要求 retain 的 iframe 身份，不重新挂载其他容器的页面。普通 Webview 沿用隐藏释放文档 / 原 state 恢复。
- 原 `<viewId>.focus` / TreeView reveal / WebviewView.show 请求能够先于父组件容器更新到达；待容器可用后定位。新请求取代旧待处理请求，防止迟来的旧 Webview 请求覆盖较新的树定位。视图或贡献移除后回到可用视图 / Explorer。

## 验证和范围

专门用例覆盖原 7 个容器的中文名称与图标、原视图归属、实际提供器筛选、`when` 变化、注销、Explorer 归属和未知视图入口。生产 Vue 侧栏组件检查原按钮、便签入口、单一宿主、手机展开事件与注销回退；实际生产 Webview iframe 组件检查跨容器切换、延迟定位、旧请求淘汰、retain 身份、消息校验及失败重试。

验证日志均在父目录，重型检查串行、BelowNormal、Node 堆上限 2 GB，Vitest 单 worker：

- `.view-containers-regression.log`：原容器规则及已有原菜单回归共 5 项通过，43 项用例未运行。
- `.view-containers-ui.log`：两个生产 Vue 组件测试文件共 7 项通过；包含既有 Webview 的 3 项回归。去重总计 12 项通过。
- `.view-containers-core.log`、`.view-containers-code-compile.log`：共享 Core 主模块和 Code 全量编译通过。
- `.view-containers-lite-types.log`：Lite 全量 vue-tsc 通过。
- `.view-containers-code-lint.log`、`.view-containers-lite-lint.log`：本批两端源码和测试定向 lint 通过。
- 原贡献生成脚本语法检查通过。

最初新规则测试缺少 Monaco mock，补齐后运行通过；新 iframe 显隐断言起初检查 iframe 自身而非承载 `v-show` 的 section，按实际 DOM 修正后通过。类型检查发现 exactOptionalPropertyTypes 的显式 undefined 传参，已修正；lint 发现类型专用 import，已修正。没有扩大测试文件选择或增加并行 worker。

本批未启动开发服务，未执行完整 SPA / APK 构建、真机或真实浏览器 / Extension Host 界面验收，也没有提交或部署。JSDOM 组件验证不能替代实际设备布局与焦点验收。

当前 Code 原清单没有 `viewsWelcome`，本批没有虚构 ANH 欢迎内容；通用 `viewsWelcome` API 仍待接入。当前容器内沿用已有视图选择器，尚非完整 VS Code 可拖动 / 多视图折叠布局；`workbench.view.extension.<containerId>` 容器级命令、其他容器位置、完整激活协议、独立扩展分发以及真实跨设备 Git 工作接续仍需继续。完整移植目标保持 active。

19:43:59 最终进程检查：项目 / 其他非工具 Node 与 esbuild 为 0，7 个 Codex 工具 Node 驻留共 49.7 MB，可用物理内存 7.05 GB。全部检查会话已结束，见父目录 `.view-containers-process-final.log`。

后续[第143批](code-lite-view-welcome-2026-11-21.md)已补齐标准容器命令、真实视图聚焦和通用 viewsWelcome 宿主；原 ANH 清单仍没有欢迎内容，其余范围继续。
