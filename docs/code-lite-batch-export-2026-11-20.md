# Code 原批量导出与 Webview 主题移植（2026-11-20）

本批继续 ANH Core → ANH Lite 的持续目标。Lite 可以通过原命令 `andrea.batchExport.open` 使用 Code 原批量导出面板，按章节多选导出 TXT。两端复用同一个控制器、排序器、Markdown/Obsidian 解析器和原始面板文件，没有新增 ANH 工程或数据库格式。

## 源码归属

- Code `src/commands/portableBatchExport.ts`：章节发现、原目录排除、原 `compareNames` 排序、选中项解析、导出计划、覆盖确认、原 TXT 规则、进度、并发与面板/扩展生命周期。
- Code `src/commands/batchExport.ts`：调用上述控制器，目录选择仍使用原生 Code 对话框；PDF/PNG/SVG/HTML 委托原 `renderFromTemplate`、`compileTypstWithLog`、脚本渲染器及原临时目录。
- Code `src/typst/portable.ts`：公开共享 ESM 接口；Lite 不维护控制器副本。
- Code `media/batch-export.html`：两端同一个文件；增加宿主能力、执行中/进度/完成/错误协议、失效选择清理和窄屏样式，修正原 placeholder 引号。
- ANH Lite `src/anh/batchExport.ts`：只接入工程目录选择、平台限额及已有文本事务。由扩展 createContext 注册，卸载释放。
- Lite Editor `src/services/codeWebviewTheme.ts`、`codeWebviewHtml.ts`、`CodeWebviewPanel.vue`：通用隔离 Webview 的主题变量/标准类桥接。

## 导出行为

只读取当前第一个工作区内已列出的 `.md` / `.txt` 文件，跳过原内部目录与符号链接。保留目录结构或平铺导出；同批输出重名、覆盖所选源章节、目录逃逸及伪造未由宿主选择的输出目录都会拒绝。已有输出先列出路径并确认覆盖；TXT 目标确认前保留基线，修改后拒绝覆盖。未保存的导出目标受保护，单章失败记录在原输出通道并继续其他章。

与 Code 原实现一致，正文来源是磁盘已保存版本，不自动保存或导出未保存的源编辑。TXT 继续采用原批量导出的 `text` 块规则，并经过原 Obsidian 配置处理；列表/代码块等不具备 `text` 属性的块不会通过这一旧规则输出。本批没有把它悄悄换成预览的另一种序列化口径。

Lite 目标限定为当前工程内已有目录，支持 `.` 根目录。实际写入经原 `ProjectTextTransaction`、mutation gate、dirty/基线检查；新增可选贡献资格检查，排队、事务内读取后、实际发布阶段都能拒绝已卸载的贡献。切换工程后永久退休旧宿主，离开再返回不能复活；关闭面板或卸载会停止尚未发布的工作，不发送虚假成功。已完成的章保留，不宣称整个批次原子回滚；外部进程比较交换及已经发出的原生编译进程中断不在保证范围内。

Lite 当前支持 TXT，最多2000个章节、单文件2 MiB，目录深度最多64层。PDF/PNG/SVG/HTML 在原面板禁用并解释需要 Typst 编译器，宿主同时拒绝伪造格式请求。Code 原生仍接入原有全部格式；本批没有接入 Lite 的完整编译器或字体。仅处理第一个根目录，不声称完成多根工作区的批量导出。

## 通用 Webview 主题

真实浏览器暴露原面板深色下文字发黑：隔离 iframe 不会继承宿主 CSS 变量。修复放在 Lite Editor，读取实际工作台的 `--vscode-*` 变量、字体及深浅主题，设置标准 `vscode-dark` / `vscode-light` 类和 `data-vscode-theme-kind`。宿主类/样式变化通过受令牌保护的内部消息同步，不重建脚本页面，不清除表单或 acquireVsCodeApi 状态，也不把内部主题消息交给扩展。无脚本页面在主题变化时重新准备文档。

这覆盖 Lite 当前已有主题变量与深浅模式，不等于完整 VS Code 主题扩展、完整颜色 token 或高对比度引擎。桥接不改工程设置文件。

## 验证

本批新增20项：批量导出16项、真实工程文本事务取消2项、隔离 Webview 主题2项。最终全量 **88文件 / 922项通过**，104.24s，maxWorkers=2（父目录 `.batch-export-all-tests-final.log`）。定向真实工程/导出2文件178项、主题/导出2文件28项也通过。Code 完整 TypeScript 与本批 lint、Lite vue-tsc 与完整源码/本批测试 lint 均通过。

真实浏览器 `test/browser/batchExport.html` 使用唯一 OPFS 工程和原 JSON/SQLite 数据库，实际点击原面板、选择输出目录、全选、展开和导出。两种后端均逐文件核对原解析结果、源文件字节、未保存灵感，随后正常保存并确认原 UUID、JSONC 注释仍在。原样 Markdown、CRLF TXT、Wiki 显示名和 emoji 均参与。主题切换保留目录及2个选择；390×844手机视口的根宽度/scrollWidth均390px。最终 warning/error 为 `[]`。

证据在父目录 `.batch-export-desktop.jpg`、`.batch-export-mobile.jpg`、`.batch-export-light-theme.jpg`、`.batch-export-browser-console.json`。专用开发会话使用9002（92686），未操作用户9000；旧9001当时被占用，Quasar自动选择9002。工作区内依赖缓存备份 `deps-before-batch-export-20261120` 保留。

最初测试桩的 Windows 盘符大小写与未传原 Obsidian 选项造成错误断言，修正桩和参考配置后通过；新增 JSDOM 消息源使用显式 DOM Window 类型转换。一次浏览器验收在保存检查完成前立即切换工程，正确触发取消并使夹具报错；给验收按钮加入运行中互斥，按顺序完整重验两种后端通过，没有放宽生产保存检查。

全量之后的最终审查补齐关闭旧面板后错误回调的归属检查，避免迟到取消/监听错误污染新面板；同一16项导出测试增加关闭后立即重开断言，与12项Webview测试共28项再次通过（.batch-export-final-guard-tests.log）。Code最终完整类型/scoped lint及Lite完整源码/本批测试lint再次exit0。首轮生产构建为这一修正主动停止，不能算通过；最终生产构建/实际Worker结果在持续目标记录追加。没有提交或部署；Android APK/真机/原生权限及输入法未在本批新增验收。独立扩展分发、完整 Typst 编译字体、更多 Node/vscode/MCP、SnippetTextEdit/NotebookEdit、整体资源预览/撤销、全局快捷键/片段管理等持续目标仍保留，本批为 progress。


最终SPA生产构建及三个实际生产Worker检查全部exit0，详见持续目标记录及父目录 `.batch-export-build-verified.log`、`.batch-export-{script,role,count}-worker.log`。没有把先前主动中止的构建计入通过；已有Node externalize、浏览器支持数据及chunk大小提示仍在。
