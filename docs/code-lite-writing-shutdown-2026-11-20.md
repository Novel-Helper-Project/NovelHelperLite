# Code / ANH Lite 接续写作：最终统计和原生追踪器关闭

继续原 ANH Core → ANH Lite 持续目标，补齐上一批数据库热切换之外、进入数据库队列之前的退出保存链。Lite Editor 仍提供通用 Code 兼容 API 和平台能力，ANH Lite 使用 Code 所属的写作控制器和原工程数据；没有增加移动端项目格式。

## 实现

Code 的 `extension.activate()` 和 `extension.deactivate()` 现在向 Extension Host 返回主入口 Promise，使宿主能够等待真正的异步激活，再等待停用。停用入口复用 `nativeWritingShutdown.ts`，依次等待原 timeStats 最终统计、其余资源清理、原 FileTracker 的待处理事件和原 DataManager 最终保存/连接关闭。追踪器与 manager 的关闭 Promise 均缓存，重复调用不会再次写文件或再次关闭连接。

FileTracker 停止监听时，将尚未触发的 create/delete 防抖事件按接受顺序放入原 processingQueue，再等待队列结束。重命名仍取消对应原始 create/delete 事件，以原 UUID 迁移；目录子项重命名也等待完成。已关闭的 watcher 迟到回调不能继续加入事件。手动创建入口的 Promise 现在对应事件实际处理结束。

timeStats 注册同一个关闭任务到原追踪器，支持上下文订阅清理先发起关闭的顺序。此时原全局追踪器在最终统计完成前继续可用，结束后才解除全局引用；旧上下文不会清掉一个新的追踪器。统计结束前清除 IME/idle/ticker 定时器，排空已调度的零延迟冲刷、初始计数和后台校准，再统计最后稳定输入，最后追加结束时刻的写作会话。等待 I/O 的时间不计入本次会话。

关闭文档也会等待已经接受的冲刷完成再释放其状态。统计在异步写入排队期间按原 UUID 保留当前已接受计数；相同路径删除后新建另一身份时不继承旧缓存。持久化时复制 session/bucket/里程碑快照，新的输入不修改既有写入快照，失败后的最终冲刷不重复计数。最终写入失败向调用者返回拒绝，并继续清理原连接。

忽略文件的计数和会话仍写原 `ignored-writing/ignored-*.log`，退出时显式冲刷并清理该原生管理器，不将忽略文件的字数混入主库。

## 共用算法与原格式

原 Code 大文档统计的异步路径以前按文件路径读取，可能分析到磁盘旧内容。当前缓冲区统计改用 Code Core 的 `analyzeTextCooperatively`，与 Lite 控制器使用同一份算法，分析捕获的缓冲区文本。初始基线使用打开时的快照，后台校准拒绝已经过期的文档版本。关闭文档/扩展前强制精确冲刷，即使尚未到配置的近似校准时机；英文单词与 emoji 不直接按字符串长度落成最终字数。关闭近似模式的大缓冲区也按真实文本分析。

既有独立调用 `computeZhEnCountAsync(path)` 的原生 Worker 接口保留；仅有缓冲区快照的内部统计调用使用共享分析器。本批没有替换追踪器、写作时钟、后端或文件身份，也没有复制新的 schema。原 JSON 分片与 SQLite 后端都实际关闭后重开检查 UUID、历史、里程碑、未来字段及最终计数。

ANH Lite 既有可移植控制器已等待写作提交再释放宿主；本批增加延迟提交与重复停用契约测试，确保关闭 Promise 对接续数据的含义一致。没有将 Node 专用 tracker 或 AsyncLocalStorage 打包进 Web。

## 验证

新增 `nativeWritingShutdown.test.ts` 使用实际 Code timeStats、FileTracker、全局追踪入口、DataManager、JSONShardedBackend 和 SQLiteBackend，以及真实临时工程文件。VS Code 事件/状态栏与无关视图依赖使用 mock；生产关闭协调器本身参与运行。

