# Code / ANH Lite 共用原版 Hello 首页（2026-11-21）

## 接入方式

Code 原 `helloPage.ts` 已改为桌面适配器，原页面控制器移至 Code 所属 `hello/portableHelloPage.ts`，通过 `@anh/compat-core/hello` 供 Lite 使用。原 HTML、JS、推荐扩展清单和图标直接从 Code 打包；没有维护 Lite 专用首页模板。原命令、首次设置、启动开关、最近工作区和视图恢复协议继续沿用。

Lite Editor 的 `codeWorkspaceFolders.ts` 承担目录选择、能力保存、授权、未保存编辑确认和宿主打开。浏览器保存本机目录能力，Android 仍由平台适配器打开目录；`lite-folder` 是设备本地目录标识，不写入小说工程文件。ANH Lite 的 `helloPage.ts` 只连接原控制器、项目状态与已有 Git 平台适配器。Git 后端维持 Android JGit、Web isomorphic-git、Code / Node 原生 CLI。

扩展激活后，Lite 根据原 `andrea.projectInit.autoOpenAfterCreate` 标记自动执行原图形初始化向导。新扩展上下文从持久化 Memento 读取标记，实际创建的仍是原 `anhproject.md`、`project-config.json5` 和原资源结构；旧工作区不生成这些文件。打开失败或取消会清除对应自动初始化标记，避免后续误弹向导。

## 生命周期与负载

首页刷新采用一个执行中的查询加一个合并的后续请求；新请求使旧状态发布失效。30 个连续刷新在 Git 等待期间不会并发启动 30 轮 Git / 工程扫描，完成旧查询后仅再查一次。页面关闭会丢弃排队刷新，并释放文件监听；工作区往返会退休旧 Git 操作。变更操作串行，首次设置、Git 用户名等继续通过原消息协议处理。

## 验证

- `.hello-port-regression.log`：7 文件 209 项通过，包含原页面 HTML / JS 在 JSDOM 的首次设置、真实 Lite Webview 宿主的创建后自动向导、真实 Git 初始提交、脏设置保护、目录权限及 JSON / SQLite 工作区回归。
- 工作区集成测试改用 Monaco 真实 URI 实现，覆盖目录能力标识的百分号编码和中文目录。修正旧测试中仅接受正斜杠和固定盘符大小写的断言；未修改生产路径规则来迁就测试。
- `.hello-port-code-compile.log` / `.hello-port-lite-types.log`：Code 全量编译、Lite 全量 vue-tsc 通过。
- `.hello-port-code-lint.log` / `.hello-port-lite-lint.log`：本批两端源码、页面脚本、配置及测试 lint 零错误 / 零警告。原 JS 只补齐花括号，行为由实际脚本执行测试覆盖。
- `.hello-port-final-tests.log`：最后类型和花括号修正后，原页面与目录能力14项复验通过。
- `.hello-port-assets.log`：实际 Vite 产物与原文档、图片、18份首页图标及 Hello HTML / JS / 推荐列表逐字节比较通过，无开发服务器。

所有重型检查串行、BelowNormal，测试默认单 worker，类型与 lint 设 2GB 堆上限，没有启动开发服务器。原页面测试运行于 JSDOM，Lite 工作区测试使用真实临时磁盘和 Webview 消息宿主；这些不等于 Android 真机或 Code Extension Host 手动界面验收。

收尾 `.hello-port-process-final.log` 确认项目 Node / esbuild 任务0个，剩余7个工具 Node 常驻内存合计35.3MB，系统可用内存约13.15GB。本批源码、测试和报告空白检查通过。

## 继续推进

工程 Markdown 解析器进一步共用、其他平台 API、独立 Lite Editor / ANH Lite 分发及实际跨平台工作接续验收仍未完成，完整移植目标继续 active。Git、工程文件和设置仍分阶段执行，沿用第106节的范围说明。本批不提交、部署或生成新 APK。
