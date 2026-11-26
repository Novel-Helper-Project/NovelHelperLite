# Code / ANH Lite 共用字数树排序命令

本批将 Code 字数树原来的七个内联排序命令移入 Code 所属 `src/commands/portableWordCountOrderCommands.ts`。原生入口和 ANH Lite 实际注册同一个模块，沿用原命令 ID、标准 vscode 提示和原 `wordcount-order.json`，没有新增 Lite 私有排序格式。Lite Editor 提供命令、QuickInput、文件和树视图 API；ANH 身份与排序策略仍由 ANH 宿主负责。

## 七个原命令

以下 ID 均以 `AndreaNovelHelper.wordCount.` 开头：

| 后缀 | 行为 |
| --- | --- |
| toggleManualOrdering | 切换目标目录的手动排序 |
| enableManualOrdering | 启用并按自动章节顺序生成索引；已启用时不重排 |
| disableManualOrdering | 关闭手动排序，保留原索引 |
| generateIndexFromName | 使用原名称数字提取规则生成单项索引 |
| clearIndex | 清除目标索引 |
| setIndexManual | 显示原输入框，验证有限数字后保存 |
| bulkGenerateIndices | 启用手动排序，并以固定步长 10 重建目录索引 |

普通启用通过原 `rewriteSequential` 使用配置中的 step；批量命令保留原固定步长 10。名称数字提取继续采用原 `/\d{1,6}/`，没有将中文数字解析混入该命令。两端批量枚举都改用原 Code 章节排序器，使结果不再取决于各平台的原始目录枚举顺序；这是相对于旧原生 bulk 实现的明确行为调整。

目录操作包含所有直接子项，包括树视图隐藏的文件。宿主在编辑事务内重新核对完整子项集合，拒绝枚举后有增删的目录，避免用可见或过期子集发布索引。相同数量但不同文件也会被拒绝。切换工作区、离开后返回和卸载会退休旧命令，迟到输入或确认不能继续写入。

## 原生与 Lite 发布

Code 新增 `nativeWordCountOrderCommands.ts`，只在该宿主使用 Node 文件 API。原 `WordCountOrderManager.edit` 先冲刷先前待保存编辑，核对磁盘基线，再在脱离活动内存的候选模型上执行命令；成功发布文件后才接纳候选状态。候选回调异常、外部改写、会话退休或落盘失败保留原活动状态。原 debounce、同步 flush 和退出清理保持。

ANH Lite 新增 `editAnhWordCountOrder`，原 Explorer 排序与七个命令都走相同工作区串行门和 `ProjectTextTransaction`。读取原 JSON/SQLite 追踪快照来绑定文件/目录身份，应用原配置，等待校验和文件发布后才刷新 Explorer 与写作树。无语义变化只核对事务，不重写文件。原生检查 dirty 的排序文档，Lite 检查未保存或只读的排序缓冲区。

共享模型修正 Windows/UNC 的根路径拼写：Monaco 的 URI.fsPath 会小写盘符，绝对路径在当前根内时按已记录根路径的拼写序列化，避免重新载入时来回重写。POSIX 仍严格区分大小写，根外绝对路径不被改绑。原 v1/v2/v3 升级、v3 UUID/路径键、未知字段和跨设备根重绑定继续沿用，不提高格式版本。

共享宿主接口只暴露所需的模型方法，避免 CJS Core 与 preview ESM 的私有类成员身份不同导致类型不兼容。新的 preview 导出 `word-count-order-commands` 解析到 Lite 的 vscode 适配器，Quasar 预构建排除该入口。

## 已核实证据

专项回归 **7 文件 / 147 项通过**，34.83s，Vitest `--maxWorkers=1`（`.order-commands-tests-verified.log`）：写作树26项、排序模型25项、Explorer排序9项、原拖放11项、工作区文件操作27项、Code API46项、原生排序宿主3项。覆盖两种数据库、七个原命令、配置步长和固定步长、隐藏项、原 UUID/未知字段、无操作不重写、非法输入、脏缓冲区、迟到输入、目录变化拒写和候选发布失败。Code API 激活夹具的缺少可选 host 命令日志保留，断言通过。

共享 Core 类型与 preview 构建通过（`.order-commands-core-types-final.log`、`.order-commands-core-build-verified.log`）。Code 完整 tsc 和本批 scoped lint 退出0（`.order-commands-code-types.log`、`.order-commands-code-lint.log`）；lint 为0 errors、58条既有风格 warnings，没有整文件格式化原 activate。

初轮测试揭示 Windows 根拼写造成的无操作重写，已修正；随后原拖放测试的原始序列化路径预期改为根路径拼写，公共 URI 路径查询仍继续验证。第一次本批 Lite lint 发现测试中未绑定方法类型与未等待调用，完整类型检查发现测试把 URI 构造器当作类型使用，已分别修正为 this:void、await 和标准 vscode.Uri。失败日志保留，最终验证另记。

最终 Lite 完整 vue-tsc 退出0（`.order-commands-lite-types-final.log`）。本批 Lite 源码、测试与 Quasar 配置 lint 零错误/警告（`.order-commands-lite-lint-verified.log`），最后类型修正后的原生测试文件再单独 lint 退出0（`.order-commands-native-test-lint-final.log`）。两份改过测试调用/类型的文件再次执行，**2 文件 / 14 项通过**，2.92s（`.order-commands-test-fixtures-final.log`）；这是上述147项中的复验，不累计成161项，也未重新运行前批全量。

最终 SPA 生产构建退出0并明确 `Build succeeded`（`.order-commands-spa-build-final.log`），三个实际构建产物门禁顺序执行且全部退出0：

- `.order-commands-count-worker-final.log`：计数 Worker 验证未保存缓冲区、完整汉字范围、长文、ASCII/标点/空文本、Code角色叙述字段及非法角色回退。
- `.order-commands-role-worker-final.log`：角色搜索 Worker 验证 NFC 范围、扩展键、正则和重建词过滤。
- `.order-commands-script-worker-final.log`：脚本 Worker 和实际 emitted WASM 执行原01–07样例，模块状态、命令注册、文档保存和异步文件/资源操作与 native Node 输出及精确字节一致。

构建保留既有 Node 平台适配的浏览器 externalization、依赖数据和大 chunk 提示。两仓本批已跟踪文件 `git diff --check` 退出0；activate 仅有 Git 的 LF/CRLF 转换提示，没有整文件格式化。此次不启动预览服务，重型检查逐项运行，构建进程降为 BelowNormal 优先级。所有检查结束后核实项目开发/构建/测试/Worker验证进程为0，系统可用内存约11.4GB。

## 范围

本批完成七个排序命令，未声称完整原生 WordCountProvider 的启动快照、扫描与调度队列、Lite GitGuard 持久缓存重用或全部原文件/剪贴板上下文命令已移植。应用内基线校验不等同于外部进程原子比较交换或断电事务。没有新增 Android APK/真机或 Code Extension Host 手动界面验收，没有整体提交、发布或部署。持续目标保持 active。
