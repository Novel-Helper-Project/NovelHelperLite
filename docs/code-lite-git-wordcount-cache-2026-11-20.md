# Code / Lite GitGuard 与字数缓存接续

本批将 Code 的 Git 基线策略和持久字数缓存验证提取为 Code 所属源码，ANH Lite 使用平台 Git 状态与同一验证器。仍读写原追踪数据库，Lite Editor 只提供平台文件与编辑器能力，ANH 规则留在 Code / ANH 层。

## 共用行为

`andrea-novel-helper/src/compat-core/wordCountCache.ts` 定义原 HEAD / INDEX / WORKTREE 基线策略，以及缓存内容绑定验证。原 `GitGuard.shouldCountByGitOnly()` 返回 true 表示需要重算，不能据此采用旧字数；旧共享文件计数路径的反向判断已移除。

原 `FileMetadata` 增加可选 `wordCountStatsHash` 和 `wordCountStatsExtension`，分别记录计数源字节的 SHA256 与计数模式对应的扩展名。字段由 Code 定义，存入 JSON 分片原 metadata，或 SQLite 原 `file_metadata.data` JSON 对象；没有新增 SQL 表、数据库格式或 Lite 专用缓存文件。原 JSON / SQLite 后端仍可重新打开同一 UUID、写作历史与未知字段。

只有 Git 判定无需重算、绑定 hash 与当前 metadata.hash 一致、扩展一致、size / mtime 一致、所有统计值有效时，才继续读取真实源字节的 SHA256 并复查 stat。Git / 磁盘错误使缓存失去采用资格；取消或工作区退休仍抛出，不能被当作普通缓存未命中吞掉。异步读期间 metadata、统计引用、统计值、扩展、hash、size / mtime 改变也拒绝采用。

没有绑定信息的旧记录先重算一次，再将结果绑定到同一 metadata；保留 UUID、写作历史和未知字段。没有仓库或 Git 状态无法确定时仍进行真实计数。相同内容被改为角色文件扩展时也不能采用原普通正文计数。

## 两端接入

- Code 原文件计数、目录聚合、启动快照恢复、批量预取、抽样校验和异步计数通过同一验证器采用持久缓存。抽样校验明确强制新算；原生元数据查询只在真实 hash / stat 匹配时保留身份信息，未验证的字数不能跟随该查询返回。
- ANH Lite 的写作树 prepare 获取当前真实 Git 状态；同一刷新代次共享状态快照，每次采用持久计数仍核对真实字节。原强制重算全部 / 当前文件 / 当前子树命令跳过持久缓存，父目录聚合也遵守文件级强制标记。
- Code 与 Lite 的正文 hash 更新会清除旧字数和绑定字段。新结果只有其源 hash 仍等于当前 metadata.hash 时才能写回。即使字数数值未变，新增绑定也必须保存。恢复文件身份时只保留与源 hash 和扩展仍一致的已绑定字数。
- Code Worker 与主线程回退都用原通用 / 角色计数核心；计数前后核对源 hash 和 stat，不把计算期间变化的内容绑定到一个结果。VS Code 传输位于独立的 `nativeWordCountCache.ts`，原生计数 Worker 加载的 `verifiedWordCountCache.ts` 不需要 VS Code 运行时。

平台 Git 适配使用既有实现：Android 调用已有 NativeGit / JGit status，并先解析 Capacitor 的实际本地工作区；浏览器通过现有 `createWebGitFilesystem` 与 isomorphic-git 查询实际目录的 HEAD / index / worktree；Node 使用原生 Git CLI 读取 HEAD、暂存区与未追踪路径。浏览器适配是 JavaScript Git，实现没有新增 WASM；Android 本批没有新增 Java 桥或 APK。Android 路径大小写保留，Windows Node 匹配遵循平台大小写规则。无法读取 HEAD 的初始仓库保守重算。

原生 GitGuard 的仓库回退匹配同时修正目录边界、嵌套仓库优先级与平台大小写，避免将相似前缀的兄弟目录误判为干净仓库。

## Worker 退出与资源

