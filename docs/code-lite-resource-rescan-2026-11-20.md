# Code / ANH Lite 资源重扫与共用角色库

本批把 Code 写作树的实际资源标记扫描和原重扫命令接入两端。Lite 原来同名命令只刷新树；现在枚举真实目录、刷新树、强制重载角色库，最后按实际结果提示。仍使用原工作区文件与 JSON/SQLite 身份数据库，没有新增 Lite 专属工程格式。

## 共享 Code 源码

- Code `src/compat-core/wordCountResources.ts` 由一个遍历生成器驱动同步和异步目录读取。原生 Code 自动标记、原生手动重扫及 portable 写作树使用同一规则；只有目录传输不同。
- Code `src/commands/portableWordCountRescan.ts` 保留原 ID `AndreaNovelHelper.wordCount.rescanResourceFilesInFolder`，统一选中目录、文件目标回退工作区、扫描→刷新→角色重载→提示的顺序，最多展示五个示例。
- Code `src/commands/nativeWordCountRescan.ts` 只适配 Node 文件系统、原 Provider 和原 `loadRoles(true)` / `updateDecorations()`。`activate.ts` 原内联重扫处理器已移除。
- ANH Lite `src/anh/wordCountTree.ts` 注册同一控制器，使用平台 Filesystem、原 portable Provider 和 ANH 角色服务。Lite Editor 只补充通用符号链接元数据，不承担 ANH 资源识别规则。

保留原扫描扩展范围：`ojson5/rjson5/ojson/rjson/tjson5/json5/md/txt`，跳过点文件、点目录、构建/依赖/内部数据目录及符号链接。标记关键词和 Markdown 库名称开关仍由原 detector 判定。角色库完整发现/解析可以支持更多格式；此处的目录钥匙标记扫描没有擅自扩展到 CSV/TOML。

扩展名统一不区分大小写，收敛原 portable 正则与原生 fast-glob 扫描的差异。结果按路径排序，`scannedFiles` 保持原命令含义，即命中的标记文件数。所有命中项的祖先目录均标记为资源目录。

手动重扫绕过 portable 旧目录列表缓存；成功后清除列表/标记缓存。原生重扫也清除旧标记缓存，避免刚扫描完子树却继续展示父目录/子目录的旧标记。原生其他启动扫描仍使用 fast-glob，本批保留其依赖。

## ANH 共用角色库

`src/anh/roleLibrary.ts` 集中原高亮缓存、代次与加载 Promise。角色树、导航和装饰共用真实 `loadRoleLibrarySnapshot` 结果；树继续按原规则规范化来源路径。并发读取合并为一次加载，普通读取保留原两秒缓存，手动重扫强制失效并等待实际 Lite 加载结果。

工作区文件事件、配置变化、根切换及原 `role-highlights-changed` 外部事件均使缓存失效。服务发出的同名 DOM 事件通过事件身份识别，避免反复失效；角色树直接订阅服务，移除重复的 DOM 订阅。装饰宿主在失效时清理旧搜索器，停用时释放订阅。旧代次的迟到加载不能覆盖当前缓存。

原 `AndreaNovelHelper.refreshRoles` 明确强制读盘：Code 所属 Lite 角色树控制器向宿主传递可选 force 参数，ANH 宿主使共用库失效。自动刷新和导航保留共用缓存，避免手动刷新被两秒缓存阻挡，也避免每个消费者单独重载。

平台 Node 文件条目/统计保留符号链接标记；目录重扫不跟随它们，角色库发现也不再把目录链接当作角色文件读取。浏览器和 Android 不需要新增 Node 实现或数据文件。

## 失败与会话边界

同一命令注册中的快速连点按顺序执行。根外路径、缺失路径和链接目录明确失败。读取失败不冒充零命中成功；角色解析问题逐项写入 ANH 输出，并展示带问题数量的警告。扫描失败不继续重载角色。

目录读取、角色加载和提示前后检查会话；停用或工作区切换后的迟到操作不刷新/重载下一工作区，不发完成提示。原生适配一旦离开原根便退休，即使立即返回原路径也不复活旧操作。

