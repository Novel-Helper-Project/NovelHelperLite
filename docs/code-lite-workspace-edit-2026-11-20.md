# Code WorkspaceEdit 与关联文件保存移植（2026-11-20）

本批是 ANH Core 持续移植的进展，不代表全部 Code API 或 ANH Core 已完成。Lite Editor 提供标准编辑及资源事件；ANH Lite 只接入原数据库身份和关系图协议。

## 实际接通

| 能力 | Code 所属共享源／Lite 宿主 | 行为 |
| --- | --- | --- |
| WorkspaceEdit、TextEdit | Code `src/compat-core/workspaceEdit.ts`；Lite `codeRuntimePrimitives.ts` 重导出 | 记录添加顺序；文本分组在资源操作处截断；支持创建／重命名／删除及 EOL；入队前复制范围、元数据、选项和二进制内容 |
| workspace.applyEdit | Lite `codeWorkspaceEdits.ts`、`codeWorkspaceTextEdits.ts` | 纯文本批次预校验并回退；资源按顺序执行，失败停止后续；正常资源操作复用已有事务及 ANH 扩展参与者 |
| 六个 will/did 文件事件 | Lite `codeFileOperationEvents.ts` | 同步登记 waitUntil，异步取得附加 WorkspaceEdit；1500ms 共享预算及 CancellationToken；保留超时前已完成的监听器结果，忽略迟到／失败结果 |
| 文件树操作 | Lite `FileExplorer.vue` | 新建文件、重命名／移动、复制和删除经过同一会话、队列、will/did 流程；目录复制／重命名／删除各发一个顶层事件 |
| 创建身份事务 | Lite `workspaceFileOperations.ts` 与 ANH `fileOperations.ts` | 新正文建立 Code UUID；覆盖替换旧身份；已追踪非正文资源仍追踪；失败恢复原文件和 JSON／SQLite 身份／写作历史 |
| 虚拟提供器文档 | Lite `codeProviderDocuments.ts` | 重命名更新文档 URI、路径、watch 和保存闭包，保留 UID、Monaco 模型、dirty 与分屏；覆盖时先关闭原目标，再迁移源文档 |
| 关系图关联文件保存 | Code `src/compat-core/saveWorkspaceFile.ts` | Code `RelationshipJson5EditorProvider.ts` 和 ANH Lite `relationshipEditor.ts` 共用；仅真实 FileNotFound 创建；普通错误不当成缺失；实际 document.save 成功后才回复 fileSaveSuccess |

一般 applyEdit 只修改文档缓冲区，不自动保存；共享关系图保存流程在成功应用编辑后明确保存。新建文件后追加文本、重命名后继续编辑、文件事件附加引用更新，都走相同的真实工作区。

普通磁盘 API `workspace.fs` 不发编辑器文件手势事件，这与 VS Code 的边界一致；它原有的真实文件系统监听事件仍然保留。文件树的直接新建目录目前仍使用原 mkdir 路径，尚未接入编辑器的 will/did create 事件。

## 会话、失败及兼容边界

