# Code 增强编辑器设置移植（2026-11-21，第125批）

ANH Lite 直接挂载 Code 的 `EditorSettingsEnhancedPage.vue`，注册原命令 `andrea.openEditorSettingsEnhanced`、原视图 / serializer `editorSettingsEnhanced`。命令的中文标题新增在 Code 原始 package.json，由既有生成脚本交付 Lite，命令面板可查找“打开增强编辑器设置”。

## 共享实现与平台边界

Code 的 `portableEditorSettingsProvider.ts` 保留原快速设置键表、内置 editor 设置 schema、配置分组、描述本地化及消息协议。原生增强设置标签页、原生编辑器设置侧栏和 Lite 标签页都使用该实现。设置 schema 直接读取真实 ExtensionContext 的 `extension.packageJSON`，去掉同步文件读取和伪造 ExtensionContext；类别名表也只保留一份 portable 实现。

工作区作用域显示文件夹 / 工作区 / 全局 / 默认的继承值，保留 false、0、null；全局作用域读取全局 / 默认值。两端继续调用标准 getConfiguration / inspect / update，Lite 使用既有 CodeConfigurationService，工作区写入仍落在 `.vscode/settings.json`，全局写入仍使用设备用户设置。JSONC 注释、未知字段和语言覆盖的数据保留，原编辑器可能调整相邻内容缩进，不宣称逐字节保留整个设置文件。

Lite 的 ANH 适配器仅供应原页面资源、Code 文案和生命周期 / 脏缓冲保护。配置服务新增可选的内部 assertCurrent 回调，在写入队列、读取和事务提交前重新校验。工作区离开后返回、扩展卸载和面板关闭会取消旧会话；settings.json 有未保存文字时拒绝写入，成功后刷新已打开的干净缓冲。没有新建 Lite 专属配置 schema 或工程文件。

原 Vue 页继续采用原来的即时更新方式；“保存更改”在成功回执后才更新比较基线，失败保留修改状态，保存中继续输入的文字保持修改状态。保存操作串行执行并固定请求作用域；已知 schema 的类型、枚举和数值范围在批次写入前校验，不允许任意配置键。普通 I/O 中途失败可能已有部分设置写入，界面保留未确认状态供重试，不宣称多键原子提交。

页面优先使用 acquireVsCodeApi 的标准桥，在 Lite iframe 内不再错误绕过宿主；消息监听先安装再请求初始数据。作用域请求使用编号，旧回复不会替换新作用域，加载期间暂时禁止设置区操作。修复 HTML 转义和事件监听清理。手机宽度下的类别栏可通过汉堡按钮折叠，选择类别后收起；桌面继续显示类别。

## 验证证据

18 项专项通过：`test/editorSettings.test.ts` 的16项覆盖实际单页构建产物、iframe 标准桥、同步首次回复、继承 / 零值、原 schema、未知配置 / 无效值、串行 / 作用域 / 失败重试、工作区往返、面板恢复 / 卸载、过期回执、保存中输入及类别栏状态；`test/codeWorkspace.test.ts` 的2项专项使用真实 Lite 标准 Webview、资源权限提供器、配置服务和文件适配器，验证实际 JS/CSS、原 JSONC / CRLF / 注释 / 未知字段 / 语言覆盖、全局写入不落进工程、干净缓冲刷新、脏缓冲拒绝及已排队真实写入在工作区往返后取消。

配置服务 / 注册表回归19项通过。专项命令另外跳过275个原工作区用例，未称作完整工作区回归。检查全部串行、BelowNormal、Node 堆上限2GB、Vitest单worker；没有开发服务器、完整SPA / APK构建、提交或部署。

原页面单独构建约82.5 kB JS / 14.9 kB CSS，标准 build:compat 及共享包 build 已接入。Code 全量编译、共享包 / 控制器ESM构建、Lite全量类型、原页面定向类型及本批 Code / 页面 / Lite lint 记录在父目录 `.editor-settings-*.log`。

## 持续目标

本批移植增强编辑器设置标签页与其共用提供器；完整图形快速设置页、首次设置向导、其余平台API和独立分发继续推进。没有Android真机、原生Extension Host GUI或完整浏览器布局验收；本批未修改或新建两种写作数据库，不能用本批设置测试代替数据库互通验证。完整ANH Core移植目标继续active。

09:32收尾审计：项目Node / esbuild为0；Codex工具Node7个，总驻留约51.6MB；系统可用物理内存10.93GB。测试中临时修改的全局字号在finally恢复，清理专项也通过。
