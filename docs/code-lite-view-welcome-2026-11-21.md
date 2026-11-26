# 标准侧栏容器命令与 viewsWelcome（第143批）

第142批已经按 Code 原清单组织侧栏，但扩展仍不能通过标准容器命令打开它，空树也只显示固定占位文字。本批补齐通用 Lite Editor 宿主接口，让扩展继续声明和调用 Code 使用的清单 / command API；没有另建 ANH 工作区或数据库格式。

## 实现

- Code 所属贡献形状和原生成器增加 `viewsWelcome`。原 ANH 清单目前没有该内容，生成结果为空数组；本批提供通用宿主能力，不虚构 ANH 业务欢迎页。
- Lite 工作台启动时绑定标准 `workbench.view.extension.<containerId>` 命令到现有 command 注册表。贡献加载后同步可用，移除贡献时注销；注册过程防止 command revision 重入，部分注册失败回收本批新增命令并保留外部命令。命令执行时再次检查实际提供器和显示条件，未实现 / 不可见容器明确失败。
- 容器命令沿用现有移动端 shell 展开事件，打开原容器并聚焦其当前选中视图。便签四树与通用扩展视图都使用真实树 / iframe 聚焦接口，保留原选择和单一 Webview 宿主。
- 原 `<viewId>.focus` / TreeView reveal 请求可先于父组件容器更新到达；树组件等待自己的可见视图与 active 状态匹配后定位，执行前再次检查请求是否仍有效。空树具备可聚焦根，原节点聚焦 / 滚动继续复用。
- `viewsWelcome` 解析原 `view`、`contents`、`when`、`group`、`enablement`；上下文包含 view 与已有 config / setContext，支持 `when: default` 回退及分组顺序。只有已加载完成、无错误、无内容且无提供器消息的树显示引导；空 MarkdownString 消息不抑制引导。
- 独占一行的 Markdown 链接显示为按钮，普通文本使用已有 MarkdownString / 消毒器 / 资源桥；代码块和缩进代码不会变成按钮。命令信任列表仅来自实际解析的链接，原命令 URI 参数通过已有解析器解码。按钮检查命令是否实现及原 enablement，inline 命令执行也重新检查当前贡献与状态。
- `CodeMarkdown.vue` 增加可选链接宿主，在既有 URI / trust 校验后调用；欢迎组件据此阻止已移除贡献、已切换视图或已卸载组件的旧链接执行。保持原通用 Markdown 默认行为。
- 树标题使用原贡献名称回退，动态标题与消息依赖真实树 revision，修复缓存导致消息更新后旧欢迎内容仍显示的问题。

## 范围

本批验证针对通用清单 / command / Vue 树和 iframe 接口。没有修改工程格式，不新增 JSON / SQLite 专项写入，也没有启动开发服务器或完整 SPA / APK 构建、提交、部署或新增真机 / 真实浏览器 / Code Extension Host 手工验收。

欢迎内容由扩展清单贡献；工作区任意 Markdown 文本不会因此获得执行命令的权限。未实现的容器位置、完整拖动 / 多树同时折叠布局、完整 Extension Host 激活协议、其他 API、独立分发和真实跨设备 Git 接续仍需继续；完整移植目标保持 active。

## 已完成的验证

父目录 `.view-welcome-rules.log` 记录原贡献 / 命令绑定、Markdown 与树 API 三文件 23 项通过；`.view-welcome-command-registry.log` 记录真实 command 注册表与原菜单回归 4 项通过、43 项未运行；`.view-welcome-ui.log` 记录生产 Vue 侧栏、树、欢迎内容和真实 iframe 三文件 11 项通过。七文件去重共 38 项通过，未启动完整测试套件。

真实组件回归覆盖初始加载 / 有内容 / 原提供器消息抑制引导、空消息、动态标题、清单移除、原命令 enablement、URI 参数、行内命令、空树聚焦与父容器更新前的节点聚焦请求；保留已有 Webview 的重试、状态、retain 身份及消息校验。真实 command 注册表验证贡献加载后立即执行标准容器命令，移除贡献后命令不可执行；独立规则测试验证冲突注册的局部回收和外部命令保留。

本批原树消息回归最初暴露欢迎内容的 computed 未订阅树 revision；已修复并通过动态消息 / 标题用例。验证采用串行 BelowNormal、2 GB Node 堆、Vitest 单 worker，没有并行启动编译或测试。

`.view-welcome-core.log`、`.view-welcome-code-compile.log`、`.view-welcome-lite-types.log` 分别记录共享 Core 主模块、Code 完整编译及 Lite 完整 vue-tsc 通过；`.view-welcome-code-lint.log`、`.view-welcome-lite-lint.log` 记录本批两端定向 lint 通过。原清单生成器语法通过，重新生成的贡献 / 设置 / snippets 三文件哈希保持一致。

本批20个相关文件的尾随空白检查通过。20:10:50最终进程检查确认项目 / 其他非工具Node与esbuild为0，7个Codex工具Node驻留共47.3MB，可用物理内存7.01GB；全部检查会话已结束，见父目录 `.view-welcome-process-final.log`。