- 工作区 root／workspaceId 在调用时捕获；离开再返回相同值也会永久退休旧请求。提供器注册替换、迟到读取及 DataTransferFile.data 返回均重新检查资格。
- 使用同一个 mutation gate 和显式重入令牌。waitUntil 返回附加编辑时由内部执行器应用；监听器应使用这个标准协议，不应直接等待另一次 workspace.applyEdit。
- 纯文本操作预校验范围、重叠、只读和模型版本；每份文档应用前再次检查。一般错误反向 undo 已应用模型。文档已被外部监听器关闭或 undo 本身失败时不能保证恢复；失败会记录。
- 资源操作遵循 SDK 的添加顺序和失败中止语义。之前成功的资源保留，后续步骤不运行；不是整个混合批次一起撤销。单项物理文件及数据库操作沿用上一批普通异常恢复，仍不保证断电／崩溃／跨进程原子性。
- 创建中的资源及其子路径不能通过 onWillCreateFiles 附加编辑修改；文件路径和提供器大小写别名也检查。忽略的操作不发 did；成功提交的单项操作不会因为后续失败被当作未发生。
- rename／delete 的提供器物理语义由真实 FileSystemProvider 负责，不提供跨提供器重命名、通用提供器回滚或系统回收站。打开的未保存目标和只读资源仍受保护。
- Monaco CodeAction 菜单仍只支持文本批量编辑；含资源操作时整体明确报错并阻止尾随命令，不能静默丢弃 rename／create／delete。资源／EOL 编辑通过标准 workspace.applyEdit 可用，菜单资源预览／撤销仍待继续。
- SDK 类型形状兼容不代表全部能力已实现。SnippetTextEdit／NotebookEdit 的 set 明确报错；尚无整个资源批次的一次全局撤销。
- 编辑元数据 needsConfirmation 使用已有编辑器确认 UI；没有为普通操作增加额外审批流程。
- visualDocument 同样退休离开再返回的旧视图。关系图保存消息按视图排队；旧视图不会向新工程发送成功消息。
- 没有新增工程私有文件格式或第二套角色数据库；Code 原 JSON／SQLite 继续作为持久化来源。Android 仍使用既有 Capacitor／原生数据库桥，本批没有 APK／真机验收。

## 验证

自动化及最终构建结果在完成后追加。本批测试覆盖有序创建／编辑／重命名／保存、失败中止、二进制／DataTransferFile、ignore／overwrite、dirty／readonly、队列快照、离开再返回、同步监听器切换、同位置插入、EOL、标准 waitUntil／超时／取消、虚拟提供器重定位和注册替换、文件树手势、Code 共享保存协议，以及两种数据库的创建／覆盖／写后失败恢复并用 Code 后端重新打开。

真实浏览器使用 `test/browser/workspaceEdit.html` 的一次性 OPFS 工程与两个 Monaco 分屏。实际键盘输入未保存灵感后重命名并继续编辑，原模型／UUID／两个标签页保留；willRename 附加编辑更新引用；文本与 CRLF 共同应用后一次 undo 完整恢复；Code 共享关联文件保存流程的新建和再次保存成功；失败资源序列保留先前成功项并停止后续；最后正文和引用实际落盘一致。最终控制台 warning／error 为 0，截图父目录 `.workspace-edit-browser-final.jpg`。浏览器验收后的最终补丁补充大小写／子路径保护、超时监听器结果保留和失效手势报错；它们由新增自动化回归覆盖。

未提交或部署。持续目标保持 active。


最终自动化：新增31项，全量 **79文件、775项通过**（`.workspace-edit-tests-final.log`）；没有放宽超时或跳过失败测试。首轮在并发运行类型／lint时有两项既有测试超时，随后分开运行完整通过；新增JSON测试种子漏保存 Code 后端索引的问题也已修正，并用JSON／SQLite原后端重开验证。

Lite最终 vue-tsc（`.workspace-edit-types-final.log`）、完整源码及本批测试／浏览器夹具 lint（`.workspace-edit-lint-complete.log`）、最终 CodeAction 入口／测试 lint（`.workspace-edit-code-actions-lint.log`）、Code完整 TypeScript（`.workspace-edit-code-types-complete.log`）和本批 scoped lint（`.workspace-edit-code-lint-complete.log`）均通过。最后的 CodeAction 资源保护补丁已经包含在775项的完整测试中。生产构建与实际 Worker 结果随后追加。


最终 SPA 生产构建 exit0（`.workspace-edit-build.log`）；三个实际压缩 Worker 的执行检查均 exit0：脚本／唯一 QuickJS release sync WASM 与 native fs 字节结果、角色搜索及写作计数（`.workspace-edit-script-worker.log`、`.workspace-edit-role-worker.log`、`.workspace-edit-count-worker.log`）。构建保留既有 Node adapter externalize、浏览器支持数据和大 chunk 提示；本批没有部署。

最终验证完成，持续目标保持 active。开发服务器保留在9001（会话7242，`.workspace-edit-dev-final.log`）；没有操作用户9000端口的服务。未提交；没有 Android APK／真机验证。
