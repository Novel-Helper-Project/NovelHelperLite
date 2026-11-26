# 原关系表命令与标准文件选择（2026-11-21，第137批）

Code 原生与 Lite 共用 `registerPortableRelationshipCommands`，Lite 通过 `@anh/compat-core/relationship-commands` 公开入口接入六个原命令：

- `andrea.showRelationshipTable`
- `andrea.parseCurrentFileRelationships`
- `andrea.queryRelationshipsByRole`
- `andrea.clearRelationshipTable`
- `andrea.importRelationships`
- `andrea.exportRelationships`

Code 原命令源文件成为薄原生适配器，原生仍使用原全局关系管理器，复用原解析器、统计、查询与导入导出协议。原 manifest 增加六个命令标题，Lite 从原清单生成贡献，命令面板使用同一组 ID / 标题。

## 关系数据与工作区

导出保持原 `{ relationships: [[id, record], ...], timestamp }` JSON 结构和稳定 ID；原 UUID、强度 0、方向 false、嵌套未知元数据得到保留。导入先验证所有元组、必需字段、元数据对象及重复 ID，通过后替换运行时表，避免旧实现先清空再因坏记录而半途失败；原 UUID 映射从导入记录恢复。Code / Lite 使用同一个修改后的管理器。

当前文档解析读取捕获的实际缓冲，包括未保存内容，支持原 JSON / JSON5 / RJSON5 与原画布 / 列表解析规则，并接续预览 / 批注的有效源。读取期间文档被关闭、内容改变或有效源切换时拒绝旧操作。正文文件不因解析而自动保存。

Lite 正式图谱入口和六个命令共用一个工作区关系表，由 Code 所属角色 / 关系读取器初始化。图谱刷新可见解析、清空及导入的结果；并发首次加载合并为同一实例。工作区身份或根目录往返使旧 session 退休；原库失效后从源文件重建，待确认命令拒绝旧代关系表。清空沿用 Code 的内存表语义，角色库刷新后可重新从源文件建立关系。

单次运行阻止重复提示和交错导入 / 导出；注册失败清理部分命令与监听，卸载取消可取消的输入。关系表 Markdown 对表格单元的管道符、换行和 HTML 字符转义。

Lite 导出复用已有原工程文本事务、工作区写入队列、原文冲突检测、脏缓冲保护和干净文档刷新；普通 I/O 失败及写入中工作区退休执行既有恢复。此处仍是乐观检查与普通异常恢复，不承诺跨进程独占或掉电原子性。

## Lite Editor 通用 API

原 `window.showOpenDialog` 只有目录选择能力，无法直接执行这些原导入命令。新增通用 `codeFileOpenDialog.ts`，使用当前授权工作区的标准文件系统及 QuickPick：

- 浏览实际目录，支持上级目录、扩展名过滤（含大小写）、默认文件所在目录、单选 / 多选及取消。
- 文件 URI 保留中文、百分号、空格和井号，不打开或改写所选文档。
- 不浏览符号链接，工作区身份 / 根往返使旧选择失效；目录选择仍沿用原平台目录授权。

文件选择目前作用于当前授权工作区；工作区外单个文件能力、多根及文件 / 文件夹混合选择继续保留在通用 API 后续范围。

## 验证与后续

相关回归覆盖六个工作流程、实际原生适配器、原格式往返、损坏导入保护、取消 / 源变化 / 退休 / 重复注册，实际图谱协议及扩展启停。实际 Lite 工作区包含 JSON / SQLite 两种原跟踪库，运行全部六个命令、真实文件选择与保存输入、同一图谱刷新、未保存关系缓冲及完整数据库目录字节比对；脏目标、写入失败、写入中退休、库失效和并发初始化另有专项。

原生关系解析 / 图谱 / 增强回归 10 项通过。公开命令包实际构建为无 Node 运行时导入的单个浏览器 ESM，并执行全部六命令、原导出往返、UUID 映射和卸载清理。浏览器专项的编辑器 / 文件平台边界为窄测试宿主，实际文件读写由工作区集成用例覆盖。

最终 5 文件 **60 项相关回归通过，346 项工作区用例未运行**（父目录 `.relationship-commands-regression-final.log`）；末次导出适配改为标准 `workspace.asRelativePath`，避免依赖 Web 目录具备原生绝对路径，之后图谱 / 导出 12 项再次通过、356 项未运行（`.relationship-commands-export-final.log`，这 12 项包含在上述 60 项中）。两种数据库的集成验证比较完整数据库目录文件字节，同时保留原角色 / 关系库及未保存源缓冲。

共享 Core 主模块 / preview 构建、Code 完整编译、Lite 完整类型、本批两端定向 lint、相关空白和新增脚本语法检查通过。证据为 `.relationship-commands-core.log`、`.relationship-commands-preview.log`、`.relationship-commands-code-compile.log`、`.relationship-commands-lite-types.log`、`.relationship-commands-code-lint.log`、`.relationship-commands-lite-lint.log`；末次薄适配 lint 另见 `.relationship-commands-adapter-lint-final.log`。原生 10 项见 `.relationship-commands-native.log`，浏览器 ESM 见 `.relationship-commands-browser.log`。

Android 真机、实际浏览器文件授权界面、真实 Extension Host、跨设备 Git 往返及独立扩展分发继续验收，完整持续目标保持 active。检查继续串行、BelowNormal、Node 2 GB 堆、Vitest 单 worker；没有开发服务器、完整 SPA / APK 构建、提交或部署。

17:34:09 收尾项目 / 其他非 Codex Node、esbuild 为 0，7 个工具 Node 合计驻留 48.1 MB，可用物理内存 9.53 GB；全部检查会话结束，证据见 `.relationship-commands-process-final.log`。
