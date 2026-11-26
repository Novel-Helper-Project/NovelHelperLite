# Code 工作区文件事务移植

本批为持续 ANH Core 移植目标的一部分。普通工程的 `workspace.fs.delete`、`rename`、`copy` 已替换原 Unavailable 占位；资源管理器的重命名、拖动、剪切粘贴、复制和删除使用同一入口。

## 两层职责

- Lite Editor：`workspaceFileOperations.ts` 执行实际文件操作、字节摘要检查和普通异常恢复；`codeWorkspaceFileOperations.ts` 负责工作区会话、只读／未保存文档和标签页；`workspaceFileRecovery.ts` 负责平台临时目录。
- ANH Lite：`anh/fileOperations.ts` 作为可释放的事务参与者，在 ANH 扩展贡献挂载期间接入原数据库。卸载扩展即移除参与者，通用 Lite Editor 可以独立执行文件操作。
- Code：`compat-core/fileIdentityOperations.ts` 持有元数据创建、移动和删除规则；原生 FileTrackingData 以及 Lite 都使用其中的规则。未增加 Lite 专用工程格式。

## 身份与工程接续

重命名保留 UUID、写作历史、里程碑、未知元数据和写作摘要，子目录按实际文件路径更新。原 Code Windows 数据库的小写索引键不能用于降低真实文件名的大小写。复制建立全新 UUID，不复制原稿写作历史、批注身份或未来未知的身份字段；已追踪资源类型继续追踪，普通新正文使用当前 ANH Lite 的正文追踪策略。

删除同时移除路径、没有其他映射引用的文件元数据和写作摘要，重新计算工程写作聚合；独立批注原文件保留。JSON 后端确实删除本次被移除身份的分片，避免 Code 再次扫描时恢复已删除的身份，不清理其他孤立分片。JSON 分片删除纳入既有文本事务，索引发布失败时恢复分片。SQLite 继续使用 Code tracking.db 结构；Android 使用已有原生 SQLite 服务。

Code 原 JSONShardedBackend 的索引写入修复了丢弃未知索引字段的问题，并保留已有条目的扩展字段。两端原版后端重开验证覆盖这些行为，数据库格式没有改变。

## 文件和文档行为

支持嵌套目录、覆盖替换、二进制逐字节复制、空目录非递归删除。非空目录要求 recursive；显式 useTrash 请求会报不支持，不能变成永久删除。拒绝工作区根目录、跨工程路径、父目录跳转、互相包含的目录和没有父目录的目标。ANH 参与者保护数据库及其设置，相关迁移应通过数据库功能进行。

重命名保留正文 UID、Monaco 模型、撤销、分屏标签页和未保存正文，Web 刷新文件句柄，保存使用新路径。删除／覆盖目标若存在 dirty 或 readonly 文档会拒绝操作。工作区资格在调用时捕获，排队后即使离开又返回同一个 root／workspaceId，旧操作仍失效；实际 I/O 后的失效会触发恢复，不把旧结果应用到新会话的标签页。

标准 `workspace.fs` 操作不伪造编辑器专属的 onDidRenameFiles／onDidCreateFiles／onDidDeleteFiles 事件；实际文件变化由现有文件监听服务发现。WorkspaceEdit 文件操作仍未接入。

## 平台 I/O 与恢复边界

Node 使用原生 rename／copy，只有 EXDEV 跨设备移动才退回复制删除。Android 仍使用 Capacitor 原生文件服务；Web 使用 File System Access／OPFS。恢复副本分别放在系统临时目录、Android Cache、浏览器 OPFS 的独立目录中，不能位于被操作工程内。

在破坏原文件前保存源和被覆盖目标，核对树结构与 SHA-256；提交前再核对文件和会话。数据库提交失败或部分文件操作失败，会恢复已知的原内容。若出现不属于原稿／本次输出的修改，不覆盖现场，报出保留的恢复副本位置。恢复不是跨进程原子操作，也不保证进程崩溃或系统断电后的自动恢复；临时缓存可能被系统回收。

数据库沿用既有提交实现：JSON 文本事务恢复已知变更，Android 原生 SQLite 使用 SQL 事务，Web 二进制写入使用可中止的 writable。Node 测试适配中的 sql.js 整文件写入没有因此获得 SQLite 原生事务／断电保证；本批 SQLite 发布失败测试注入的是写入前失败，不代表所有部分数据库写入都可恢复。数据库最终提交已经完成时，会话切换不撤销其结果，旧 UI 仍与新会话隔离。

Node 拒绝经过符号链接的路径与子项。Web 若底层大小写别名指向同一文件，复制会拒绝，无法原生重命名的别名操作明确报错，避免复制删除同一个实体。目录操作限制 20000 项、64 层；当前摘要读取以单个文件字节为单位，大型媒体会增加内存和耗时。SAF 无法映射为物理目录时不能使用本批 Android 工程外恢复路径，需要另一个后端。没有 Android APK／真机验收结果。

## 验证记录

新增 17 项测试，完整回归 78 文件／744 项通过。新增测试使用实际临时磁盘及 Code 原 JSONShardedBackend／SQLiteBackend 重开，覆盖身份／未知字段／历史／批注、二进制、覆盖替换、删除、分片回滚、部分 I/O 失败、外部冲突保留、大小写目录重命名、独立 Lite Editor、dirty／readonly、分屏模型／撤销／保存和工作区会话失效。最终 Code 后端索引保留改动后，数据库相关 3 文件／36 项再次通过。

真实浏览器夹具为 `test/browser/fileOperations.html`，使用临时 OPFS Code 格式工程和两个真实 Monaco 分屏。实际键盘输入未保存灵感，验证拒绝删除、目录重命名保留模型／UUID／双标签页／dirty，并保存到新路径。复制身份、删除副本及控制台检查结果在持续目标记录追加。

最终 Web 复制新身份、删除副本通过，原稿／批注／JSONC 保留，控制台 warning／error 为 0；截图父目录 `.fileops-web-final.jpg` 和 `.fileops-dirty-rename.jpg`。Lite／Code 类型、Lite 全量源码 lint、本批测试／夹具 lint 通过，Code scoped lint 仅有原来的两条 curly 提示。最终 SPA 构建和三个实际生产 Worker 验证全部通过；最终定向16项原生工作区编辑器测试再次通过。

日志位于仓库父目录 `.fileops-*`；未提交或部署。本批之后仍需继续 WorkspaceEdit 文件操作、完整脚本文件 API／Node 兼容、Typst 编译字体、完整追踪过滤策略、独立扩展分发和 Android 真机等工作。
