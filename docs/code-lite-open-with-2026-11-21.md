# 共用 Code 打开方式与通用编辑器选择（2026-11-21，第117批）

Code 原 `commands/openWith.ts` 进入原 portable ANH 入口，Lite 不再缺少 `AndreaNovelHelper.openWith` 命令。Lite Editor 提供标准 `explorer.openWith` 选择器，候选来自通用编辑器注册表；ANH 只注册自身的角色 / 关系 / 时间线编辑器，沿用原文件格式。

## 共享源码和平台职责

- Code 命令删除唯一 Node `path` 导入，改从已解码 URI 取文件名。原参数（Uri、resourceUri、uri）和原生打开方式回退保留；无参时使用标准 TabGroups 的活动文档 URI，支持没有 TextEditor 的自定义编辑器标签。
- 共享注册拥有取消生命周期，停用期间不注册新命令；原生回退选择器在工作区切换或扩展卸载时取消。来自标准命令的真实 FileSystemError 继续报告，不再被误当成“没有内置命令”而弹第二个选择器。
- `codeEditorViews.ts` 拥有通用选择器。按每个 provider 的显式 editorMode 检查文件兼容性，列出手动启用的富文本和 ANH 图形编辑器；标注当前模式。
- 捕获最初编辑器组与标签，选择期间可以切换其他分屏；确认只更新原标签视图，支持超出 ViewColumn.Nine 的布局。关闭原标签、组或卸载所选 provider 后拒绝旧选择；同根往返和工作区身份变化永久退休请求。
- 复用原 `openCodeEditorWith` 的文档 / 分组流程；通用媒体编辑器首次打开时按真实 FsEntry 读取 Blob，校验请求后才创建媒体 URL，图片 / PDF 源字节不写回。
- 文件树右键 / 移动端长按菜单新增“打开方式…”，使用标准命令；通用命令面板增加同一入口。原 Code 树菜单继续调用原 ANH 命令。
- “打开的编辑器”列表改为显示真实标签引用的文档，预读取但取消选择的隐藏 TextDocument 不会因此出现在打开列表。

## 验证范围

真实临时工程验证原 Code 命令、实际时间线 / 关系提供器、字面百分号文件名、分屏模式隔离、超过9组的文本 / 图形视图、未保存内容保留、取消与各种退休、原生回退取消及实际图片 Blob 字节。显示编辑器组件由受控工作台事件代替，不能据此宣称完成全部图形编辑器界面验收。

浏览器验证脚本 `scripts/verify-open-with-core.mjs` 将实际 Code 命令构建成单一浏览器 ESM，拒绝 Node / require / 运行时导入，并执行原命令注册、委托、原生回退和自定义活动标签定位。

验证结果：

- `.open-with-regression.log`：6文件318项全部通过，覆盖真实工程、原命令、编辑器门面、分组 / TabGroups、扩展生命周期和保存安全。
- `.open-with-focused-final.log`：最终13项打开方式专项通过，包含取消后标准标签列表为空及媒体读取退休；这些用例已经计入318项，不重复累计。
- `.open-with-lite-types-verified.log` / `.open-with-code-compile.log`：Lite全量类型检查与Code全量编译通过。
- `.open-with-lite-lint-final.log` / `.open-with-code-lint.log`：本批两端源码、测试、启动入口和浏览器脚本lint零错误 / 警告。修正了触及的通用启动文件原有内联import类型写法。
- `.open-with-browser-bundle.log`：实际共享命令的浏览器构建和执行通过；没有运行时导入、Node全局或Node内置模块。
- 两仓本批diff及新增文件空白检查通过。所有重型任务串行BelowNormal、2GB堆，Vitest仅1个worker；回归期间抽样主进程加worker约452MB。
- `.open-with-process-final.log`：收尾项目 / 其他非工具Node与esbuild为0，7个工具Node合计40.4MB，可用内存约11.82GB。未启动开发服务、完整SPA / APK构建、提交或部署。

## 边界

浏览器没有因此获得系统文件管理器或任意外部程序启动能力；Code 原生回退保留原行为，正常 Lite 流程使用宿主内已注册编辑器。取消可能保留已加载的隐藏 TextDocument，不创建新标签或写入文件。新菜单不是多根工作区支持，也未改变工程 / 两种数据库格式。真机 / 真实浏览器组件与输入验收、其余 API 和独立扩展分发继续，完整持续目标 active。
