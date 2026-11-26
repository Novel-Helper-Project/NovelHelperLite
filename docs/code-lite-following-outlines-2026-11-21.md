# Code / ANH Lite 共用跟随大纲（2026-11-21，第112节）

## 共享业务与工程接续

Code 所属 `src/Provider/fileSystem/portableOutlineFSProvider.ts` 和 `src/commands/portableOutlineCommands.ts` 成为两端实际使用的同一实现。Code 原生 `MemoryOutlineFSProvider` 保留历史类名，改为共享提供器的原生文件传输；Lite 的 `src/anh/outlines.ts` 只接入已有工作区文件事务，并从 ANH 扩展入口注册。

保留原命令 `AndreaNovelHelper.openDoubleOutline`、`openOutlinePicker`、`redirectOutlineHere`、`refreshOutlineDir`、`refreshOutlineFile`。目录 / 文件双大纲、指定固定大纲、当前标签重定向和有效 `.wcignore` 浏览共用一个控制器。原生旧命令文件仅转发，不保留重复流程；活动 / 可见编辑器、保存和物理文件事件取代原激活中的定时轮询。连续自动刷新合并，过期正文请求退休，不把正常切换作为失败弹窗。

别名保留中文、英文和历史 `current_*` 家族，按原 `env.language` 选择打开地址；固定文档支持 `/direct/...` 与原 `?rel=` 地址。沿用原 `outlinePath`、Markdown 模板和文件命名，不另建 Lite 文件格式。跟随命令继续保留 Code 的仅去除小写 `.md` 后缀的规则，例如 `卷/scene.txt` 对应 `卷/scene.txt_outline.md`；原资源树对非 Markdown 去除任意扩展名的历史差异没有在本批擅自改名。

便签树的路径读取改用同一有效 Code 配置，包含用户 / 全局和工作区层级，不再独立解析 `.vscode/settings.json`。测试由真实 Code 原生控制器在自定义大纲目录创建文件，再卸载旧视图，由真实 Lite 文件事务编辑同一份文件，验证路径和正文接续。

## 保存、退休与文件监听

脏别名固定在原正文目标，切换时拒绝把旧缓冲区保存到新正文；提供器串行处理跟随和保存，等待编辑器确认新内容后才允许切换后的保存。保存检查物理基线、同一大纲其他脏标签 / 物理文件及工作区身份；离开后又返回同根也永久退休旧会话。URI 路径不重复解码，保留字面 `%2F`、`=` 等字符，拒绝越界相对路径，并遵守 create / overwrite 标志。

修复真实提供器保存中的嵌套工作区锁死锁：通用 `fileSaver` 将虚拟资源的写入交给提供器自身事务，之后再在工作区锁下执行保存参与者；普通物理文件仍保留原有完整保存锁。没有公开锁令牌或增加全局绕过。

物理监听变化转为提供器文档刷新事件，包含实际打开的旧 `?rel=` 地址；清洁缓冲区更新，脏内容保留并拒绝冲突保存。测试发现并修复通用 `WorkspaceWatchScanner` 在固定 glob 前缀后追加 `/` 导致 partial match 失败、跳过中间目录的问题；也修复带 `?rel=` 的根路径被误报为目录的问题。回归直接操作真实磁盘并发出工作区变化信号，不用手动调用通知方法替代实际监听。

原生传输是普通读基线 / 检查 / 写文件，不宣称断电原子保存或跨宿主全局锁。

## 通用 Lite Editor API

实现标准 `vscode.open` 路由：文本使用 `showTextDocument`，外链使用已有平台外链服务；将其及 `vscode.openWith` 计入内置命令识别与重复注册保护。显式 `ViewColumn.One` 到 `Nine` 创建缺失编辑器组，适用于普通文档和自定义编辑器。

分屏 / 合并 / 前后组 / 第一至第九组及空间方向焦点命令归入通用 `codeGroupCommands`，组件只注册并调用标准命令。上下左右焦点按实际布局邻接关系查找，避免从右上跳到整个左侧组。异步聚焦前检查工作区和活动组，保留原组锁能力。双大纲由共享 Code 命令通过这些标准接口形成正文、目录大纲和文件大纲三个组，不引入 ANH 专用布局协议。

## 验证记录

- `.outline-regression-verified.log`：最终 10 文件 258 项全部通过，覆盖完整真实工作区、共享提供器、原生控制器到 Lite 的文件接续、文件监听器、便签有效配置、分屏 / 组锁、通用扩展生命周期及保存安全。
- `.outline-final-focused.log`：旧地址目录问题修正后，提供器、真实大纲和完整扩展入口 25 项专项通过；随后上述完整相关回归再次通过。
- `.outline-code-compile-verified.log`：最新 Code 源码全量编译通过；`.outline-lite-types-complete.log`：最新 Lite 源码 / 测试全量类型检查通过。
- `.outline-code-lint-final.log` / `.outline-lite-lint-verified.log`：本批共享模块、原生适配 / 转发入口，以及 Lite 适配、通用接口、组件、测试和浏览器验证脚本 lint 零错误 / 警告。未声称清理全部历史 `activate.ts` 样式警告。
- `.outline-browser-bundle.log`：`scripts/verify-outline-core.mjs` 将实际 Code 提供器和命令模块经 Vite 打成单一浏览器 ESM，验证没有运行时导入 / Node 全局依赖，并实际执行原路径的别名读取、写入与固定地址读取。使用标准接口的受控宿主；不等于完整 SPA / 原生界面验收。
- 初轮真实测试发现提供器保存嵌套锁、固定 glob 前缀扫描和旧查询地址 stat 的实际错误，均保留问题用例并修正源码；没有删除断言或通过手动通知绕过监听链。

两仓本批 diff 与新增文件空白检查通过。所有重型检查串行、BelowNormal、Node 堆上限 2GB、Vitest 单 worker；完整回归协调进程及唯一 worker 驻留合计约 406MB。未启动开发服务器或完整 Quasar 构建的额外检查进程。

`.outline-process-final.log` 确认收尾项目 / 其他非工具 Node 与 esbuild 任务为 0；10 个工具 Node 驻留合计 48.4MB，可用内存约 11.56GB。

## 尚存边界

大纲根在扩展激活时捕获，修改配置后需重载扩展。Lite 只能使用授权工作区内的相对大纲路径；Code 原生仍接受绝对外部目录，但本批共享物理监听只对工作区内相对路径注册。保留两端原格式，不把原 Code 非 Markdown 的两个命名规则差异宣称为统一。

工作区集成测试使用真实文件 / 提供器 / 文档 / 保存 / 编辑器组存储，显示文档使用受控 UI 门面；不能代替完整渲染界面、实际 Code Extension Host 和 Android 真机验收。未完成独立扩展包分发，更多平台 API 和全工程跨平台接续继续验证。未提交、部署、启动开发服务器或构建新 APK；完整持续移植目标保持 active。
