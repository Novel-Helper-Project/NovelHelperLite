# Code / ANH Lite 工作区排序接续（2026-11-20）

本批把原 Code 的章节排序器及 WordCountOrderManager 的数据/排序规则移入 Code 所属 compat-core，并实际接入两端。持续目标仍为 active；完整 WordCountProvider 尚未移植。

## 共享与职责

- `andrea-novel-helper/src/compat-core/chapterSorter.ts` 保留原 sorter 的全部章节、中文数字、罗马数字、版本及目录优先算法。原路径薄 re-export；Lite 自动排序直接调用同一个 sortItems。手动比较器也由两端共用。
- `compat-core/wordCountOrder.ts` 提供 v1/v2/v3 解析和迁移、目录 UUID、文件 f:uuid/p: 路径兜底、手动标记、步长/编号/插入/重排。新获 UUID 的文件懒迁移，重命名迁移路径索引，删除清理子项。默认步长、补零宽度及自动重排沿用原 Code。
- 原生 WordCountOrderManager 为 Node 文件适配器，保持公共 API 和 600ms 防抖；临时文件发布、原字节冲突检查、退出同步 flush/dispose。损坏或新版本拒绝加载并保留，激活局部报错，其他功能继续。
- Lite Editor 的 `services/explorerOrder.ts` 只提供通用排序、刷新、持久化和菜单贡献接口。FileExplorer 调用该接口；不 import ANH 业务。
- ANH Lite 的 `anh/wordCountOrder.ts` 注册写作策略、原 Code 配置、目录手动/自动菜单与拖放保存。刷新、重开、Git 更新重读文档；卸载后通用编辑器不创建 ANH 排序文件。延迟操作保护原工作区及离开再返回的会话代次。

## 工程格式与跨设备

文件仍是 `novel-helper/wordcount-order.json` v3，文件 `f:uuid` 和目录 `d:uuid` 不重建。新增的可选 `workspaceRoot` 是 **Code 所属共享格式元数据**，两端共同写入，用于重绑定已有的绝对 folderManual、dirUuidMap、p:/dir: 键。保留未知顶层字段。

旧文件优先使用 JSON/SQLite 中原 metadata.filePath 与相对 pathMappings 的一致后缀推导旧根；也支持唯一的追踪相对路径匹配。无歧义才迁移，冲突、未知版本或旧根无法确认时保留原文并报错。Windows 盘符/UNC 大小写按原平台处理，POSIX 保持大小写。

文件操作可能把最后一条旧绝对 metadata.filePath 改成相对路径，因此任何成功的 ANH 文件事务都会一并发布已有排序文件的根迁移。仅阅读不写入；没有原文件且没有实际排序变化时不创建文档。此接续依赖本批修改后的 Code 版本；历史未修改 Code 的 manager 不具备跨根重绑定能力。

## 失败恢复

ANH 文件 participant 使用同一 mutation token，在追踪数据库事务 callback 内先执行原物理操作、更新排序并验证，再提交追踪数据库。若数据库提交失败，按刚写入字节建立受保护的排序补偿事务；外层原物理恢复流程还原文件。另一个程序已经修改的新字节保留，不能自动恢复时明确报告。

不额外注册一个会独立提交数据库的排序 participant，避免文件恢复而身份已经提交的不一致。重命名、删除及覆盖由此入口处理，脚本和 Code WorkspaceEdit 同样适用。活动排序缓冲区有未保存编辑/只读时阻止间接排序写入。

这些是应用内串行化和普通 I/O 失败恢复，不是外部进程原子比较交换或断电跨文件事务。

## 验证

最终专项回归 **4 文件 / 70 项全部通过**，105.16s（`.order-tests-verified.log`，maxWorkers=1、testTimeout=60000）：

- 23 项共享格式、原生 manager、Windows/Android/UNC 路径、v1/v2/v3、大小写稳定 UUID、延迟文件 UUID、目录移动删除及两种数据库补偿测试。
- 9 项真实 ANH Explorer 贡献测试：通用编辑器不带写作策略、两种数据库、保存/重开/自动模式、脏文档和排队离开再返回、外部更新及未知字段。
- 27 项原工作区文件事务回归，直接读写原 Code JSON/SQLite 后端、重开原 Code、目录/覆盖/拷贝/二进制及各类失败恢复。
- 11 项原 portableTreeDragAndDrop 回归，使用真实原生排序 manager 和 Lite TreeView 宿主。

两端完整类型及本批 lint：

- Code 完整 `tsc -p tsconfig.json` 通过（`.order-code-compile.log`）。
- Lite 完整 `vue-tsc --noEmit` 通过（`.order-lite-types-final.log`）。
- 最终共享 Core 编译通过（`.order-core-types-verified.log`）。
- Lite 本批源码与测试 lint 全部通过（`.order-lite-lint-verified.log`）。
- Code 相关源码 lint 零 errors，58 条原 activate 等既有风格 warnings（`.order-code-lint.log`）。

最初模型测试暴露的 POSIX 根拼接问题已修正；原章节算法的既有行为按原源码固定夹具，目录测试纠正了把所有文件都标成目录的宿主。首次文件树宿主夹具因模拟 window 而误选 Web 后端，已显式指定测试 Node 平台。相关组合首轮 67/69，旧拖放 mock 缺少新增追踪接口的两项已修正并复验；最终 70 项组合包含上述修正和后来补入的身份大小写用例。失败日志保留，未重跑前批 108 文件全量。

SPA 生产构建已通过（`.order-spa-build.log`，明确 `Build succeeded`，输出 `dist/spa`）；本批相关 diff --check 通过。构建保留既有 Node 平台适配的浏览器 externalization、资源体积和依赖数据更新提示，没有部署。

## 保留边界

- 完整字数树 Provider、原 WordCount 的全部上下文命令尚未整体移植；本批是实际 FileExplorer 持久排序与共享底层。
- 原章节算法行为保留，包括扩展名里的罗马数字片段对特殊章名排序的已有影响；不另写 Lite 简化算法。
- 原生 Code 从外部检测到排序文件更改时拒绝覆盖，需重载管理器后继续保存；未新增原生在线热重载。
- 未新增 Android Java、APK、真机或 Code Extension Host 手动验收；没有提交或部署。