实际原生 Worker 退出验证发现旧池在主动 terminate 后仍安排重启，error 与 exit 还各有一个重启定时器。现在关闭先退休会话，清理待处理任务并禁止迟到结果；移除这两个重启定时器。异常 Worker 从池移除，其任务回退真实计数，后续新请求才按需重建，不会自行循环拉起。

缓存 Worker 的 error / exit 会拒绝尚未完成的读取和 ready 等待；停用也终止 ready 等待。旧会话任务不会在新上下文中启动回退读取。强制重算使用独立的并发去重键，不能接续一个允许采用缓存的普通请求。

## 验证记录

相关回归已通过 **13 文件 / 255 项**，97.88s，日志 `.git-cache-regression-final.log`。覆盖两种数据库实际 Git 工程的干净缓存重开、修改 / 暂存 / 未追踪文件、假定未变文件的真实 hash、旧绑定一次性升级、文件 / 子树 / 全部强制重算；原生数据库绑定、内容更新失效与过期结果拒写；共享基线、取消、异常、metadata / 文件竞争；真实浏览器目录、Android 桥、原生 GitGuard 与编译后原生 Worker。排序、保存、数据库读取、资源重扫与编码 / 角色计数也在该回归范围。

关闭后不重启的用例使用真实编译 Worker，等待超过原 800 / 1000ms 重启间隔，并验证显式重新启用可继续计数。最终受影响专项 **3 文件 / 44 项通过**，5.29s，日志 `.git-cache-lifecycle-final.log`，包含新增实际缓存 / 计数 Worker 启动失败用例。该轮覆盖前一轮43项并新增1项，两轮合计覆盖256个不同用例，不能将255与44直接相加。

Code 最终完整编译 `.git-cache-code-compile-last.log`、Lite 完整 vue-tsc `.git-cache-lite-types-verified.log`、两端本批源码及测试 lint `.git-cache-code-lint-last.log` / `.git-cache-lite-lint-final.log` 全部通过，lint零错误/警告；共享 Core / preview 构建 `.git-cache-core-build-final.log` / `.git-cache-preview-build-final.log` 通过。两仓本批路径 git diff --check 通过，新文件另检查无行尾空白且保留末尾换行。

首轮真实 Git 工程用例的 TreeView 未完整关闭即重复注册、以及对 JSON 不存在字段与 undefined 的断言差异已修正；重新运行 6 文件 164 项通过。完整类型检查发现测试夹具的联合函数赋值错误，随后修正；lint 发现的测试 receiver / 异步契约和错误包装已修正。原生 Worker 首次退出测试暴露并推动修复上述重启问题，未通过跳过实际 Worker 来隐藏。

本批不等同完整原生 Provider 启动扫描 / 队列移植，也不是完整 VS Code Git API 仿真；Git 状态按刷新代次读取。Android 测试验证现有桥接调用和负载边界，没有新增 APK / 真机验收；原生 Node / Worker 验证不等同真实 Extension Host 界面验收。独立扩展分发和其他平台 API 继续推进，完整持续目标保持 active。没有提交或部署。


最终 SPA 生产构建退出0并明确 Build succeeded（`.git-cache-spa-build-final.log`），包括项目原完整类型 / 源码 lint 门禁。原依赖数据陈旧、Node 浏览器 externalization 和大 chunk 提示保留；这些提示没有被当成运行时验证。随后串行执行实际 emitted 写作计数、角色搜索、脚本 / WASM 三个产物门禁，全部退出0：`.git-cache-count-worker-final.log`、`.git-cache-role-worker-final.log`、`.git-cache-script-worker-final.log`。覆盖未保存缓冲区、原角色叙述与错误回退、NFC / 扩展键 / 正则，以及原脚本01–07、异步文档 / 文件操作与native Node精确字节一致。

全程未启动 dev / preview 服务，命令以 BelowNormal 运行，重型检查串行、Vitest单worker。构建期间仅一个项目构建进程；最终项目开发 / 编译 / 测试 / 产物检查进程0，系统可用内存以 `.git-cache-process-final.log` 为准。无提交 / 部署，完整持续目标保持 active。
