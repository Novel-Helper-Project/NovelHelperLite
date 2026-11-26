# 共用 Code 字数树文件菜单

Code 原字数树的打开、重命名、删除与原生资源管理器显示流程移入 Code 所属 `src/commands/portableWordCountFileCommands.ts`。原 Code 和 ANH Lite 实际调用同一个注册器，使用原命令 ID、提示和标准 `vscode.WorkspaceEdit`。原生显示命令只在宿主提供真实 reveal 能力时注册；Lite 本批未伪造系统资源管理器接口。

## 共用流程与平台职责

共用模块注册 `AndreaNovelHelper.wordCount.open`、`rename`、`delete`，原生宿主另注册 `revealInOS`。文件和目录节点都接收原 resourceUri，打开命令跳过目录；重命名限定单个名称并禁止路径、空白、NUL、父目录和覆盖目标；删除使用原模态确认，目录请求 recursive。根目录、根外路径、查询/片段及涉及 ANH 数据库/排序文件/后端设置的修改被拒绝。

工作区、扩展卸载及输入框/确认返回后检查贯穿调用；Lite 在文件事务实际排队执行时也使用该检查，防止等待期间扩展退休后仍修改文件。Windows 和 UNC 按解码后的路径与 authority 比较，包含非 ASCII 大小写；POSIX 保持严格边界，不能把同前缀的其他目录当成工作区。

Lite Editor 沿用通用标准 WorkspaceEdit 的 will/did 文件事件和工作区串行队列，ANH Lite 沿用已注册的身份/排序事务参与者。重命名迁移原目录和子项 UUID、排序标识与标签页路径，保留未保存正文；删除拒绝目标或子项未保存/只读文档。没有写入额外 Lite 数据库或另造文件菜单格式。

新菜单回归揭示并修正通用 `codeWorkspaceFileOperations` 的实际边界问题：Monaco 的 Windows URI 会小写盘符，旧的标签页路径匹配却严格比较盘符，导致物理文件成功变更后标签页不迁移，甚至删除时漏检脏文档。现在 Windows/UNC 只在比较时折叠大小写，路径展示和正文保留；POSIX 不折叠。

## Code 原生文件和排序发布

原 `activate.ts` 的四个内联处理器被移除，改注册 `nativeWordCountFileCommands.ts`。原生文件修改通过真实 VS Code WorkspaceEdit 执行，使原 FileTracker 监听的重命名事件实际获得通知；不再直接 fs.renameSync 绕过原生文档生命周期。

原 `WordCountOrderManager` 增加 `prepareEdit`。它冲刷先前待保存修改，检查磁盘基线，在独立候选上捕获本次身份敏感的排序改动，待资源编辑成功后再发布并接纳。原同步 `edit` 也改用该准备/提交流程。VS Code 拒绝文件编辑时，候选不会进入活动模型。提交时再核对原磁盘、基线与活动模型，外部写入或另一次排序不会被旧候选覆盖。原生删除还会在执行前检查源及子项的脏文档和排序文件的脏缓冲区。

原生资源文件编辑和排序文件发布仍是两个步骤。如果资源已经修改、随后排序发生冲突，保留实际资源结果和外部排序内容，并明确报告“文件编辑已完成，但排序保存失败”。本批不把它声称为 VS Code/外部进程之间的多文件原子事务；没有静默回滚已发出的文件事件。Lite 的现有文件/身份/排序补偿事务继续沿用。

## 验证记录

第一轮测试接入实际 WorkspaceEdit 管线时发现测试的 store 还没初始化，宿主改为在命令执行时加载事务入口并重核对会话。随后的回归实际暴露上述盘符标签页/脏文档问题，已修正。原排序回归另捕获外部冲突消息改变，已恢复原明确的磁盘冲突消息，内存冲突单独报告。失败日志保留。

初步相关回归 **8 文件 / 167 项通过**，41.84s，Vitest `--maxWorkers=1`（`.file-menus-regression-verified.log`）：写作树34项、原生宿主7项、排序25项、工作区文件操作27项、WorkspaceEdit8项、Code API46项、拖放11项、Explorer排序9项。包含真实 JSON/SQLite 文件和目录菜单、原 UUID/目录排序标识、未保存正文/标签页迁移、完整 will/did 事件、目录删除、冲突/非法名称/内部数据库保护、迟到输入与排队退休。原生宿主使用真实文件和原 manager，仅模拟 VS Code 资源传输和追踪事件时序，覆盖 refused apply、源/排序脏文档、候选提交和外部/活动模型冲突。

非 ASCII Windows/UNC、POSIX 与同前缀根目录边界及嵌套脏标签页保护随后补强，最终回归、类型、lint 和生产结果见后续追加记录。Code API 的可选 ANH host 缺失日志来自旧激活夹具，不计作新功能失败。

补强后最终相关回归 **8 文件 / 172 项通过**，30.33s（`.file-menus-regression-final.log`）：写作树39项，其余文件同上。包括解码前/后非ASCII大小写的真实共享命令检查、同前缀与父目录跳转拒绝、目录重命名迁移嵌套脏标签页，拒绝删除含脏文档的目录，保存后才允许删除。新增边界用例没有修改既有测试超时或断言来规避失败。

共享 Core 类型和 preview 构建通过（`.file-menus-core-types.log`、`.file-menus-core-build-verified.log`）。Code 完整 tsc 通过（`.file-menus-code-types-final.log`），本批新增模块及原 manager lint 零错误/警告（`.file-menus-code-lint-verified.log`）；包含原 activate 的 scoped lint 保留58条既有风格warnings、0 errors（`.file-menus-code-lint.log`）。Lite 完整 vue-tsc 通过（`.file-menus-lite-types.log`），本批 Lite 源码、测试与 Quasar 配置 lint 零错误/警告（`.file-menus-lite-lint.log`）。两仓本批已跟踪文件 diff --check 通过，activate 只有 Git 的 LF/CRLF 转换提示。

最终 SPA 生产构建明确 `Build succeeded`、退出0（`.file-menus-spa-build-final.log`）。实际产物的三个检查顺序执行并全部退出0：`.file-menus-count-worker-final.log` 验证未保存缓冲区、长文、完整汉字、ASCII/标点/空文本、Code角色叙述字段及非法角色回退；`.file-menus-role-worker-final.log` 验证NFC范围、扩展键、正则和重建词过滤；`.file-menus-script-worker-final.log` 使用 emitted Worker/WASM 执行原01–07样例，模块状态、注册、文档保存与异步文件/资源操作和 native Node 的返回及精确字节一致。

本批没有启动开发服务器。重型检查逐项运行，最终构建及检查的进程优先级使用 BelowNormal；收尾核实项目开发/构建/测试/Worker验证进程为0，系统可用内存约11.9GB。保留既有浏览器 externalization、依赖数据及大chunk提示。未重跑前批全量，不把172项专项称为全量验收。

## 继续事项

本批未移植原剪贴板复制/剪切/粘贴、相邻新建、完整原生启动快照/扫描队列或 Lite GitGuard 持久缓存复用。没有新增 Android Java/APK、真机、系统资源管理器或真实 Code Extension Host 手动界面验收。持续目标保持 active，没有整体提交、发布或部署。
