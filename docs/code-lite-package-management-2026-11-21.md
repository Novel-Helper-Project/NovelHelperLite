# 原包管理器重命名、删除与子包创建（第150批）

Code 原包管理器仍有三条直接调用 Node 文件系统的管理命令。本批抽出公开入口 `@anh/compat-core/package-management`，原生 Code 和 ANH Lite 共用 `AndreaNovelHelper.renamePackage`、`deleteNode`、`createSubPackage`，保留原上下文菜单、提示流程和资源命名规则。

## 实现

- 目录使用原“重命名包”提示；普通文件 / OJSON5 等使用原基础名提示并保留扩展名规则。五种关键词载体 JSON5 / TXT / CSV / Markdown / TOML 继续先选择角色 / 敏感词 / 词汇，然后按原 `enableAutoKeywordNaming` 设置生成名称。
- 自动命名复用原 `buildResourceBaseName` 和原资源识别器，保留原已匹配关键词，兼容项目自定义关键词、固定 role / sensitive / vocab 与 legacy 关键词。Lite 从原 anhproject.md、project-config.json5 和标准配置 API 合并设置，使用 Code 所属解析器；原生复用原项目关键词服务。
- 非自动命名继续使用原 legacy 非 Markdown 后缀与 Markdown `generateCustomFileName` / `generateDefaultFileName`，包括原字符清理及空输入默认名。取消与接受空输入区分：修复原取消后仍生成默认名的问题；修复原大写扩展名参与基础名截取导致重复拼接的问题。两端使用同一修复。
- `deleteNode` 保留原模态确认和递归删除，`createSubPackage` 保留原名称提示 / 已存在提示，使用独占目录创建。命名结果按跨平台文件名规则检查，阻止路径穿越 / 保留名称 / 控制字符 / 冲突；不改变角色文件内容。
- 原生 Code 重命名 / 删除通过实际 WorkspaceEdit / applyEdit 进入文件事件体系；子目录使用原生非递归 mkdir，遇到并发重名不会覆盖。移除原重复命令、命名辅助函数、同步文件操作代码。
- Lite 通过现有 `performCodeWorkspaceFileGesture` 和原 JSON / SQLite 身份、排序、恢复事务执行操作，发送标准 will / did 事件。目录重命名保留嵌套 UUID、历史、未知字段、目录 UUID 和手动排序；脏标签跟随新路径，删除脏文件受现有保护。删除不自动改写原角色引用或批注索引，保持原流程。
- 文件范围 / 符号链接 / 数据库与祖先 / 递归限制移到 Code 所属共用文件保护模块，剪贴板和管理命令复用。资源创建的现有跨平台名称验证提取到原模板模块，三类命令共用，不新造规则。
- 工程往返退休旧提示和排队写入；操作期间防止重复管理请求。部分命令冲突立即清理本次注册，Lite 树 / 剪贴板 / 监听也由外层生命周期回收；完整扩展可在冲突解除后重新激活。
- 回归发现已提交文件操作后的角色库重扫可能被延迟文件通知打断，导致成功操作误报失败。新增专用于文件手势之后的刷新：最多读取三次，只有当前代快照才成功；保留工程资格检查、读取错误和持续变化失败，不修改原严格 reload API。包管理器剪贴板 / 管理及资源创建复用该刷新。

## 验证范围

全部重检查串行、BelowNormal、Node 堆 2 GB、Vitest 单 worker，无开发服务器、完整 SPA / APK 构建、提交或部署。

- `.package-management-regression.log`：六文件去重 111 项通过，382 项未运行，32.08 秒。共享剪贴板 / 管理与原生文件适配 28 项、资源创建 15 项、包管理树 / 导航 14 项、通用 TreeView 16 项、实际工程 / 完整扩展生命周期 29 项、角色库 9 项。所有检查轮询原会话直到明确退出，没有因观察超时启动副本。
- `.package-management-preview.log`：公开包构建通过；`.package-management-code-compile.log`：Code 完整编译通过；`.package-management-browser.log`：公开管理模块与剪贴板模块分别完成浏览器 ESM 打包执行，通过零 Node / 外部 / 动态导入检查。
- `.package-management-lite-types.log` Lite 完整类型检查、`.package-management-code-lint.log` / `.package-management-lite-lint.log` 本批两端源码 / 测试 / 验证脚本 lint 零警告通过。模板原有尾随空格改用等值的 Unicode 空格转义，保持生成文本字节；删除源文件末尾多余空行。
- 最后重建公开包后 `.package-management-final-unit.log` 三文件 52 项再次通过，含于上述 111 项，不重复计数。
- 本批 Git 差异和新增文件空白检查通过。`.package-management-process-final.log` 记录 23:32:20 非工具 Node / esbuild 为 0，8 个工具 Node 合计 84 MB，可用物理内存 6.83 GB；所有本批检查会话已退出。

- 共享专项验证原五种格式 / 自定义关键词、类型转换、legacy 命名 / Markdown 清理、取消、大写扩展名、普通格式、目录创建 / 递归删除、保护路径 / 链接 / 非法名称 / 冲突、工程往返和注册回收；包含上一批完整剪贴板回归。
- 原生标准 API 适配在临时实际目录执行创建、改名、嵌套删除，验证原 CRLF 和未知字段字节；覆盖 applyEdit 拒绝，不将其等同真实 Code Extension Host 验收。
- 实际 Lite JSON / SQLite 工程：原菜单创建子包、重命名嵌套角色及目录、保留身份 / 历史 / 未知索引 / 排序 / 脏缓冲、拒绝脏删除、干净删除回收身份 / 排序，原批注索引字节保留；自定义项目关键词及大写扩展名、实际发布故障后的文件 / 数据库恢复和重试、排队创建工程往返退休均验证。
- 初始测试修正了样本初始化：JSON 新路径须显式保存索引，SQLite 保存索引会替换原数据，追加样本须保留原未知字段。另统一测试中的 Windows 路径斜杠与实际脏文件提示断言。
- 角色库专项确定性覆盖延迟通知后读取当前代、持续通知时有界失败、工作区退休 / 读取错误不重试，并保留原严格 reload 回归。
- 公共模块浏览器 ESM 验证执行原三命令、自定义关键词 / 大写扩展名 / 特殊文件名 / 目录创建删除及释放，并检查零 Node / 外部 / 动态导入。另复查共用文件保护提取后的剪贴板浏览器模块。

## 后续

外部资源目录授权范围仍受平台限制；受保护根本身不能整体改名 / 删除。单次扫描最多 20000 项、64 层。原包管理器引用维护、外部资源管理及相关桌面服务还需移植。

真实 Android / Code Extension Host / 浏览器交互、跨设备 Git 往返、其余原模块 / API / 完整布局 / 激活协议和独立扩展分发仍需继续，完整持续目标保持 active。