覆盖两种格式下的待触发创建/删除、处理中事件、原始事件与 rename 合并、关闭幂等、最后 IME 输入、延迟统计持久化、生产关闭顺序、上下文先清理、关闭文档后退出、大文档未保存内容/精确模式、写入期间继续输入、忽略日志和最终写入故障。另有实际 `extension.ts` 返回/拒绝传播契约测试，以及原可移植 Lite 控制器等待宿主写入的测试。

补充专项 **3 文件 / 38 项通过**：`.shutdown-exact-final-tests.log`（当时28项原生真实工作区、4项入口契约、6项可移植控制器）；随后补齐相同路径替换身份的回归，最终专项 **3 文件 / 40 项通过**，45.52s：`.shutdown-identity-tests.log`（30项原生真实工作区、4项入口契约、6项可移植控制器）。原 Code 核心/原 DataManager **19 项通过**：`.shutdown-verified-code-tests.log`。最终 Code 完整编译通过：`.shutdown-identity-code-compile.log`；Lite 完整 vue-tsc 通过：`.shutdown-lite-types-final.log`。

本批最终 Lite 测试 lint 通过：`.shutdown-identity-lite-lint.log`。Code 相关源文件 lint 零 errors、58 条原有 warnings：`.shutdown-verified-code-lint.log`，warnings 位于继承的 activate.ts 分号和未使用 eslint-disable 等代码，未屏蔽规则；最后 UUID 缓存修正所在的 timeStats.ts 再次 lint 零错误、零警告：`.shutdown-identity-code-lint.log`。故障注入会按预期输出保存失败日志；既有 SQLite experimental 与浏览器 Baseline 数据提示仍保留，不把测试通过表述为整个 console 无提示。

最终源码完整回归 **108 文件 / 1148 项全部通过**，1313.64s：`.shutdown-full-tests-verified.log`。使用 maxWorkers=1、原 testTimeout=60000，没有修改既有断言；本次包括最终30项原生专项和4项实际入口契约。

首轮全量 **108 文件 / 1144 项通过**，622.46s：`.shutdown-full-tests-final.log`；其原生专项尚为26项，随后补充了英文/emoji 最终精确计数及同路径新身份保护。首次并发运行完整类型/lint与回归时内存紧张，最终全量降低 worker 数；用户既有开发服务未操作。

中途 30 项和 32 项专项通过日志分别是 `.shutdown-native-verified.log`、`.shutdown-native-final.log`，代表当时的阶段源码。早期同毫秒零时长会话断言、注入故障的 teardown 再次抛出，以及测试动态模块类型误声明为需绑定 this 的方法等夹具问题已修正，失败日志保留，不计为最终通过。

## 边界

本批验证正常、可等待的扩展停用/上下文清理与文档关闭，不承诺强制杀进程、断电或 Android 系统终止时仍可执行异步 JS。写作统计冲刷不等于把用户尚未保存的正文强制写入工程。本批没有新增 Android Java/APK、物理手机、公网 Git、生产构建或实际 Code Extension Host 界面的手动验收。

数据库写入失败仍保留原错误并清理资源；不承诺故障或外部进程并发写入时的全局事务。原 Code 原生事件源与 Lite 平台事件源继续由各自宿主负责。两端模块的独立发布、更多 Node/vscode/MCP 能力及完整 Typst 编译/字体等仍属于原持续目标。本批没有提交或部署，持续目标保持 active。

后续 API 核查已确认两个实际依赖：Lite 的 TreeView 尚拒绝 dragAndDropController，而原 Code 字数树、包管理树及 WebDAV 树使用它；原 WebDAVAccountManager 使用 ExtensionContext.secrets，同时依赖 worker_threads。后续应实现通用树拖放协议、平台密钥存储与 Worker 宿主，再复用原业务模块；只补类型声明不足以使这些模块可运行。本批未改动这些接口。
