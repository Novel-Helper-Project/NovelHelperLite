# 共用角色源打开流程与工作区事件（第119节）

## Code 所有的共用流程

原生全部角色树、文章角色树和 Lite 原来分别实现了角色源文件打开。原生树会读取 `andrea.roleJson5.openWithRoleManager`，Lite 忽略该设置；两端都曾用名字第一次出现的位置定位，可能选到说明文字或注释。旧 `andrea.openRoleSource` 另有原生同步磁盘读取逻辑，没有进入 portable 入口。

现在 `src/commands/openRoleSource.ts` 所有逻辑归 Code，三种入口共用同一实现：

- 原生两棵树调用 `registerRoleTreeSourceCommand`；Lite 原角色树直接注册同一函数，文章角色命令仍沿原 ID 委托。
- 原 `andrea.openRoleSource` 注册到 portable ANH 入口。数组、位置参数、原对象字段别名和 JSON 字符串参数保留。
- 只通过标准 `vscode.commands` / `workspace` / TextEditor API 运行。模块不再依赖原生主扩展、`defProv` 或 Node 文件读取。
- 两端读取当前 TextDocument，并调用已有 Code `roleDefinitionOffset`，不再在树代码中各自 `indexOf`。未保存文字、百分号路径和未知字段原字节不变。

`roleDefinitionOffset` 只补齐严格索引类型检查；本批没有另造角色解析器，也没有宣称完整对象映射字段定位已经完成。

## 原设置和展示行为

树入口对 `.json5` 继续使用原 `andrea.roleJson5.openWithRoleManager` 设置；原清单默认值为 true，所以 Lite 实际会遵循原默认值打开角色卡并定位角色。原 `andrea.roleJson5Editor.def` 命令及对象参数没有改名。图形编辑器执行失败后回退到文本；已退休请求不再回退。

树文本入口保留 `preview:true`，原显式源文件命令保留 `preview:false`。旧命令定位不到定义时打开首行，树预览定位不到时不主动重设选择。原生树的巨大文件阈值、长度乘1.8和前8KiB搜索范围保留，显式旧命令仍搜索完整文档。`.ojson5` 不自动采用该 `.json5` 树偏好规则，保留原生行为。

无效对象不打开文件。每个注册拥有请求取消令牌；较新的同命令请求、扩展卸载或工作区变化会退休旧操作。视图挂载期间文档版本变化，也不继续修改选择或滚动。命令不保存角色库、设置或数据库；测试中的偏好切换由测试显式执行。

## Lite Editor 通用接口修正

实际读取测试发现 `onDidChangeWorkspaceFolders` 原来使用异步根监听：同一 tick 离开再返回时事件被合并，而且 workspaceId 变化不触发该事件。现改为同步监听真实根和工作区身份。身份变化时按同一目录移除 / 添加报告，新请求会捕获新的作用域；旧请求永久取消。已有 `andrea.openFileAt` 也通过实际读取测试覆盖此缺口。

`vscode.openWith` 在动态加载编辑器模块前捕获已有通用工作区作用域，在加载后、实际文件读取 / 媒体准备后及返回前确认作用域。`window.showTextDocument` 同样在读取前捕获，并在打开标签前和等待 Monaco 期间校验。直接标准 API 和 ANH 图形打开流程都拒绝根 / 身份切走再切回的旧操作。这些仍是通用编辑器接口，无新增 ANH 私有打开协议。

## 证据和边界

专项测试使用真实临时工程、Lite 命令 / 配置 / 编辑器注册表和完整 portable ANH 入口，验证原默认角色卡偏好、两个树 ID、图形失败回退、旧链接、脏源文字与源文件原字节；单 tick 根 / 身份往返覆盖旧源命令、文件定位、角色树图形打开、直接 `vscode.openWith` 和真实 `window.showTextDocument`。

原生测试加载真实 native 适配器、角色源命令、已有定义定位器和角色树 / 文章角色提供器，宿主 API 使用替身；浏览器验证实际构建并执行 Code 文件 / 角色源命令，没有 Node 运行时依赖。详细结果与日志在收尾记录。

本批最终相关7文件410项回归通过，日志 `.role-source-regression.log`；原生4个测试文件16项通过，日志 `.role-source-native-tests.log`。两端全量类型 / 编译、共享Core构建、源码lint与浏览器验证结果分别见 `.role-source-lite-types-verified.log`、`.role-source-code-compile-final.log`、`.role-source-core-types.log`、`.role-source-lite-lint-final.log`、`.role-source-code-lint-final.log` 和 `.role-source-browser-bundle.log`。不存在专项与总回归相加的计数。

所有重型检查串行、BelowNormal、2GB堆，Vitest单worker；本批测试的一次采样中协调进程和唯一worker合计约419MB。最终进程审计记录在 `.role-source-process-final.log`。

最终进程审计：项目 / 非工具Node及esbuild为0；工具Node共7个、驻留约48.8MB，可用物理内存约11.73GB。两端全量类型 / 编译、Core构建、两端本批7文件零警告lint和差异空白 / 冲突标记检查均已完成。

取消可能保留预读的隐藏 TextDocument；已发出的宿主视图操作不会自动回滚，命令停止后续选择 / 滚动。原对象映射精确位置、复杂格式定位增强、Android / Code Extension Host 实际界面、其余平台 API 和独立扩展分发仍需继续。没有启动开发服务、完整 SPA / APK 构建、提交或部署；完整移植目标继续 active。