注意：原生 Code `loadRoles(true)` 本身仍返回 void、内部异步分批加载。本批保持其原有行为，只能证明扫描后触发原加载和装饰刷新，不能声称已等待全部原生角色就绪。Lite 的共享重扫则等待真实角色库加载完成。

## 验证

最终相关回归 **15 文件 / 370 项通过**，148.50s（`.rescan-regression-verified.log`，Vitest `--maxWorkers=1`）。补充原刷新命令强制读盘后，受影响的工作区、写作树、装饰与角色缓存 **4 文件 / 260 项通过**，134.58s（`.rescan-adapter-tests-final.log`）。后一轮含新增用例且覆盖前一轮的259项，两轮合计覆盖371个不同用例，不能直接相加。

覆盖同步/异步扫描一致性、原扩展范围、点文件/排除目录、大小写、关键词/Markdown开关、祖先标记、循环链接与非法条目、取消/读取错误、原生扫描→刷新→重载顺序、链接目标拒绝、根离开再返回退休、命令串行与五个示例上限、扫描/加载途中停用、旧代次缓存、并发加载合并、配置/工作区/旧DOM事件失效、温缓存强制刷新，以及JSON/SQLite实际工程新增/删除角色文件后的树/装饰共用结果。原笔记、角色导航、文档角色视图、排序、字数、身份保存等相关链路一并回归。

Code原生适配测试使用真实Node目录和共享扫描，但Provider边界、VS Code传输及原角色加载入口由测试宿主替代，不等同于完整原生Provider启动或真实Extension Host验收。Lite重载用例则使用真实发现器、结构解析器和临时工作区，检查实际角色变化，不以假加载回调充当证据。

Code完整类型检查、共享Core类型及preview构建通过（Code `.rescan-code-types-final.log`、`.rescan-core-types-final.log`、`.rescan-core-build-final.log`）。Code本批lint零errors，58条既有warnings均来自原activate（Code `.rescan-code-lint-final.log`）。Lite完整vue-tsc通过（`.rescan-lite-types-final.log`）；本批源码、测试、Quasar配置lint零错误/警告（`.rescan-lite-lint-verified.log`）。

分阶段失败日志保留：最初真实角色夹具漏配autoDiscovery，未纳入外部库；错误断言混淆输出通道和弹窗；原生断言未规范Windows URI盘符；原生测试静态类型导入意外带入整个Node专用依赖图；扫描替换后误删仍由启动扫描使用的fast-glob导入。均已修正，未通过改写原工程格式或屏蔽生产类型检查规避。最后清除测试中不必要的非空断言，运行时行为不变。

最终SPA生产构建明确 `Build succeeded`、退出0（`.rescan-spa-build-final.log`），包含项目原vue-tsc/eslint门禁。原浏览器Node externalization、依赖数据和大chunk提示保留。随后按顺序执行实际emitted产物检查，全部退出0：`.rescan-count-worker-final.log`（未保存缓冲区、完整汉字/长文/ASCII/标点/空文本、原角色叙述和非法角色回退），`.rescan-role-worker-final.log`（NFC范围、扩展键、正则和重建词过滤），`.rescan-script-worker-final.log`（原01–07样例、模块状态、注册、文档读写及异步文件/资源操作，与native Node输出和精确字节一致）。这些是产物打包验证，不是Android WebView仿真。

本批两仓受影响的已跟踪文件 `git diff --check` 通过，新建/共享源码另检查无行尾空白且保留末尾换行。未启动dev服务，重型检查逐项、BelowNormal运行，Vitest单worker。最终项目开发/构建/测试/产物检查进程为0，系统可用内存约15.84GB（`.rescan-process-final.log`）。

## 继续事项

完整原生启动快照/扫描队列、Lite GitGuard 持久缓存复用、剩余平台 API 和独立扩展分发继续待办。没有启动开发服务，没有新 Android APK/真机或真实 Code Extension Host 界面验收，没有提交或部署；完整持续目标保持 active。
