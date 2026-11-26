# Code / ANH Lite 共享写作树与计数回写（2026-11-20）

本批把原 Code WordCountProvider 的树节点、渲染、文件缓存决策和目录聚合提取为 Code 所属共享源码，并实际接入 ANH Lite。原生 Code 同时改用这些函数。不是另写一套 Lite 字数算法，也尚未整体迁入原 Provider 的全部启动扫描、快照和队列。

## 源码与平台边界

- `andrea-novel-helper/src/Provider/view/portableWordCountTree.ts`：原 WordCountItem / NewItemNode、显示单位、格式化、getChildren、aggregateWordCountFolder 和 getOrCalculateWordCountFileStats。保留原章节排序、参考文件、资源目录标记、大文件估算和原配置；节点在异步读取结束且会话仍有效时发布。
- 原 `wordCountProvider.ts` 以 Node 文件、tracker、GitGuard 和 counter 适配共享函数，保留原生启动流程。异步统计元数据更新真正等待完成；Git 校验异常重新精算，旧内存计数的后台重算显式强制。
- `portableWordCountProvider.ts` 提供异步宿主控制器，四个文件一批、原大文件估算后串行精算、刷新代次和取消、子树强制重算、完整目录汇总、原展开状态 key。精算失败保留可识别的估算状态，不发布假零。
- Lite Editor 继续提供标准 TreeView / Code 命令与文件事务平台；`NovelHelperLite/src/anh/wordCountTree.ts` 是 ANH 扩展适配，注册原 `wordCountExplorer`，注入平台异步 FS、原 JSON/SQLite 数据库和 Worker。

原 Code 文件编码探测也抽入 `compat-core/writingFileEncoding.ts`，原生端注入 iconv-lite，Lite 注入 TextDecoder。角色文件名识别和叙述字段提取抽入 `compat-core/roleFileWordCount.ts`，原生计数、Lite Worker 和协作降级共用。角色库排除 UUID、颜色、样式、正则等元数据；非法或非数组 JSON5 沿用原文回退。GBK 角色库现在和普通正文共用编码探测。

无 BOM 的 UTF-16 仍是原 Code 基于 ASCII/零字节比例的启发式；短且含 emoji 的样本可能无法识别。两端共用原规则，本批不承诺自动识别任意无 BOM 编码，也不改变正文磁盘编码。

## 接入与命令

Lite 扩展激活时注册共享写作树。工作区切换、离开再返回和卸载会退休旧计数与命令；原 Git 完成、文件变动、配置和排序事件触发刷新。内部数据库写入不反复触发计数扫描。

贡献清单生成器现保留原 Code 的全部 view/title、view/item/context 和 views 元数据，取消过去仅保留脚本树的过滤。写作树名称来自原清单；通用菜单宿主按原 when/contextValue 解析，仅显示真实注册的命令。未移植的删除/剪贴板等命令不会出现无效菜单。Vue 预构建明确排除带 vscode API 的新共享 ESM 入口，沿用宿主适配器。

已接入原命令 ID：refreshWordCount、wordCount.forceRecountAll、wordCount.forceRecountHere、wordCount.rescanResourceFilesInFolder、wordCount.toggleManualOrdering、wordCount.createNewFile、wordCount.createNewFolder、openFileWithDefault。新建走已有 WorkspaceEdit 文件事务及 ANH 身份/排序参与者，拖放用原 MIME 和共享控制器，等待排序事务真正完成。保存目录排序时包含隐藏项目，避免可见子集覆盖原顺序。

`.wcignore` 和 `.gitignore` 使用原忽略规则；和 FileTracker 的 `.ftignore` 策略分开。规则文件保持可见但不计入总数。资源目录使用原 `externalFolder.markerKeywords` 配置。Windows 盘符与 UNC 的 URI 大小写兼容，POSIX 路径保持严格边界。

## 同一工作区计数缓存

Lite 保存正文时原 trackDocument 更新 SHA-256 / mtime / size；若字节哈希改变，同一 metadata 的旧 wordCountStats 立即失效，防止回到 Code 后把旧计数当作新缓存。相同内容再次保存保留精算缓存。

树计数捕获字节和前后 stat，并再次读取逐字节校验。只有本次精算完成的结果才进入可选 persistCounts 宿主；估算不写入原数据库。

回写流程使用已有 updateTrackingDatabase 串行事务：

