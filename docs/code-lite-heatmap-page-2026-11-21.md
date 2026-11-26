# Code / ANH Lite：原角色引用热力图页面（第133批）

Lite 已接入 Code 原 `CirclePackingPage.vue`、气泡图 / 章节趋势组件和设置面板。原生 Code 与 Lite 共用 `heatmap/portableHeatmap.ts` 的标准 Webview 生命周期及 `compat-core/circlePackingSession.ts` 的消息控制器。Lite 仅提供现有统计数据服务与原页面资源，未增加一套图形页面或数据库格式。

## 行为

- 保留原 `AndreaNovelHelper.openRoleHeatmap` 命令、中文标题和 `roleHeatmap` 恢复类型。命令面板中的名称为“打开角色引用热力图”。再次打开复用原标签页，保持用户移动后的分屏；恢复的标签页重新绑定同一消息控制器。
- 原角色气泡 / 分组、章节趋势、敏感词 / 引用下限过滤、图表高度、气泡留白 / 标签半径、分页及虚拟滚动沿用原组件。修正恢复页码超出新数据范围及空数据分页下限。
- 原消息名称与三种数据响应保留，新增可选请求编号；同一会话最多一个实际数据读取和一个最后等候请求，过时回复 / 错误不发布。旧 `requestData` 读取真实完整数据，删除原生旧示例数据与任意命令转发。只接受该页面使用的统计和导出消息。
- 原 Vue 页面在发送请求前注册监听，处理关联错误、重试、取消 / 完成回执和卸载清理。SVG 气泡定位按实际数据属性查找，角色键里的引号不会破坏选择器。
- 原偏好兼容旧 `circlePackingSettings` localStorage，并通过标准 Webview 状态保存，保留未知根字段和设置字段。数值校验 / 范围限制与原设置控件一致；页码在标签页状态恢复。初始化幂等，监听器归属 Pinia store；独立页面卸载同时释放应用和 Pinia。
- 页面导出保留原 Save As 流程，使用标准保存对话框 / UTF-8 文件 API；公共 `circlePacking.exportToJson` 命令仍保留第132批的未命名文档导出。页面等待真实结果后才提示完成，取消不写入，弹窗后检测工作区 / 标签页退休及目标脏缓冲。已经进入平台文件写入的操作遵循标准 API 能力，不宣称跨进程原子替换。

## 验证

最终 `.heatmap-regression-final.log`：5文件54项通过，工作区另281项未运行。

- `heatmapSession.test.ts` 8项：原协议、编号、实际读取槽位 / 等候合并、过时错误、重试、关闭 / 退休、真实旧请求、命令边界和导出取消 / 去重。
- `heatmapPage.test.ts` 8项：标准标签页单例 / 分屏 / 恢复 / 生命周期、注册和资源失败清理、UTF-8 Save As / 取消 / 脏目标 / 退休、实际原生适配器。执行实际构建的原 Vue 页面，验证同步首响应、实际 D3 SVG 气泡、旧偏好 / 标准状态及未知字段保留、范围校验、过时错误、失败重试、导出取消重试与卸载。
- 第132批数据 / 公共命令23项继续通过。
- `codeWorkspace.test.ts` 定向15项：JSON / SQLite 两个真实工程现在验证实际 `roleHeatmap` Webview 消息、原 JS 资源逐字节相同、CSS 加载、分屏保持、真实保存输入框导出的 JSON 和未保存正文计数；角色源文件和跟踪数据库文件字节保持不变。另7项引用索引 / 取消保护及6项实际扩展生命周期通过。字数树仍使用原真实 `WordCountItem` 与固定统计源，没有重复后台计数性能验收。

共享 Core / preview、原页面定向构建 / 类型、Code 完整 TypeScript、Lite 完整 vue-tsc及本批三处 lint 通过。证据见父目录 `.heatmap-{core,preview,page-build-final,page-types-final,code-types,lite-types-final,code-lint,page-lint,lite-lint-final}.log`。最终原页面独立资源为 JS 1714.39 kB、CSS 607.22 kB，沿用原 ECharts 与内联字体；没有运行完整 SPA / APK 构建。早期测试替身 / 类型 / lint 修正前的失败日志不是最终证据。

实际页面执行测试关闭章节趋势 Canvas，仅验证真实 SVG 气泡和页面交互，不能作为 Canvas 几何、真实浏览器布局或 Android 触控验收。章节趋势继续使用原组件及 ECharts，类型和构建验证通过；无新增 Android 真机或 Code Extension Host 手动验收。

所有重型检查串行 BelowNormal、Node堆上限2048 MB、Vitest单worker，无开发服务器、提交或部署。其余平台 API、独立分发及实际跨设备工程接续继续，完整目标保持 active。

15:27收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留46.7 MB，可用物理内存9.96 GB；全部检查进程已退出。相关跟踪与新增文件空白检查通过，进程证据见父目录 `.heatmap-process-final.log`。
