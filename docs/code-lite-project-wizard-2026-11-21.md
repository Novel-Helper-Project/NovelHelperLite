# Code / ANH Lite 共用原版图形初始化向导（2026-11-21）

## 实际接入

Code 所属 `src/wizard/portableProjectInitWizard.ts` 维护原命令 `AndreaNovelHelper.projectInitWizard.graphical`、视图 `andrea.projectInitWizard`、原页面消息协议、初始化编排和恢复注册。原生 `projectInitWizardPage.ts` 与 Lite `src/anh/projectInitWizard.ts` 都调用这一份控制器，页面直接使用 Code 的 `media/wizard.html` / `wizard.js`，不再维护 Lite 专用初始化表单。

Lite 的项目欢迎页通过标准命令打开原向导。扩展上下文注册并释放命令、序列化器和页面；关闭页面取消后续发布，工作区离开再返回也不能复用旧会话。初始化运行标记在旧异步操作真正结束前保留，防止扩展上下文重建后重复执行。过期状态查询不能覆盖运行中或更新后的状态，执行按钮在等待结果期间禁用。

文件仍走第105节的同一初始化计划，保留原工程格式、已有配置、未知字段、注释和 UUID。Lite 使用捕获工作区的 ANH 文件批次和写入锁；`.vscode/settings.json` 也通过该批次更新，保留原注释及其他设置。脏配置在 Git 初始化之前拒绝，读取或写入期间工作区退休时停止后续发布。Code 使用原生文件适配和真实 VS Code 设置 API。

## Git 平台接口

- Code / Node 宿主使用 Code 所属 `nativeProjectGit.ts`，实际运行 Git CLI，`shell:false`、`windowsHide:true`，用户输入为字面参数。
- Android 使用现有原生 Capacitor / JGit 路径，新增真实身份读取、local / global 身份写入及要求实际变更的初始提交。local 写入工作区 `.git/config`；global 位于应用私有的 `gitconfig`，页面标为“此设备的 ANH Lite”。不是系统全局 Git 配置，也没有改用 Web Git / WASM。
- Web 使用原有 `isomorphic-git` 和实际授权目录文件系统。local 身份位于真实 `.git/config`；global 是浏览器应用存储，页面标为“当前浏览器的 ANH Lite”。没有生成另一套工程或隐藏镜像仓库。
- 后续 Web / Android 普通提交沿用配置的作者，未配置时保留原普通同步的默认作者。初始提交要求有效身份、有仓库且存在实际暂存变更；不会在无仓库时把 local 请求偷偷改成 global。
- Lite 初始提交在暂存前 checkpoint 当前追踪数据库，两种原数据库路径与格式继续沿用。

Web 的旧 `status === '*conflict*'` 判断实际上无法读取未合并索引。现在状态查询和暂存共用库自身的索引校验：只读 `commit({dryRun:true,noUpdateBranch:true,...})`，捕获 `UnmergedPathsError.filepaths`，其他错误照常传播。已核对当前库的 dryRun 路径不写 tree / commit 对象或 refs，索引读取不标脏。读取冲突列表不再对每个文件重复查询状态；暂存前拒绝实际索引冲突。Android 在 `add` 前检查 JGit 冲突集合，Code / Node 向导在 `add` 前检查 `ls-files --unmerged`。

这是自动提交的未合并索引保护，不是完整 Git 冲突解决界面或对其他进程并发修改仓库的跨进程锁。

## 验证

去重相关10文件67项测试通过：

- `.wizard-workflow-final.log`：6文件28项；原 Code 页面和控制器10、实际浏览器目录 Git9、Android 路由3、真实原生 Git 冲突1、Android 路径4、安全状态1。
- `.wizard-lite-host-verified.log`：真实 Lite 宿主8项，其余161项未运行。实际标准命令 / CodeWebviewPanel / 文件批次完成初始化，保留注释设置，真实 CLI 创建所选作者提交；脏设置在建仓库前拒绝。此前临时目录清理与通知替身问题已修复，最终日志无 unhandled rejection。
- `.wizard-project-regression.log`：共享初始化21、工程兼容5、便签 / 大纲5。
- `.wizard-conflicts-final.log`：最终冲突状态补强后2文件10项再通过，已包含在上面67项中。真实 Web 合并产生三阶段索引；查询状态、自动暂存、初始提交、普通提交均不改变全部文件、对象、索引和 refs。真实原生 CLI 冲突同样验证索引、HEAD、正文保留。

