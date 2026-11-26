# 原包管理器复制、剪切与拖放移植（第149批）

Code 原包管理器的剪贴板与拖放此前直接调用 Node 文件系统。本批将原流程抽到 Code 所属的公开入口 `@anh/compat-core/package-clipboard`，原生 Code 和 ANH Lite 使用同一控制器，Lite Editor 继续提供通用文件事务和标准 TreeView API。

## 实现

- 共用 `AndreaNovelHelper.package.copy`、`cut`、`paste` 三个原命令，以及原 `application/vnd.code.tree.packageManagerView` / `text/uri-list` 拖放协议。沿用 `AndreaNovelHelper.package.dragDefaultAction` 的复制、移动和询问，以及原三选项提示。
- 保留包管理器原选择顺序：显式数组优先，否则使用当前树选择，最后使用点击节点；捕获操作当时的选择，串行执行。过滤功能 / 角色详情等合成节点，路径去重并去掉已选父目录内的重复子项。
- 保留原 `名称 (1).扩展名` 冲突规则、点文件和带点目录命名。默认粘贴到原 `novel-helper`，点击文件时也回到该根；不采用写作树的 `_copy1` 命名和向文件父目录粘贴规则，不额外生成缺失根。
- 原生 Code 使用实际 `workspace.fs.copy({overwrite:false})` 和 `WorkspaceEdit.renameFile` / `workspace.applyEdit`，继续进入原文件事件体系。移除包管理器内重复的剪贴板字段、递归复制 / 移动方法和拖放控制器。
- ANH Lite 将共享控制器接入已有 `performCodeWorkspaceFileGesture`：原 JSON / SQLite 身份参与器、排序文档、恢复副本、will / did 文件事件及标签重定位共用事务。包管理器不附加写作树专用排序元数据；移动保留原 UUID / 历史 / 排序，复制使用新身份，文件本身按已保存字节复制。移动保留未保存编辑缓冲区。
- 刷新复用原角色库服务；树上下文菜单和命令面板沿用 Code 原贡献。Lite TreeView 接入标准 dragAndDropController，不添加写作扩展专用 DOM 事件。
- 校验工作区 / 已授权外部资源范围、数据库 / 设置 / 排序及其祖先、源和目标符号链接、目录自身 / 子目录粘贴、目录条目与递归范围；拒绝覆盖。保留百分号、井号、空格和原扩展名，不重新解释文件名。
- 工程切换清空剪贴板并退休旧异步操作，原工程往返也不能恢复旧请求；队列保留每次手势捕获的目标。取消拖放、提示中切换工程、数据读取失败和卸载不泄漏拒绝的 Promise。部分命令冲突立即清理本次注册，保留外部命令并可重试。
- 成功剪切项从剪贴板消耗，失败项可重试；后续刷新失败也不重复已经完成的移动。复制剪贴板可以重复使用。

## 验证

本批所有重检查串行、BelowNormal、Node 堆 2 GB、Vitest 单 worker；没有开发服务器、完整 SPA / APK 构建、提交或部署。

- `.package-clipboard-regression.log`：五文件去重 182 项通过，392 项未运行，耗时 93.81 秒。包括共享剪贴板 14 项、原包管理器树 / 导航 14 项、通用 TreeView 16 项、实际工程 / 完整扩展生命周期 23 项、原写作树 / GitGuard / 缓存边界 115 项。等待期间持续轮询原会话，没有因观察超时重启测试。
- `.package-clipboard-preview.log` 公开包构建、`.package-clipboard-code-compile.log` Code 完整编译、`.package-clipboard-lite-types.log` Lite 完整类型检查通过。
- `.package-clipboard-code-lint.log` / `.package-clipboard-lite-lint.log`：本批 Code / Lite 源码、专项 / 实际工程测试和浏览器验证脚本 lint 零警告通过。Lite 首次仅提示延迟捕获 TreeView 可使用 const，改为注册后创建 const 视图、闭包读取实际 selection。
- 最终 const 接线后完整类型复查通过，`.package-clipboard-final-host.log` 实际工程 / 完整扩展生命周期 23 项再次通过，382 项未运行。该 23 项包含在上述 182 项内，不重复累加。
- `.package-clipboard-process-final.log`：23:04:36 项目及其他非工具 Node / esbuild 为 0，10 个工具 Node 合计 190.8 MB，可用物理内存 5.41 GB，所有本批检查会话结束。

- 共享控制器专项覆盖冲突命名、选择优先级 / 去重、部分剪切失败与重试、保护路径 / 符号链接、自身目录、刷新失败后的剪切消耗、工程往返、外部目录、拖放 / 提示取消 / 读取失败和部分注册回收。
- 原生文件适配在临时真实目录复制、移动嵌套 OJSON5，检查 CRLF / 未知字段原字节和独占目标；拒绝 `workspace.applyEdit(false)`。这是标准原生 API 适配测试，不等同真实 Extension Host 验收。
- 实际 Lite JSON / SQLite 工程执行原命令：复制保留已保存正文并产生新 UUID，重复复制采用原重名规则；剪切保留原 UUID、写作历史、未知索引 / 文件字段、排序数值与批注索引原字节，未保存标签内容保留并重定位。实际文件事务故障恢复原文件与数据库，保留剪切后可重试；嵌套目录和百分号 / 井号文件名保持原字节。
- 实际 TreeView 标准 drop、原菜单创建 / 导航、完整 ANH 扩展激活 / 卸载 / 重载、剪贴板命令冲突 / 激活重试和实际 mutation 队列工程往返均纳入回归。
- `.package-clipboard-browser.log`：公开入口独立打包并执行浏览器 ESM，三原命令、原冲突命名、URI 字节、拖放复制、剪切消耗、销毁均通过，零 Node / 外部 / 动态导入；不等同实际浏览器或 Android UI 验收。
- 首轮实际工程验证仅发现测试对 Windows 盘符大小写的比较不一致，改用一致路径比较；首次类型检查发现通用拖放控制器导致 TreeView 泛型推断为 unknown，两端显式指定原节点类型后修复。

## 边界

授权外部目录的子项可以操作，外部根本身按根路径保护规则禁止整体复制 / 移动；Web 仍受平台目录授权边界限制。单次递归最多 20000 项、64 层，冲突命名最多尝试 10000 个候选。上述限制会明确报错。

原包管理器重命名 / 删除 / 子包创建 / 引用维护 / 外部资源管理尚未全部进入 Lite。真实 Android / Code Extension Host / 浏览器交互及跨设备 Git 往返、其他原模块 / API / 完整布局 / 激活协议和独立扩展分发仍需继续，完整目标保持 active。
