# Code / ANH Lite 共用工作区初始化文件计划（2026-11-21）

## 实际接入

Code 所属 `src/compat-core/projectInitialization.ts` 现在提供原图形向导的参数归一化、默认资源路径、项目 Markdown 生成、资源 JSON5 生成、示例模板选择、忽略规则及初始化文件计划。Code 的 `projectInitWizardPage.ts` 和 Lite 的 `initializeCodeProject` 均实际调用这一份逻辑。`ProjectConfigManager` 和 Lite 的 `renderAnhProject` 也改用同一 Markdown 生成器，未引入 Lite 专用工程文件。

已有 `anhproject.md`、`project-config.json5` 和示例资源按原字节保留，包括未知章节、注释、UUID、创建时间及未知字段。Code 图形向导以前重写已有项目元数据，现在与 Lite 一样只补缺失配置。资源配置已存在时，补充的角色 Markdown 根据其中的实际 rolesFile 选择路径；不再使用不同的宿主设置或忽略已有配置。默认 JSON5、CSV、敏感词、词汇和正则示例仍采用 Code 的原模板和默认文件名；自定义库路径不是为任意格式自动生成完整样例的新功能。

JSON5 路径和查找键使用合法字符串转义，修复路径包含单引号时生成错误配置的问题，也不再把查找键里的反斜杠改成斜杠。新建目标统一采用可跨平台的相对路径，拒绝越界、绝对路径、控制字符及 Windows 非法文件名；不会静默重写已有配置。已有配置的角色目标需要创建伴随样例但无法安全定位时，报错并保留文件。

忽略规则保留无关条目并在原位置去重，反复初始化不会不断增加空行。未启用任何字数忽略项、且原文件不存在时，不生成空 `.wcignore`，与 Code 原行为一致。

## 宿主与写入边界

- 共享文件计划先读取和验证全部输入，再进行写入；无效资源配置不会留下半个工程。
- Code 使用 `nativeProjectInitialization.ts` 的真实 Node 文件系统适配器，并拒绝沿符号链接写入资源。共享提交器检查基线、工作区 / 面板有效性和未保存的项目文档；普通写入失败恢复已完成的文件，恢复不了的部分明确列出。
- Lite 项目 Store 捕获根目录、工作区身份及根版本，使用已有 ANH 文件批次、工作区写入锁和 `ProjectTextTransaction`。等待 Git 或其他写入期间切换工作区，初始化不得发布到新工作区；脏项目缓冲区和变化的配置也会阻止发布。批量接口现在验证完整读取基线，而不只验证将被写入的文件。
- Code 原图形向导拒绝重复执行。Git 改为 `spawn('git', args, { shell: false, windowsHide: true })`，用户名等输入作为字面参数传递。选择 local 身份但尚未建仓库时明确报错，不再偷偷退回 global 设置；无仓库时请求初始提交同样报错。
- Git 仓库 / 身份操作、文件提交和 `.vscode` 设置更新是独立阶段。文件回滚不代表撤销 Git / 设置，也不是跨文件断电原子事务；失败后可能保留空目录。

## 验证及限制

相关 5 文件、72 项测试通过：

- `.init-plan-regression-final.log`：4 文件47项；共享计划21、原 Code 图形向导控制器7、Lite 工程兼容5、便签 / 大纲14。
- `.init-plan-editor-regression.log`：真实 Lite 工作区25项；包含项目 Store 初始化和退休、配置冲突 / 脏缓冲区保护，以及共享批次的标签创建角色回归。后者覆盖 JSON / SQLite 工程及 JSON5 / ojson5 / Markdown / CSV / TOML 角色格式。该文件其余142项未在本批运行。

原生文件适配器测试使用真实临时磁盘并比较共享计划输出字节；原图形向导测试执行实际控制器、真实文件读写和原消息协议，但 Git / VS Code 界面为测试宿主。没有把它表述成真实 Extension Host、Android 或浏览器界面验收。

Code 完整编译、共享 Core 编译、Lite 完整 `vue-tsc` 和本批两端 lint 的日志分别为 `.init-plan-code-compile-final.log`、`.init-plan-core-release.log`、`.init-plan-lite-types-final.log`、`.init-plan-code-lint.log`、`.init-plan-lite-lint-final.log`。本批先前检查暴露的严格可选属性 / 数组索引错误已修正；Code 原配置读取器现在只在规范化结果存在时写入可选路径字段。

这批完成的是初始化文件业务的共用，不等于完整 Hello 首页或原向导 Webview 已移植。Lite 目前仍使用已有欢迎 / 初始化 UI，Git 身份接口与原始首页 / 向导控制器的跨平台宿主继续移植；现有工程 Markdown 解析器也尚未合并。没有新 APK、完整 SPA 构建、部署或 Git 提交。

检查保持串行、BelowNormal、Vitest 单 worker，没有启动开发 / 预览服务器。完整 ANH Core 移植目标保持 active。

最终两仓本批 `diff --check`、新文件空白检查通过，Code 编译产物已核对共享调用及无 shell 的 Git 参数路径。`.init-plan-process-final.log` 确认收尾项目 Node / esbuild 任务0个；七个 Codex 工具 Node 合计35.4MB，可用内存约11.30GB。