Android 路由测试使用插件替身，不能作为真机执行证明。Java 插件通过真实 Android35 SDK、Capacitor 和声明版本 JGit6.10 类库编译（`.wizard-android-verified.log`）。原 Code 页面在 JSDOM 中实际执行 HTML / JS / 表单消息，不是完整 Extension Host 界面验收。

共享 Core / preview、两端完整类型、本批 lint 和资源打包门禁见本批日志。`.wizard-assets-verified.log` 比较实际 Vite 产物与 Code 原文件字节：84份文档、42份图片、18份首页图标及原指南 / 文档查看器 / 向导模板和脚本。

额外小型真实 Vite 构建发现原生适配器的 named `child_process.spawn` 导入会导致 Web `MISSING_EXPORT`；已改为 Node 默认模块导入，并保留只在 Node 平台分支动态加载适配器。`.wizard-native-browser-bundle-final.log` 证明浏览器依赖图能打包这个休眠的原生分支；外置 Node 内置模块提示仍正常存在，不能据此称该浏览器 chunk 可运行原生 CLI。原生 CLI 的运行证据来自独立真实 Node / Git 测试。开发依赖预构建排除 `@anh/compat-core/project-wizard`，让其使用宿主的 `vscode` 别名。

本批没有启动开发 / 预览服务器、完整 SPA / APK 构建或真机 / Extension Host 界面验收；检查串行、BelowNormal、Vitest 单 worker。没有提交或部署。

## 边界及后续

Git 仓库 / 身份、文件计划、设置和初始提交是分阶段执行，不是跨 Git / 设置 / 文件的总事务或断电原子操作。后续阶段失败不声称撤销已成功阶段，用户可以检查结果后重试。Android 暂不支持 SAF Git 路径和 `.git` 指针形式的 worktree，沿用既有明确限制。

这批完成原图形向导共享，不等于 Code 最新 Hello 首页已经整体移植。完整 Hello 首页、工程 Markdown 解析器进一步共用、其余平台 API、Lite Editor / ANH Lite 独立分发及实际跨平台工作接续验收仍需推进；原完整移植目标保持 active。

## 最终门禁与收尾

- `.wizard-core-verified.log` / `.wizard-preview-verified.log`：共享 Core 和实际 ESM 产物生成通过。
- `.wizard-code-compile-final.log` / `.wizard-lite-types-final.log`：最终 Code 全量编译、Lite 全量 vue-tsc 通过；Code 编译后的 `out/wizard/nativeProjectGit.js` 实际成功调用 Git2.40.1。
- `.wizard-code-lint-final.log` / `.wizard-lite-lint-final.log`：本批 Code / Lite 源码、测试、验证脚本及 Quasar 配置零错误 / 零警告。原页面新增条件的 curly warning 已修正。
- `.wizard-native-page-verified.log`：最后改动后原页面10项及真实原生冲突1项再通过；改为默认 Node 模块导入后，CLI 替身同步更新 default 导出。此前该替身未同步导致7项失败的日志保留为 `.wizard-native-page-final.log`，不能作为通过记录。
- `.wizard-assets-final.log`：最终原页面 / 脚本 / 文档 / 图片 Vite 字节验证通过。两仓本批 diff --check 及新增文件空白 / 末尾换行检查通过。
- `.wizard-process-final.log`：收尾项目 Node / esbuild 任务0个，保留七个工具 Node，驻留内存合计35.4MB，可用内存约12.05GB。最终 vue-tsc / Lite lint 另设2GB堆上限，没有并行重型检查。

历史失败用例目录 `C:/Users/qwe17/AppData/Local/Temp/anh-code-api-czsTuX` 的清理命令被自动审批规则以 `blocked by policy` 拦截，未给出更具体原因；只读复核确认目录仍在，未改用其他删除通道。它不属于工作区文件，也不影响本批测试结果。
