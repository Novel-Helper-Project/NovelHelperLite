# Code 图形快速设置、全部设置和首次向导移植（2026-11-21，第126批）

ANH Lite 直接挂载 Code 原 `QuickSettingsPage.vue`、`SettingsPage.vue` 和 `SettingWizardModal.vue`，保留场景预设、分步模块、变更预览、暂存 / 明确保存、复杂数组编辑、角色列表和正文排版预览。没有重建 Lite 设置页或新增工程配置格式。

## 共用业务和标准接口

Code 所属 `portableQuickSettingsPage.ts` 统一原快速设置命令 `andrea.openGraphicalQuickSettings`、向导命令 `andrea.openSettingsWizard`、原视图 / serializer `quickSettings`，以及首次 / 版本提示和原两个 handled 键。新增的 `andrea.openFullSettings` 在 Code 原清单声明，两端都能以标签页打开原全部设置页；Lite 的 `andrea.settingsView.focus` 兼容入口也打开该页，Code 原生继续使用原设置侧栏。

`portableSettingsProvider.ts` 与第125批增强设置共用同一配置提供器、原128项快速键表、真实 ExtensionContext 清单 schema、内置 editor 设置、分组和本地化。原生侧栏、原生快速 / 全部设置标签页、Lite 标签页共用这些源码；原生侧栏每次重建退休旧会话，丢弃尚未开始的写入和过期回执。

Lite 的 `settingsHost.ts` 只适配资源、工作区生命周期和设置文件保护，复用标准 `getConfiguration / inspect / update`。工作区设置仍写 `.vscode/settings.json`，全局设置仍写设备用户设置；嵌套数组 / 对象、false、继承来源、未知字段、JSONC 注释和语言覆盖的数据保留。原 JSONC 修改器可能调整相邻缩进，不承诺整文件字节完全一致。

写入串行且固定请求的作用域；脏设置文件拒绝覆盖，成功后刷新已打开的干净缓冲。工作区离开后返回、关闭面板或卸载扩展会退休旧请求。保存失败保留草稿，旧保存回执不能清掉新的未保存修改；字体管理器刷新同一作用域时保留尚未保存的草稿。多个设置键仍逐项写入，中途 I/O 失败可能已有部分设置落盘，不宣称原子批次。

向导仅在“保存”时提交；“暂存”只修改当前页，放弃这些暂存值不会创建工作区覆盖。明确手动打开向导优先于尚未完成的版本提示；初始设置数据就绪后才打开向导，作用域切换和过期弹窗不会操作另一个工作区。首次提示仍遵循 Code 的 Hello 开关规则，原 handled 键在明确关闭或拒绝后保存。

原页面通过 `acquireVsCodeApi` 标准桥运行在 Lite iframe，先安装监听再请求首次数据。回复关联请求编号和作用域；模型列表保留原 OpenAI / Gemini 格式读取，增加超时、同项请求替换、工作区 / 卸载取消，网络等待不阻塞设置写入。普通 API Base 保留路径及查询参数，Gemini 仅在原精确域名使用 key 参数。

主题和语言按钮调用标准 workbench 命令。Lite Editor 的 `codeAppearanceCommands.ts` 提供跟随系统 / 浅色 / 深色主题选择，主题选择器随注册释放取消；字体管理沿用 Code 原命令。Lite 当前只提供简体中文界面，语言命令明确说明现状，没有实现语言切换。Web 模型接口仍需服务端允许浏览器跨域请求。

## 原页面和资源

定向单页入口 `packages/webview/src/settings-pages.ts` 复用原 Pinia、i18n 和预览组件；JIT 翻译避免依赖动态 Function 编译。页面资源通过原 Webview 权限提供器交付，未重复注册 scheme / authority。实际构建约291.3 kB JS / 63.8 kB CSS，已加入共享包和 Lite 的 `build:compat`。手机宽度下的头部按钮、向导操作区可换行，保留原全部设置页的汉堡侧栏和选择后收起行为。

## 验证证据

最终相关60项通过，去重计数如下：

| 检查 | 项数 | 直接证据 |
| --- | ---: | --- |
| `test/quickSettings.test.ts` | 14 | 共用控制器、原键 / 嵌套数据、单例 / 恢复、首次 / 版本提示、模型认证 / 超时 / 退休、原生侧栏重建、实际构建页面与 iframe / 向导工作流 |
| `test/editorSettings.test.ts` | 16 | 第125批增强页与共用配置提供器回归 |
| 配置服务与注册表 | 19 | `test/codeConfiguration.test.ts`、`test/codeConfigurationRegistry.test.ts` |
| 实际 Lite 工作区专项 | 11 | 3项新增快速 / 全部设置与主题检查、2项增强页回归、6项真实 ANH 扩展激活 / 卸载 / 重载检查 |

原页面测试执行真实 IIFE 产物，在 iframe 内接同步首次回执，并阻断 bundle 内动态 Function 构造后验证角色预览翻译。真实 Lite 工作区测试经过标准 Webview、原资源权限、配置服务、实际临时 JSONC 文件和 Monaco 文档，覆盖复杂设置写入、全局 / 项目分离、干净缓冲同步、脏缓冲拒绝及真实写入队列的工作区往返退休。完整工作区文件另269项未在本批运行，不能称作全量回归。

Code 完整编译、共享主包 / preview ESM 构建、原页面定向 vue-tsc、Lite 完整 vue-tsc、本批 Code / 页面 / Lite lint 均通过。日志在父目录 `.quick-settings-{regression,integration,code-types,compat-build,core-build,page-build,page-types,page-lint,lite-types,code-lint,lite-lint}.log`。

检查逐项串行、BelowNormal、Node 堆上限2048 MB、Vitest 单 worker。没有开发服务器、完整 SPA / APK 构建、提交或部署。未进行 Android 真机 / Code Extension Host GUI / 完整浏览器布局验收；本批没有改动写作数据库，不能用设置检查代替 JSON / SQLite 工程互通验收。其余平台 API、独立 Lite Editor / ANH Lite 分发和实际跨平台工作接续继续，完整目标保持 active。

10:06收尾审计：项目 Node / esbuild 任务0个，Codex 工具 Node7个、常驻合计54.9 MB，系统可用物理内存10.92 GB；记录在父目录 `.quick-settings-process-final.log`。
