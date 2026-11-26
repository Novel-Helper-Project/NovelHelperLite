# 原包管理器资源创建命令同源移植（第147批）

Code 包管理器的七个资源创建命令此前没有注册到 Lite。本批将原提示、格式选择、命名、冲突处理和模板抽为 Code 所属公开入口 `@anh/compat-core/resource-creation`，原包管理器与 ANH Lite 共用实现。Lite Editor 继续只提供标准命令、提示、工作区文件操作和编辑器 API。

## 实现

- 接通原 `AndreaNovelHelper.createCharacterGallery`、`createSensitiveWords`、`createVocabulary`、`createRoleFile`、`createRelationshipFile`、`createTimelineFile`、`createRegexPatterns`。Lite 可通过原命令面板执行；Code 原包管理器菜单沿用同一批原 ID。
- 三种库保留原 JSON5 / TXT / Markdown / CSV / TOML 选择、原模板、CSV lookupKeys 列、自动关键词设置和 `role/sensitive/vocab` 命名；关闭自动命名时沿用原 legacy 默认名称。冲突时保留已有文件，以原 `_YYYYMMDD_HHmmss` / 递增后缀创建新文件。命名函数也供 Code 原资源重命名逻辑继续共用。
- OJSON5 角色、RJSON5 关系与 TJSON5 时间线使用从原 Code 文件直接提取的模板字面量，结构及原示例不变。UUID v7 使用原布局函数，Code 提供系统随机数，Lite 使用 Web Crypto；不另造 Lite 数据结构。
- 正则配置保留原 Markdown / JSON5 模板及命名，修复原第二步取消仍创建默认文件的问题。结构化同名文件拒绝覆盖；非法路径、跨工程目标、数据库目录和 Windows 保留名称拒绝写入，文件名仍保留合法的百分号 / 井号等字符。
- 原节点 / URI 目标在提示前捕获，文件目标使用其父目录。没有节点时优先使用已有 `novel-helper`，否则使用工作区根，使原命令可直接在命令面板调用。Code 原已授权外部资源目录仍受支持；Lite 使用当前授权工作区。
- 同一注册器忽略进行中操作的重复调用，不叠加提示。工作区事件取消旧操作，新调用使用新的代次；添加其他工作区文件夹后不会永久禁用 Code 当前工程的命令。卸载及部分命令注册失败回收本批新增监听和注册，保留外部冲突命令。
- Code 平台适配器独占创建，检查脏目标与符号链接父目录；操作在完整写入后退休时清理自己的新文件。Lite 通过原 `performCodeWorkspaceFileGesture` 创建，接入原文件 / 身份 / 排序参与器、队列、事务恢复和脏缓冲保护。完成后重读同一角色库并通知已有树 / 高亮消费者，打开实际创建的文件。
- 补齐 Lite 标准 `workspace.asRelativePath(pathOrUri, includeWorkspaceFolder)` 第二参数。当前单工作区默认不加目录名，显式 true 加工作区名；工程外路径仍返回原路径，不改变 `%2F` / `#` 等文件名字符。ANH 适配器直接使用该标准 API，没有依赖写作树的路径辅助模块。

## 验证

检查串行、BelowNormal、Node 堆 2 GB、Vitest 单 worker；无开发服务器或完整 SPA / APK 构建。

- 父目录 `.resource-creation-regression-final.log`：两文件 26 项通过、382 项未运行；含 12 项共享命令、3 项真实 Code 原生磁盘适配、4 项真实 Lite 工程 / 标准 API，以及 7 项完整 ANH 激活生命周期。
- JSONShardedBackend 与 SQLiteBackend 分别创建实际工程，通过生产 Lite 命令 / 文件参与器各创建并读取 19 个原资源：15 种库组合、3 种结构化资源和 1 个正则配置。原解析器读回，实际角色库加载无错误，原正文、写作历史、未知字段和索引扩展保留。包含真实 `%2F` / `#` 文件名；导航注入编辑器对象，不声称实际 UI 挂载。
- 验证原模板 / 格式、自动命名设置、同名保留、外部资源位置、非法 / 保留名称、数据库目录、独占创建、脏目标、符号链接、完整写入后的取消清理；真实队列阻塞时离开再返回工程不会产生迟到文件。完整扩展激活 / 停用 / 重载验证七命令注册与释放，原命令冲突时可回收并重试。
- 初次完整激活回归触发 5 秒测试超时；使用 60 秒单项测试超时重新串行运行，最终最慢激活用例为 5.15 秒，整组 18.68 秒。没有超时后重启仍存活的任务。
- 从 Git 中的提取前 Code 源码逐个比较角色 / 关系 / 时间线模板字面量，与共享文件完全一致；原模板中的空白也保留。JSON5 / Markdown / TOML 继续调用已有同源生成器。
- `.resource-creation-preview.log`：公开入口构建通过；`.resource-creation-lite-types.log`：Lite 完整 vue-tsc 通过。类型检查补正元组类型，并发现 / 补齐标准相对路径 API 参数。
- `.resource-creation-code-compile.log`：Code 完整编译通过；`.resource-creation-code-lint.log` / `.resource-creation-lite-lint.log`：两端本批定向 lint 通过。Lite lint 修正测试中仅用于类型位置的导入；没有重复启动仍存活的检查。
- `.resource-creation-browser.log`：公开入口独立打包并执行浏览器 ESM，运行原七命令 / 模板、UUID v7、工程退休及清理，零外部 / 动态 / Node 导入。首次验证补全注入宿主的标准 WorkspaceEdit 导出；资源创建流程没有调用它。此项是模块执行验证，不是实际浏览器或真机验收。
- 最终代次处理修改及公开入口重建后再次执行上述 ESM 验证，通过。本批相关 Git 差异及新增文件空白检查通过；关系模板第 71 行保留提取前原字面量的行尾空白，不改变模板字节。
- `.resource-creation-process-final.log`：21:54:04 收尾项目 / 非工具 Node 和 esbuild 为 0；7 个 Codex 工具 Node 驻留合计 52.6 MB，可用物理内存 7.47 GB。所有检查会话已结束。

## 边界

本批移植七个资源创建流程，没有宣称整个包管理器树、全部资源重命名 / 外部资源管理已移植。Code 外部目录继续由原项目配置授权；Web 不会获得浏览器没有授权的原生绝对路径。Native 创建不是断电原子事务，普通系统 I/O 部分失败或外部程序同时修改时可能需要检查残留文件；不承诺跨进程锁。

实际 Android / Code Extension Host UI、跨设备 Git 往返、其余原模块 / API / 完整布局 / 激活协议和独立扩展分发仍需继续，完整目标保持 active。
