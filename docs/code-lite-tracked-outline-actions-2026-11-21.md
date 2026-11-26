# Code / Lite 跟随大纲操作共用

Code 原生便签树和 ANH Lite 实际调用 `andrea-novel-helper/src/commands/trackedOutlineActions.ts`。原生侧移除独立的目标推断、跟随章节 / 目录创建、虚拟大纲打开和智能定位实现；Lite 原先直接打开物理大纲、创建后先打开正文的流程进入同一控制器。工程模板和树命名仍来自 Code 原模块。

共用流程包括：

- 原 NotesItem、Uri、fullPath / fsPath / resourceUri 和嵌套资源条目的目标解析；Windows 盘符 / UNC 比较、循环与虚拟分组拒绝、原百分号文件名不重复解码。
- 跟随章节 / 目录的命名、重名提示、原正文 / 大纲模板；仅打开原 `andrea-outline://outline/direct/...` 文档。已有正文 / 大纲保持原内容，不通过新格式重建。
- 资源菜单打开大纲时的原创建确认；确认期间源被删除、工作区同根往返、配置变化或扩展卸载，不继续创建 / 打开旧目标。
- 源文件打开、跟随树定位、大纲物理存储定位；原 package / writing 优先顺序与 silent 回退。平台仍负责最终系统资源管理器能力。

Native `nativeTrackedOutlineActions.ts` 只负责本机物理创建与冲突检查，新增文件使用 wx，目录使用非递归独占创建；已有大纲不覆盖。Lite `src/anh/trackedOutlineActions.ts` 接入既有工作区文件事务、期望空基线和脏缓冲区保护，按操作捕获 / 退休会话并释放 watch。捆绑 ANH 扩展通过自身 `_anh.host.followOutline` 接入同一大纲提供器；旧 `_anh.host.ensureTrackedOutline` 独立创建桥移除，通用 Lite Editor 不承载 ANH 业务。

Lite Editor 的通用 TreeView.reveal 修复按稳定 TreeItem.id 解析新元素对象及未展开祖先，选择事件仍交付实际已加载的元素；异步 getTreeItem 期间发生刷新时丢弃旧定位。这是复用 Code 原树所需的标准宿主行为，未添加 ANH 专用定位协议。

## 验证与边界

`.tracked-actions-regression-final.log`：最终完整相关回归 **9 文件 308 项通过**，包括收尾的扩展卸载和原大纲根尾随斜杠覆盖。本批新增 11 项测试，真实临时工程中分别执行 Code 原生物理适配器和 Lite 创建命令，共用同一虚拟文件提供器读取大纲并比较原模板；覆盖章节百分号命名和目录大纲。其他检查包括资源创建确认 / 取消、源删除、同根往返、重名原文保护、原定位顺序、TreeView 稳定 ID 和异步刷新退休。

`.tracked-actions-lite-types-final.log` / `.tracked-actions-code-compile-final.log`：两端全量类型 / 编译通过；`.tracked-actions-lite-lint.log` / `.tracked-actions-code-lint.log`：本批两端源码、测试与浏览器脚本 lint 零错误 / 警告。`.tracked-actions-browser-bundle-final.log`：Vite 将实际 Code 树 / 动作 / 元数据 / 本批跟随工作流构建为单一浏览器 ESM，无 Node 全局和运行时模块导入，实际执行原创建确认 / 取消、百分号文件名、模板与虚拟地址。没有把本机 fs 适配器带入浏览器。

初轮集成定位测试暴露 TreeView 原先只接受同一对象引用，改为标准稳定 ID 后通过；URI 测试使用规范 URI 字符串验证身份，同时保留对原百分号文件名和 Windows / UNC 规则的断言。

浏览器受控宿主补齐原大纲提供器引用的 env / FileChangeType / Disposable 标准导出，并将 MISSING_EXPORT 警告提升为失败；最终浏览器复验没有缺失导出警告，脚本经 `.tracked-actions-browser-lint-final.log` 再次 lint 通过。

正文 / 目录创建和大纲确保是相继的操作，未声明跨宿主锁或跨两次创建的全局原子性。若正文创建完成后大纲创建失败，正文保留；不删除已生成的用户文件。原生普通便签创建、系统文件管理器定位、其他平台 API、Android / Code Extension Host 界面和独立扩展包分发仍有后续工作。跟随命令与资源树针对非 Markdown 源的历史命名差异继续保留。

自动化使用真实原生文件系统、Lite 事务、Code 配置 / TreeView / 虚拟文档服务；显示文档门面受控。浏览器 ESM 验证不等于完整 SPA 渲染或 Android 真机验收。检查串行、BelowNormal、Node 堆上限 2GB、Vitest 单 worker；完整回归期间协调进程与唯一 worker 实测驻留合计约 417MB。无开发服务器、完整 SPA / APK 构建、提交或部署；完整移植目标保持 active。

本批源码 / 测试 / 脚本 / 文档空白与冲突标记检查通过。`.tracked-actions-process-final.log` 确认项目 / 非工具 Node 及 esbuild 为 0，7 个工具 Node 驻留合计 39.7MB，系统可用内存约 11.75GB。
