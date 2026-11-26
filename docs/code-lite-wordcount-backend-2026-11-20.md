# Code / Lite 后台扫描与共用验证池（2026-11-20）

## 实际接入

Code 所属 `WordCountVerifiedCacheQueue` 由原生 Provider 和 Web / Android 使用的 Portable Provider 各持有一个实例。快照恢复、批量预取和普通计数的持久化缓存查询进入同一个四槽队列，同路径按宿主规范键合并；观察时间或大小与队列内实际验证结果不同的调用者不能使用该结果。

队列只调度真实校验，不将 metadata 或快照字数本身视为来源证明，也不自行发布统计。来源验证仍由原生 `readNativeWordCountCache` / Lite 原 policy 完成。会话在 I/O 实际开始时捕获；重置会拒绝旧请求，但不提前释放还在执行的物理槽位。原生和 Lite 刷新代次改变后仍使用同一个队列实例，只有 Provider 停用时销毁。

Code 所属 `prepareWordCountStartup` 现在由两端实际调用，统一扫描、扫描后快照钩子、缓存候选准备、强制绕过、已验证结果发布与未命中列表。Lite 启动不再内联这套规则；原生可见树后台也使用它。根目录读取失败不进入快照 / 缓存准备，单文件失败不发布假零。

原生后台路径发生了以下实质变化：

- 可见树请求进入一个有键、并发为 1 的后台队列，同目录重叠请求合并。旧的 `calculateStatsAsyncBatch`、`calculateStatsAsync`、`analyzeFolderDynamic` 和原生递归聚合 Promise 表已删除。旧实现先创建所有目录 Promise 再分批等待，不能限制实际递归 I/O。
- 目录发现与缓存准备后，成功读取的目录按子先父后的顺序进入第 96 节目录队列；它负责 force 传递、缺失文件入队和祖先更新。后台等待文件队列及其目录更新完成，退休结果不能标记当前树完成。
- force-all 时先展开某个子目录，请求会提升到被标记的祖先目录，避免清除祖先 force 后漏算兄弟文件。保留 Node / Windows / POSIX 的真实路径语义。
- 单文件失效会退休重叠后台请求和对应缓存查询。工作区切换 / 原忽略配置刷新 / 强制重算会重置相关队列；停用时一并清理。
- 文件激活校验改走同一稳定源计数、队列和原 manager 持久化流程。支持类型 / 正常忽略策略和已有内存或已验证持久化基线仍是入口条件，不因激活图片、忽略文件或未索引文件而创建写作 metadata。旧入口自行调用 Worker、仅比较 total 后选择性写回；新入口通过原稳定计数流程修复完整来源字段，可能经过原管理器写回 metadata。
- 原生 `getChildren` 仍使用原共享 TreeItem 渲染器，并补缓存代次检查，避免离开后返回同一路径时旧渲染发布。重构初期类型检查发现树入口误删，已恢复并增加实际原生渲染调用的回归。

原 JSON 分片 / SQLite metadata、UUID、写作历史、原快照路径 / legacy 列表 / v1 格式均未另造版本。通用 Lite Editor 层没有新增 ANH 文件结构。

## 验证范围

专项覆盖同路径三个入口合并、四槽实际 I/O、重置后保留占用、预先 stat 失效、来源失败重试、强制绕过、快照优先和根目录失败。原生集成使用真实 Provider、原 FileTrackingDataManager 和两个原后端，替换 VS Code / Git / Worker 传输；Lite 集成使用真实文件系统、Git CLI 和两个数据库。

两端都增加了实际重叠刷新 / 离开再返回的校验，原生还覆盖真实 TreeItem 渲染、后台请求合并、祖先 force 与身份保留、文件激活校验及非写作文件拒绝。完整验证结果在本报告收尾部分记录。

## 继续待办

本批统一的是持久化缓存验证池和原生后台扫描实际入口，尚未把所有工作都缩成唯一控制器。原生启动进度提示仍有自身编排；Portable 每代的文件计数队列仍独立创建，因此这里证明的“跨代四槽”仅指持久化缓存源验证，不应解释为所有文件计数、Git、数据库或界面 I/O 的总上限。不同目录范围的后台请求可以依次扫描重叠子树，后续仍可继续合并。

共享模块中原导出的递归聚合函数仍保留为兼容入口，本批活动的两端 Provider 不再调用它。其他平台 API、独立 Lite Editor / ANH Lite 分发以及实际 Web / Android / Extension Host 操作验收继续。完整持续移植目标保持 active；没有提交、部署或新增 APK。

## 最终测试与类型证据

`.backend-regression-final.log`：8文件 **280项通过**，配置默认单worker，78.73秒。

| 文件 | 数量 | 主要范围 |
| --- | ---: | --- |
| `nativeWordCountQueue.test.ts` | 56 | 原生真实渲染/后台/force/激活、重叠验证与退休，两种原数据库，原有文件/目录/快照回归 |
| `wordCountTree.test.ts` | 112 | Lite真实Git与两种数据库，跨刷新代次共用四槽验证，以及既有工程操作/快照回归 |
| `wordCountVerifiedCacheQueue.test.ts` | 6 | 共用四槽、同键合并、退休物理占用、代次检查、观察失效、失败重试、禁用与停用 |
| `wordCountStartup.test.ts` | 17 | 发现/忽略/链接/错误/退休/调度与共享扫描准备控制器 |
| `wordCountTaskQueue.test.ts` | 13 | 原文件任务队列强制升级/去重/取消 |
| `wordCountDirectoryQueue.test.ts` | 16 | 原目录队列聚合顺序/事件/取消/失败 |
| `wordCountSnapshot.test.ts` | 26 | 原快照恢复和验证 |
| `wordCountCache.test.ts` | 34 | 原缓存来源规则 |

`.backend-core-final.log` / `.backend-preview-final.log` 共享编译通过；`.backend-code-types-final.log` / `.backend-lite-types-final.log` 两端完整类型通过；`.backend-code-lint-final.log` / `.backend-lite-lint-final.log` 本批lint零错误/警告。初期类型或专项失败保留在对应initial/focused日志，均由后续最终结果取代。

## 构建与收尾

- `.backend-code-compile-final.log`：Code完整编译通过，实际 `out/Provider/view/wordCountProvider.js` 已包含共用验证池 / 新后台 / 原生渲染入口。
- `.backend-spa-final.log`：SPA生产构建通过，Vite编译约138秒，包含项目既有类型/lint门禁。沿用现有Node平台动态适配的浏览器externalization与分块体积提示。
- `.backend-count-worker-final.log` / `.backend-role-worker-final.log` / `.backend-script-worker-final.log`：真实生产count、role、script Worker及emitted WASM验证全部通过。
- 两仓本批tracked diff的`--check`及新增文件空白/换行检查通过。
- `.backend-process-final.log`：项目构建/测试/开发/验证Node进程0；仅7个Codex工具后端，可用内存约13.39GB。

无dev服务；所有重型验证顺序、BelowNormal优先级，测试使用配置默认单worker。无提交、部署、新APK或本批Android / Extension Host实际界面验收。完整持续移植目标继续active。
