# Code / ANH Lite：角色引用气泡图数据层（第132批）

Code 与 ANH Lite 现在使用 Code 所属 `compat-core/circlePackingData.ts` 生成角色引用数据和章节时间线，使用 `commands/portableCirclePacking.ts` 注册同一组原命令。原生 `CirclePackingDataProvider` 保留原类、工厂及类型导出，改为原生数据适配器；删除 `activate.ts` 的重复命令实现。

## 已接通

- 原 `AndreaNovelHelper.circlePacking.getRoleReferenceData`、`getFileTimelineData`、`getCompleteDataset`、`exportToJson`、`debugPrintStats`。公共导出命令继续生成标准 JSON 未命名文档，与原生 Code 行为相同。
- 原 UUID / 名称与来源路径角色键、分组 / 颜色 / 来源元数据、按引用次数降序、章节零值、中文标题和原 JSON 字段。前端 `dataSchema.ts` 直接重导出同一组原类型，已有转换 / 校验函数保留。
- 实际字数树的深度优先顺序；通过共用 `WordCountItem.getWordCount()` 取得数值，删除原生对私有 `itemsById` / `stats` 的强制读取。
- 完整数据集只遍历一次章节树；角色与文件快照在批次让出期间保持稳定。保留每50个角色让出事件循环，移除 Node 专有 `setImmediate`，文档匹配改用索引并兼容 Windows 路径大小写 / 分隔符。
- ANH Lite 通过 Code Core 内部快照命令复用已存在的角色导航引用服务、原角色库加载器和引用索引，不另建数据库。未保存正文沿用同一索引规则。单独查询章节时间线跳过角色索引扫描。
- 工作区往返 / 卸载后拒绝旧数据或导出展示；原生临时工作区监听器随请求清理；重复导出合并，注册冲突撤销此前注册，真实读取失败不替换成空数据。

引用总数保持原语义：统计引用索引中该角色的全部文档；时间序列只投影字数树里的章节。因此被字数树隐藏的文档仍可能计入总数。原生树尚在估算时保留原字数策略，Lite 等待现有计算流程，不自行增加精算策略。

## 验证证据

最终 `.circle-packing-regression-final.log`：3文件38项通过，另281个工作区用例未运行。

- `circlePackingData.test.ts` 12项：原字段、原角色键、单次快照、时间线顺序 / 数值、Windows及POSIX路径、空数据、原 JSON、批次稳定性 / 退休、监听清理、读取错误、只取时间线与递归边界。
- `circlePackingCommands.test.ts` 11项：实际共享命令注册、原 JSON 文档导出、错误、重复请求、工作区往返 / 卸载、失败注册回滚，以及实际原生适配器的数据与监听生命周期。
- `codeWorkspace.test.ts` 定向15项：真实原 JSON / SQLite 跟踪工程2项、已有引用索引和取消保护7项、实际扩展生命周期6项。两种数据库的集成用例使用真实角色 / 别名 / UUID与未保存正文，真实 `WordCountItem` 提供有序章节；字数树后台计算以固定数据源替代，未宣称新增实际后台计数验收。角色源文件及跟踪数据库文件字节保持不变。

共享 Core / preview 构建通过；Code 完整 TypeScript 与 Lite 完整 vue-tsc 通过。原气泡图 Vue 页面及依赖的定向类型检查通过，使用原有 `d3-hierarchy.d.ts`，未变更页面图形实现。证据：父目录 `.circle-packing-{core-final,preview-final,code-types-final,lite-types-final,webview-types-final}.log`。

Lite 本批文件及原前端 schema 的 lint 通过。Code 新模块独立 lint 无警告；包含既有 `activate.ts` 的本批范围 lint 为0错误、58个原有样式警告，没有顺带格式化旧激活代码。证据：`.circle-packing-{new-code-lint-final,code-lint-final,lite-lint-final,schema-lint-final}.log`。早期失败日志不是最终证据。

## 后续范围

本批完成气泡图的数据 / 原命令接入，Lite 尚未提供原 `openRoleHeatmap` 页面入口。原 `CirclePackingPage.vue`、其图形组件、偏好和原生 `HeatmapProvider` 的消息 / 页面生命周期尚待共同移植；没有把旧示例数据作为 Lite 的真实统计。未进行浏览器图形、原生 Extension Host 或 Android 真机验收。

全部重型检查串行 BelowNormal、Node堆上限2048 MB、Vitest单worker；无开发服务器、完整 SPA / APK 构建、提交或部署。其余平台 API、Lite Editor / ANH Lite 独立分发和实际跨设备接续仍属于完整持续目标，目标保持 active。

15:04收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留47.5 MB，可用物理内存11.65 GB；全部检查进程已退出。相关跟踪及新增文件空白检查通过，证据见父目录 `.circle-packing-process-final.log`。
