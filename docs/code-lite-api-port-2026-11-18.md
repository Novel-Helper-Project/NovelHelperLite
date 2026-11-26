# Code / Lite 设置、编辑器 API 与排版共用层

本轮以 Code 0.5.10 为源，优先共享源码，不在 Lite 维护另一份业务实现。这里的兼容层是已接入真实 Monaco / 工作区存储的 API 子集，并非完整 VS Code 扩展宿主。

## 共用方式

- Code `scripts/generate-compat-configuration.cjs` 从自己的 `package.json`、中文 NLS 自动生成全部设置定义、默认值、描述、枚举与约束。Code 编译和 Lite 构建都会更新它。设置条目仍由 Code 定义。
- Code `src/compat-core` 提供配置合并、位置/范围/选区、事件和生命周期、排版算法、切段计划、角色装饰选项。两端从同一来源使用它们。
- Lite 的 Vite / Vitest 将 `import * as vscode from 'vscode'` 绑定到 `src/services/codeApi.ts`。Code 正常使用真正的 VS Code API。
- **Lite 直接导入 Code `src/typeset/format.ts`，无副本。** 两个排版命令的命令注册、配置读取、文本读取、范围计算、编辑调用完全是同一份源码。集成测试执行这个真实模块，验证一次编辑和一次撤销即可恢复原文。
- Code 和 Lite 的智慧切段共享 `planTypesetEnter`，各自只处理宿主的快捷键、输入法、Markdown All In One / 原生回车转发。角色前景和背景也使用共同的 `roleDecorationOptions`。

新模块应首先放到 Code 所属目录，再由 Lite 直接引用。只有涉及宿主能力时才添加适配；不要复制两份算法再分别维护。

## 已实现 API

| API | Lite 行为 |
| --- | --- |
| `workspace.getConfiguration(section, scope)` | 默认值、设备用户、工作区、语言覆盖；嵌套对象合并、数组替换、`get/has/inspect/update`，资源绑定到打开文件所属根目录 |
| `workspace.onDidChangeConfiguration` | 可释放订阅、thisArgs、subscriptions 数组、`affectsConfiguration`；更新时按键/根目录/语言失效，外部重新读取保守失效 |
| `ConfigurationTarget` | Global 保存在设备；Workspace 写 `.vscode/settings.json`；当前单根工作区的 WorkspaceFolder 写同一个根目录设置文件 |
| `Position/Range/Selection` | Code 的零基 UTF-16 坐标，比较、移动、交并集、反向选区；边界转换为 Monaco 的一基坐标 |
| `Disposable/EventEmitter` | 订阅、销毁、聚合销毁、thisArgs、subscriptions 数组 |
| `window.createTextEditorDecorationType` / `TextEditor.setDecorations` | 真实 Monaco 装饰集合与 CSS；每个类型/编辑器互相独立，可清空和销毁 |
| 装饰选项 | 文字/背景色、粗斜体、下划线/删除线、边框、透明度、字距、整行、浅深主题、前后文本、悬浮 Markdown、范围增长行为、概览标尺、可访问的 gutter 图标 |
| `window.activeTextEditor/visibleTextEditors` | 随标签页激活/隐藏更新，排除 keep-alive 缓存中的隐藏编辑器 |
| 文档/编辑器 | `getText/lineAt/positionAt/offsetAt`、基本元数据、选区、缩进选项、`edit` 的 insert/replace/delete、`revealRange`；编辑经过只读检查、版本检查和撤销边界 |
| `commands` | registerCommand、registerTextEditorCommand、executeCommand、getCommands；未知命令报错；工具栏指定文件执行，防止异步切换后操作错文件 |
| `Uri/ThemeColor` | Monaco URI 与 Code 风格主题颜色标识 |

配置文件使用 JSONC 无损局部修改，保留注释、未知属性和换行风格；格式错误时拒绝写入。工作区写入经过现有变更队列、文件基线检查和普通 I/O 失败回滚。读取所得配置是快照；更新后应重新调用 getConfiguration。

## 操作入口和写作行为

- 设置页增加“Code 设置”，可搜索全部注册项，编辑用户/工作区覆盖并恢复继承值。只有 Code 声明为 language-overridable 的设置可选 Markdown/纯文本覆盖，其余设置沿用 Code 的作用域限制。注册完整设置不代表相应 Code 功能已经全部在 Lite 实现。
- Monaco 小说文本工具栏增加“排版”：规范排版、补齐段间空行、智慧切段/跳出引号、排版设置。
- 使用 Code 的 `andrea.typeset.*` 键。原来源码支持但未注册的 `firstLineIndentSpaces` 已补入 Code；修复了 Code 注册默认后置符号中缺少中文弯引号的问题。
- 切段、跳出、段间空行、缩进、去尾空格、多光标和 CRLF 共用规则。智慧切段使用编辑器缩进；全文排版优先使用 firstLineIndentSpaces。关闭缩进时保留原文缩进。
- 格式化保护 frontmatter、反引号/波浪线围栏和独立行 `$$` 数学块。保留标题、列表、引用和表格结构。不会自动把一行中的每个句号切成段落。
- 选中文本、行中、空行、列表/引用、代码/数学上下文交给宿主原生 Enter。Code 保留 Markdown All In One 转发，原生回退改为 default:type，避免再次进入 type 拦截器。
- Lite 的输入法组合期间不执行智慧回车。可取消的 beforeinput 支持移动端换段和自定义成对符号；普通输入由 Monaco 原生成对引擎兜底。中文输入法补齐默认关闭；开启后仅补齐单次提交的开引号，检查模型版本和光标，不模拟系统按键。

## 边界

- 完整扩展启动、Node 模块、原生键盘、TreeView、Webview、终端、外部 VS Code 扩展命令等没有被模拟；这些仍需宿主适配。复制任意 extension.ts 不会自动运行。
- 仍是单根工作区；并不实现完整 `.code-workspace` 多根设置层。WorkspaceFolder 目标目前与唯一根目录对应。
- 原有模块仍有直接读取设置文件的路径。排版、高亮渲染已接入本层；不能把所有设置控件都视为对应功能已移植。数据库的未显式配置检测保持既有行为，不用默认 json 覆盖已有 SQLite 的检测。
- 装饰仅覆盖上述选项。Code 本地 file:// 图标不能直接成为浏览器可访问资源；尚无完整扩展资源 URI 转换。实际文字宽度、主题和输入法表现仍需设备验证。
- 原生输入法产生不可取消事件时保留 Monaco 行为；多字符输入、粘贴、选区替换不被简化为逐字自动配对。
- 该轮通过自动化适配测试与 SPA 构建；没有完成浏览器交互和 Android 真机输入法验收，也没有新增 Android 原生层修改。

## 验证结果（2026-11-19）

- Lite：19 个测试文件、103 个测试通过；vue-tsc、完整 lint、SPA 生产构建通过。
- Code：完整 TypeScript 编译、本轮修改模块 lint、8 个共享核心回归测试通过。
- 新增覆盖包括全部设置定义/默认值对齐、配置层级/作用域、JSONC 注释保留、跨工作区写入归属、实际 Code 命令在 Lite 执行和撤销、装饰跨编辑器销毁、隐藏标签页、中文/Markdown/CRLF/多光标排版、输入法候选 Enter、粘贴和延迟补引号取消。设备表现仍按上述边界留待真机验收。
