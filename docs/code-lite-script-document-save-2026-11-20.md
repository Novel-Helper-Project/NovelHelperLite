# Code 处理器文档保存移植（2026-11-20）

本批继续 ANH Core → ANH Lite 的长期目标，属于 progress。没有提交或部署。

## 原接口与源码归属

核对 Code 的 `src/mcp/runtimeEnhanced.ts`、`src/mcp/scriptExtensions.ts` 和原脚本文档后确认：`ctx.activeDoc` 是经过正文选择与纯文本处理的摘要，不是 TextDocument。真正的 TextDocument 由纯文本处理器的 `input.doc` 提供。没有把两种对象改造成 Lite 私有接口，也没有新增不存在的 ctx.vscode。

Code 所属 `src/scripts/scriptDocumentSnapshot.ts` 继续提供共享序列化、QuickJS 内的读取实现，新增宿主侧 `createScriptDocumentSaveSession`。默认保存委托真实 `TextDocument.save()`；Lite 可提供带有效期检查的宿主保存适配。原生 Code 处理器继续直接使用真实 TextDocument。

同一 Code 仓库新增示例 `novel-helper/scripts/ui-type-tests/07-save-document-processor.js`，通过已有注册 API 调用 `input.doc.save()`，返回保存结果、保存前后 dirty、实际文字、行数及版本。同一份源码用于 native Code 注册表、QuickJS 控制器、真实浏览器 Worker 和压缩生产 Worker 验证，没有维护另一份 Lite 示例。

## Lite Editor 与 ANH Lite 的边界

- Lite Editor 的 ScriptRuntime 把保存权限绑定到具体 pending invocation。保存消息携带的 handle 必须匹配该调用，普通 run、其他文档、后续 invocation 和失效请求都不能借用旧权限。函数和文档对象留在宿主，不发送给 Worker。
- ANH Lite 控制器为当前处理器的真实 document 建立保存会话，捕获原对象、URI、文件名、语言、版本及文本。保存前再次核对，改名、关闭重开、用户继续编辑后的旧快照明确拒绝，不按脚本提供的路径重新打开文件。
- 同一会话保存串行执行，保存成功或返回 false 后刷新快照读取状态。保存参与者编辑文字时，getText/lineAt/positionAt/offsetAt/行数/版本/dirty 等同步更新；保存函数返回真实 boolean。
- 新增通用内部 `saveCodeTextDocument(document, assertCurrent)`。它仍调用 Lite Editor 的正常 saveFile；saveFile 在进入工作区 mutation gate 后、实际物理写入前重新调用可选 guard 并检查只读。这样脚本卸载、换工程、模型改变或关闭时，尚在队列内的保存不会写盘。普通公开 TextDocument.save 无新增参数。
- 正常保存仍运行 ANH Lite 保存参与者，保持 Code 原 JSON/SQLite 数据库、文件 UUID、写作记录、事件和错误提示。没有用 ctx.fs 写盘冒充文档保存。
- QuickJS 内仍是隔离的同步读取视图。只有处理器本次 invocation 获授保存能力后 save 才可用；无能力的裸快照继续明确拒绝。ctx.activeDoc 仍为原摘要。

## 验证

新增10项，完整回归 **85文件、869项通过**，112.55s，maxWorkers=2，未跳过、修改断言或放宽默认超时。日志父目录 `.script-document-all-tests.log`。覆盖原样07与 native 返回对照、UTF-16/CRLF 读取刷新、版本/改名/关闭失效、迟到保存结果、false 返回、保留旧对象不能保存后续文档，以及实际磁盘排队保存取消。原两种数据库的保存与追踪回归继续通过。

最终共享模块导入补上 `.js`，使其生成的 ESM 能直接在 Node 产物检查器中加载。此最终变更后定向 **4文件65项通过**（`.script-document-last-tests.log`），两端类型、Code scoped lint、Lite 完整源码 lint 和本批测试/浏览器/产物工具 lint 均通过（`.script-document-types-final.log`、`.script-document-code-types-final.log`、`.script-document-code-lint-final.log`、`.script-document-full-lint-final.log`、`.script-document-tools-lint-final.log`）。

实际浏览器夹具 `test/browser/scriptDocumentSave.html`：唯一临时 OPFS 工程、原样07、真实脚本控制器/Worker、两个 Monaco 分屏；分别使用 JSON 和 SQLite，实际输入「手机灵感」，处理器保存后核对真实磁盘、读取状态、原 UUID 和 JSONC 注释。持有真实 mutation gate，等保存参与者确实进入准备阶段后卸载脚本扩展，随后释放 gate，验证排队写入被拒绝且未保存灵感/原磁盘保持。最终 warning/error 数组为 `[]`，保存于 `.script-document-browser-console.json`，截图 `.script-document-browser-final.jpg`。

早期夹具使用微任务轮询等待 mutation gate，阻塞临时页面；已改为明确的队列进入信号，并在独立最终页面完成两种后端流程。构建重生成共享文件会使开发页面完整重载，最终流程在该重载后重新执行。首次 lint 的 unbound-method 和夹具类型错误均已修正；没有将早期失败计为通过。

最终 SPA 构建 exit0（`.script-document-build-final.log`）。三个实际生产 Worker 全部 exit0：`.script-document-worker-final.log`、`.script-document-role-worker-final.log`、`.script-document-count-worker-final.log`。脚本产物实际执行原01–07与唯一 emitted QuickJS WASM，07经真实宿主消息保存真实文件，与 native 原样脚本逐项比较返回和文件字节；既有 async fs/资源事务、角色搜索、长文计数保持。首次产物检查发现 ESM 无扩展名导入，修正后重建并全部通过；原日志 `.script-document-worker.log` 保留。既有 Node 分支 externalize/浏览器支持数据/大 chunk 提示保留。

## 边界与后续

此能力是处理器保存其输入文档，不代表任意脚本 import vscode、主动编辑正文、完整 Node fs/path/os/env/MCP 或完整 extension host 已实现。读取为快照，异步期间不会订阅所有编辑事件；保存后刷新一次，过期保存要求重新执行处理器。原生 Code 在保存旧对象时可能保存最新版本，Lite 对隔离快照额外拒绝过期版本，以免旧处理结果保存用户后来修改的正文。

取消能阻止尚未开始的排队物理写入。已经开始的底层写盘不能由 Worker 终止回滚；这类情况下宿主会拒绝迟到结果，并由现有保存错误/参与者机制反映实际情况，不承诺跨进程 CAS 或崩溃事务。完整文档快照仍受 QuickJS 内存限制。

Android 继续走原 Capacitor 文件适配；本批没有 APK、真机或输入法新增验收。独立 ANH Lite 扩展分发、更多 Node/vscode/MCP、命名片段库、Notebook/Snippet WorkspaceEdit、资源整体预览/撤销和 Typst 完整编译/字体等继续保留，长期目标仍 active。
