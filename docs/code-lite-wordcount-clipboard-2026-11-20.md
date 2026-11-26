# Code / ANH Lite 原字数树剪贴板共享

本批将原 `AndreaNovelHelper.wordCount.copy`、`cut`、`paste` 的业务流程放入 Code 所属 `src/commands/portableWordCountClipboard.ts`。Code 原入口改为原生适配器的兼容导出，Lite 实际导入相同 ESM 产物。两端字数树开启标准多选；没有另造 Lite 剪贴板工程格式。

## 接续行为

- 复制读取已保存字节，沿用原 `_copy1`、`_copy2` 重名规则，原文件的未保存编辑保持不变。Lite 副本及递归子项使用新追踪 UUID，不继承原写作历史；Code 仍由原 FileTracker 发现新文件。
- 剪切使用标准重命名。Lite 原文件/目录及嵌套文件的 UUID、目录排序身份、子目录手动排序和脏标签页正文在目标路径接续。
- 目标目录启用手动排序时，Code 所属 `appendWordCountPasteOrder` 读取配置步长，排在全体兄弟项之后，包含视图中隐藏的项。剪切在重命名前对原身份设索引，复制在 Lite 新身份建立后设索引。
- 同一手势捕获当时的选择和调用节点，去重并移除已选目录内的子项；三个命令串行执行，立即触发复制/粘贴不会读取旧剪贴板。复制可重复粘贴，剪切仅保留失败项供重试。
- 不覆盖现有文件；拒绝目录粘贴到自身/子目录、根外路径、工作区根目录及内部数据库/排序/数据库设置修改。实际原生路径另检查符号链接和递归数量/深度。
- 扩展卸载或工作区退休后拒绝迟到操作。Lite 标准文件手势补上调用者会话检查，排队等待时退休也不能写入。

## 平台边界

Lite Editor 的 `WorkspaceFileOperation.metadata` 是通用、不解释内容的扩展贡献数据。ANH Lite 的事务参与者识别 Code 所属剪贴板标记，负责新身份、原排序文档与文件补偿。仍使用现有标准 will/did 文件事件和单个工作区写入门；没有在通用编辑器中嵌入 ANH 排序规则。

Code 原生复制使用真实 `workspace.fs.copy`，剪切使用真实 `WorkspaceEdit.renameFile` / `workspace.applyEdit`，排序使用原 manager 的提前准备候选。物理资源编辑与排序发布仍是两步：若文件已修改而排序发布遇到外部/活动模型冲突，保留物理结果和外部排序，报告“文件粘贴已完成，但排序保存失败”。共享流程将这种已移动的剪切项视为完成，避免重试已经不存在的源路径。

Lite 沿用现有文件/追踪库/排序补偿事务，排序保存失败时撤回新副本和新身份。JSON 与 SQLite 都实际覆盖。浏览器外部写入及真实 VS Code 事件调度仍受各平台原有能力约束，不声称跨外部程序的全局原子事务。

## 回归发现与修正

首轮原生测试漏提供 `vscode.WorkspaceEdit` 模拟，补齐为兼容核心的真实资源编辑类后10项原生测试通过。新增队列用例最初静态加载文档宿主，早于测试 store 初始化；改为测试完成初始化后加载，未修改生产生命周期以迁就夹具。

补强测试实际捕获 Code 共用树渲染器只在字数完成后添加剪刀的问题。剪切状态现在独立于字数占位状态，两端计算期间也显示剪刀与“已剪切 (待粘贴)”提示，并增加确定性的占位节点断言。

最终相关回归 **9 文件 / 202 项通过**，45.72s，Vitest `--maxWorkers=1`（`.clipboard-regression-final.log`）：

| 文件 | 用例数 |
| --- | ---: |
| wordCountTree | 55 |
| nativeWordCountOrderHost | 10 |
| wordCountOrder | 25 |
| workspaceFileOperations | 27 |
| workspaceEdit | 8 |
| codeApi | 46 |
| portableTreeDragAndDrop | 11 |
| anhExplorerOrder | 9 |
| codeTreeViews | 11 |

新增检查覆盖原重名命名、复制新身份与无历史、剪切目录及子项身份、隐藏项索引/配置步长、未保存正文、真实多选及父子项去重、部分失败剪切重试、递归粘贴拒绝、立即复制/粘贴串行、排序失败补偿、排队后卸载拒写、原生符号链接/脏排序/外部发布冲突，以及已移动剪切项不再重试。原生测试使用真实文件和原 manager，VS Code 传输及 tracker 时序为模拟；不等同于真实 Extension Host 界面验收。

Code 完整 tsc 通过（`.clipboard-code-types-final.log`）；Lite 完整 vue-tsc 补齐新增测试中已展开子节点的非空类型后通过（`.clipboard-lite-types-verified.log`），没有调整运行时断言。Code 本批 scoped lint 0 errors，58条警告均来自原 `activate.ts`，其余本批模块无警告（`.clipboard-code-lint-final.log`）；Lite 本批源文件、两份测试和 Quasar 配置 lint 无错误/警告（`.clipboard-lite-lint-final.log`）。共享 preview 已在剪切显示修正后重新构建通过（Code `.clipboard-core-build-cuts-final.log`）。

最终 SPA 生产构建退出0，明确 `Build succeeded`（`.clipboard-spa-build-final.log`）。依次执行实际 emitted 产物检查，全部退出0：`.clipboard-count-worker-final.log` 覆盖未保存缓冲区、完整汉字、长文、ASCII/标点/空文本、角色叙述及非法角色回退；`.clipboard-role-worker-final.log` 覆盖NFC范围、扩展键、正则和重建词过滤；`.clipboard-script-worker-final.log` 验证原01–07样例、模块状态、注册、文档读写及异步文件操作的返回和精确字节与native Node一致。保留原浏览器Node externalization、依赖数据和大chunk提示。

两仓本批已跟踪文件 `git diff --check` 通过；activate仅有Git的LF/CRLF转换提示。全程没有开启开发服务，重型检查逐项运行、BelowNormal优先级，Vitest单worker。最终核实项目开发/构建/测试/产物验证进程为0，可用内存约12.34GB。本批202项为相关回归，不称为全仓全平台验收。

## 继续事项

相邻新建、完整原生启动快照/扫描队列、Lite GitGuard 持久缓存复用和独立扩展分发仍待继续。没有新增 Android Java/APK、真机或 Code Extension Host 手动验收，没有提交或部署，完整持续目标保持 active。

下一批源码入口已核对：Code `activate.ts` 的 `createNewFile` / `createNewFolder` 与 `insertFileAbove` / `insertFileBelow` / `insertFolderAbove` / `insertFolderBelow` 仍为内联原生流程，Lite `wordCountTree.ts` 另有普通新建实现。需要将六个命令一起收敛到 Code 所属共享控制器，并让两端宿主承担创建/身份/排序发布；不能只在 Lite 重写四个相邻菜单。原流程还包含新文件追踪和延迟路径键升级，移植时须以可验证的生命周期处理接替失控的延迟任务。
