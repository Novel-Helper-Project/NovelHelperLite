# Explorer 新建目录、Code 身份与忽略策略

本批继续 ANH Core 持续移植目标。Lite Editor 管通用文件事务、编辑器事件和平台文件系统；ANH Lite 管 Code 原工程格式、文件身份及忽略规则。没有新增 Lite 专属工程格式。

## 已实现

- FileExplorer 的新建文件和目录统一进入 `performCodeWorkspaceFileGesture`，目录不再直接绕过事务调用 `Fs.mkdir`。原始 `workspace.fs.createDirectory` 保持低层文件系统语义，不生成编辑器手势 will/did 事件。
- 新建目录支持标准 willCreate / `waitUntil(WorkspaceEdit)` / didCreate。附加引用编辑、事务排队、会话过期和工作区离开后返回检查沿用同一入口；失败不报告 did 成功事件。
- 平台 mkdir 增加可选 exclusive 参数；默认调用保持原有行为。Node 使用非 recursive 原生 mkdir，已存在或竞争创建时不认领目录，也不删除外部内容。
- ANH 身份参与者使用 Code 原 `createTrackedMetadata` 创建目录 UUID，`isDirectory: true`、hash/扩展名为空；目录名即使以 `.md` 结尾也不读取为文件。移动和重命名保留目录及子文件 UUID；复制已跟踪目录产生独立身份。
- Code 原 `utils/ignoreUtils.ts` 的完整判断抽到 Code 所属 `compat-core/ignorePolicy.ts`，原生 Code 包装层继续以 Node path 调用。ANH Lite 注入已验证的相对工程路径，直接复用策略和原 `portableIgnore` 解析。新目录身份遵循 `.gitignore`、`.ftignore`、内部目录和参考扩展名规则，独立于 `.wcignore`；关闭 respectGitignore 仍保留 ftignore 和硬性内部排除。忽略只控制新目录身份，不禁止物理创建。

## 验证证据

`test/workspaceFileOperations.test.ts` 用实际 Code JSONShardedBackend / SQLiteBackend 建种子并重开，覆盖目录身份、正文身份、重命名、复制、删除、JSONC/批注保留，以及数据库发布失败撤回空目录。原生 Code IgnoreUtils/CombinedIgnoreParser 与 Lite 对同一工程的路径判断逐项对照；包含 `.git`、node_modules、idea、Git/FT/WC 规则、参考后缀、普通 JSON、隐藏目录和嵌套内部路径。

竞争写入及恢复测试确认：原生 mkdir 被竞争创建阻止时保留外部目录和文件；已拥有目录被外部加入子文件后发生失败时，拒绝破坏性恢复并保留恢复证据。`test/codeWorkspace.test.ts` 检查标准事件数量、异步附加编辑、禁止编辑待创建子树、等待时工作区离开再返回失效。

真实浏览器夹具 `test/browser/directoryGestures.html` 在9001建立一次性 OPFS 工程，使用与 Explorer 相同的导出手势入口和真实双 Monaco。实际输入未保存中文灵感后依次创建目录、移入正文、重命名目录、保存新路径、复制和删除；检查 UUID、模型、两标签页、dirty、引用更新、实际落盘及 JSONC 注释。最终全部通过，控制台 warning/error 为0，截图父目录 `.directory-gestures-browser-final.jpg`。此夹具没有直接点击完整 Explorer 组件的按钮。

最终全量回归 **80文件、819项通过**，比上一批增加11项。首次与构建并发时出现4项5000ms超时；构建结束后以 maxWorkers=2 独立重跑全部测试通过，未放宽超时或跳过用例。最终日志 `.directory-gestures-all-tests-final.log`，首次失败日志亦保留。

Lite vue-tsc、完整源码lint、本批测试/夹具lint、Code完整TypeScript和共享代码lint全部exit0。SPA生产构建及三个实际压缩Worker（原01–06脚本/唯一QuickJS WASM、角色搜索、写作计数）全部exit0，详细日志记录在持续目标文档。

## 边界

- Web File System Access 没有原子的 exclusive mkdir；当前应用内写入由事务锁串行，但外部写入仍有检查与创建间的竞争窗口，不能宣称与 Node 原子创建等价。
- mkdir 抛出不确定平台错误时，无法确认目录归属的对象保持原状；不会认领并删除未知目录。目录存在外部新内容时也不强行撤回。
- 共享忽略策略本批接入新目录身份；既有新文件/复制普通文件的较窄写作类型策略尚未在此批整体替换。已有身份继续接续，不因忽略变化清除历史。
- 本批无 Android APK/真机、输入法或原生 Git 新验收；无提交或部署。资源整体预览/撤销、Notebook/Snippet、Typst 编译/字体、更多 Node/vscode/MCP 及独立扩展分发仍在持续目标中。
