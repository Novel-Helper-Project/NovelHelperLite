# 普通工程文件监听与同源资源刷新

本批接续 ANH Core → ANH Lite 的持续目标。此前 `workspace.createFileSystemWatcher` 只能监听扩展注册的 FileSystemProvider，现在也能监听用户打开的实际 Web／Node／Android 工程，不增加私有镜像或另一套工程格式。

## 归属与平台实现

| 层 | 本批职责 |
| --- | --- |
| Lite Editor | 标准 FileSystemWatcher 事件、GlobPattern／RelativePattern、平台信号、磁盘快照、工作区生命周期 |
| Code 所属共享源码 | `src/utils/watchResourceChanges.ts` 的刷新去抖／串行化／配置重绑；`PortableObsidianProjectIndex` 的缓存与查询规则 |
| ANH Lite | 用标准 API 把原脚本树、脚本贡献、Typst 模板、Obsidian 标签索引接到监听上 |

Node 使用真实 `fs.watch({ recursive: true })`。Android 物理目录使用新注册的 Capacitor `NativeWorkspaceWatch` 插件，由系统 `FileObserver` 监听目录树，目录增删／移动后调整订阅，桥销毁时关闭全部 observer。原生 Git 与监听共用物理路径解析，保留原先的 Capacitor 目录映射。

Web 使用 File System Access／OPFS 的真实目录和 stat 信息，每 1.5 秒对照快照；SAF、非 Android 或原生插件不可用时同样退回扫描。原生监听成功后以事件触发扫描，每 10 秒补漏；不声称 SAF URI 可以直接交给 FileObserver。事件是扫描提示，实际磁盘快照决定创建／修改／删除，避免把过期原生通知当作当前事实。

## API 与所有权

- 保留虚拟 FileSystemProvider 监听，普通工程支持三种标准事件、三个 ignore 标志、相对目录／字符串 glob、花括号与点文件；RelativePattern 受当前工作区授权范围约束。
- 初始扫描建立基线，不向现有文件批量发 create；尚未创建的目标目录及其删除后重建均可接续。
- 同工作区的多份监听共享一个递归原生订阅，各自维护 glob 快照。最后一个监听释放后关闭原生订阅；迟到启动成功的原生订阅也会关闭。
- 按 rootEntry 对象和 workspaceId 同步退休。即使同一事件循环内离开再返回原 root／id，旧监听也不会恢复；迟到扫描不得投递。
- 文件改为目录时先 delete 再 create；目录移动产生对应子资源事件；不沿 Node 目录链接扫描外部目录。
- 权限或超限扫描失败保留整个最后成功基线，不制造删除。单次最多 20000 个条目、64 层目录，原生 observer 最多 4096 个目录，原生路径提示有界。
- 普通文本变化只发资源事件，不直接更改 Monaco 内容，因此 dirty 缓冲区不受监听覆盖。原生精确路径提示可以识别 size／mtime 不变的写入；纯 Web 扫描依赖平台提供的元数据，不保证识别人为保持 size／mtime 的改写。

ANH 扩展引导同时观察 rootEntry 和 workspaceId，串行并合并重激活；异步创建上下文时检查工程身份，避免把上一工程的 memento 绑定到新工程。脚本目录和外部模板目录变更会释放旧 watcher，再绑定新配置路径。

## 同源模块接续

Code 原生脚本视图和 Typst TemplateRegistry 也已改为使用同一个 `watchResourceChanges`。Lite 脚本通过原有控制器比较保存源码，仅变化时重建 Worker 贡献；模板沿用原发现／渲染规则；Obsidian 沿用原缓存 schema，监听正文与 ignore 文件后使索引失效。

全量回归实际暴露了编辑器通知与 OS 通知先后到达时的共享索引竞态。已在 Code 所属 `PortableObsidianProjectIndex.ensureReady` 修复：被新 revision 打断的查询继续等当前重建，多个查询共享任务，强制刷新意图不被其他调用丢失；持续写入时有界重试，退休后不再发布缓存。Code 和 Lite 同获修复。

## 验证与限制

新增真实临时磁盘扫描、标准 watcher、真实 Node OS 回调、Android 插件桥、共享调度、模板发现与索引并发测试。浏览器夹具直接用 OPFS 原始句柄新增／修改／删除脚本与模板，不经过 `workspace.fs` 或粗粒度 DOM 通知：实际观察 V1 → V2、模板出现／消失，未保存正文保留，磁盘原正文和 JSONC 注释不变，卸载后贡献为 0，console warning／error 为 0。

截图在父目录 `.watch-browser-live.jpg`、`.watch-browser-disposed.jpg`。Java 插件已用真实 Android 35 SDK 和现有 Capacitor 类库、JDK 21 的 javac 成功编译；Gradle wrapper 下载超时，离线替代构建也缺依赖，因此没有宣称 APK 已通过。ADB 没有连接设备，真机 FileObserver 行为仍待验收。

全量自动化／生产构建结果追加在持续目标记录。完整 Typst 编译与字体、同步 Node／MCP／完整脚本 vscode API、文件身份事务的删除／复制／重命名、独立扩展发布、APK／真机仍是后续工作。未提交或部署，持续目标继续 active。

最终自动化为 **77 文件、727 项全量通过**，新增 29 项；两端类型、Lite 全量源码 lint、Code scoped lint、本批测试与夹具 lint 均通过。生产产物结果见持续目标记录。

最终 SPA 生产构建及三个实际 Worker 产物执行检查全部通过，包含原样脚本 01–05 的原生文件结果对比。对应日志以父目录 `.watch-build-final.log`、`.watch-script-worker.log`、`.watch-role-worker.log`、`.watch-count-worker.log` 保存。