1. 只选择已跟踪、metadata 的 hash / mtime / size 与计数结果一致的文件，不创建新 UUID。
2. 事务内重读原 pathMappings 和 metadata，重验身份字段，再读取源字节校验 SHA-256。
3. 工作区/计数代次退休、数据库或设置缓冲区有未保存修改/只读时拒绝回写。
4. 仅更新 wordCountStats 和相关时间字段；原写作历史、未知扩展字段、路径映射和后端格式保留。写入失败报告错误，树仍可显示本次内存精算结果。

两种原后端继续是 `novel-helper/.anh-fsdb` JSON shards 和 tracking.db SQLite，兼容旧 file-tracking.json 读取；没有新增 Lite 私有工程文件。这里的校验与应用内串行化不等同于外部进程原子比较交换或断电事务。

## 验证与保留事项

专项 9 文件 **123 项通过**（30.31s，`.writing-tree-tests-complete.log`，maxWorkers=1）：原树20项、编码/角色计数15项、共享排序23项、Explorer贡献9项、原拖放11项、大文档4项、原文件事务27项、正文追踪保存11项、保存保护3项。写作树覆盖真实 JSON/SQLite 身份、新建、目录完整顺序、子树重算、会话退休、源字节变化拒写、脏数据库保护及历史/扩展字段保留。

补齐原清单后的专项 2 文件 **66 项通过**（15.55s，`.writing-tree-menu-tests.log`）：树20项和Code API46项，包含原菜单按视图/文件/目录筛选、未注册命令隐藏以及中文视图名。与上述组合合计覆盖10文件169个不同用例，不把重复运行的树测试另计一次。Code API 旧激活夹具保留缺少可选 ANH host 命令的预期日志，断言全部通过。

共享 Core / preview 构建通过（`.writing-tree-core-types-complete.log`、`.writing-tree-core-build-complete.log`、`.writing-tree-menu-core-types.log`）；最终 Code 完整编译和本批 scoped lint 零错误/警告（`.writing-tree-code-types-verified.log`、`.writing-tree-code-lint-verified.log`）。最后清单接入发现 exactOptionalPropertyTypes 不允许给 TreeView.title 显式赋 undefined，已改为有名称才赋值。最终 Lite 完整 vue-tsc 与本批源码/测试/Quasar配置 lint 均通过（`.writing-tree-lite-types-release.log`、`.writing-tree-lite-lint-complete.log`、`.writing-tree-lite-lint-release.log`），零错误/警告。

最终 SPA 生产构建明确 `Build succeeded`（`.writing-tree-spa-build-release.log`，输出 `dist/spa`）。三个实际产物门禁全部通过：

- `.writing-tree-count-worker.log`：真实 writingCount Worker，包含未保存缓冲区、长文、扩展汉字、ASCII/标点/空文本、角色叙述字段与非法角色 JSON5 回退。
- `.writing-tree-role-worker.log`：真实角色搜索 Worker，NFC 范围、扩展键、正则和重建词过滤。
- `.writing-tree-script-worker.log`：真实脚本 Worker 和 emitted WASM，原01–07样例、模块状态、命令注册、文档读写与异步文件/资源操作，对比原生 Node 返回及精确字节。

构建保留既有 Node 平台适配的浏览器 externalization、大 chunk 和依赖数据提示。没有启动预览服务器，重型验证逐项运行，Vitest为单 worker；最后查明项目 Quasar/Vitest/类型/lint/Worker验证进程全部退出，系统可用内存约12.7GB。首份构建成功后，为补齐原视图菜单重建了最终产物，没有并行重复启动构建。两仓本批已跟踪文件 diff --check 通过。

早期101项、中间107项及保存专项日志保留。强化编码夹具的独立预期后，发现原启发式不识别短混合 emoji 的无 BOM UTF-16，最终无 BOM fixture 使用符合原探测条件的 ASCII 主导正文，并保留上述编码边界说明；没有为通过测试另改 Lite 编码规则。首次角色提示参数/Windows盘符/宿主夹具错误及测试lint问题也已修正。未重跑前批108文件全量，不把专项结果称为全量验收。

原 native Provider 的启动快照、GitGuard 持久缓存重用、完整调度队列和其余上下文命令仍待继续。当前 portable 控制器明确关闭持久缓存信任，重新精算；本批安全回写让 Code 可读取新结果，但不冒充已移植 Lite GitGuard。

本批没有新 Android Java/APK、真机或 Code Extension Host 手动界面验收，没有部署或整体提交。持续目标保持 active，独立扩展分发与其余平台 API 移植继续待办。
