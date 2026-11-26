# Code / ANH Lite 字数树新建命令共享

本批将 Code `activate.ts` 中普通新建及相邻新建的六个处理器，提取到 Code 所属 `src/commands/portableWordCountCreate.ts`。原生 Code 与 ANH Lite 实际运行同一控制器，保留原命令 ID、Markdown/Text 格式选择、名称输入和新文件打开行为：

- `AndreaNovelHelper.wordCount.createNewFile`
- `AndreaNovelHelper.wordCount.createNewFolder`
- `AndreaNovelHelper.wordCount.insertFileAbove`
- `AndreaNovelHelper.wordCount.insertFileBelow`
- `AndreaNovelHelper.wordCount.insertFolderAbove`
- `AndreaNovelHelper.wordCount.insertFolderBelow`

Lite 原普通新建实现已移除，Code 原内联处理器及500/1500ms路径键升级定时器已移除。树尾 `NewItemNode.baseDir`、普通资源 URI 与命令面板默认根目录仍可使用。拒绝非法名称、覆盖、根外路径、非目录目标、已消失的参照项及涉及内部数据库/排序/后端设置的修改；输入和排队期间工作区退休也不会进入写入。

## 共享排序与身份

Code 所属 `src/compat-core/wordCountCreate.ts` 负责相邻位置参数、完整目录排序和索引分配。两端都枚举全体子项，包含视图隐藏的文件/目录，并使用原 `compareManualOrder` 比较器；保留原文件夹优先分组。普通新建按配置步长排在末尾，相邻新建使用原上/下界索引分配。

相邻边界尚未设置索引时先按当前完整顺序补齐；过密索引使用原 `allocateBetweenWithResequence`，尊重原 `autoResequence` 设置。修正原流程在视图过滤或两个整数索引之间无空隙时可能放错位置的问题。没有改成 Lite 专属顺序文件；仍写 Code 原 v3 `wordcount-order.json`，保留现有文件 UUID、目录排序 UUID 和未知字段。

关闭自动重排时，10/11这样的紧密边界使用原格式支持的10.5，不改变两侧索引。如果边界相同或浮点精度已无法容纳中间值，明确报错，由原生预检/Lite补偿阻止错误排序发布。

Lite Editor 透传通用文件操作贡献数据并运行标准 will/did 文件事件与工作区串行门。ANH Lite 参与者解析 Code 所属位置参数，在既有文件/追踪数据库/排序补偿事务中创建身份后赋索引。事务暴露原模型的临时 kind 表，确保被 `.ftignore` 排除、不进入追踪库的新目录仍使用目录排序 UUID。排序保存失败时撤回新文件/目录和新身份。

Code 原生文件通过真实 `WorkspaceEdit.createFile` 创建，目录通过 Node 排他 `mkdir` 创建，保留原目录文件监听行为。新文件立即等待原 tracker 的 `handleFileCreated`，原 manager 的准备候选在提交前按实际新身份升级键，替代延迟定时器；tracker尚无UUID时仍保留Code原路径键及后续迁移能力。新目录按已存在的实际目录绑定排序UUID。

原生资源创建、tracker更新与排序发布仍是多步。如果资源已经创建、随后身份/排序保存失败，保留物理结果和外部排序，明确报告“文件已创建，但身份或排序保存失败”。不声称全局原子事务，也没有在失败时删除可能已有外部写入的新文件。

## 验证记录

初轮适配测试发现 Lite 新参与者漏导入 `orderPathKey`，已补齐；原生断言误将既有未追踪文件的合法路径索引也判为失败，改为仅检查本次新文件路径键确实升级到新UUID。共享位置算法另修正为仅在实际邻接边界未索引时补齐，避免因无关未索引项重排全目录。失败日志保留。

随后两文件 **80项通过**（`.create-adapter-tests-verified.log`），补强忽略目录和未索引参照项后，相关回归 **9文件217项通过**，47.91s，Vitest `--maxWorkers=1`（`.create-regression-final.log`）。包含字数树67项、原生宿主13项，以及原排序、文件事务、WorkspaceEdit、Code API、拖放、Explorer排序和TreeView回归。

新增覆盖六个原命令、全体隐藏邻项/配置步长、紧密索引自动重排、未索引参照项、文件新UUID与目录排序身份、忽略目录策略、标准文件事件、名称/覆盖/失效参照项拒绝、工作区排队后退休、原生符号链接/脏排序/refused apply/外部发布冲突，以及Lite两种数据库的创建失败补偿。原生使用真实临时文件和原 manager，VS Code 传输及 tracker 调度由测试模拟；不等同于真实 Extension Host 界面验收。

Code 完整类型检查通过（`.create-code-types-final.log`），本批Code lint 0 errors，58条既有warnings均来自原activate，其余本批模块无警告（`.create-code-lint-final.log`）。共享Core和preview构建通过（Code `.create-core-types-verified.log`、`.create-core-build-verified.log`）。

关闭自动重排的分数索引及补偿失败原因断言补强后，两文件80项再次通过，34.73s（`.create-adapter-tests-final.log`），共享Core/preview按最终源码重新构建通过（Code `.create-core-types-final.log`、`.create-core-build-final.log`）。Lite完整vue-tsc已通过（`.create-lite-types-final.log`）；后续生产构建还运行项目原vue-tsc/eslint门禁。

最终本批Code新增模块和原manager lint无错误/警告（Code `.create-code-lint-verified.log`）；Lite清除旧新建函数遗留的未使用导入后，相关源码、测试和Quasar配置lint无错误/警告（`.create-lite-lint-verified.log`）。

最终SPA生产构建明确 `Build succeeded`、退出0（`.create-spa-build-final.log`），包含原项目vue-tsc/eslint检查。实际emitted产物门禁依次运行并全部退出0：`.create-count-worker-final.log` 验证未保存缓冲区、完整汉字/长文/ASCII/标点/空文本及角色叙述和非法角色回退；`.create-role-worker-final.log` 验证NFC范围、扩展键、正则和重建词过滤；`.create-script-worker-final.log` 验证原01–07样例、模块状态、注册、文档读写及异步文件操作的返回和精确字节与native Node一致。保留原浏览器Node externalization、依赖数据和大chunk提示。

两仓本批已跟踪文件diff --check通过，新建共享/原生源码另检查无行尾空白、均有末尾换行。全程没有启动开发服务，重型检查逐项运行、BelowNormal优先级，Vitest单worker。最终项目开发/构建/测试/产物验证进程为0，系统可用内存约11.96GB。217项为相关回归，后续80项是其中两文件的补强复验，不能相加为297项，也不代表全仓全平台验收。

## 继续事项

完整原生启动快照/扫描队列、资源重扫实际控制器、Lite GitGuard持久缓存复用、其他平台API及独立扩展分发继续待办，完整持续目标保持active。本批不代表新增Android APK/真机或真实Code Extension Host验收，没有提交或部署。

下一批入口已核对：Code `WordCountProvider.scanResourceMarkerFiles` / `rescanResourceFilesInFolder` 和 `activate.ts` 的重扫命令还与Node同步扫描、`loadRoles(true)`及装饰刷新耦合；Lite同ID目前仅刷新portable字数树。需要将实际重扫/提示/角色重载流程提取为Code共用控制器，并与现有portable资源标记发现收敛，不能将简单树刷新视作已移植完整重扫。
