# Code 资源追踪与可卸载的保存参与者

本批继续持续移植目标，在上一批共享目录忽略规则的基础上，把同一个 Code 策略用于自动新建文件、目录复制发现和自动保存。通用保存器移除了直接执行 ANH 身份／写作统计事务的代码，由 ANH Lite 的可卸载参与者接入。

## 原 Code 规则复用

`anh/trackingIgnore.ts` 的 `createTrackingPolicy` 每次操作读取根 `.gitignore` / `.ftignore`，复用 Code 所属 `compat-core/ignorePolicy.ts` 和原 `Parser/portableIgnore.ts`。一个目录复制过程共用一份规则快照，不逐个子项重复读规则文件。路径按目标工程相对路径判断，支持 Web/Android/Node，路径大小写保留。

新文件不再只识别 Lite 原有 md/markdown/txt 正则，而使用 Code 原允许类型：md、txt、json5、ojson、ojson5、rjson、rjson5、tjson5（参考扩展名设置仍可排除）。无扩展名资源也按 Code 规则处理；普通 json、markdown 后缀不会自动创建新身份，物理文件仍正常保存或复制。没有为 Lite 扩大或缩小 Code 的类型列表。

复制从未追踪的目录时，为允许的目录和子文件创建新身份；目标 `.gitignore` / `.ftignore` 排除的资源保持实际字节而不自动写入身份。`.wcignore` 继续只管统计相关口径，不改变基础追踪。显式覆盖已有追踪资源和复制已有身份的资源类型接续规则保持；显式批注／写作统计请求身份也保持独立入口，与 Code 的 FileTracker 过滤和 DataManager 显式调用的区分一致。

## Lite Editor 与 ANH Lite

- `services/workspaceSaveParticipants.ts` 提供通用保存参与机制：请求时捕获参与者及编辑快照，正文成功落盘后在同一写入队列执行扩展的后续事务。每次注册有独立身份，卸载／重新注册不会复活旧回调。
- `services/fileSaver.ts` 负责正文 I/O、冲突检查、文档保存通知和调用参与者；不再直接调用 ANH 数据库或写作统计。
- `anh/documentSave.ts` 捕获 ANH 编辑计数，使用 Code 追踪规则，并更新原 JSON/SQLite 身份和统计。扩展卸载时停止排队回调；执行中由提交前资格检查阻止旧扩展发布。正文若已保存则保持原文，并报告身份更新取消；编辑计数保留供明确重试，不伪造全流程成功。
- ANH boot 的贡献挂载注册保存参与者，卸载时释放。没有参与者时，普通正文仍可独立保存且不会因此创建 ANH 数据库。
- `services/workspacePaths.ts` 承担通用相对路径换算；旧 fileTracking 路径导出保留兼容。文件保存身份元数据使用 Code `createTrackedMetadata`，扩展名归一为小写并保留已有 UUID、历史和未知字段。

这是保存职责的拆分，尚不代表 Lite Editor 与 ANH Lite 已完成独立包发布；例如 store 的写作活动记录仍有 ANH 连接，后续继续迁移。

## 验证

全量 **80 个测试文件、826 项通过**，比上一批增加7项，使用 maxWorkers=2，保持默认超时与全部断言。定向文件事务／脚本文件系统／保存／保存安全共65项通过。最终仅调整旧 storage mock 的 Promise 写法修复 require-await，保存10项再次通过。

新增测试覆盖：两种原 Code 数据库重开 JSON5 资源身份；完整 Code 资源扩展类型；未跟踪目录复制发现和目标规则；普通编辑器无 ANH 保存；排队期间卸载再挂载；执行期间卸载取消发布；忽略活动不在规则移除后累计重放；大小写扩展名；正文实际字节与原数据库内容保留。原有159项 CodeWorkspace、脚本资源事务及统计回归也在全量中通过。

真实浏览器 `test/browser/trackingPolicy.html` 在9001建立一次性 OPFS 工程，用双 Monaco 实际输入中文，验证：保存原 Code 身份、JSON5/OJSON5 创建和复制、Git/FT/参考排除、原始内容不丢失；卸载 ANH 保存参与者后再次输入并保存，数据库快照完全不变；重新挂载后原 UUID 保留，SHA-256 与实际正文一致，分屏模型和 JSONC 注释保留。最终全部通过，warning/error 为0。截图父目录 `.tracking-policy-browser-final.jpg`。夹具直接挂载／卸载保存参与者，没有据此宣称完整生产扩展卸载 UI 已验收。

Lite vue-tsc、完整源码 lint、本批测试／浏览器夹具 lint 全部通过。SPA 生产构建和三个实际压缩 Worker（原01–06脚本／唯一QuickJS WASM与native返回及实际字节、角色搜索、写作计数）全部 exit0。详细日志在持续目标文档中。

## 仍待完成

Android APK／真机、输入法和原生 Git 本批未新增验收。原有 Web 创建竞争边界、资源整体预览／全局撤销、Notebook/Snippet、Typst 完整编译与字体、更多 Node/vscode/MCP、独立扩展分发继续留在持续目标内。本批没有提交或部署。
