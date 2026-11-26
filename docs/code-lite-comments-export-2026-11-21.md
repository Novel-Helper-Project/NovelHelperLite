# 同源批注导出命令与三种原报告（第145批）

Lite 此前已有原批注总览，但原清单的三个导出命令没有实现。本批将 Code 原树视图中的报告生成与命令流程抽入 Code 所属公开入口 `@anh/compat-core/comments-export`，Code 原生和 ANH Lite 使用同一实现。

## 实现

- 接入原 `andrea.commentsExplorer.exportComments`、`exportToMarkdown`、`exportToJson`，保留原选择器、默认文件名、Markdown / JSON / 纯文本选项以及保存后的打开 / 揭示操作。无需额外的 Lite 工作区结构或自定义命令协议。
- 保留原 Markdown / 纯文本分组与报告文字、JSON 的 `exportInfo/comments/file/thread` 外层结构。修复原生成器只读旧 `isResolved/range`、没有读取现行 `status/anchor` 的问题；现行状态优先，行号使用首个锚点的零基行号加一，兼容旧字段。
- JSON 保留完整 canonical 记录和原兼容别名，包含全部多范围锚点、UUID、标签、状态、消息及未知元数据；不只导出总览页面的扁平投影。Code 原生将磁盘元数据合回原加载器的当前 Markdown 消息，保留消息未知字段；Lite 从已有完整存储读取同一数据，源文件保持原样。
- Lite 总览和导出共用同一批注索引扫描 / 身份恢复 / 事务校验，不另建一个 Lite 批注解析器。无原生路径的 Web 根保留原相对路径和 UUID，`absolutePath` 留空。旧 Windows 路径恢复与 JSON / SQLite 跟踪后端继续使用原规则。
- Code 原生导出直接枚举实际批注索引，不依赖原树的过滤状态、扫描 Worker 是否完成或有无文件身份；孤立文档使用 UUID / 可得路径作为报告来源。现有树和其扫描生命周期保留，本批没有移植完整批注树。
- 同一注册器最多执行一个导出，开始提示前捕获工程；取消、卸载、离开再返回同一工程均使旧操作失效。读数据、保存提示、排队写入、完成反馈及后续打开都校验会话；部分命令注册失败回收本批新增注册并保留外部命令。
- 两端保护脏批注源、脏导出目标、源正文 / 批注存储 / 跟踪数据库目标，并检查大小写不同的路径。保存沿用各自已有文本事务，目标在准备后变化时拒绝，普通写入失败恢复；不声称跨进程排他或断电原子事务。Lite 的“显示在文件夹中”通过现有工作台 Explorer 完成。

## 验证

验证全部串行、BelowNormal、Node 堆 2 GB、Vitest 单 worker，无开发服务器、完整 SPA / APK 构建、提交或部署。

- `.comments-export-regression-final.log`：导出、原批注总览和原批注核心三文件 35 项通过，其中新导出文件 20 项。覆盖三命令、三格式、现行 / 旧状态及范围、多范围 / 未知字段合并、取消、重复调用、工程往返、排队写入退休、失败重试、打开 / 揭示及注册冲突清理。实际原生磁盘适配器验证目标变化 / 脏目标 / 脏源拒绝、写入成功和写入已改字节后报错的恢复。
- `.comments-export-workspace-final.log`：实际 Lite 命令 / 配置 / 文档 / 临时工作区 11 项通过、373 项未运行。原 JSON / SQLite 后端分别执行全部三种报告，原批注索引 / 元数据 / Markdown 和数据库字节不变；验证旧路径恢复、原 UUID、多锚点、实际 Markdown 正文及未知字段。另覆盖大小写别名脏目标、源正文目标、脏元数据源和真实队列阻塞后的工程往返退休，回归原总览 / 侧栏及无原生路径的 Web 根读取。
- 四文件去重共 46 项通过。首次导出用例发现 URI 对象会在读取 `fsPath` 后增加内部缓存，已把后续操作断言改为比较标准 URI 字符串；产品后续操作按原行为运行。
- `.comments-export-preview-final.log`、`.comments-export-code-compile-final.log`、`.comments-export-lite-types-final.log`：共享 preview、Code 完整编译、Lite 完整 vue-tsc 通过。
- `.comments-export-code-lint-final.log`、`.comments-export-lite-lint-final.log`：本批两端源码、相关测试和脚本定向 lint 通过。
- `.comments-export-browser.log`：公开包独立打包为单一浏览器 ESM，执行原三个命令 / 格式、现行状态与锚点、工程往返退休及清理；零外部 / 动态 / Node 导入。这是注入宿主的模块执行验证，不是实际浏览器页面或 Android 真机验收。

实际 Android / Code Extension Host、跨设备 Git 往返、完整批注树、其他原模块 / API / 激活协议和独立扩展分发仍需继续，完整目标保持 active。

本批相关文件空白与新脚本语法检查通过。20:50:13 收尾确认项目 / 其他非工具 Node 与 esbuild 为 0，7 个工具 Node 驻留共 51 MB，可用物理内存 8.31 GB；全部检查会话已结束，见父目录 `.comments-export-process-final.log`。
