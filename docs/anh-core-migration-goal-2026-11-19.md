# ANH Core → ANH Lite 持续移植目标

最新推进（2026-11-24，兼容性第151节）：Code原生与ANH Lite共用原包管理器引用维护及外部资源管理四条命令（`@anh/compat-core/package-maintenance`）、原扫描报告模板（`externalResourceReport.ts`）与无损 `project-config.json5.includes` 更新（`projectJson5.ts`），移除原生约360行重复代码。引用维护复接现有底层命令并补进度取消与工作区切换退休；Lite从实际扫描产出完整 `externalScanReport` 与 `GlobalRelationshipManager` 统计，标准 `showOpenDialog` 补齐工作区内文件/目录双选，配置写入走既有乐观并发事务保护BOM / CRLF / 注释 / 未知字段 / 脏缓冲 / 损坏JSON5 / 往返排队写入，重扫复用 `refreshAnhRoleLibraryAfterFileGesture`。Lite八文件去重122项通过（另378项未运行），Code原生 `test:project-resource-manifest` 5项通过；公开包 / Code完整编译 / Lite完整 `vue-tsc` / 两端定向lint零警告 / 零Node导入浏览器ESM通过，18:30:21活动Node / esbuild为0，详见docs/code-lite-package-maintenance-2026-11-24.md。其余原模块 / API / 完整布局 / 激活协议、独立分发与真实Android / Extension Host / 跨设备Git验收继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第150节）：Code原生与ANH Lite共用原包管理器重命名 / 删除 / 子包创建，原五种关键词载体的类型选择、自定义项目关键词、自动与legacy命名、Markdown清理 / 默认名及原菜单提示接通。Code走实际文件API与独占mkdir，Lite走原JSON / SQLite身份 / 排序 / 文件事务，目录改名保留嵌套UUID / 历史 / 未知字段 / 排序 / 脏标签，删除保留原批注索引行为；取消 / 大写扩展名旧问题和文件提交后延迟通知导致角色库刷新误报失败的竞态已修复。六文件111项回归通过、382项未运行；最终公开包重建后三文件52项再次通过，Code完整编译 / Lite完整类型 / 两端lint / 零Node导入浏览器ESM通过，详见docs/code-lite-package-management-2026-11-21.md。引用维护 / 外部资源管理、其他模块 / API / 完整布局 / 激活协议、独立分发与真实Android / Extension Host / 跨设备Git验收继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第149节）：Code原包管理器复制 / 剪切 / 粘贴及拖放抽入公开包，两端共用原命令、选择优先级、重名规则、文件目标回到helper根、copy / move / ask设置与MIME。Code通过标准文件API发布，Lite接入原文件 / JSON或SQLite身份 / 排序事务，移动保留UUID / 历史 / 批注关联 / 未保存标签，复制产生新身份；失败回滚 / 部分剪切重试 / 工程往返退休和命令冲突清理验证通过。五文件182项回归通过、392项未运行，公开包构建 / Code完整编译 / Lite完整类型和零Node导入的公开模块浏览器ESM通过，详见docs/code-lite-package-clipboard-2026-11-21.md。原包管理器其余管理操作、其他模块 / API / 完整布局 / 激活协议、独立分发与真实跨平台Git接续继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第148节）：Code原生与ANH Lite共用公开包管理器树，保留十四入口 / 配置节点 / 外部与书籍资源根 / 文件内原角色详情、过滤 / 图标 / 原设置和展开键。原四个导航命令共用，七个资源创建命令进入原树菜单；Lite按实际命令能力显示常用入口，不另造资源格式。Lite Editor补齐通用TreeView的标准focus命令；回收命令冲突 / 构造失败资源，修复字数树部分注册失败清理并移除重复导航。七文件去重194项通过、386项未运行，包含两种原数据库实际树 / 菜单创建 / 定位 / 字节不变 / 工程往返，以及完整扩展 / 原字数树 / 角色库 / 高亮生命周期；公开入口、Code完整编译、Lite完整类型、两端定向lint和浏览器ESM通过，零Node导入。详见docs/code-lite-package-tree-2026-11-21.md。其余包管理操作、原模块 / API / 完整布局 / 激活协议、独立分发与实际跨设备验收继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第147节）：Code原包管理器七个资源创建命令抽入公开入口，两端共用原提示 / 五种库格式 / 命名与冲突处理 / 正则模板，以及原OJSON5角色、RJSON5关系、TJSON5时间线模板。Lite通过原文件手势和身份 / 排序参与器发布并重读角色库，Code使用独占创建及原资源刷新；取消、工程往返、重复操作、外部授权目录和注册冲突清理接通。标准workspace.asRelativePath补齐第二参数。26项回归通过、382项未运行，包含真实JSON / SQLite工程各19个资源和原生文件适配；公开入口构建、Code完整编译、Lite完整类型、两端定向lint及最终浏览器ESM验证通过。详见docs/code-lite-resource-creation-2026-11-21.md。21:54:04非工具Node / esbuild为0，工具Node合计52.6MB；完整包管理器、其余原模块 / API / 激活协议、独立分发与实际跨设备验收继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第146节）：Code原生与Lite共用完整批注树 / 原七命令，统计、文件、线程、消息层级及搜索 / 过滤 / 跳转 / 状态更新接通；原生移除树专用Worker扫描。Code所属整篇迁移规划器共用原v2索引 / 元数据 / Markdown，保留原UUID、多锚点、消息快照、未知字段、CRLF / 自定义段落及目标内容；两端沿用原事务回滚与脏源保护，Lite刷新干净缓冲区，真实队列 / 文件选择器工程往返退休验证通过。四文件去重78项通过、372项未运行，包括真实JSON / SQLite工作区与Code原生磁盘；preview、Code完整编译、Lite完整类型、两端定向lint及零Node导入的公开包浏览器ESM通过。详见docs/code-lite-comments-tree-2026-11-21.md。实际Android / Extension Host / Git往返、其余原模块 / API / 完整布局 / 激活协议和独立分发继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第145节）：Code原批注导出生成器与三个原命令抽入公开包，两端共用Markdown / JSON / 纯文本流程；修复旧isResolved / range未读取当前status / anchor，JSON保留完整多锚点 / UUID / 消息 / 未知元数据。Lite导出与总览共用原索引 / 身份扫描，原生导出不依赖树Worker扫描或过滤；保护源文件 / 数据库 / 大小写别名脏目标，原事务与工程往返 / 排队写入退休接通。四文件去重46项、真实JSON / SQLite工程与原生文件事务通过，另373项未运行；preview、Code完整编译、Lite完整类型、本批两端lint和原公开包浏览器ESM执行通过，零Node导入。详见docs/code-lite-comments-export-2026-11-21.md。完整批注树、其他原模块 / API / 激活协议、独立分发和实际跨设备Git接续继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第144节）：移除设置 focus 打开完整标签页的替代命令，Code 原生和 Lite 共用原设置侧栏提供器与公开包入口。实际原页面 / schema / 消息协议接入原 activity-bar 容器和标准 focus，保留隐藏视图；取消、替换、注册失败、HTML 生成中退休及模型发现清理接通。真实 Lite 工作区验证 JSONC / CRLF / 未知字段 / 语言覆盖 / 嵌套设置、全局作用域、脏缓冲保护和工程往返时旧队列失效。三文件去重39项通过、374项未运行；preview、Code完整编译、Lite完整类型、本批两端lint和公开包独立浏览器ESM通过，零Node导入。详见docs/code-lite-settings-sidebar-2026-11-21.md。完整布局、其他API / 原版模块 / 激活协议、独立分发与实际跨设备Git接续继续，完整目标active；验证串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第143节）：Lite工作台把标准workbench.view.extension容器命令绑定到同一command注册表，清单加载后立即可用、移除时注销，执行重新检查提供器与when，注册冲突回收新增项并保留外部命令。原树 / iframe聚焦、便签当前视图、移动端展开、父容器更新前的树定位接通；共享清单形状 / 原生成器增加viewsWelcome，Lite空树直接解析原Markdown / default / group / when / enablement，命令按钮与行内链接沿用原信任 / URI参数并重新校验状态。修复动态树消息 / 标题缓存，原ANH清单没有欢迎内容，不新增业务页面。相关七文件去重38项通过、43项未运行，Core / Code完整编译、Lite完整类型、本批两端lint及生成器语法 / 三文件确定性检查通过；详见docs/code-lite-view-welcome-2026-11-21.md。完整多视图布局、其他位置 / API / 激活协议、独立分发与实际跨设备Git接续继续，完整目标active；串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第142节）：Code原清单的7个activity-bar容器进入共享贡献生成器，Lite按原ID / 中文标题 / 图标 / when组织实际已实现的树与Webview；原Explorer视图在文件树下方，原便签容器保留看板入口。单一Webview持有组件按容器记住所选视图并保留retain iframe，跨容器定位处理父组件更新延迟和旧请求淘汰；手机原shell打开事件、汉堡折叠与注销回退保留。相关4文件去重12项通过、43项未运行，Core / Code编译、Lite完整类型和本批两端lint通过，详见docs/code-lite-view-containers-2026-11-21.md。原清单暂无viewsWelcome；通用欢迎API、容器级命令、完整可拖动多视图布局、其他API、实机接续和独立分发继续，完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第141节）：Code所属身份准备规划器接入ANH文件参与器与旧移动入口，旧绝对路径工程首次保存前即可移动 / 重命名 / 复制 / 删除，保留原UUID、批注、写作统计和三代排序；显式追踪二进制复制拥有独立身份。多别名未知索引字段互补合并、矛盾拒绝；准备先于原排序模型，失败恢复原映射 / 排序字节 / 文件。实际Code数据库和原生排序管理器读回、标准WorkspaceEdit及未保存分屏模型 / 标签页得到验证，五文件去重111项通过、374项未运行，Core / Code编译、Lite完整类型、定向lint和零Node依赖的共享规则浏览器ESM通过。详见docs/code-lite-file-identity-operations-2026-11-21.md。实机 / 真实授权界面 / Git往返、孤立身份、其余API、activity-bar / viewsWelcome和独立分发继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第140节）：Code所属共享正文身份规则接入Lite批注读取 / 回收站 / 恢复 / 重关联和保存，旧Windows绝对路径跨根恢复后保留原UUID与写作历史；标准工作区URI支持无原生路径的Web根。冲突身份拒绝，读取不写库，唯一旧映射在保存时转为实际相对路径，多别名索引未知字段保留。相关五文件去重67项通过、497项未运行，Core / Code完整编译、Lite完整类型及本批两端lint通过，详见docs/code-lite-document-identity-2026-11-21.md。保存前直接文件移动 / 复制 / 删除的旧路径接续仍需统一接入，真实平台 / Git往返、其余API及独立分发继续；完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第139节）：Lite Editor补齐标准registerWebviewViewProvider，侧栏 / 标签页共用隔离Webview底层及实际iframe组件；按需解析、取消、显示事件、标题 / badge、状态恢复、focus、失败重试、保留隐藏文档与卸载接通。原Code批注侧栏提供器进入两端共用公开包，真实JSON / SQLite读写与标签页联动，无额外编辑器标签页或新工程结构。相关3文件37项、实际Vue侧栏 / iframe另3项合计40项通过，另364项用例未运行；preview、两端完整编译 / 类型、定向lint及公开包零Node导入的浏览器ESM通过。详见docs/code-lite-webview-views-2026-11-21.md。通用activity-bar布局、viewsWelcome、完整Extension Host激活协议、其他API、独立扩展分发与实机跨设备接续继续，完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第138节）：Code全工程批注总览原HTML / JS及消息协议进入两端共用公开包，原Code侧栏与Lite标准面板共用会话，新增两端“批注总览”命令；搜索、分组、标签、解决 / 重开和原文跳转接通。Lite直接读写原批注文件与JSON / SQLite身份数据库，恢复Windows旧路径和实际大小写，保留Markdown、消息快照、未知字段与数据库字节；脏文件、旧版本、往返切换、关闭与普通写入异常均有保护。相关5文件55项、原生13项、Core / preview、两端完整编译 / 类型、定向lint及零Node导入的公开包浏览器ESM通过，另362项工作区用例未运行。详见docs/code-lite-comments-manager-2026-11-21.md。通用WebviewView侧栏API、实机 / 真实界面、其他API、跨设备Git接续和独立扩展分发继续，完整目标active。串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

最新推进（2026-11-21，兼容性第137节）：原关系表查看 / 解析 / 查询 / 清空 / 导入 / 导出六命令进入Code / Lite共用公开入口与原清单，Lite图谱实际共用同一工作区关系表，原元组JSON / 稳定ID / UUID / 未知元数据保留。损坏导入完整校验后替换，实际未保存源、库失效、并发初始化、脏导出目标与异常恢复接通；通用showOpenDialog补齐当前授权工作区内的目录浏览、过滤、多选及退休。5文件60项、原生10项和包含在60项内的末次12项复查通过，另346项未运行；真实JSON / SQLite及原库 / 数据库目录字节不变、Core / preview、两端完整编译 / 类型、本批lint和浏览器ESM通过。详见docs/code-lite-relationship-commands-2026-11-21.md。工作区外文件 / 混合选择、多根、Android / Extension Host / 真实界面、跨设备Git与独立分发继续，完整目标active。继续串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

17:34:09最终项目 / 其他非Codex Node、esbuild为0，工具Node驻留48.1 MB，可用物理内存9.53 GB；全部检查会话结束，相关空白与脚本语法检查通过，证据见父目录 `.relationship-commands-process-final.log`。

最新推进（2026-11-21，兼容性第136节）：Lite接入原选区创建角色 / 词汇 / 敏感词三个命令，Code原生与Lite共用原流程和标准包入口；与姓名生成共用原文件选择器及事务，五格式与原SHA身份保留，词汇 / 敏感词声明正确资源类型。取消、源变化、清单冲突、脏缓冲、退休及写入中断保护接通；真实JSON / SQLite × 三类库 × 五格式30组验证，相关3文件148项、原生13项通过，另272项未运行。Core / preview、Code完整编译、Lite完整类型、本批定向lint与选区 / 姓名两个入口浏览器ESM回归通过，详见docs/code-lite-selection-libraries-2026-11-21.md。Android / Extension Host / 真实界面及跨设备Git验收、其他API与独立分发继续，完整目标active。继续串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

16:57:41最终复核项目 / 其他非Codex Node、esbuild为0，工具Node驻留48.2 MB，可用物理内存11.2 GB；全部检查会话结束，相关空白及新增脚本语法检查通过，证据见父目录 `.selection-create-process-final.log`。

最新推进（2026-11-21，兼容性第135节）：Lite接入全部五个原姓名生成命令及随机 / 分步角色完整向导，原生Code与Lite共用原流程工厂，Lite使用共享Core标准包入口。文化 / 自定义姓名 / 混合文化 / 翻译与罗马字、原身份及查找键保留；原文件事务与五种角色格式接续，修复重复生成、映射姓名保存不一致和可选步骤取消。真实JSON / SQLite × 五格式、写入中断回滚及扩展启停等3文件75项、原生12项、共享Core / preview、两端完整类型、本批lint与独立浏览器ESM执行通过，另272项工作区用例未运行。详见docs/code-lite-name-generator-2026-11-21.md。没有新增真机 / Extension Host / 浏览器交互或外部LLM验收；其他API、独立分发及实机接续继续，完整目标active。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

16:29:39收尾项目 / 其他非Codex Node及esbuild为0，工具Node驻留约48 MB、可用物理内存约11.8 GB；全部检查会话结束，相关空白及脚本语法检查通过，证据见父目录 `.name-commands-process-final.log`。

最新推进（2026-11-21，兼容性第134节）：Lite接入原当前文章角色Explorer视图，Code原生 / Lite共用原模型、Provider与标准TreeView绑定，移除原生约496行重复实现。两个原展开状态键及前缀、平铺旧角色状态、复杂字段 / 数组、原颜色覆盖和定义命令保留；同一模型快照不重复扫描，富文本 / 独立分屏 / 批注正文接续、退休与注册失败清理通过。3文件35项、两端完整类型、共享preview ESM构建和本批两端lint通过，工作区另285项未运行。详见docs/code-lite-document-roles-views-2026-11-21.md。本批没有新增数据库专项或浏览器 / 真机 / Extension Host手工验收；其余API、独立分发及实机接续继续，完整目标active。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

15:48收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留52.4MB，可用物理内存9.2GB；全部检查进程已退出。相关跟踪与新增文件空白检查通过，原Provider历史空白保留，证据见父目录 `.doc-roles-views-process-final.log`。

最新推进（2026-11-21，兼容性第133节）：Lite接入Code原气泡图 / 章节趋势 / 设置页及原打开命令，原生Code和Lite共用标准Webview生命周期 / 消息控制器，保持原恢复类型与用户分屏。快速响应监听、请求合并 / 编号、失败重试、原偏好标准状态 / localStorage接续、原Save As真实回执与退休清理完成；移除原生示例数据和任意命令中转。5文件54项、共享Core / preview、原页面定向构建 / 类型、两端完整类型及本批三处lint通过，工作区另281项未运行；真实JSON / SQLite工程实际标签页导出接通，源文件字节不变。详见docs/code-lite-heatmap-page-2026-11-21.md。实际页面验证SVG与交互，未新增Canvas / Android真机 / Extension Host手动验收；其余API、独立分发和实机跨设备接续继续，完整目标active。检查串行BelowNormal / 单worker / 2GB堆，无dev服务或完整SPA / APK。

15:27收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留46.7 MB，可用物理内存9.96 GB；全部检查进程已退出。相关跟踪与新增文件空白检查通过，进程证据见父目录 `.heatmap-process-final.log`。


最新推进（2026-11-21，兼容性第132节）：Code原生和ANH Lite共用原角色引用气泡图的数据生成、五个公共命令及前后端类型；单次实际章节树快照、原角色键 / JSON / 排序、真实引用索引及未保存正文接通，两种原跟踪数据库保持不变。只取章节时间线跳过角色索引扫描，工作区往返 / 卸载、导出 / 注册错误与原生监听清理通过。3文件38项及共享Core / preview、两端完整类型、原气泡图定向类型和本批lint验证完成；Code旧activate.ts保留58个样式警告、0错误，工作区另281项未运行。详见docs/code-lite-circle-packing-data-2026-11-21.md。Lite原气泡图页面入口 / 消息与偏好、其余API、独立分发及跨设备实机接续继续，完整目标active。串行BelowNormal / 单worker / 2GB堆，无dev服务或完整SPA / APK。

15:04收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留47.5 MB，可用物理内存11.65 GB；全部检查进程已退出。相关跟踪及新增文件空白检查通过，证据见父目录 `.circle-packing-process-final.log`。


最新推进（2026-11-21，兼容性第131节）：Code原生与Lite共用原角色关系图谱的命令 / serializer / 面板及消息控制器，Lite正式入口由独立弹窗改为标准Webview标签页，原命令刷新并保持用户分屏。原Vue图谱、数据算法和复杂资源解析继续共享；前后端图谱类型统一，补齐慢请求合并 / 编号、源白名单、退休 / 关闭 / 失败清理及标准偏好。相关6文件55项、两端完整类型、共享Core / preview、原页面定向构建 / 类型和本批三处lint通过，另286个工作区用例未运行；详见docs/code-lite-role-graph-tab-2026-11-21.md。无新增数据库格式、dev服务或完整SPA / APK；实际WebGL / Android触控、其余API、独立分发与跨设备接续继续，完整目标active。

第131批相关空白检查通过；14:37收尾项目 / 非Codex Node及esbuild为0，工具Node驻留47.6 MB，可用内存11.38 GB，全部检查进程已退出。

最新推进（2026-11-21，兼容性第130节）：原生Code与Lite共用Code所属CSV导出命令 / 七列序列化，保持原目录与已有数据库格式；修正Windows路径转义，捕获源文件、冲突后缀、取消、脏缓冲、工作区退休与故障恢复接通。原生使用异步元数据和wx独占创建，Lite使用现有快照 / 队列 / 文件事务；不混入尚未落库的实时会话。相关6文件95项通过，另277个工作区用例未运行，覆盖真实两种数据库、实际Lite QuickPick与整个数据库目录字节不变；详见docs/code-lite-time-stats-export-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务或完整SPA / APK；其余API、独立分发与实际跨设备接续继续，完整目标active。

第130批共享Core主模块 / preview构建、两端完整类型、本批lint及空白检查通过；14:08收尾项目 / 非Codex Node及esbuild为0，工具Node驻留51.4 MB，可用内存11.59 GB。

最新推进（2026-11-21，兼容性第129节）：Lite直接使用Code原写作统计HTML / JS / 图表资源；原生与Lite共用原命令、serializer、数据投影和页面控制器。会话时钟来自已有portable计时控制器，两种数据库的旧日期汇总仅在内存重建；原生补齐汇总等待期间已结束会话不重复叠加。标准Webview偏好、旧localStorage兼容、慢请求合并、后台停止轮询、错误重试和退休保护接通。相关5文件74项、两端完整编译 / 类型、共享Core / preview及本批lint通过，另277个工作区用例未运行；详见docs/code-lite-time-stats-2026-11-21.md。CSV移植、其他API、独立发布和实机接续继续，完整目标active；检查串行BelowNormal / 单worker / 2GB堆，无dev服务或完整SPA / APK。

最新推进（2026-11-21，兼容性第128节）：侧栏日计划创建与原工作台共用Code原文件模型及ANH平台宿主；删除统计入口的独立任务 / 日计划 / 年计划表单和状态库，按钮直接调用Code原组件命令。真实工程验证旧计划迁移、未知布局 / 桌面窗口保留、原模型重载、脏布局保护、干净文档刷新、普通I/O回滚和队列退休。相关4文件64项、Lite完整类型和本批lint通过，另250个工作区用例未运行；详见docs/code-lite-dashboard-unification-2026-11-21.md。两种数据库读取逻辑原样提取，无新增格式；检查串行BelowNormal / 单worker / 2GB堆，无dev服务或完整SPA / APK。原完整统计界面、其余API、独立分发及实机接续继续，完整目标active。

最新推进（2026-11-21，兼容性第127节）：Lite直接使用Code原创作工作台及13种独立组件；两端共用命令 / 14个serializer / 文件模型 / 迁移 / 实时投影。原JSON5任务注释、字面量和扩展字段保留，按变更字段保存，补齐草稿 / 失败 / 计划排队 / 外部修改 / 脏文档 / 退休保护；手机纵向显示不改桌面坐标。真实Code JSON / SQLite数据库接入原页面投影并验证整个数据库目录字节不变。相关6文件49项、两端完整类型 / 编译、共享Core / preview、原页面定向构建 / 类型和本批lint通过；详见docs/code-lite-writing-dashboard-2026-11-21.md。检查继续串行BelowNormal / 单worker / 2GB堆；旧辅助读写路径、其余API、独立分发及实机验收继续，完整目标active。

最新推进（2026-11-21，兼容性第126节）：Lite直接使用Code原图形快速 / 全部设置页和分步向导；原生 / Lite共用命令、serializer、首次 / 版本提示键、128项快速键表及真实清单schema。原数组编辑、角色 / 排版预览和字体管理接通；Lite Editor提供标准主题选择，语言命令说明目前仅支持简体中文。设置仍写原JSONC / 设备全局配置，补齐标准iframe桥、作用域 / 回执关联、失败草稿、纯暂存放弃、模型取消及原生侧栏重建退休。相关5文件60项、两端完整类型 / 编译、共享Core / preview、原页面定向构建 / 类型及本批lint通过；详见docs/code-lite-quick-settings-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务或完整SPA / APK构建；其余平台API、独立分发与跨平台实机验收继续，完整目标active。

最新推进（2026-11-21，兼容性第125节）：增强编辑器设置标签页接入Lite，直接复用Code原Vue页；原生标签页 / 编辑器设置侧栏与Lite共享原schema / 快速键表 / 分组 / 提供器，命令标题来自Code原清单。标准配置API保留工程settings.json及设备全局设置，修复全局继承、iframe桥、过期作用域 / 回执及假保存状态；Lite保护脏缓冲、过期队列并刷新干净设置文档。专项18项及配置回归19项通过，详见docs/code-lite-editor-settings-2026-11-21.md。检查仍串行BelowNormal / 单worker / 2GB堆，无dev服务或完整构建；完整图形快速设置 / 向导、其余平台API、独立分发与跨平台实机验收继续，完整目标active。

最新推进（2026-11-21，兼容性第124节）：移植 Code 全局角色面板，Lite 直接使用原 Vue 页面，Code 原生与 Lite 共用命令 / serializer / 消息控制器。搜索、筛选、收藏、自定义字段、Markdown、图片、源文件及 Raw 编辑接入原角色库；新增基线 / 脏缓冲 / 工作区生命周期保护并修复详情残留和无UUID选中问题。专项26项覆盖原页面构建产物、原生真实文件和真实Lite工作区 / 资源链路，详见docs/code-lite-global-role-panel-2026-11-21.md。检查继续串行BelowNormal / 单worker / 2GB堆；其余平台API、独立分发和实际跨平台界面验收继续，完整目标active。

最新推进（2026-11-21，兼容性第123节）：修复角色卡与原加载器对根映射字符串、嵌套空名称和无效显式名称的身份差异；Code所属角色卡会话直接使用同一根源选择 / 投影，修改描述不再意外改名。11种子容器、原字面量、重复值ID、受保护非字符串值与脏缓冲 / 撤销 / 保存得到验证，原生四文件60项、Lite六文件305项通过，详见docs/code-lite-role-card-sources-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务或完整构建；其他角色图形功能、平台API、独立分发和实际跨平台界面验收继续，完整目标active。

最新推进（2026-11-21，兼容性第122节）：修复原读取器能加载、添加角色追踪却无法保存UUID的复杂根映射 / 嵌套空名称问题。Code原读取入口与UUID写回复用同一根选择及映射投影，全部11种子容器遵循原名称回退，排除字符串值误命中并拒绝矛盾身份请求；两端现有写入事务 / 原角色追踪格式不变。Code三文件103项、Lite六文件302项通过，详见docs/code-lite-role-uuid-sources-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务或完整构建；其余角色图形编辑、平台API、独立分发和实际跨平台界面验收继续，完整目标active。

最新推进（2026-11-21，兼容性第121节）：修复合法JSON5可读却无法图形保存的真实缺口，Code所属共享具体语法树适配器保留原token，Code / Lite角色卡、关系图、时间线和项目设置使用同一修改逻辑；转义字段、特殊字符串、未知字段、BOM / CRLF与未保存缓冲得到保护。原生三文件87项、Lite六文件最终唯一326项、两端类型 / 编译、共享Core构建、本批lint和实际模型浏览器ESM执行通过，详见docs/code-lite-json5-editing-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务或完整构建；独立分发、其他平台API和实际跨平台界面验收继续，完整目标active。

最新推进（2026-11-21，兼容性第120节）：Code 原生与 ANH Lite 共用的角色定义定位现按原加载器处理对象映射、根 / 嵌套角色和全部子容器，排除元数据 / 别名误命中；CSV / TSV 共用原扫描器和有效名称列规则。只读 JSON5 源位置适配层复用原解码器和已有语法树，兼容转义标识符、保留字、特殊字符串、原数字写法及 emoji 后的 UTF-16 位置，保留脏文字和原工程字节。最终 Lite 五文件366项、原生三文件70项、两端完整类型 / 编译、共享Core构建、源码lint及浏览器模块执行通过，详见docs/code-lite-role-definition-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整构建、提交或部署。实际跨平台验收、其他平台API和独立分发继续，完整持续目标active。

最新推进（2026-11-21，兼容性第119节）：Code原生两棵角色树和Lite共用Code角色源打开控制器，Lite遵循原JSON5角色管理器默认偏好及失败回退；旧andrea.openRoleSource进入portable入口，原参数、预览模式、巨大文件范围和未保存文字保留。Lite Editor标准工作区事件改为同步报告根 / 身份变化，通用vscode.openWith和showTextDocument拒绝同tick切走再返回的过期打开。实际工程回归最终7文件410项、原生4文件16项、两端完整类型 / 编译、共享Core构建、本批源码lint和浏览器ESM执行通过，详见docs/code-lite-role-tree-source-2026-11-21.md。仍串行BelowNormal / 单worker / 2GB堆，无dev服务、完整构建、提交或部署。对象映射精确定位、其他平台API、独立分发和实际跨平台验收继续，完整持续目标active。

最新推进（2026-11-21，兼容性第118节）：Code原文件定位命令进入共用ANH入口，原生Hover与Lite现有角色导航分别接入；两端复用原定义查找和当前TextDocument，修复直接路径 / 行 / 列调用并保留旧链接参数与无法精确定位时的首行回退。五种角色格式、OJSON5对象映射、百分号路径和未保存源文字均可回到原文件；取消 / 卸载 / 工作区切换阻止旧结果展示。相关5文件363项回归、最终42项专项、原生7项、两端全量类型 / 编译和浏览器ESM执行通过；源码lint零警告，原生activate的58条既有警告经本批接线还原逐项对照未变。详见docs/code-lite-role-source-command-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整构建、提交或部署。对象映射精确定位、其余API、独立扩展分发与实际跨平台验收继续，完整持续目标active。

最新推进（2026-11-21，兼容性第117节）：Code原打开方式命令进入共用ANH入口，移除Node路径依赖，Lite Editor提供标准explorer.openWith和通用注册表选择器。文件树右键 / 长按及命令面板可选文本、富文本或ANH图形视图，按原标签 / 组提交，超过9组也正确；未保存内容及原文件字节保留，取消 / 根往返 / 关闭组或标签 / provider卸载拒绝旧操作。补齐媒体Blob准备，打开列表排除仅预读的隐藏文档。6文件318项及最终13项专项、两端全量类型 / 编译、本批lint和实际浏览器ESM执行通过，详见docs/code-lite-open-with-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整构建、提交或部署，收尾项目Node / esbuild为0。其他API、独立扩展分发和真机 / 真实浏览器界面验收继续，完整持续目标active。

最新推进（2026-11-21，兼容性第116节）：Lite Editor补齐标准revealInExplorer命令，Code共用定位控制器可直接回退通用文件树；展开汉堡侧栏和祖先、选中 / 聚焦 / 滚动目标，定位不打开或修改正文。原工作区边界检查补齐UNC大小写，Windows采用真实目录项名称，Android / 浏览器保留大小写；同根往返、视图卸载和较新请求退休旧定位。相关6文件302项回归、Lite全量类型及本批lint通过，详见docs/code-lite-explorer-reveal-2026-11-21.md。串行BelowNormal / 单worker / 2GB堆，无dev服务或完整构建；原工程 / 数据库格式不变，真机 / 真实浏览器滚动、其他平台API及独立分发继续，完整持续目标active。

最新推进（2026-11-21，兼容性第115节）：Code原生与Lite实际共用跟随大纲的新建章节 / 目录、目标解析、创建确认、源打开及树 / 存储定位控制器；Lite改用原虚拟大纲地址，创建后只打开大纲，平台保留物理事务适配。修复通用TreeView按稳定ID定位重新生成对象和异步刷新退休，原生与Lite对同一工程 / 提供器执行原模板。最终9文件308项、两端全量类型 / 编译、本批lint和浏览器ESM实际执行通过，详见docs/code-lite-tracked-outline-actions-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、提交 / 部署或新APK；通用资源管理器兜底API、更多原生适配、真机 / Extension Host界面及独立分发继续，完整目标active。

最新推进（2026-11-21，兼容性第114节）：Code原生 / Lite共用Code所属跟随大纲元数据展示函数；Lite读取原JSON / SQLite数据库中的UUID、字数、大小和更新时间，保留原单位 / 格式 / 回退与Markdown转义。共享TreeDataProvider通过标准异步getTreeItem接入现有通用TreeView，每次刷新共用只读快照，拒绝退休 / 旧刷新结果回写。两种原Code数据库播种后工程字节不变、缺失 / 损坏数据库与物理大纲、反斜杠根和同根往返得到验证，相关9文件297项、两端全量类型 / 编译、本批两端lint及实际浏览器ESM执行通过，详见docs/code-lite-outline-metadata-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、提交 / 部署或新APK；更多原生操作共用、其余API、真机 / Extension Host界面及独立分发继续，完整目标active。

最新推进（2026-11-21，兼容性第113节）：Code / Lite实际共用原便签 / 自由大纲 / 跟随大纲 / 每日计划树，原元素、菜单上下文、命令与月份 / 日期规则进入同一Code所属提供器，Lite移除独立递归侧栏，保留原格式手机便签看板。两端共用重命名 / 删除 / 计划命名，Lite接通原菜单，修复Windows盘符大小写脏保护和旧会话排队计划；原计划与layout选中项事务保真。最终8文件271项、两端全量编译 / 类型、本批lint、浏览器ESM实际执行和空白检查通过，详见docs/code-lite-notes-trees-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、提交 / 部署或新APK；元数据提示、更多原生操作共用、其余API、真机 / Extension Host界面及独立分发继续，完整目标active。

最新推进（2026-11-21，兼容性第112节）：Code原生和ANH Lite实际共用Code所属跟随 / 固定大纲提供器与控制器，保留原命令 / 地址 / 文件路径，真实自定义目录从原生创建后由Lite接续。脏别名固定旧目标、物理冲突 / 退休保护和有效Code配置接通；修复保存嵌套锁、glob固定前缀监听漏报及旧查询地址目录误判。通用Lite Editor补vscode.open、显式列建组及空间分屏焦点。最终10文件258项回归、两端编译 / 类型、本批lint、浏览器ESM实际执行和空白检查通过，详见docs/code-lite-following-outlines-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、提交 / 部署或新APK；实际跨平台界面验收、其余API及独立分发继续，完整目标active。

最新推进（2026-11-21，兼容性第110节）：Code / Lite实际共用原版项目设置页面、消息控制器和Code所属文件模型，保留原命令 / 视图 / 工程路径并接入视图恢复。保存改用捕获基线的文件事务，保留未知JSON5字段 / 注释与Markdown自定义章节；阻止损坏JSON5、脏文件、过期表单和退休会话覆盖。原生 / 真实Lite宿主及相关8文件256项、最终18项、共享CJS / ESM、两端编译 / 类型、本批lint和浏览器产物执行通过。详见 `docs/code-lite-project-settings-2026-11-21.md`。无dev服务、检查串行BelowNormal / 单worker / 2GB堆，无提交 / 部署 / 新APK；其他平台API、独立分发和实际跨平台验收继续，完整目标active。

最新推进（2026-11-21，兼容性第109节）：Code原生JSON5加载、关键词和Lite解析 / 实际资源发现改为调用Code所属同一共享模块。保留原查找键、发现优先级、清单及未知字段；修复冷启动 / 切换工作区时默认键受旧全局前缀影响的问题。11文件112项、648组旧实现有明确前缀条件的独立对照、最终18项、共享CJS / ESM、两端编译 / 类型、本批lint和实际浏览器ESM执行通过。详见 `docs/code-lite-project-json5-2026-11-21.md`。检查串行BelowNormal / 单worker / 2GB堆，无dev服务；原项目设置UI、其余平台API、独立分发和真实跨平台验收继续，完整目标active。

最新推进（2026-11-21，兼容性第108节）：Code 原项目 Markdown 元数据和有效资源关键词读取提取为 Code 所属共享模块，原生与 Lite 实际调用，字段 / 别名定义也移入同一 Core。Lite 删除独立解析及日期回退，修复重复别名、标签标点 / 注释和资源发现优先级差异，沿用 Code 原 UUID / 时间 / CRLF 规则。8文件77项回归、512组旧元数据及162组旧关键词独立对照、两端完整类型 / 编译、共享CJS / ESM、本批lint和独立浏览器产物执行通过。详见 `docs/code-lite-project-markdown-2026-11-21.md`。无dev服务、串行BelowNormal / 单worker，无提交 / 部署 / 新APK；JSON5运行时解析、其余平台API、独立分发和实际跨平台验收继续，完整目标active。

最新推进（2026-11-21，兼容性第107节）：Code / Lite 已共用 Code 所属原 Hello 首页控制器、HTML / JS、推荐列表及图标。首次设置、原配置 / 命令、最近目录、视图恢复与创建后自动打开原图形向导接通；打开失败清除对应自动初始化标记。首页 Git / 工程状态查询合并，关闭丢弃排队任务。真实 Lite 宿主的新旧扩展上下文接续与整份工作区回归7文件209项通过，最终原脚本 / 目录14项复验通过；两端类型 / 编译、本批lint与原资源Vite验证通过。测试改用Monaco真实URI以覆盖中文目录和能力标识编码。详情见 `docs/code-lite-hello-page-2026-11-21.md`。未启动dev服务，检查串行BelowNormal / 单worker，未提交 / 部署 / 新APK；工程Markdown解析进一步共用、其余平台API、独立分发及实际跨平台验收继续，完整目标active。

最新推进（2026-11-21，兼容性第104节）：Code原功能引导和内置文档控制器已由原生 / Lite实际共用，原HTML / 脚本 / 图片直接复用；补齐13篇漏列文档至84篇。原路径释放、未保存保护、切换工作区和卸载清理、主题和状态恢复接通。Lite Editor补标准外链（Web标签页 / Android原生ACTION_VIEW）、内联JSON图片资源桥及真实扩展所有者的@ext设置过滤。相关46项、实际Vite资源逐字节核对、两端编译 / 类型和本批lint通过；Java插件真实SDK编译通过。详见 `docs/code-lite-guide-pages-2026-11-21.md`。未把说明文章视为完整Hello首页 / 初始化向导控制器完成，独立分发、其余平台API和实际跨平台验收继续，完整目标active。

第104节最终源码46项和Vite资源复验通过；本批两仓空白检查通过，收尾项目Node / esbuild任务0，可用内存约11.48GB。无dev服务、重型检查串行BelowNormal、默认单worker，无提交 / 部署 / 新APK或新增实际平台界面验收。

最新推进（2026-11-20，兼容性第103节）：Code 原生 / Portable 实际共用估算转精算控制器，移除两端重复调度。刷新立即退休消费者，但上层精算等待底层计数回调真正结束再放行下一项，避免新旧代叠加；普通请求不增加完成 Promise。JSON / SQLite 写回、身份和失败重试保留，原生后台与 Lite 等待的界面时序仍有差异。当前源码七文件258项回归通过，本次恢复后Code完整编译、Lite完整类型及本批两端lint通过，零错误 / 警告。收尾项目Node / esbuild任务0、可用内存约12.33GB。范围与证据见 `docs/code-lite-wordcount-exact-queue-2026-11-20.md`；其余平台API、独立分发和实际跨平台验收继续，完整持续目标active。

最新推进（2026-11-20，兼容性第102节）：两端实际共用Code的启动内存缓存设置读取和mtime / size检查。Lite接入原skip / parallel设置；默认值与Code声明一致（skip=false、parallel=true），显式串行内存检查不降低四路持久化预取。stat队列跨刷新复用，降并发不提前释放旧物理占用；原JSON / SQLite身份和已失效旧字数的写回保护保留。六文件251项回归、Core / preview、Code完整编译、Lite完整类型及本批lint通过。源码 / 证据见 `docs/code-lite-wordcount-memory-policy-2026-11-20.md`。无dev服务、串行BelowNormal、默认单worker，项目Node任务0、可用内存约13.65GB。精算等待 / 后台范围等调度差异、其他平台API、独立分发和实际跨平台验收继续，完整持续目标active。

最新推进（2026-11-20，兼容性第101节）：Code原生独立启动编排改用两端共用的扫描 / 快照预取 / 缓存准备和四槽计数批次模块，Lite从真正扫描开始显示同一中文进度。退休会话拒绝后续进度，大工程百分比不超100，空工程 / 缓存命中正常完成。修正原生过期内存检查将force传错参数的问题，真实JSON / SQLite写回与原UUID保留通过。六文件237项回归，修正后原生 / 启动模块85项复验，Core / preview、Code完整编译、Lite完整类型及本批lint通过。证据及两端尚存的内存缓存 / 精算等待差异见 `docs/code-lite-wordcount-startup-flow-2026-11-20.md`。无dev服务、检查串行BelowNormal、默认单worker，项目Node任务0，可用内存约13.56GB。更多缓存策略统一、其他平台API、独立分发和实际跨平台验收继续，完整持续目标active。

最新推进（2026-11-20，兼容性第100节）：ANH Lite 直接复用的 Code Portable Provider 改为每个实例持有一个四槽文件计数队列，跨刷新继续保留旧读取的真实占用；估算后精算以实际执行 Promise 跨代串行，退休等候项不会再读源，旧清理不能影响新会话。JSON / SQLite 连续三轮强制刷新只发布最终代，原身份映射保留；失败精算下轮可重试。四文件150项回归、共享preview、Code完整编译、Lite完整类型及本批lint通过。范围与证据见 `docs/code-lite-wordcount-refresh-lifecycle-2026-11-20.md`。本轮未重跑SPA / 未改动Worker产物验证，无dev服务，收尾项目Node任务0、可用内存约13.16GB。原生启动进度、其余平台API、独立分发及实际跨平台验收继续，完整持续目标 active。

最新推进（2026-11-20，兼容性第99节）：两端实际使用 Code 所属四槽持久化缓存验证池，快照 / 预取 / 普通计数查询同路径合并，刷新退休后保留真实I/O槽位。原生可见树后台删除先创建全部Promise的递归实现，改用串行有键后台队列、共享扫描准备和目录事件队列；祖先force、原生真实TreeItem及激活校验接通。原JSON / SQLite、UUID、历史和快照格式继续接续。范围与证据见 `docs/code-lite-wordcount-backend-2026-11-20.md`。启动进度编排、Portable跨代文件计数队列、其余平台API、独立分发和实际跨平台验收继续，完整持续目标 active。


最新推进（2026-11-20，兼容性第98节）：Code 原生和 ANH Lite 已共用 Code 所属启动文件发现和有界预取调度；移除原生手写忽略规则转换与全量 stat Promise，Lite 首次预取改为整树最多4个并发，原快照只恢复真实扫描内的候选。初始目录使用共享队列，保留父项排队位置避免重复聚合；退休扫描拒绝发布。原格式/两种数据库接续不变。验证和范围详见 `docs/code-lite-wordcount-startup-2026-11-20.md`。完整原生后台编排/全局预取槽位、其他平台API、独立分发及实际跨平台验收继续，完整持续目标 active。


最新推进（2026-11-20，兼容性第97节）：两端共用 Code 启动快照模型、原路径和旧列表/v1格式，恢复必须通过原metadata、Git、源SHA与stat验证，不采用快照中的假数字。Code保存覆盖未渲染文件、使用临时文件替换，Lite接原开关/禁用删除、工作区事务及编辑/退休保护。相关4文件194项、两端完整类型、共享Core/preview及本批lint通过，详见 `docs/code-lite-wordcount-snapshot-2026-11-20.md`。完整原生启动文件发现/预取/进度编排、其他平台API、独立分发和实际跨平台验收继续，完整持续目标active。

第97节最终SPA生产构建和三个实际Worker/WASM产物验证通过；无dev服务，重型检查顺序BelowNormal、测试单worker，收尾项目开发/检查任务0个，可用内存约12.83GB。无新增APK/真机、Extension Host实际验收、提交或部署，完整持续目标不变。

最新推进（2026-11-20，兼容性第96节）：两端共用 Code 目录重算事件队列与原非递归聚合函数，移除原生重复队列 / 聚合实现；Lite 精算后仅更新受影响目录及其祖先。修正邻接目录前缀越界、读取失败写零、退休读取发布和目录强制标记清除后丢失文件 force，批量缓存目录会让出事件循环。相关4文件142项通过，证据与范围见 `docs/code-lite-wordcount-directory-queue-2026-11-20.md`。完整首次启动扫描/快照控制器、其他平台API、独立分发与实际跨平台验收继续，完整持续目标保持active。

第96节最终两端完整类型、共享Core/preview、本批lint、SPA生产构建和三个实际Worker/WASM产物验证全部通过；无dev服务，重型检查顺序且BelowNormal、测试单worker，最后项目开发/检查进程0，可用内存约13.54GB。没有新增Android/Extension Host实际验收、提交或部署，完整持续目标不变。

最新推进（2026-11-20，兼容性第95节）：Code 原生和 ANH Lite 已接入 Code 所属共享字数任务队列，普通计数四个槽位，同路径去重 / 强制升级，退休任务保留实际 I/O 槽位直到结束。原生大文件串行精算改走同一源验证和 JSON / SQLite 原 metadata 写回，失败保留估值、重试保留 UUID / 历史。补齐 Provider 监听 / 定时器清理和真实扩展 subscriptions 关闭 Worker，旧上下文不影响新会话。8文件210项回归及补强专项3文件35项通过，去重213项；两端完整类型、共享Core/preview、本批lint通过。详见 `docs/code-lite-wordcount-task-queue-2026-11-20.md`；完整启动扫描/快照/目录队列、其他平台API、独立分发和实际跨平台验收继续，原目标保持active。

第95节SPA生产构建与三个实际count/role/script-WASM产物验证均通过；无开发服务、无并行重型检查，测试单worker。没有新增Android/Extension Host实际界面验收、提交或部署，持续目标不变。

最新推进（2026-11-20，兼容性第94节）：Code 所属共享 Git 基线与字数缓存验证器已接入两端；Android 沿用原生 JGit，Web 查询实际目录，Node 用原生 CLI。Code 原 FileMetadata 的 hash / 扩展绑定字段保存在原 JSON / SQLite metadata 中，旧缓存重算一次，内容更新失效并拒绝过期结果写回；强制文件 / 子树 / 全部重算贯通至 Worker。修复原生 Worker 关闭后自动重启和缓存 Worker ready 等待问题。相关13文件255项通过，收尾证据见 `docs/code-lite-git-wordcount-cache-2026-11-20.md`；完整原生启动 / 扫描队列、其他平台 API 与独立分发继续，原目标不变。

最新推进（2026-11-20，兼容性第92节）：普通新建文件/目录和上方/下方新建的六个原命令共用Code控制器，Code原内联和Lite重复实现已移除。完整隐藏邻项、配置步长、未索引参照项、紧密索引重排/禁重排分数索引以及新文件UUID/目录排序身份已接通；Lite两种数据库失败补偿和排队退休拒写通过。原生移除延迟迁移定时器，候选提交前按真实新身份升级。相关9文件217项、补强后2文件80项、共享Core/preview、两端完整类型及本批lint通过，原生多步发布边界详见 `docs/code-lite-wordcount-create-2026-11-20.md`。完整启动/扫描队列、实际资源重扫、Lite GitGuard和独立分发继续待办，原目标不变。

第92节最终SPA生产构建（含项目原类型/lint门禁）及实际count/role/script三个产物Worker验证全部通过。没有启动开发服务；重型检查串行、BelowNormal、Vitest单worker，最后项目开发/构建/测试/验证进程为0，可用内存约11.96GB。无新增APK/真机或Code Extension Host手动验收，无提交或部署，完整持续目标保持active。

最新推进（2026-11-20，兼容性第91节）：原字数树复制/剪切/粘贴流程已由Code和ANH Lite实际共用，标准多选、父子去重、失败剪切重试、隐藏项完整排序及工作区排队退休拒写接通。JSON/SQLite副本新身份和剪切原身份/未保存正文接续通过验证；共享树渲染器修复计算期间漏显示剪刀。相关9文件202项、两端完整类型及本批lint通过；原生两步发布冲突如实提示部分完成，详见 `docs/code-lite-wordcount-clipboard-2026-11-20.md`。相邻新建、完整启动/扫描队列、Lite GitGuard和独立分发继续待办，原目标不变。

第91节最终SPA生产构建及实际count/role/script三个产物Worker检查全部通过。未启动开发服务；重型检查串行、BelowNormal优先级、测试单worker，收尾项目开发/构建/测试/验证进程为0，可用内存约12.34GB。无新增APK/真机或Code Extension Host手动验收，无提交或部署，完整目标继续active。

最新推进（2026-11-20，兼容性第90节）：原字数树打开、重命名、删除及原生reveal流程共用Code源码，Lite接既有标准资源事件与ANH身份/排序事务，Code原生使用WorkspaceEdit和提前准备的排序候选。修正Windows/UNC标签页路径匹配漏检脏文档的问题，覆盖目录及子项的UUID/排序/未保存正文接续和退休队列拒写。最终专项8文件172项、两端完整类型与本批lint通过；原生两次发布的冲突边界及生产证据见 `docs/code-lite-wordcount-file-menus-2026-11-20.md`。原持续目标不变，剪贴板/相邻新建/完整启动与GitGuard/独立分发等仍未完成。

第90节最终SPA构建和实际count/role/script三个产物Worker检查全部通过；未启动开发服务，重型检查串行且BelowNormal优先级，项目后台开发/构建/测试进程最终为0。本批无提交/部署或新增Android/Code Extension Host手动验收，原目标继续active。

最新批次（2026-11-20）：Code 与 ANH Lite 现共用七个原写作树排序命令，原生候选发布与 Lite 工作区事务分别负责平台 I/O。原命令 ID、v3 排序文件、UUID 与两种追踪数据库保持接续。专项147项及最终测试修正后的14项通过，两端完整类型及本批Lite lint通过；生产验证详见 `docs/code-lite-wordcount-order-commands-2026-11-20.md` 和兼容性第89节。完整启动快照/扫描队列、Lite GitGuard、其余上下文命令与独立扩展分发仍未完成，完整持续目标保持不变。未启动开发服务器，重型检查逐项运行。

该批最终SPA构建及实际count/role/script三个产物Worker门禁均通过；项目开发/构建/测试进程最终为0。没有新增APK/真机或Code Extension Host手动验收，无提交或部署，目标继续active。

用户要求：尽可能复用 Code 的源代码和工程格式，将 ANH Core 移植到 ANH Lite，并明确 Lite Editor 与 ANH Lite 的职责。这是持续目标；本记录按实际可运行的模块更新，不代表完整 Code 扩展或全部 VS Code API 已移植。

## 职责边界

| 层 | 所有者与落点 | 责任 |
| --- | --- | --- |
| Lite Editor | Lite `src/services/code*.ts`、编辑器组件、扩展宿主 | 文档、标签页组、Monaco、命令面板、QuickInput、设置、状态栏、平台文件 API |
| ANH Lite | Code `src/lite/extension.ts`、`src/lite/contributions.ts`；Lite `src/anh/host.ts` | 激活 ANH 命令和菜单，连接写作工作台、便签、大纲、评论等领域 UI 和文件事务 |
| ANH Core | Code `src/compat-core/` 和可移植的 Code 原模块 | 角色、匹配、工程格式、设置定义、排版、便签路径及模板、任务迁移等共享规则 |
| 原生宿主 | Code 的 Node/VS Code 宿主；Lite 的 Web/Capacitor 文件系统和 Android Git 插件 | 文件权限、原生 Git、键盘、数据库引擎等平台能力 |

这是当前源码的逻辑边界；Lite Editor 和 ANH Lite 尚未拆成独立发布包。ANH 私有 `_anh.host.*` 命令已从通用编辑器标题栏注册代码移入 `src/anh/host.ts`，ANH 排版菜单由 Code 所属的贡献文件声明。设置定义仍从 Code manifest 生成，但现在作为 ANH 扩展的清单贡献在运行时注册；通用配置服务和设置界面读取已安装扩展的注册表，不再直接使用静态 ANH 定义。工作区图片读取属于通用 MarkdownString 资源桥，ANH 只提供原角色说明和源文件 baseUri。高级 Webview、平台能力和独立发布包仍需后续迁移。

可移植模块通过 `import * as vscode from 'vscode'` 调用宿主。Code 使用真实 VS Code，Lite 构建时解析到 `codeApi.ts`。只实现有真实效果的 API；未支持的命令和破坏性文件操作继续明确报错。

## 本批已接通的共享源

| 模块 | 共享源（位于 Code 仓库） | 接入结果 |
| --- | --- | --- |
| 便签和跟随大纲规则 | `src/compat-core/notesOutline.ts` | 两端共用文件名、目录映射、模板、资源发现和 `.wcignore` 行解析 |
| 新建便签／自由大纲工作流 | `src/commands/noteWorkflows.ts` | Code TreeView 和 ANH Lite 命令共用输入、校验、命名、模板、重名提示和打开文档流程；宿主分别提供文件事务 |
| 工作台任务和年计划 | `src/compat-core/dashboardModel.ts` | Code Webview 和 Lite 共用任务归一化、旧任务迁移、年计划模型；Code Provider 共用计划文件名和 Markdown 模板 |
| 智能回车 | `src/typeset/smartEnter.ts` | 原命令直接运行于 Lite 的文档／编辑 API，调用同一切段计划器，支持一次撤销 |
| 排版上下文与状态栏 | `src/typeset/contextKeys.ts`、`src/typeset/layoutStatusBar.ts` | 原模块直接注册上下文键和状态项，设置或编辑器变化时更新，卸载后清理 |
| 快速设置 | `src/typeset/editorSettings.ts` | 从原 `quickSettings.ts` 抽出通用流程，Code 与 ANH Lite 共用主面板及 20 个设置命令；Lite 只显示已有处理函数的菜单项 |

`quickSettings.ts` 保留 Code 原生按键绑定注入以及尚未移植的角色显示和里程碑面板。`.wcignore` 和字体管理在后续批次移入共享工作流，见下文。共享主面板通过命令表发现这些能力。没有将原生键盘或 Node 文件 I/O 编入 Lite 的共享设置模块。

Lite 新增的通用适配：

- `window.createStatusBarItem`、`setStatusBarMessage` 和可点击状态栏；支持优先级、显隐、卸载清理、消息栈、超时及 Thenable 完成。
- `default:type` 路由到命令所属的 Monaco 标签页，尊重只读状态。
- `TextEditor.options` 的缩进、光标样式、行号更新。
- `codeEditorSettings.ts` 将用户／工作区／语言覆盖配置应用到 Monaco 的字体、换行、折行缩进、小地图、滚轮缩放和模型缩进选项；大文件仍关闭小地图。
- 原 Lite 设备编辑器偏好成为内置设置的默认来源，Code 用户／工作区／语言设置可以覆盖它们。命令读取的换行默认值与编辑器实际默认值一致。

## 文件接续约束与修正

1. 继续读写 Code 原目录：`novel-helper/notes`、`free-outline`、配置中的跟随大纲根目录，以及原 dashboard 任务／计划路径。
2. 修正 Lite 原先的新建大纲模板，改用 Code 的 `> 文件：…` / `> 目录：…` 来源引用行。已有大纲原文不重写。
3. `.wcignore` 引号、转义 `#`、行内注释和目录前缀行为采用 Code 原规则；它不是 Git ignore 解析器。保留已有源文件名前导空格和 Code 原通配符匹配语义。
4. 任务、子任务、年计划目标的未知字段保留；显式 `goals: []` 不再恢复示例目标。年计划总进度为 0–1，单目标和任务进度为 0–100。
5. 便签创建复用工作区写入队列；重名不覆盖。输入阶段取消、切换工作区或卸载扩展后不会进入创建事务；排队期间切换工作区的写入会拒绝。
6. Code 便签创建使用排他写入，避免“先判断存在、随后覆盖”的竞争。Lite 的应用内写入通过共享事务队列串行；浏览器或外部进程同时改文件仍需按平台能力处理。
7. 编辑 Code 的 `.vscode/settings.json` 继续保留 JSONC 注释和未知键，语言设置写入原 `[markdown]` / `[plaintext]` 作用域。

## 后续目标与完成条件

| 顺序 | 工作 | 完成条件 |
| --- | --- | --- |
| 1 | 继续移植设置及编辑辅助 | 字体管理、可变 QuickPick、`.wcignore` 管理已接入；继续按真实功能需要移植角色和里程碑设置 |
| 2 | 扩展通用宿主 API | 按实际 ANH 模块需要实现 TreeDataProvider、诊断／语言功能、Webview 等子集，并验证生命周期与标签页作用域 |
| 3 | 复用更多领域控制器 | 角色树／文章角色、统计／里程碑、评论、关系和时间线控制器；优先抽出 Code 所属共享源 |
| 4 | 双向兼容和无损写回 | 扩展 Code 工程黄金样本，验证任务、身份、评论和两种数据库往返；复杂角色库编辑必须保留结构、未知字段及注释 |
| 5 | Web／Android 实际验收 | 验证手机输入法、分屏、软键盘、文件权限与 Android 原生 Git 往返；完成前不标记全平台验收 |

持续维护原则：规则修改发生在 Code 共享源，Code 自己也要使用；平台差异由宿主承担；不引入 Lite 专属的项目数据格式。

## 验证

本批覆盖原版模块激活／卸载、智能回车撤销、状态消息生命周期、真实临时工作区中的命令创建、重名保护、目录约束、切换工作区／取消、Code 树节点参数、已有大纲保留、JSONC 语言设置和 Monaco 配置更新。

最终结果：Lite 全量 24 个文件、175 项测试通过；Code 共享核心 10 项测试通过；Lite 类型检查和全量 lint、Code 类型检查和相关文件 lint 均通过；Code Webview 类型检查和生产构建、Lite SPA 生产构建均通过。配置默认值、开关首次切换及 UI 启动前的纯配置快照读取已包含在最终回归验证中。

本批没有进行 Android APK 构建、实体设备或浏览器交互验收。状态栏的 codicon 显示在后续批次补齐；Markdown tooltip 仍以文本显示。主面板能读写某项设置，不代表该设置对应的全部 ANH 功能已完成移植。

## 后续批次：可变输入、忽略规则和字体管理

已完成的共享源与宿主接口：

| 模块 | 所有者与源码 | 实际行为 |
| --- | --- | --- |
| 可变快速输入 | Lite Editor `codeQuickInput.ts`、`CodeQuickInput.vue` | `window.createQuickPick` / `createInputBox`，动态条目、多选、活动项、标题／输入框／条目按钮、步骤、校验、忙碌和启用状态、嵌套输入、显隐和销毁事件 |
| 忽略规则模型 | Code `compat-core/wcignore.ts` | 内置规则、默认模板、分类、归一化和去重；写回保留原注释、引号路径、已有未知规则和换行风格；新增规则转义字面量 `#`、引号和反斜杠 |
| 忽略规则管理 | Code `typeset/wcignoreSettings.ts` | Code 和 ANH Lite 共用主屏、更多页、新增／移除自定义规则、保存和打开命令；修正嵌套新增输入导致父面板提前销毁的问题 |
| 忽略规则文件适配 | Code `utils/wcignoreManager.ts`；ANH Lite `src/anh/wcignore.ts` | 保存前拒绝外部修改和未保存文档；Lite 写入经过工作区锁和 `ProjectTextTransaction`，拒绝切换工作区后的排队写入；干净文档随磁盘更新 |
| 字体格式 | Code `compat-core/fontFamily.ts` | 复用原字体解析和序列化，保留中文、逗号、引号和字面量反斜杠；避免已解析字体被二次反转义 |
| 字体管理工作流 | Code `typeset/editorFontSettings.ts` | 两端共用添加、编辑、删除、排序、保存、还原默认和返回设置；保存到原 `editor.fontFamily` 工作区键，保留设置文件的 JSONC 注释和未知字段 |
| 原生字体枚举 | Code `typeset/fontManager.ts` | Code 继续使用 `font-list` 和原生进度 UI；Web／Android 当前使用手动输入，不显示未接入的系统枚举入口 |
| 图标文本 | Lite Editor `CodeTextWithIcons.vue` | 快速输入和状态栏显示 Code 的 codicon 标记，文本不通过 HTML 注入渲染 |

输入和命令生命周期覆盖切换工作区、扩展卸载、隐藏后的异步回调和销毁后再次调用。字体保存前重新读取设置，拒绝覆盖面板打开期间的并发修改。`.wcignore` 保持 Code 的自有模式语义，不能当作 Git 的忽略文件。

这些写入使用乐观冲突检查；没有宣称对任意外部进程提供文件系统级原子比较交换，也没有将普通异常回滚等同于断电恢复。Lite Editor 与 ANH Lite 的边界仍是源码层的逻辑拆分，尚未作为独立产品包发布。

本批最终验证：Lite 全量 **26 个测试文件、194 项测试通过**，Code 共享核心 **12 项测试通过**；两端类型检查、Lite 全量 lint 和 Code 相关源文件 lint 通过；Lite SPA 生产构建通过。覆盖 `.wcignore` 主／更多页、嵌套新增和取消、特殊字符往返、外部修改、未保存 store／Monaco 缓冲区、干净文档刷新、工作区切换与卸载；字体覆盖 JSONC 保留、重排删除、并发设置修改、恢复默认和取消草稿。日志位于工作区根目录 `.lite-core-goal-tests.log`、`.lite-core-goal-build.log`。

本批未进行浏览器交互、Android APK 或真机验证。持续目标保持进行中；角色／统计控制器、TreeDataProvider 等更多宿主 API 以及复杂资源无损编辑仍需后续迁移和验收。

## 后续批次：原版角色树与角色显示设置

| 层 | 共享源或实现 | 已接入的行为 |
| --- | --- | --- |
| Code 共享控制器 | `src/Provider/view/portableRoleTree.ts` | 从原 `roleTreeView.ts` 提取实际 Provider，Code 原入口也调用它；保留标准／自定义分组、类型排序、特殊词库根、优先级和任意嵌套属性展开 |
| Lite Editor | `src/services/codeTreeViews.ts`、`CodeTreeViewsPanel.vue` | 标准 `TreeItem`、`createTreeView`、`registerTreeDataProvider`、懒加载、展开和选择事件、可见性、复选框、`getParent`／`reveal`、标题／消息／徽章、重试及键盘导航 |
| Lite Editor 菜单与图标 | `codeMenus.ts`、`CodeResourceIcon.vue` | 复用贡献注册表解析 `view/title`、`view/item/context` 和 `view`／`viewItem` 上下文；显示 ThemeIcon、明暗资源图标和工作区图像；异步请求过期及 Blob URL 清理 |
| ANH Lite | Code `src/lite/roleTree.ts`；Lite `src/anh/roleTree.ts` | Code Provider 通过注入的角色读取、翻译、图标服务运行；侧栏“角色与扩展视图”展示角色库，点击打开原始定义文件，沿用 Code 命令 ID 和展开状态键 |
| Code 共享设置 | `src/typeset/roleDisplaySettings.ts` | 原当前文章／全部角色显示设置流程从 `quickSettings.ts` 移出，两端共用分组、折行、展开、颜色和自定义分组编辑命令，写入原 `.vscode/settings.json` 键 |

此次同时修正两端共用逻辑中的问题：

- 同名角色来自不同文件时，其动态详情节点使用所属角色的稳定 ID 前缀；优先级 `0` 正确显示。
- 独立的全部角色自定义分组直接操作 `allRoles.customGroups`，移除原来借用并覆盖 `docRoles.customGroups` 的临时桥接；编辑保留规则未知字段，保存前检查其他操作的修改。
- 自定义分组列表每次重新读取配置，兼容 Lite 的配置快照语义；工作区切换或扩展卸载取消嵌套输入和后续写入。
- 角色源文件读取使用工作区与请求版本校验。工程切换时立即清空旧角色，随后由既有扩展宿主重新激活；旧读取和卸载后的请求不能重新填充视图。
- TreeView 能拒绝重复 ID 和循环层级，重试子节点加载；恢复折叠状态、揭示已加载但隐藏在折叠父节点下的元素，并阻止过期异步结果。

此处移植的是**全部角色树**及其共享设置，当前文章角色的命中收集／专用控制器尚未迁移；配置入口存在不代表该控制器已完成。角色 tooltip 当前显示纯文本，原 Code JSON5 自定义编辑器、完整 Markdown tooltip、TreeView 拖放和 `resolveTreeItem` 尚未接入；Provider 的局部变化目前触发整树刷新。复杂库使用已有 Code 解析器读取，此视图不会重写角色库，也不代表完成复杂库的无损可视编辑。

本批验证：Lite 全量 **27 个文件、211 项测试通过**；Code 共享核心和原角色 Provider 共 **15 项测试通过**。两端类型检查、Lite 全量 lint 和 Code 相关源文件 lint 通过。浏览器验证了汉堡侧栏、角色面板、空工程状态和刷新入口；复杂 JSON5、未知嵌套属性、原定义文件打开、并发分组编辑、卸载和工作区切换在真实临时工程集成测试中验证。浏览器尚未绑定实际项目目录，未进行 Android APK／真机验证。界面截图位于工作区根目录 `.lite-role-tree-qa.jpg`。

Lite SPA 生产构建通过，输出为 `dist/spa`，没有发布。测试与构建日志已更新到工作区根目录 `.lite-core-goal-tests.log`、`.lite-core-goal-build.log`。持续目标保持进行中，下一批优先接入当前文章角色的 Code 命中模型与控制器，再推进统计和里程碑能力。

## 后续批次：原版当前文章角色模型与命中结果

| 层 | 共享源或适配 | 实际接入内容 |
| --- | --- | --- |
| Code 原命中结果 | `src/utils/portableRoleUsage.ts` | 从原 `roleUsageCollector.ts` 提取实际候选选择、UTF-16 Range、hover／角色映射、正则切片、前景／背景叠加和快照构建；原生收集入口也调用它 |
| Code 原文章模型 | `src/Provider/view/portableDocumentRolesModel.ts` | 从原 `docRolesModel.ts` 提取文章支持范围、大文件限制、文章命中去重、标准／自定义分组及类型排序；文档与命中来源通过宿主注入 |
| Code 原文章 Provider | `src/Provider/view/portableDocRolesTree.ts` | 从原 `docRolesTreeView.ts` 提取实际节点构建，保留特殊词库、未知对象／数组属性、颜色／SVG 图标和原定义命令；Code 侧栏入口复用该 Provider |
| ANH Lite 控制器 | Code `src/lite/documentRoles.ts` | 注册标准 `docRolesView`，与全部角色共享资源读取；处理当前文档、加载错误、刷新、展开状态和卸载／工程切换 |
| ANH Lite 资源宿主 | Lite `src/anh/roleTree.ts` | 读取原角色库，用现有候选收集器和 Code 共享结果构建器提供文章命中；按文档版本、角色库版本及筛词配置缓存，合并同时发生的资源读取 |
| Lite Editor | 既有 TreeView、文档事件和配置 API | 通用面板中的“当前文章角色”选项直接承载原版 Provider；未加入 ANH 专属分组规则 |

工程仍使用原角色文件和 `.vscode/settings.json` 设置键。文章展开状态使用原 `docRolesView.expandedByDoc` 键保存在设备工作区状态；运行时节点 ID 加入文档 URI，防止在相同角色的不同文章之间串用展开状态。新文章按 `docRoles.inheritExpandedFromPrevious` 继承，已经记录的折叠状态保持独立。

此次修正的共用问题及生命周期行为：

- 自定义分组扁平显示时，未匹配角色仅出现一次；不分组模式不再产生空白类型节点。
- 同名角色、嵌套重复属性和详情行使用稳定且不同的节点 ID，并保留原角色对象内容。
- 角色详情／颜色变化和内容相同的文章切换会通知视图；显示设置变化即使没有改变角色层级，也会刷新节点。
- 隐藏期间角色库失效立即清空旧命中，再次显示时重新读取；筛词设置与扩展查询键前缀变更会使缓存失效。
- 关闭文档清空当前文章角色；读取过程中切换工作区或卸载扩展后，旧请求无法恢复角色视图。
- 编辑器实际高亮现已读取 `extendedLookupKeyPrefixes`，与文章命中使用同一配置，修正此前该设置只在底层匹配函数可用的问题。

验证：Lite 全量 **27 个文件、216 项测试通过**；Code 共享核心、两种角色 Provider／模型及装饰分层相关 **26 项测试通过**。覆盖真实临时工程中的别名、修正词、查询键、正则命中、输入更新、配置变化、角色库重载、打开原定义、文章展开隔离／继承、关闭与工程切换；原生测试额外覆盖禁止扫描条件、属性更新通知、UTF-16 范围及背景叠加。两端类型检查、Lite 全量 lint 和 Code 相关源文件 lint 通过。

浏览器已验证汉堡侧栏、视图选择器、新文章角色入口和空工程显示，截图为工作区根目录 `.lite-document-roles-qa.jpg`。浏览器未绑定实际工程；复杂库和文章交互由真实文件系统集成测试验证。未进行 Android APK／真机验收。

仍未宣称完整高亮引擎已经合并：Code 原生 worker／AC 检索保留原入口，Lite 当前候选检索仍由其已有收集器负责；此次新增共用的是检索后的原结果构建器。原生 Code 保留批注／预览文档重定向，Lite 当前文章视图跟随标准活跃文本编辑器，富文本专用重定向还需补齐。完整 Markdown tooltip、角色库可视编辑、TreeView 拖放、统计／里程碑控制器也仍在后续范围。持续目标保持进行中。

Lite SPA 生产构建通过，输出 `dist/spa`，未发布。全量测试与构建日志更新到工作区根目录 `.lite-core-goal-tests.log`、`.lite-core-goal-build.log`；构建仍有既有的 Node adapter 浏览器 externalize 和 chunk 体积提示，不等于 Android 原生构建验收。

## 后续批次：Code 字数算法、状态栏和里程碑

| 层 | 共享源或适配 | 实际接入内容 |
| --- | --- | --- |
| Code 原统计核心 | `src/compat-core/textStats.ts` | 从 `utils.ts` 提取全文统计和 `timeStats.ts` 的中英计数包装；Code 主线程、WordCount worker 与 Lite 共用同一实现，覆盖 Unicode Han、ASCII 单词、含／不含标点的非空白码点统计 |
| Code 原速度与状态显示 | `src/compat-core/writingStatus.ts` | 提取平均／当前／峰值速度、三种状态栏模式、CPM／CPH、三种字数单位和 tooltip 构建；原 `timeStats.ts` 也调用该实现 |
| Code 原里程碑规则 | `src/compat-core/writingMilestones.ts` | 保留向上首次跨越目标的判定与原提示文字；支持中文逗号、严格正整数校验、目标排序去重，不再将非法尾缀静默截断 |
| Code 共享工作流 | `src/typeset/milestoneSettings.ts`、`milestoneNotifications.ts` | 原设置菜单和提醒／查看详情流程由两端直接加载；配置继续使用原 `timeStats.milestone.*` 工作区键，保存前检查并发修改 |
| Code 所属便携控制器 | `src/lite/writingStats.ts` | 活跃文档实时字数、去抖、原 `andrea.timeStats` 状态栏、里程碑持久化后提醒；读取失效控制、失败重试、关闭／卸载／工程切换清理 |
| ANH Lite 存储宿主 | Lite `src/anh/writingStats.ts` | 复用原文件 UUID、工作区事务队列和 JSON／SQLite 存储，将成就写入原 `writingStats.achievedMilestones`；保留已有统计及未知字段 |
| Code 原忽略规则适配 | `src/utils/Parser/portableIgnore.ts` | 从原 `GitIgnoreParser` 提取输入清理和目录判定；两端采用同一 `.gitignore`、`.wcignore` 解析，按原 `respectWcignore` 设置启用 |
| Lite Editor 通用 API | `src/services/codeRuntimePrimitives.ts` | 增加标准 `MarkdownString` 对象及文本／Markdown／代码块追加；继续通过通用状态栏承载扩展显示 |

已解决的接续与生命周期边界：

- Code 原主线程和 worker 对部分扩展汉字的计数曾不一致，现在统一采用原主线程的 Unicode Han 规则，包含 `〇` 和补充平面汉字。此修正可能改变这些字符在旧 worker 中得到的统计结果。
- 打开已有文章只建立初始字数基线；后台文档更新不触发庆祝。删除后重写和扩展重新激活也不会重复提醒已持久化的目标。
- 成就写入失败后在下一次编辑或保存重试；异步结果越过关闭、工程切换或扩展卸载后不能再弹提醒。切换忽略设置期间的旧统计读取不会覆盖新的结果。
- `AndreaNovelHelper.openTimeStats` 与提醒中的“查看详情”定位到工作台“写作统计”页；面板内切换标签后再次调用仍能重新定位。
- JSON、SQLite 均用 Code 原数据库类建立样本，并由 Code 再读回验证文件身份、已有统计、未知字段及成就列表，没有增加 Lite 专属工程格式。身份建立与成就更新是两次数据库提交，不宣称两者具备跨提交的断电原子性。

验证：Lite 全量 **29 个文件、228 项测试通过**；Code 共享核心、角色模型／Provider、装饰分层与本批统计相关 **30 项测试通过**。两端类型检查、Lite 全量 lint、Code 相关源文件 lint 通过，Lite SPA 生产构建通过。浏览器验证原里程碑设置菜单及统计命令入口，截图位于工作区根目录 `.lite-writing-stats-qa.jpg`。浏览器尚未绑定实际工程，字数更新、持久化与异步生命周期由真实临时工程集成测试验证；未进行 Android APK／真机验收。

**尚未完成完整时间统计运行时移植。** 当前 Lite 的新增／删除计数和计时仍由已有 `fileTracking` 实现维护：按原始编辑字符计数；Code 的原生状态机按稳定字数差计算，并处理 IME、防空闲、粘贴、焦点和会话等细节。此批状态栏的历史用时与速度读取现有追踪库，在文档激活／保存时刷新，未运行原生实时会话计时。全文统计当前在 Lite 去抖后同步执行，Code 的大文件 worker 调度也还需移植。统一了显示公式和文件格式，并不代表两端的时长与速度数据采集已经完全一致。

Markdown tooltip 仍以文本显示；完整高亮检索宿主、时间统计状态机、评论／关系／时间线控制器和复杂角色库无损编辑仍属后续工作。持续目标保持进行中，下一批优先抽取 Code 的稳定字数变更／写作会话规则，替换 Lite 的独立统计逻辑。

## 后续批次：稳定字数采集、输入法去抖和粘贴策略

已替换上一批记录中的 Lite 原始字符增删计数。领域规则位于 Code `src/compat-core/writingActivity.ts`，Code 原 `timeStats.ts` 的配置读取、编辑范围分类、净增删计算和速度桶更新也直接调用这些函数；Lite 的 `fileTracking.ts` 负责调度与原格式持久化。

| 能力 | 两端共享源或宿主接入 | 实际行为 |
| --- | --- | --- |
| 稳定字数变更 | `StableWritingCounter`、`calculateWritingDelta` | 依据稳定后的全文词计数之差新增／删除，不按字符串长度累计；逐字输入 `hello` 总计新增 1，补全已有单词不继续加字 |
| 输入法去抖 | Code `imeDebounceMs`；Lite 保存队列调度 | 组合态 `n → ni → 你` 结算为 1；稳定前取消组合不增加增删计数；保存会结算本次缓冲区，失败保留队列，后续输入不能改写已排队的记录 |
| 粘贴分类与策略 | `summarizeWritingChanges`、`readWritingCountingOptions` | 原 Code 长插入／换行启发式；`includePaste` 优先覆盖 `includePasteInSpeed` 和 `includePasteInAddedCounters`；默认计入累计新增、排除速度 |
| 编辑范围传递 | Lite Editor `DocumentContentChange`、Monaco／文档 API／通用组件事件 | 将一次事件的多个独立范围传至统计宿主，避免把相距很远的短多光标输入误判成跨越整个区间的大段粘贴；没有范围事件的富文本更新使用最小替换区间回退 |
| 速度桶和空统计 | `addWritingSpeedBucket`、`shouldPersistWritingStats` | 共用原 Code 正向速度入桶、桶宽和空闲创建约束；无增删的阅读／组合取消／被排除的粘贴默认不产生写作统计，沿用 `persistReadOnlySessions` 开关 |
| 原工作区设置 | Lite ANH 文件追踪适配 + Lite Editor 配置服务 | 读取原 `timeStats` 键，保存任务继续绑定文件所属工程，工作区切换后不会读取另一个工程的设置来结算旧队列 |

此批也修正 Code 原入口两处稳定计数问题：零净字数的替换现在清除当次粘贴标记，不再排除下一次普通输入的速度；当词计数不变但标点等全文数据改变时，也会更新原状态栏的全文缓存。

实际数据库验收使用 Code 原生 JSON／SQLite 类建立同一份历史：原累计新增 80，逐字输入 `hello`、粘贴 40 个汉字、再输入一个汉字，Code 读回累计新增 **122**，速度桶累计 **82**。UUID、原删除数、已达成里程碑、未知元数据与历史桶保持保留，轻量摘要随同更新。计时区间和稳定计数记录分开处理；保存重试不会重复累计。

验证：Lite **30 个文件、237 项测试通过**，Code 共享核心及相关原生模块 **32 项测试通过**；两端类型检查、Lite 全量 lint、Code 相关文件 lint、Lite SPA 生产构建通过。本批没有改动可视布局，没有进行浏览器输入法或 Android APK／真机验收；自动测试模拟组合序列，不能替代实体输入法验证。

**仍未完成的是会话计时与完整宿主状态机。** Lite 当前仍按编辑事件之间的间隔累计时长，原 Code 的会话启停、焦点／空闲、`exitIdleOn`、预览／批注重定向、后台文档过滤和忽略统计聚合尚需统一；通用桶函数支持空闲约束，不等于这些状态信号已经全部接入。此次计数采集也尚未迁入统一扩展事件控制器，ANH 的文件追踪适配仍由工作区变更链调用。大文件 worker 与精确校准继续留在后续范围，不能据此宣称完整 TimeStats 或全平台验收已经完成。

持续目标保持进行中。后续优先移植原会话与焦点／空闲规则，将计数和计时的事件归属收拢至 Code 所属便携控制器，再推进高亮检索和其他领域控制器。统计刷新还需独立的追踪库提交完成通知：当前正文保存信号在 `fileSaver.ts` 中早于统计提交，状态栏在这一时点读取可能仍得到旧历史，应在后续事件整合中修正。

## 后续批次：写作会话、窗口焦点与提交后刷新

本批替换已由 ANH 会话宿主管理的工作区中的编辑间隔计时。原生 Code 与 ANH Lite 共用 `compat-core/writingSession.ts` 的时钟、`exitIdleOn` 判定和独立会话追加规则；Code 的 `timeStats.ts` 实际调用同一份实现。未加载扩展的独立文件追踪适配仍保留原间隔回退；工作区一旦被会话宿主管理，就不会再叠加这一回退时长。

| 层 | 源或适配 | 实际行为 |
| --- | --- | --- |
| Code 共享规则 | `WritingSessionClock`、`shouldExitWritingIdle`、`appendWritingSession` | 会话起止、活跃时长显示、三种唤醒设置及独立会话历史；相邻会话不合并，计数字段不再制造零时长会话 |
| Code 所属便携控制器 | `src/lite/writingStats.ts` | 活跃文章选择、窗口失焦／恢复、空闲超时、输入恢复、去抖提交、关闭／工作区切换收尾；后台与失焦修改只更新字数基线，不庆祝里程碑 |
| Lite Editor 通用 API | `codeWindowState.ts`、`codeApi.ts`、`codeWorkbench.ts` | 标准 `window.state`／`onDidChangeWindowState`；绑定浏览器／WebView 的焦点和可见性，去重状态事件并支持解除监听 |
| ANH Lite 领域宿主 | `src/anh/writingStats.ts`、`writingActivityOwnership.ts` | 活跃路径与焦点决定稳定计数归属；缓存文件 UID，将最后的计数及会话提交到捕获的原工作区；原 JSON／SQLite 字段和 UUID 继续沿用 |
| ANH 提交通知 | `writingStatsCommitted`、`fileSaver.ts` | 正文保存仍发标准文档保存事件；只有追踪库写入成功并确认待写队列后，才发领域提交事件并重新读取历史，修正提前刷新读到旧统计的问题 |
| 扩展卸载 | Code `src/lite/extension.ts` 的 `deactivate()` | 立即清理 UI 和监听，等待已接受的最后写入；重试失败队列后才释放统计宿主，避免卸载时丢弃仍在提交的会话 |

JSON 与 SQLite 集成测试均由 Code 原数据库类读回验证：两个独立会话合计 5000ms、稳定新增 3、会话数 2，编辑间隔没有另加时长。测试覆盖写入失败无提交通知、同一会话对象重试不重复累计、失焦／后台变化过滤、关闭后 UID 识别，以及工程切换后最后记录仍写回旧根目录。已有历史、未知字段与 UUID 保留仍由前几批往返测试验证。

控制器测试覆盖默认输入唤醒、`window-focus` 唤醒、空闲停止、恢复输入、关闭标签页、提交后状态栏会话数刷新和卸载等待；共用规则额外覆盖 `editor-change` 及未知设置的回退。通用窗口适配测试覆盖焦点、可见性、事件去重与移除监听。正文保存测试验证标准保存事件先于统计提交通知，正文冲突时两种通知均不追加。

验证：Lite 全量 **31 个文件、243 项测试通过**，Code 相关原生模块与共享核心 **33 项测试通过**；两端类型检查、Lite 全量 lint、Code 相关源文件 lint 通过。Lite SPA 生产构建通过，输出 `dist/spa`，未发布。日志位于工作区根目录 `.lite-core-goal-tests.log`、`.code-core-goal-tests.log`、`.lite-core-goal-lint.log`、`.lite-core-goal-build.log`；构建保留既有 Node adapter 浏览器 externalize 与 chunk 体积提示。

本批没有进行浏览器交互或 Android APK／真机验收。窗口适配使用浏览器／WebView 事件，未据此宣称 Android 系统挂起、强制结束或进程崩溃均能完成最后写入；失败队列目前在内存中保留，不是新增的崩溃恢复日志。

仍需迁移原生预览／批注文档重定向、被忽略文件的独立统计聚合、大文件 worker／近似计数及校准调度。忽略文件当前从全局统计排除，不能当作已经移植原生忽略聚合。计数仍通过 ANH 文件追踪适配接收 store 变更，尚未将原生和 Lite 的完整事件控制器合为同一个入口；共享的是领域规则和便携控制器源码，不能宣称完整 TimeStats 已等价。

持续目标保持进行中。下一阶段继续推进完整高亮检索宿主及其他 Code 领域控制器，保持 Lite Editor／ANH Lite 的职责划分和原工程格式。

## 后续批次：Code AC 检索索引与跨平台角色 worker

本批移除了 Lite 自有的 AC trie、NFC 范围映射及分词过滤实现。Code `compat-core/roleSearch.ts` 使用原生 Code 已采用的 `ahocorasick` 引擎，并统一字面量检索、分词过滤、NFC 原范围映射、候选元数据和前景／背景层结果。`src/services/roleHighlightCore.ts` 现在仅重导出这份共享源。

| 层 | 实际调用方／源 | 完成内容 |
| --- | --- | --- |
| Code 共享检索 | `RoleSearchIndex`、`roleCandidatesFromHits`、`collectRoleHighlightCandidates` | 名称、别名、原／旧修正字段、扩展查询键及原角色对象；重复键由最后定义所有；原正则候选函数与分层选择继续复用 |
| Code 主线程 | `utils/AhoCorasick/ahoCorasickManager.ts` | 用共享索引替换独立过滤循环；设置变化重新编译索引，保留旧 `search` 接口并提供带原始起点的内部接口 |
| Code 原生 worker | `workers/roleAcWorker.ts`、`utils/asyncRoleMatcher.ts` | `worker_threads` 仅负责传输，消息处理与请求生命周期来自共享 `roleSearchWorker.ts`；不再单独实现 trie 构建／分词过滤 |
| Code 装饰／文章／hover | `roleUsageCollector.ts`、`updateDecorations.ts`、`hoverProvider.ts` | 原始 UTF-16 起点完整穿过 worker、缓存与结果构建器；NFC 收缩不再令组合字符的装饰或 hover 起点偏移 |
| Code 检索缓存 | `context/roleAsyncShared.ts` | 除文档版本外，也核对检索代次与筛词／扩展键配置；相同文档版本下，修改角色库或相关设置不会继续复用旧命中 |
| ANH Lite worker | `src/anh/roleSearch.ts`、`roleSearch.worker.ts` | 浏览器／WebView 模块 worker 使用同一个消息处理器与客户端；无法启动时使用同一共享同步索引，超时后终止 worker，不在主线程重复同一个搜索 |
| ANH Lite 高亮宿主 | `src/services/roleHighlight.ts` | 一次候选检索同时用于装饰与敏感词诊断；相同资源／配置复用编译索引与 worker；编辑器的新请求取消旧请求，清理或资源失效会拒绝过期结果 |
| ANH Lite 文章角色宿主 | `src/anh/roleTree.ts` | 同步文章命中也使用同一索引并按角色快照及扩展键设置重建，替换原 Lite 独立候选检索 |

共享 worker 只接收检索所需字段，结果以 `roleIndex` 指回宿主持有的原角色对象；未知嵌套元数据、源路径和复杂库内容不会因结构化克隆而被改写。工程设置键、角色文件格式及数据库均无新增格式。本批没有新增 Lite Editor 的 ANH 专属 API；浏览器 worker 传输位于 ANH 领域适配层。

此次也修正了共享检索边界：

- 分词由原先逐个候选重新扫描全文改为每次检索至多执行一次；全局开关、角色覆盖与自动长度阈值保持原规则。
- 名称与正文均按 NFC 检索，同时保留原 UTF-16 起止；覆盖组合音符和韩文 Jamo。已是 NFC 的文本直接沿用原索引，不将单个 emoji 命中扩大为整个 ZWJ 组合。
- 无 `Intl.Segmenter` 的环境采用原 Code worker 的精确子串回退；不会因空的词范围集合而丢弃所有短词。
- 词库重建使旧请求失效；取消、错误、超时与销毁清理定时器和监听。原生扩展 context 销毁会拒绝尚未返回的请求，而非使 Promise 一直悬挂。

验证包括真实 `worker_threads` 运行 Code worker、原生适配器到原结果收集器的接续、配置／角色变化但文档版本不变的缓存失效，以及 Lite 浏览器传输的启动回退、取消、重建、超时与旧响应隔离。高亮宿主测试覆盖 worker 搜索期间修改文章、清理编辑器和替换词库，确保过期结果不能覆盖新装饰。

最终验证：Lite 全量 **32 个文件、251 项测试通过**；Code 相关原生适配器与共享核心 **39 项测试通过**。两端类型检查、Lite 全量 lint 和 Code 相关源文件 lint 通过，Lite SPA 生产构建通过，输出 `dist/spa`，未发布。为 worker 增加共享包独立导出 `@anh/compat-core/role-search-worker`，生产 worker 从总入口打包时的 **246.64 KB（gzip 79.21 KB）** 降至 **13.33 KB（gzip 5.33 KB）**。

新增 `npm run test:role-worker-bundle`，实际加载本次生成的浏览器 worker 产物，验证 NFC 范围、扩展键、正则候选及重建后的筛词设置。该检查在 Node 线程中桥接 Web Worker 消息全局，验证的是生产打包产物与协议，不等于真实浏览器或 Android WebView 验收。本批没有进行浏览器交互、Android APK 或真机验证。日志为工作区根目录 `.lite-core-goal-tests.log`、`.code-core-goal-tests.log`、`.lite-core-goal-lint.log`、`.lite-core-goal-build.log` 和 `.lite-role-worker-bundle.log`；构建保留既有 Node adapter externalize／chunk 体积提示。

角色树的文章命中目前仍通过同步宿主接口调用共享索引；本批没有将全部树查询改成异步 worker。完整 Markdown hover、原生预览／批注重定向、大文件调度、装饰控制器的完全合并及复杂角色库无损可视编辑仍需继续迁移，不能据此声称整个高亮系统或完整扩展已经完全等价。

持续目标保持进行中。


## 后续批次：Code 角色 Markdown 与 Lite Editor 通用渲染

Code 新增 `compat-core/roleMarkdown.ts`，由原 hover 提取角色说明与内容格式化规则。Code 原生 hover、角色树 tooltip 与 ANH Lite 高亮、全部角色树、当前文章角色树实际调用同一份内容生成器。原生 hover 的内联重复实现已移除，补全说明中的重复格式化函数也改为共享导入。类型默认颜色移入 Code 所属 `rolePresentation.ts`，两端共用。

共享内容覆盖名称、类型、描述、从属、别名、`fixes`／旧 `fixs`、来源文件、包路径、外部绑定标签、扩展字段、嵌套／旧样式及颜色块。原生宿主注入原标签绑定文件与配置；ANH Lite 注入已有库快照中的原绑定标签及同名配置。字段对象的泛型显示仍沿用原 Code 的 `String(value)`，本批没有新增复杂对象可视编辑器。颜色 SVG 使用 XML 转义及 URL 编码，无 Node `Buffer` 依赖；同时修正中文编号与 Unicode 列表标记后没有空格时未被识别的问题，两端同步生效。高亮刷新中同一角色的说明只构建一次并复用。

Lite Editor 新增通用 `CodeMarkdown.vue` 与 `codeMarkdown.ts`，角色领域逻辑仍位于 ANH／Code 源码。TreeItem 的 MarkdownString tooltip 以 Markdown 显示，普通字符串保持字面文本；现有宿主额外支持的 Markdown TreeView message 也使用同一组件（稳定版 Code TreeView.message 类型仍只有字符串，没有据此修改公共 API 类型）。支持普通 Markdown、主题图标、显式启用并净化的 HTML、基准 URI 与命令链接允许列表。通用 Markdown 和贡献图标组件显式加载官方 `@vscode/codicons` 样式，不再依赖 Monaco 编辑器的初始化时机。`command:` 通过现有命令系统调用，参数按 Code URI 约定解码；工作区角色说明不授予命令执行信任，原生入口也采用相同策略。Monaco 装饰继续保留 MarkdownString 的 HTML／图标／信任／基准 URI 元数据及多个说明块。

验证：Lite 全量 **33 个文件、257 项测试通过**；Code 相关共享核心与原生适配 **42 项测试通过**。测试覆盖原生设置／标签文件注入、源数据不变、中文列表、旧字段／样式、SVG 编码、真实 DOM 净化与命令权限、高亮实际装饰内容、角色树刷新后新描述，以及 Monaco 元数据接续。两端类型检查、Lite 全量 lint 与 Code 本批相关 lint 通过。最终 SPA 生产构建及实际浏览器角色 worker 产物检查通过，输出 `dist/spa`，未发布；构建仍有既有 Node adapter externalize 与 chunk 体积提示。日志为工作区根目录 `.lite-core-goal-tests.log`、`.code-core-goal-tests.log`、`.lite-core-goal-lint.log`、`.lite-core-goal-build.log` 与 `.lite-role-worker-bundle.log`。

浏览器使用开发专用 `test/browser/roleMarkdown.html` 挂载真实 TreeView 面板、通用 Markdown 组件和 Code 共享内容，验证完整字段、列表、颜色块、暗色主题链接及允许命令的原参数执行；未授权链接不执行。截图位于工作区根目录 `.lite-role-markdown.jpg`。该夹具不是生产入口，也不是 Android 真机或 Monaco 原生 hover 弹层的视觉验收；工作区到角色树及编辑器装饰的实际链路由集成测试覆盖。通用 Markdown 的相对本地图片仍需宿主资源桥，本批支持安全的内嵌颜色块与 HTTP 图片，不声称所有 MarkdownString 行为已完整实现。

尚需继续合并完整高亮／hover 控制器、原生预览／批注文档重定向、大文件调度与校准、忽略文件统计聚合、其余领域控制器和复杂角色库无损可视编辑；Android APK／真机验收仍未进行。持续目标保持进行中。


## 后续批次：原版角色补全 Provider 与通用语言 API

原生 `Provider/completionProvider.ts` 改为薄适配器，实际筛选、候选排序、别名／查询键规则、最长期待前缀、替换范围、敏感词修复和补全说明由 Code 所属 `Provider/portableRoleCompletion.ts` 提供。Code 原生与 ANH Lite 实际调用同一个 Provider；说明调用上一批的角色 Markdown 构建器，移除补全自身的 Buffer SVG 和重复字段格式化。前缀构建及 Intl／最终正则分词规则移入 `compat-core/completionPrefix.ts`，Code 原工具路径保留转导出。原生分词模块去掉对扩展激活入口的反向导入，仍保留真实原生 Jieba 路径，Intl 路径与 Lite 共用。

| 层 | 模块 | 本批行为 |
| --- | --- | --- |
| Lite Editor 通用 API | `codeLanguages.ts`、`codeCompletionPrimitives.ts` | 标准 `languages.registerCompletionItemProvider`／`match`，CompletionItem／List／Kind／TriggerKind／Tag 和 SnippetString；转换 Monaco 的不同枚举、范围和命令结构，不把两个枚举直接强制互换 |
| 通用文档身份 | `codeTextDocuments.ts` | 从请求的 Monaco model 取原 Code 文档，不借用当前焦点文档；支持分屏／后台模型的正确资源上下文 |
| Code 共用注册 | `Provider/portableCompletionRegistration.ts` | 同一份支持语言、触发字符和设置变更注册；销毁时释放最新注册，修正重新注册后只释放最初句柄的问题 |
| ANH Lite 控制器 | Code `src/lite/completion.ts` | 激活时注册 Provider，第一次请求懒加载领域宿主；原工程数据缓存到资源失效，取消、编辑、切换工程及卸载后拒绝旧结果；工作区内支持未命名文档 |
| ANH Lite 平台宿主 | Lite `src/anh/roleCompletion.ts`／`host.ts` | 复用原角色树的原格式库读取、失效事件及根目录生命周期；提供平台分词和同一个角色 Markdown，未另造补全数据库或字段格式 |

通用接口支持普通／结构化候选标签、片段、默认词范围、显式范围、独立插入／替换范围、旧 textEdit、附加编辑、排序与筛选文本、预选、提交字符、MarkdownString 元数据、延迟解析及候选接受命令。异步结果和延迟说明检查取消、销毁和模型版本；Notebook 专用选择器当前不匹配，未声称全部语言服务 API 已移植。Windows RelativePattern 根目录与模式使用大小写不敏感的文件路径比较；Android／Web 的普通 Unix 路径仍保持大小写语义。

同步修正原 Provider 三处逻辑，两端一同生效：空触发符号可以列出普通角色；仅命中敏感词修复时不再因普通角色为空而提前返回；重叠触发符号优先匹配最长符号。敏感词本身和其别名继续被过滤，`fixes` 与旧 `fixs` 都保留修复建议。补全使用的角色资料默认不授予命令链接信任。

验证：Lite 全量 **34 个文件、272 项测试通过**；Code 相关共享核心／原生适配 **47 项测试通过**。原生测试加载真实 Code 补全入口和真实原生分词模块，使用 Intl 设置验证中文长前缀、别名／拼音查询键、敏感词修复、符号模式、完整说明与注册更新后的释放。Lite 通用接口测试覆盖异步取消／编辑／关闭／卸载、延迟说明失效、片段构建、范围、命令及元数据；真实临时工作区测试读取原 JSON5 库，验证缓存／资源失效、未命名文档、单次替换／撤销、源库不改写、工作区切换及宿主读取失败后的原实例重试与释放。两端类型检查、Lite 全量 lint 及 Code 相关源 lint 通过，Windows 选择器修正后补跑通用 API 测试与相关 lint。

浏览器开发夹具 `test/browser/roleCompletion.html` 实际使用 Monaco、通用语言适配、Code 原 Provider 和固定测试角色：`@安` 显示角色／别名及修复候选；完整说明中列表与 SVG 颜色块正确显示；回车得到 `安娜`，一次撤销恢复 `@安`；SnippetString 的姓名与内容占位符通过 Tab 接续，最终文本为 `角色：安娜，灵感：北方旅行。`。截图为工作区根目录 `.lite-role-completion.jpg`。该夹具不读用户工程，工程加载与失效由上述真实文件系统集成测试覆盖；它不等于 Android 系统输入法或真机验收。

平台差异仍保留并明确暴露：Code 可以使用原生 `@node-rs/jieba`，Lite 的 `auto` 目前走共享 Intl／正则路线；明确选择 `jieba` 时提示该平台未加载原生 Jieba，使用 Intl。没有将 Web 引入 Node 原生二进制，也未宣称这两种分词器的全部候选顺序完全相同。完整 hover／定义／引用等语言控制器、大文件调度、预览／批注重定向、忽略文件统计聚合和复杂库无损编辑仍需继续移植。持续目标保持进行中。

角色补全批次的最终 SPA 生产构建与实际浏览器角色 worker 产物检查均通过，输出 `dist/spa`，未发布。

## 后续批次：共享角色 Hover／Definition Provider 与跨文档定位

Code 所属 `Provider/portableRoleNavigation.ts` 提取原生悬停与定义路由。Code 原生 `hoverProvider.ts`／`defProv.ts` 和 ANH Lite 实际调用同一份 Provider，支持原支持语言与扩展名、工作区禁用开关、按资源读取颜色与超大文件阈值、角色 Markdown、原 `sourcePath` 优先及角色／敏感词／词汇各自配置文件与 TXT 回退。角色范围使用左闭右开，紧邻角色之后的标点不再误认为角色内。原生已有后台扫描与 hover 缓存仍保留，本批没有统一整个扫描控制器。

| 层 | 本批模块 | 行为 |
| --- | --- | --- |
| Code 共享定位 | `compat-core/roleDefinition.ts` | 在源文本中找定义偏移；JSON／JSON5 系列跳过注释，识别引号字段名与转义名称；保留 TXT／Markdown／CSV 定位，加入普通 TOML 名称字段及行尾注释 |
| Code 原生适配 | `Provider/defProv.ts` | 注册使用共享路由，读取已打开文档中的未保存内容；同步 `findDefinitionInFile` 兼容入口保留，原生引用与 DocumentLink 调用者继续可用 |
| Lite Editor 标准 API | `codeNavigation.ts`、`codeRuntimePrimitives.ts` | `languages.registerHoverProvider`／`registerDefinitionProvider`／`registerReferenceProvider`，标准 Hover／Location 数据类；转换 MarkedString／MarkdownString、Location／LocationLink 与源／目标范围 |
| Lite Editor 文档桥 | `codeApi.ts`、`codeTextDocuments.ts`、`codeEditorNavigation.ts` | 将扩展返回的文件 URI 转为实际 Monaco model URI；F12／Ctrl+click 委托现有工作台打开并显示目标范围 |
| ANH Lite 控制器 | Code `src/lite/roleNavigation.ts` | 用标准语言 API 注册共享 Provider；懒加载领域宿主，切换工程及卸载后拒绝旧结果并释放宿主 |
| ANH Lite 平台宿主 | Lite `src/anh/roleNavigation.ts` | 使用既有原格式角色库与共享文章命中范围；资源变更重载，定义读取活动文档，拒绝取消、旧文档版本、失效角色快照和旧工作区 |

原有高亮装饰移除自身角色 hoverMessage，由标准 HoverProvider 统一显示，避免一处角色出现重复说明。普通角色、别名、背景正则角色的完整说明均由同一个 Code Markdown 构建器生成。通用装饰 API 仍保留 hoverMessage 能力。

Lite 全量 **35 个文件、288 项测试通过**。真实文件系统集成覆盖原 JSON5 注释／未知字段不改写、别名悬停、资源变化后的新描述、背景正则说明、跨文件定义、未保存定义位置，以及读取角色库期间取消／编辑／切换工程／卸载时拒绝结果。通用导航测试覆盖请求模型身份、Markdown 元数据与旧代码块、默认范围、异步失效、LocationLink、目标模型 URI、引用上下文与工作台跳转选区。Code 测试还加载真实原生定义注册入口，验证同一定位器与未保存缓冲区接续。

浏览器开发夹具 `test/browser/roleNavigation.html` 使用真实 Monaco、Lite Editor 通用接口与 Code 原 Provider，观察到完整悬停说明及 F12 从正文跳到 `角色库.ojson5` 第 3 行第 12 列。夹具使用内存固定数据和简化显示宿主；原工程读取由上述真实文件系统测试覆盖。这不是完整生产工作台分屏跳转、Android WebView 或系统输入法验收。开发服务器刷新 Vite 预打包缓存后完成验证。

`registerReferenceProvider` 本批完成通用 API 与测试，原生角色全工程引用索引／控制器尚未接入 ANH Lite。定义定位仍按原角色名称查找，不是基于 UUID 的完整语义解析器；CSV 多行字段、TOML 多行字符串等复杂定义定位不在本批保证范围。超大文件仍遵守 Code 原 hover 阈值。预览／批注文档重定向、完整装饰与扫描调度、大文件 worker 校准、忽略文件统计聚合、复杂库无损可视编辑与 Android 真机验收仍待迁移。持续目标保持进行中。

最终验证：Code 相关共享核心与真实原生入口 **53 项测试通过**，包含传统角色／敏感词／词汇设置及 TXT 回退、TOML 行尾注释与字面反斜杠、混合换行偏移。两端类型检查、Lite 全量源 lint、Code 本批相关 lint 及新增通用导航测试 lint 通过。最后一次 SPA 生产构建与浏览器角色 worker 产物检查通过，输出 `dist/spa`，未发布。日志为工作区根目录 `.lite-core-goal-tests.log`、`.code-core-goal-tests.log`、`.lite-navigation-types.log`、`.code-navigation-types.log`、`.lite-core-goal-lint.log`、`.code-navigation-lint.log`、`.lite-core-goal-build.log`、`.lite-role-worker-bundle.log`；保留既有 Node adapter externalize／chunk 体积提示。

## 后续批次：原版角色引用索引与跨文件引用

Code 原生与 ANH Lite 现已共用 `context/portableRoleUsageStore.ts`、`Provider/portableRoleReferences.ts` 和 `roleUsage/portableRoleUsageIndexer.ts`。原存储类、角色 UUID 优先身份、范围序列化、引用去重、路径过滤与重建控制流程由 Code 源码提供；原生入口保留文件系统／进度 UI 适配。原先同步查询入口继续供 Code 角色追踪与标签引用调用，标准 ReferenceProvider 则与 Lite 使用同一实现，并遵守 `includeDeclaration`。

引用索引原本存放于扩展 `workspaceState` 的 `roleUsage.index.v2`，载荷版本仍为 `1`。Lite 使用相同结构，不向工程角色库或 JSON／SQLite 跟踪库创建另一套引用表。后台扫描范围与 Code 一致，为原数据库已跟踪文件加已打开文档；未跟踪、未打开的章节不会自动纳入。Lite 从两种原数据库读取文件清单，通过现有文件系统适配读取正文，不为后台扫描创建模型；未保存缓冲区覆盖磁盘内容，untitled 文档也可参与。

Windows Code 数据库会折叠路径大小写。Lite 在原目录中逐段恢复实际文件名，优先精确名称，折叠匹配存在歧义时拒绝整次重建；不改写数据库或文件名称。外部／越界路径被拒绝，不猜测旧工程之外的绝对路径。查询结果仍通过 Lite Editor 通用资源解析桥映射到真实 Monaco 模型，同一资源在一次请求中只解析一次。

重建先暂存完整结果，最后一次性替换原索引；取消、角色／设置变化、工作区切换、卸载、读取失败或缓冲区版本变化均不会先清空原索引。原生后台扫描也改用原候选检索和范围构建链，修复背景正则角色遗漏、NFC 组合字符偏移和混合换行定位问题。索引销毁先捕获并持久化最终快照，重复销毁／flush 不会将清理后的空内存写回。Lite 注册原 `AndreaNovelHelper.roleUsage.rebuildIndex` 与 `clearIndex` 命令，继续复用 Code 命令元数据。

真实文件系统集成覆盖 Code 原后端创建的 JSON／SQLite 数据、大小写恢复、别名与 CRLF 跨文件范围、排除未跟踪和内部文件、定义包含规则、未保存内容覆盖、清空，以及取消／编辑／工程切换／卸载／资源变化时的旧索引保护；原数据库字节和复杂库注释／未知字段保持不变。Code 单元测试覆盖原存储往返、目录改名边界、错误范围过滤、真实原生 Provider 注册与共享重建的失败保护。

浏览器开发夹具 `test/browser/roleNavigation.html` 使用真实 Monaco、Code 原存储与共享 Provider，已观察到引用面板显示 **3 个文档、4 处结果**（含定义），并能选中另一章节第二行的角色引用并预览。截图为工作区根目录 `.lite-role-references.jpg`。夹具使用固定内存文档，原工程读取由上述文件系统集成测试验证；尚不代表生产工作台任意分屏或 Android 真机验收。

本批仍未接入完整角色追踪树／标签引用面板、原生预览／批注重定向、全部装饰与扫描调度、大文件校准或复杂库无损可视编辑。后台扫描遵守 Code 的文件类型和大小阈值。持续目标保持进行中。

最终验证：Lite 全量 **35 个文件、297 项测试通过**；Code 相关共享核心与真实原生入口 **60 项测试通过**。两端类型检查、Lite 全量源 lint 与 Code 本批源文件 lint 通过。SPA 生产构建及实际生产角色 worker 产物执行检查通过，输出 `dist/spa`，未发布；保留既有 Node adapter externalize／chunk 体积提示。日志为工作区根目录 `.lite-core-goal-tests.log`、`.code-core-goal-tests.log`、`.lite-references-types.log`、`.code-references-types.log`、`.lite-core-goal-lint.log`、`.code-references-lint.log`、`.lite-core-goal-build.log` 和 `.lite-role-worker-bundle.log`。本批未进行 Android APK／真机验证。


## 后续批次：原版角色追踪树与稳定 UUID 写回

Code 原生入口和 ANH Lite 共用 `Provider/view/portableRoleTrackingView.ts`：原分组 → 角色／丢失角色 → 文档 → 行列树、分组增删改、角色添加／移除／移动、定义打开、引用定位和“显示所有引用”工作流均从 Code 源码提供。原生 `roleTrackingView.ts` 改为平台适配器，ANH Lite 使用 Code `src/lite/roleTracking.ts` 注册，Lite `src/anh/roleTracking.ts` 提供原角色库、上一批引用索引与文件事务。没有在 Lite Editor 中加入角色追踪领域模型。

追踪列表继续保存于原 `novel-helper/.anh-fsdb/role-tracking.json`，版本仍为 `1`，不是 JSON／SQLite 文件跟踪数据库中的新表。Code 所属 `compat-core/roleTracking.ts` 提供共享解析、快照和变更规则；原生同步存储入口保留，刷新后再应用变更。未知根字段、分组字段和角色 UUID 列表保留。损坏数据、未知版本、失效分组和默认分组删除均拒绝；操作输入期间发生外部修改、未保存缓冲区、工程切换或卸载时不会覆盖原文件。Code 原生在工作区切换时重建平台适配器，旧视图与命令释放。

加入追踪前必须取得已持久化的稳定 UUID。`compat-core/uuidIdentity.ts` 共用原 UUID v7 布局及角色名 SHA-256 格式；平台分别提供 Node Crypto 或 Web Crypto。TXT／CSV／TSV 统一大小写扩展名处理与稳定姓名身份规则，无表头列表不重写源文。`compat-core/roleUuidText.ts` 提供同一份 UUID 文本更新器，Code 原 `roleUuidManager.ts` 和 ANH Lite 实际调用；写回后用原格式解析器校验角色与 UUID，歧义或不支持的格式拒绝保存。

JSON5 使用原 CST 编辑依赖保留原根容器、字典／子节点和注释；Markdown／原解析器支持的 TOML 表保留其他字段、描述、注释及 CRLF。CSV／TSV 与原解析器共用带位置的单元格扫描器，仅补列或替换 UUID 单元格，保留未知列、未命名尾列、BOM、空行、引号、转义引号、多行内容、原分隔符与换行。UUID／id 别名列沿用原映射，多 UUID 列或重名目标拒绝写回。Code UUID 写回现在始终使用共享无损更新器，不再按 `json5.losslessEditorEnabled` 退回全文件重序列化。原生新增／修复 UUID 写入失败时恢复内存身份；Lite 写入后从源库重新加载确认相同 UUID 才保存追踪列表。

Lite Editor 增加标准 `TextEditorRevealType` 和四种真实 Monaco reveal 行为；`editor.action.showReferences` 接受 Code URI、零基位置和 Location 数组，通过通用资源桥解析成实际 Monaco 模型与范围。同一目标文档只解析一次，工程失效后不派发命令。Monaco 公开 `trigger` 只接受单一 payload，因此多参数引用命令由隔离的 StandaloneServices／ICommandService 桥执行，未另造 ANH 引用弹窗。

验证：Lite 全量 **36 个文件、312 项测试通过**，最终空工作区生命周期调整后补跑 **70 项真实工作区测试通过**；Code 相关共享核心与原生适配 **81 项测试通过**，原生注册适配的最后检查另为 **2 项通过**。覆盖两种原数据库、原追踪文件未知字段、跨章节行列、四种库补写 UUID 后重载、并发／脏缓冲区／输入取消／卸载、原生切换工作区、TXT／CSV／TSV 稳定身份和 CSV 原始字节保持。两端类型检查、Lite 全量源 lint、Code 本批源与新增测试 lint、新增通用引用测试与浏览器夹具 lint 通过。额外对整个旧集成测试文件运行源代码级 lint 仍有既有 async mock／方法引用规则错误，不计入上述通过项；本批新测试的相关方法引用已修正。

真实浏览器开发夹具 `test/browser/roleNavigation.html` 挂载 Code 共享追踪 Provider、Lite Editor TreeView 与 Monaco，观察到角色的 **3 个文档、4 处引用**、丢失 UUID 占位与第二章节第二行引用预览；“显示所有引用”通过实际多参数 Monaco 命令桥打开原生引用面板。截图为工作区根目录 `.lite-role-tracking.jpg`。夹具使用固定内存文档／追踪文件，并直接注入独立编辑器的显示适配，不等同于生产工作台任意分屏；原格式磁盘与完整命令流程由上述文件系统集成测试覆盖。

最终 SPA 生产构建与实际生产角色 worker 执行检查通过，输出 `dist/spa`，未发布。日志为工作区根目录 `.lite-core-goal-tests.log`、`.lite-tracking-final-tests.log`、`.code-tracking-tests.log`、`.code-native-tracking-tests.log`、`.lite-tracking-types.log`、`.code-tracking-types.log`、`.lite-core-goal-lint.log`、`.code-tracking-lint.log`、`.lite-tracking-new-test-lint.log`、`.lite-core-goal-build.log` 与 `.lite-role-worker-bundle.log`。构建仍保留既有 Node adapter externalize／chunk 体积提示。

本批只迁移角色身份的安全更新，不代表复杂角色库的全部字段已经支持无损可视编辑；TOML 写回仍遵守原解析器支持的表语法，没有额外声称支持带引号表名等原本不兼容的输入。引用树查询尚未完整迁入 worker 调度。标签引用／Obsidian 索引与绑定工作流、完整装饰调度、大文件校准、预览／批注重定向、忽略聚合、相对图片桥、扩展运行时设置贡献和独立打包仍待后续迁移。Android APK、系统输入法、原生 Git 往返及真机尚未验收。持续目标保持进行中。


## 后续批次：原版 Obsidian 索引、标签树与稳定角色绑定

Code 原生与 ANH Lite 已共同调用 Code 所属 `language/portableObsidianIndex.ts`、`compat-core/obsidian.ts`、`compat-core/tagRoleBindings.ts`、`Provider/portableTagReferences.ts` 和 `Provider/view/portableTagExplorerView.ts`。Code 原生索引、扫描 worker、标签引用和标签树入口均已接入共享实现；Lite `src/anh/obsidianIndex.ts`／`tags.ts` 只适配文件事务、原角色库及导航宿主。

继续使用 Code 原文件和版本：索引为 `novel-helper/.anh-fsdb/obsidian-index.json`（版本 1），UUID 绑定为同目录 `tag-role-bindings.json`（版本 1）。根和文件／绑定记录的未知字段保留。显式绑定优先按 UUID 解析，角色改名仍能接续；已绑定 UUID 丢失时不擅自改绑同名角色。未绑定标签按原名称／别名规则匹配，新增绑定前使用上一批的无损 UUID 写回器。

共享索引扫描原支持的 Markdown、CSV 和 JSON5 系列文件，包括未被统计数据库跟踪的 Markdown；继续识别原嵌套标签、颜色标签、标题和双链目标。`.gitignore` 与 `.wcignore` 分别解析，任一排除即跳过，内部目录和派生缓存不参与。后台读取不创建 Monaco 模型，不改写原 JSON／SQLite 跟踪数据库或角色库。两端均保留原扫描正则的语法边界，未宣称新增 Markdown 围栏等完整语法解析。

索引先暂存完整结果并保存，再发布给查询。读取／写入失败、工作区切换、禁用和卸载后的旧扫描不能替换已发布索引；失败后可重试。并发刷新会补扫当前修订，缓存写入期间到达的源文件变更不会被忽略。缓存事务使用原文快照做冲突检查；脏缓冲区、未知版本和损坏记录会拒绝覆盖。派生缓存写入不广播项目资源变更，避免自触发扫描和角色库重载。查询等待首次同步完成，首次展开才读取索引；普通／颜色组默认折叠并提供稳定节点 ID。

原普通／颜色组 → 标签 → 关联角色／文件树、刷新、打开文件／定义、显示引用、绑定／解绑命令均在 Lite 中运行。引用组合原角色引用、可选定义与标签实际出现范围，去重并遵守 `includeDeclaration`；标点位置不误命中标签。绑定工作流复用 Code QuickPick，捕获输入前的绑定原文，写回保留未知元数据和创建时间；并发变更、脏文件、取消、工程切换或卸载会拒绝旧写入。成功绑定／解绑明确使高亮缓存失效，重新解析的角色查询键立即反映绑定变化。

开发夹具 `test/browser/roleNavigation.html` 使用真实 Monaco、共享标签树、共享绑定工作流和通用 QuickInput：观察到绑定后出现关联角色，引用面板为 3 个文档／6 处结果；解绑后为 2 个文档／2 处标签引用。截图位于工作区根目录 `.lite-tag-bindings.jpg`。夹具使用固定内存文档和绑定宿主；原格式与真实文件接续由 JSON／SQLite 文件系统集成验证，不代表生产工作台全部界面或 Android 真机验收。

本批尚未向 Lite 提供“由标签新建角色”，Code 原生创建功能继续保留。Wiki 文件／标题解析查询已随共享索引提供，但双链 DocumentLink／Definition／Completion Provider 仍未移植。Lite 扫描暂在 WebView／浏览器宿主执行，Code 保留原生扫描 worker。完整高亮控制器和大文件调度、预览／批注重定向、忽略聚合、复杂库完整无损可视编辑、相对图片桥、运行时设置贡献和独立打包仍待后续；Android APK／真机、输入法、权限和原生 Git 往返尚未验收。持续目标保持进行中。


最终验证：Lite 全量 **36 个文件、317 项测试通过**，Code 相关共享核心与真实原生入口 **90 项测试通过**。两端类型检查、Lite 全量源码 lint、Code 本批源与测试 lint、浏览器夹具 lint 均通过。`codeWorkspace.test.ts` 的本批新增区域无 lint 问题，整份历史集成测试文件的额外 lint 仍报告 30 项既有 mock／类型规则问题，未计为全通过。Code 全仓库额外 `git diff --check` 仍报告既有 `wordCountCore.ts` 文件末尾空行，本批涉及的原生文件 diff 检查通过。最终 SPA 生产构建及实际生产角色 worker 产物执行检查通过，输出 `dist/spa`，未发布；保留既有 Node adapter externalize／chunk 体积提示。

验证日志：工作区根目录 `.lite-core-goal-tests.log`、`.code-core-goal-tests.log`、`.lite-tags-types.log`、`.code-tags-types.log`、`.lite-core-goal-lint.log`、`.code-tags-lint.log`、`.lite-tags-test-lint.json`、`.lite-core-goal-build.log` 和 `.lite-role-worker-bundle.log`。

## 后续批次：原版 Wiki 双链、标题定位与标准链接 API

Code 原生 `language/obsidianCompat.ts` 和 ANH Lite `lite/tags.ts` 现在共同注册 Code 所属 `language/portableObsidianCompat.ts` 的 DocumentLink／Definition／Completion Provider。原生入口只适配 Node 文件和路径，Lite `anh/tags.ts` 使用现有工作区文件系统、同一个 Obsidian 索引和角色标签宿主，没有创建第二套索引或工程格式。保留原文件名、路径、别名、嵌入双链、文内标题与缺失标题回退文件开头的规则。

双链的标题位置使用共享扫描器；已打开的未保存目标文档优先于磁盘缓存。F12 和链接均传递准确 UTF-16 行列；链接 URI 使用 `#L行,列` 片段。两端一起修复链接末尾标点误命中、补全重复 `#`、补全破坏尾部文本和同名文件歧义：标题／标签／文件候选给出完整 token 替换范围，保留别名、闭合括号及标点。同名文件插入原工作区相对路径，候选显示目录，路径前缀通过 `filterText` 参与 Monaco 筛选。保留原语法扫描边界，不宣称支持完整 Markdown 语法树。

Lite Editor 实现标准 `DocumentLink`／`languages.registerDocumentLinkProvider` 以及 Monaco LinkProvider 和链接打开桥。批量生成链接只转换 URI，不为下划线预先打开每个目标文件或创建模型；支持标准 `resolveDocumentLink` 延迟解析与返回列表释放。取消、模型修改／关闭、注册释放或解析期间列表失效后，旧结果不会返回。打开桥把文件／未命名／内存 URI 和可选行列片段交给工作台，外部链接交由 Monaco 原有流程；异常大数字片段不构造非法范围。

共享语言请求捕获源文档版本和所属工作区，切换工程、卸载、关闭或取消后丢弃旧结果。禁用索引时仍沿用原版显式路径和文件补全回退行为，标签补全为空。Code 原生保留原来可读取显式外部路径的能力；Lite 遵守已选择工作区的访问边界，拒绝越出工作区的路径。

新增 `test/browser/wikiNavigation.html`／`.ts`，使用真实 Monaco、共享 Code Provider、标准语言 API 和编辑器打开桥。浏览器观察到链接与 F12 均定位 `Chapters/B.md` 的第 3 行第 4 列；标题补全保留 `|别名]]` 且可撤销；同名文件补全插入 `[[Other/B]]` 后可打开正确文件；标签补全得到 `正文 #阵营/安娜。`。截图为工作区根目录 `.lite-wiki-navigation.jpg`。夹具以固定内存工程注入索引和文件存在查询；实际文件／原索引接续另由 JSON／SQLite 集成和原生入口测试覆盖，不代表 Android 真机或生产工作台任意分屏验收。

验证：Lite 全量 **36 个文件、335 项测试通过**，Code 相关共享核心与真实原生入口 **97 项测试通过**。覆盖两种原数据库、原索引和角色库保持、别名／嵌入／相对路径、CRLF 行列、未保存目标标题、完整替换范围、重复文件名、禁用索引、无工作区、取消／编辑／关闭／切换／卸载及延迟解析释放。Code 原生测试通过实际原文件与原缓存验证共享入口；集成测试调用全部有效语言 Provider，与 Monaco 多 Provider 行为一致。

标签新建角色、完整装饰调度与大文件校准、原生预览／批注重定向、忽略文件统计聚合、复杂角色库完整无损可视编辑、相对图片桥、运行时设置贡献、独立打包及 Android 真机仍待后续。持续目标保持进行中。

两端类型检查、Lite 全量源码 lint、Code 本批源码／新增测试 lint 通过。额外检查原生 CommonJS 测试引导脚本时，仍有原 `require()` 与全局 TS lint 规则不兼容的 12 项错误；新增 `DocumentLink` mock 不引入 `require()`。此前记录的旧 `codeWorkspace.test.ts` 全文件 lint 问题未在本批扩大处理。最终 SPA 生产构建及实际生产角色 worker 产物检查通过，输出 `dist/spa`，未发布；保留既有 Node adapter externalize／chunk 体积提示。日志为工作区根目录 `.lite-core-goal-tests.log`、`.code-core-goal-tests.log`、`.lite-wiki-types.log`、`.code-wiki-types.log`、`.lite-core-goal-lint.log`、`.code-wiki-lint.log`、`.lite-wiki-test-lint.log`、`.lite-core-goal-build.log` 和 `.lite-role-worker-bundle.log`。

## 后续批次：共享标签创建角色与原格式安全追加

Code 原生标签树与 ANH Lite 现在共同调用 Code 所属 `commands/portableTagRoleCreation.ts`。原版的文件选择／新建文件、名称、角色类型／自定义类型、从属、简介、颜色和已有角色提示保留；取消任一提示不创建文件。Lite 的原标准命令 `andrea.tags.createRoleFromTag` 已接通，可使用现有 manifest 标签菜单，不另设 Lite 角色创建命令或库格式。

`compat-core/roleCreation.ts` 与 `delimitedRoleFile.ts` 提供同一份原格式追加器，Code 原生 `roleFileHandler.addRoleToFile` 对新增角色也使用它。JSON5／OJSON5 保留数组、roles／characters 容器、字典元数据及注释；单角色对象以原文整体包入数组。Markdown 追加同级角色标题并保存 UUID；TOML 保留原数组表或命名表；CSV 保留 BOM、原别名列、未知列、引号、多行单元格、尾部单元格与原记录。写入前用 Code 原解析器重读，检查新角色身份／类型和旧角色字段未丢失。损坏、歧义或无法安全追加的库报错，原生追加入口不再重建损坏文件覆盖原文。

向导一次提交三个原有工程文件：所选角色库、`project-config.json5` 的原 includes 和 `novel-helper/.anh-fsdb/tag-role-bindings.json`。保留配置、includes 条目及绑定根节点的未知字段。针对原清单的先匹配优先级，复用规范化规则和 glob 匹配，拒绝 excludes／保留目录及较早其他类型资源规则；较早 auto 匹配前插入显式 role，已有有效 role 匹配则不改配置。新增声明经过实际 Code 原生资源解析器验证，避免创建后不可见或误归类。

Lite 的 ANH 项目文本批次捕获当前工程和全部原文基线，使用现有工作区写入队列及 `ProjectTextTransaction`，动态检查脏文档和取消状态。普通写失败、写入中切换工程／卸载扩展会恢复已触及文件；成功后才更新干净缓冲区并发送资源变化事件。Code 原生同步写入也检查基线、取消、工程有效性和脏文档，且提供普通 I/O 回滚；没有基线的目标被拒绝，新文件写入前失败不误报恢复失败。检测到外部文本已不等于本次写出值时不强行覆盖，并报告需检查的恢复目标。这不是崩溃原子事务。

共享向导只依赖轻量角色创建契约，平台宿主注入同一 Code 编译文本实现，避免将严格类型不兼容的旧解析源码重复编译进 Lite。Lite Editor 保持负责标准 QuickInput／文档和命令 API，ANH Lite 负责角色、资源声明与绑定工作流。开发构建显式预编译共享角色创建和 UUID 子入口，生产仍使用原 CommonJS 转换；已修复浏览器开发加载时新子入口缺少导出的错误。

验证覆盖原 JSON／SQLite 两种数据库 × JSON5／OJSON5／Markdown／CSV／TOML 五种角色库：创建、UUID 绑定、显式资源重载、高亮查询键刷新、标签树角色显示，以及原数据库／旧库不变。还覆盖并发配置／绑定变化、未保存配置、每步取消、工程切换、卸载、后续文件写失败和首次角色写入未返回时切换／卸载后的回滚。Code 测试检查真实原生追加、资源解析、脏文档／基线／失效请求和原生失败恢复。真实浏览器夹具执行多步向导，观察到组织角色“灵感”、颜色、从属、简介、原版 UUID 绑定和 includes 数据，并在标签树显示“角色: 灵感”；截图为工作区根目录 `.lite-tag-role-creation.jpg`。浏览器夹具使用内存 I/O，真实文件与两种数据库由集成测试覆盖，菜单贡献的生产上下文不在此夹具验收范围。

本批最终结果：Lite 全量 **36 个文件、354 项测试通过**，Code 相关共享核心／原生入口 **110 项测试通过**；两端类型检查、Lite 全量源码 lint、Code 本批源／测试 lint 和浏览器夹具 lint 通过。额外检查 `codeWorkspace.test.ts`，全文件仍有原有 30 项 lint 错误，本批新增测试区域没有错误。SPA 生产构建及实际生产角色 worker 检查通过，输出 `dist/spa`，未发布。日志为 `.lite-core-goal-tests.log`、`.code-core-goal-tests.log`、`.lite-create-types.log`、`.code-create-types.log`、`.lite-core-goal-lint.log`、`.code-create-lint.log`、`.lite-create-browser-lint.log`、`.lite-create-test-lint.json`、`.lite-core-goal-build.log` 和 `.lite-role-worker-bundle.log`。

无表头列表继续兼容读取，但不能原地追加需要完整元数据的新角色；应选择有表头库或其他原支持格式。任意复杂角色字段的可视编辑、原 TOML／Markdown 语法边界、完整装饰控制器／大文件校准、预览和批注重定向、忽略文件统计聚合、相对图片桥、运行时设置贡献及独立打包仍需后续工作。Android APK／真机、输入法、权限和原生 Git 往返仍未验收。持续移植目标保持进行中。

## 后续批次：共享高亮装饰控制器与标准诊断 API

Code 原生 `events/updateDecorations.ts` 和 ANH Lite `lite/roleDecorations.ts` 共同调用 Code 所属 `events/portableRoleDecorations.ts`。同一控制器负责原候选范围的前景／背景合成、角色完整文字样式、未绑定普通／颜色标签、敏感词诊断、原支持语言／后缀、禁用设置、200ms 去抖、取消、分屏应用和隐藏计划缓存。Code 原生继续使用原生匹配 Worker、原文档角色缓存及引用出现记录；ANH Lite `anh/roleDecorations.ts` 提供原角色库、设置、敏感词来源和浏览器／WebView Worker。通用 Monaco 组件不再直接调用 ANH 高亮，也不再将高亮文件固定为 md／txt。

角色样式、标签主题色和颜色标签透明度沿用 Code 规则。敏感词诊断继续保留原严重级别、来源、行号和原行上下文，以及 `anhFixs`／`anhSensitiveWord` 修复元数据；任意角色的修复值不再报告敏感词，自身敏感词库及 cspell 词典跳过。资源读取错误显示独立诊断。大文件沿用 Code 的长度 × 1.8 字节估算与默认 50 KiB 阈值，提示遵守原抑制设置；超过阈值或改成不支持类型时，旧角色／标签装饰和敏感词诊断主动清空，恢复后重新计算。该阈值处理不等于已迁移写作统计的大文件 Worker／校准。

缓存只复用相同文档对象、版本、来源和配置的计划，不将同 URI／同版本但重新打开的文档视作旧文档。每个分屏拥有自己的装饰类型和范围哈希，命中同一计划也为新视图应用；关闭一侧不清理仍可见文档的诊断。隐藏缓存按使用次数／最近时间淘汰，cacheSize 为 0 时不保留隐藏计划。源库／配置变化立即取消请求，关闭、编辑、工程切换和卸载后的旧请求不发布装饰、诊断或出现记录；角色库 TTL 重读替换 Worker 时也不会发布旧请求返回的空结果。Code 激活入口去掉重复高亮定时器和重复文本监听，保留自动机重建并清理卸载时的重建定时器。

Lite Editor 提供标准 `Diagnostic`／`DiagnosticRelatedInformation`／严重级别／标签数据类，数据类本身不加载 Monaco；`languages.createDiagnosticCollection`、`getDiagnostics` 和 `onDidChangeDiagnostics` 负责通用诊断集合。支持两种 set 重载、重复 URI 合并／重置、查询、遍历、清空和释放；同名集合有独立 Monaco marker owner。关闭模型前存储的诊断在文档绑定时显示，使用真实公共文件 URI 匹配内部代理模型，无需预先打开其他模型。保留范围、code／target、tags、relatedInformation 与领域附加元数据。`window.onDidChangeVisibleTextEditors` 覆盖可见集、模型切换和释放，ANH 通过标准扩展事件驱动高亮。

真实浏览器夹具 `test/browser/roleDecorations.html` 使用共享 Lite 扩展注册入口、真实 Monaco 两个分屏、真实标准事件和 ANH 检索传输。观察到两侧由金色粗体同时改为蓝色斜体，真实输入后从 4 处增至 6 处命中，两条敏感词诊断保留原行上下文；超阈值和不支持类型均清理两侧样式／诊断，恢复后重新显示，关闭右侧后左侧诊断保留。浏览器发现并修复 Worker 启动失败时两个请求同时回退、重复释放同一 client 的异常；新增并发回退、回退期间卸载和取消测试。验收截图为工作区根目录 `.lite-role-decoration-controller.jpg`。夹具注入固定角色库；原格式文件及 JSON／SQLite 接续继续由完整文件系统集成回归覆盖。

仍待迁移：写作统计大文件精确校准、原生预览／批注重定向、忽略文件统计聚合、复杂角色库全部字段无损可视编辑、相对图片资源桥、运行时设置贡献及独立扩展打包。Android APK／真机、系统输入法、权限和原生 Git 往返尚未验收。持续移植目标保持进行中。

最终验证：Lite 全量 **37 个文件、366 项测试通过**；Code 相关共享核心和真实原生入口 **114 项测试通过**。两端类型检查、本批源码／新增测试／浏览器夹具 lint 通过，Lite 全量源码 lint 也已通过。此前记录的历史集成测试及原生 CommonJS 引导脚本的额外 lint 问题仍不计为全仓库 lint 通过。本批原生已跟踪文件 diff 检查通过。SPA 生产构建及实际生成的角色 Worker 执行检查通过，输出 `dist/spa`，未发布；保留既有 Node adapter externalize、浏览器数据版本与 chunk 体积提示。Worker 产物执行仍使用 Node 消息桥，不是 Android 真机验证。

日志位于工作区根目录：`.lite-decoration-full-tests.log`、`.code-decoration-tests.log`、`.lite-decoration-types.log`、`.code-decoration-types.log`、`.lite-decoration-source-lint.log`、`.lite-decoration-lint.log`、`.code-decoration-lint.log`、`.lite-decoration-build.log` 和 `.lite-decoration-worker-bundle.log`。本批未提交 Git 或部署，保留之前移植中的工作区改动。

## 后续批次：共享敏感词修复、角色修复词与别名操作

Code 原生 `Provider/fixsCodeActionProvider.ts` 和 ANH Lite `lite/roleFixActions.ts` 现在共同注册 Code 所属 `Provider/portableRoleFixActions.ts`。共享实现保留原敏感词 `anhFixs` QuickFix、角色 `fixes`／旧 `fixs` Refactor、主名／别名切换、原菜单标题和 `andreaNovelHelper.pickFixReplacement` 命令。原命令前四个参数继续可用，新增可选请求票据绑定来源、文档身份和版本。两端均按请求文档取角色命中，Code 不再读取其他标签页最近悬停的全局范围。Lite 沿用原角色导航宿主、库加载和出现范围缓存，没有增加第二套角色格式或数据库。

聚合选择框在读取目标文档后才打开，选择期间正文修改、关闭、源库失效、工程切换、取消或卸载后不再写入。编辑前再次检查目标文档对象、版本和原文；选择值必须属于原候选，票据消费后不能重放。待选请求最多保留 256 个，工程切换及卸载取消尚未结束的选择。

Lite Editor 提供标准 `CodeAction`、`CodeActionKind`、`CodeActionTriggerKind` 和 `languages.registerCodeActionsProvider`。选择器、类别过滤、自动／手动触发、诊断附加数据、禁用原因、首选操作、普通命令和延迟 `resolveCodeAction` 转为真实 Monaco CodeActionProvider。诊断按原范围、严重级别、来源、消息和编号匹配，保留敏感词附加元数据；外部 marker 的编号链接、标签和关联位置转换为通用诊断。提供菜单时不打开后台目标文档，选中后才解析 WorkspaceEdit 资源，并带实际目标模型版本交给 Monaco 原生批量编辑／预览／撤销。

异步操作捕获源文档与工作区身份；编辑、关闭、取消、列表释放、提供者释放或工程切换后丢弃旧结果。延迟解析任一目标时，已解析目标发生修改会使整组编辑失效。拒绝非法／重叠范围；解析失败或取消后不执行尾随命令。组合编辑与命令允许自身已成功完成的源文档编辑，仍检查预期全文和版本。当前支持文本 WorkspaceEdit，`newEol` 和创建／删除／重命名文件事务仍明确拒绝，未宣称完整 VS Code CodeAction API 等价。

JSON／SQLite 真实工程集成验证了原角色库中的注释、未知元数据、别名、旧 `fixs` 和敏感词修复；emoji 前缀后的 UTF-16 范围替换正确，撤销后原正文恢复，原角色库和数据库字节保持。另通过实际命令桥和 QuickInput 验证别名选择成功、选择期间修改正文后旧结果被丢弃。Code 原生入口测试使用原 matcher，并验证跨文档范围隔离。

新增 `test/browser/roleFixActions.html`／`.ts` 使用真实 Monaco 两个分屏、Code 共享 Provider、标准诊断和通用 QuickInput。浏览器以菜单点击验证敏感词替换及撤销、聚合别名选择后两侧更新，以及打开选择框后正文变化仍保留新正文；截图为工作区根目录 `.lite-role-fix-actions.jpg`。夹具使用固定内存角色库，不等同于真实工程磁盘或 Android 真机验收；原格式磁盘另由两种数据库集成测试覆盖。本批没有完成菜单全部键盘导航验收。

Lite 全量 **38 个文件、386 项测试通过**；Code 相关共享核心和真实原生入口 **126 项测试通过**。两端类型检查通过。持续移植目标保持进行中；复杂角色库全部字段无损可视编辑、写作统计大文件校准、预览／批注重定向、相对图片桥、运行时设置贡献、独立打包和 Android APK／真机仍需后续工作。

最终检查：Lite 全量源码 lint、本批源码／新测试／浏览器夹具 lint、Code 本批源码与新增测试 lint 均通过；既有巨型集成测试和 CommonJS 引导脚本的历史额外 lint 问题不计为全仓库通过。原生本批已跟踪文件及 Lite 所涉及已跟踪文件的 diff 检查通过。SPA 生产构建和生成角色 Worker 的执行检查通过，输出 `dist/spa`，未发布；保留既有 Node adapter externalize 和 chunk 体积提示。Worker 执行采用 Node 消息桥，不代表 Android WebView 真机验收。

日志位于工作区根目录：`.lite-fix-actions-regression.log`、`.code-fix-actions-regression.log`、`.lite-fix-actions-types.log`、`.code-fix-actions-types.log`、`.lite-fix-actions-source-lint.log`、`.lite-fix-actions-lint.log`、`.lite-fix-actions-test-lint.log`、`.code-fix-actions-lint.log`、`.lite-fix-actions-build.log` 和 `.lite-fix-actions-worker-bundle.log`。本批没有提交或部署，保留之前移植中的工作区改动。

## 后续批次：运行时扩展设置贡献与通用配置模型

原 Code `compat-core/configuration.ts` 的配置合并、读取、inspect、语言覆盖及更新代理现在抽为 Code 所属 `compat-core/configurationModel.ts`。模型接收宿主注册表，不隐式安装 ANH 默认值；Code 的旧入口继续注入原 manifest，保留现有调用方式。Lite Editor 使用 `@anh/compat-core/configuration-model` 子入口，通用配置服务和设置界面不再直接引用 `CODE_CONFIGURATION_REGISTRY` 或 `codeConfigurationDefaults`。

构建脚本仍从 Code manifest／NLS 生成原设置定义和默认覆盖，新增 `CODE_CONFIGURATION_CONTRIBUTIONS` 由原属性表引用组装，避免复制完整定义。ANH 的扩展描述符在 `packageJSON.contributes` 提供原 `configuration`／`configurationDefaults`。`registerPortableExtension` 在注册时安装声明，早于扩展激活；停用或激活失败不移除已安装扩展的设置，注销时移除声明。设置值本身从不随注销删除，重新注册后继续使用原 `.vscode/settings.json` 和当前设备用户设置。

Lite Editor `codeConfigurationRegistry.ts` 支持单节／数组节、原 `allOf`、节作用域继承、属性默认值与类型缺省值、对象默认值合并、数组替换、普通和语言默认覆盖、重复所有权保护及注销恢复。定义和默认值对读者提供独立快照，保留扩展 schema 的未知字段；原型式键只作为数据。内建注册只声明当前编辑器实际消费的 9 个选项，ANH 的 269 个设置由其扩展描述符提供。另一扩展也能贡献自己的定义，无需改动通用设置组件。

服务在注册／注销后派发标准配置变更事件，语言默认覆盖只影响对应语言和设置路径。新获取的配置反映新注册表，已获取的配置继续保持快照语义；共享模型仍按原用户／工作区／语言顺序合并，未注册键和未知字段继续保留。更新时使用当前注册表验证语言覆盖权限，写回沿用原 JSONC 文件事务。后台显式快照读取在 UI 尚未建立时使用已注册默认值，不依赖 Pinia 初始化；正常 UI 存在时保留旧设备编辑器偏好作为回退。

设置界面改为动态枚举运行时定义，显示实际合并后的默认值，扩展注销后不再显示其 schema；未打开工程时使用用户保存位置。搜索、字段描述、布尔／枚举／JSON 输入、恢复继承值和原语言作用域继续可用。当前可视语言选项仍为 Markdown／纯文本，API 可接受其他语言；没有宣称实现所有 JSON Schema 控件或 VS Code 全部 machine／resource 权限语义。

此过程中修正 Code 原 manifest 的 `andrea.typeset.firstLineIndentSpaces`：原数字设置未声明默认值，按 Code 类型缺省规则会成为 0，与“未设置时沿用编辑器缩进”冲突。原声明现在为 number／null、默认 null；共享排版器沿用编辑器缩进，显式 0 和已有正整数保持原效果。默认值变化不写入任何工程文件。

真实浏览器夹具 `test/browser/runtimeSettings.html`／`.ts` 使用真实扩展注册器、原 Code 设置贡献、通用设置界面和设备用户存储。验证从 9 项内建定义注册为 278 项，停用后保留、注销后回到 9 项；保存段间空行为 2 后注销仍保留数值，重新注册恢复展示，随后恢复继承值清理测试覆盖。第二扩展加入后为 279 项，其布尔项可在同一界面展示。截图为工作区根目录 `.lite-runtime-settings.jpg`。夹具激活模块为测试替身；原 ANH 激活、命令和 JSON／SQLite 工程由全量集成测试覆盖，未宣称扩展 Marketplace 安装或独立打包验收。

独立测试另覆盖完整原 manifest 默认值、可空缩进、动态对象／数组／组合语言覆盖、快照隔离、所有权恢复、带原型名称键、失败激活／停用／注销生命周期及原 JSONC 注释／CRLF／未知键在卸载后保留。Code 原生共享模型测试验证通用入口无隐式 ANH 定义、原入口保留默认值及原排版行为。持续目标保持进行中；复杂角色库完整字段编辑、统计大文件校准、预览／批注重定向、相对图片桥、独立发布包和 Android 真机仍未完成。

最终验证：Lite 全量 **39 个文件、396 项测试通过**；Code 相关共享核心及真实原生入口 **129 项测试通过**。两端类型检查、Lite 全量源码 lint、本批相关源码／测试／浏览器夹具 lint、Code 本批源码与新增测试 lint 通过。本批已跟踪文件 diff 检查通过，既有巨型集成测试和原生 CommonJS 引导脚本的历史额外 lint 问题仍不计为全仓库通过。SPA 生产构建及生成角色 Worker 的执行检查通过，输出 `dist/spa`，未发布；保留既有 Node adapter externalize 和 chunk 体积提示。Worker 检查仍使用 Node 消息桥，不代表 Android WebView 真机。

日志位于工作区根目录：`.lite-runtime-config-full-tests.log`、`.code-runtime-config-tests.log`、`.lite-runtime-config-types.log`、`.code-runtime-config-types.log`、`.lite-runtime-config-source-lint.log`、`.lite-runtime-config-lint.log`、`.code-runtime-config-lint.log`、`.lite-runtime-config-format.log`、`.lite-runtime-config-build.log` 和 `.lite-runtime-config-worker-bundle.log`。本批未提交或部署，保留之前移植中的工作区改动。

## 后续批次：工作区相对图片与通用 MarkdownString 资源桥

Code 原生和 ANH Lite 的角色说明继续使用 Code 所属 `compat-core/roleMarkdown.ts`，两端薄封装现在都以角色原 `sourcePath` 设置 `MarkdownString.baseUri`。原 JSON／Markdown／TOML 等角色数据、图片链接、说明文本和信任标记均不重写；同一工程内的相对图片因此可以沿角色源文件目录解析。

Lite Editor 新增 `codeMarkdownResources.ts`。资源通过标准 `workspace.fs.stat/readFile` 和原平台文件适配器读取，转换成由当前说明结果持有的图片 data URI；没有永久 Blob URL 缓存，也不会为二进制文件打开文本模型。保留原 Markdown、HTML 开关、主题图标、baseUri 和命令白名单。桥同时接入通用 `CodeMarkdown.vue`、标准 HoverProvider、CompletionItem 的延迟文档解析及装饰 hoverMessage，领域模块无需各写一套图片渲染器。

图片支持相对／绝对 file URI、Windows 盘符／UNC 路径、中文和空格、引用式 Markdown 以及显式启用的 HTML img。浏览器检查发现 Monaco 与 MarkdownIt 对原始 Unicode／百分号转义的处理不同；桥现在同时提供原始路径、URL 路径和 Monaco 公共 Uri API 生成的映射键，修复了 `%20` 路径侧栏正常而悬浮提示破图的问题。远程图片沿用现有显示规则；可执行 HTML 仍经过净化，本地 file URL 不直接交给浏览器。

读取捕获工作区根和身份，文档修改／关闭、取消、列表释放、提供者释放和工程切换后不能发布迟到图片。装饰绑定还检查设置批次、模型和版本。`workspace.fs.readFile` 在 getBlob／arrayBuffer 完成后再次检查根与身份；侧栏在工程切换或文件变更事件后重新读取。当前只读取所选工作区内资源；未知格式、缺失／越界图片保留透明占位。单图上限 8 MiB、单份说明合计 16 MiB、最多 32 次本地图片读取；已知超限大小在读取前跳过。扩展安装目录资源、自定义文件系统 provider 和全部 Code 图片尺寸语法不在本批支持范围内。

原生文件系统集成检查了真实中文路径图片的字节、悬浮／延迟补全通路、越界资源拒绝以及没有额外文本标签页；两种原数据库的全量接续回归继续通过。旧标签索引测试的磁盘断言改为在现有工作区事务队列内读取，避免断言恰好遇到后台索引文件截断写入；仍检查实际持久化索引内容。新增图片测试覆盖信任标记不变、引用／HTML 图片去重、代码块不读取、大小限制和迟到结果保护。

真实浏览器夹具 `test/browser/workspaceImages.html`／`.ts` 创建独立 OPFS 验收工程，通过实际 Web 文件适配器和真实 Monaco 验证侧栏、悬浮、补全详情与装饰提示的图片均已加载（naturalWidth 为 176）。装饰验收释放独立 HoverProvider，确认图片来自标准 setDecorations 通路；关闭工程后侧栏变成透明占位，不再继续显示原工作区图片。截图为根目录 `.lite-workspace-images.jpg` 和 `.lite-workspace-images-hover.jpg`。这属于浏览器真实私有文件系统验收；Android APK、设备权限和 WebView 真机仍未验证。

最终验证：Lite 全量 **40 个文件、418 项测试通过**；Code 本批相关 **30 项测试通过**。两端类型检查、Lite 全量源码 lint、本批相关测试／夹具 lint、Code 本批相关 lint 通过。SPA 生产构建及生成角色 Worker 的实际执行检查通过，输出 `dist/spa`，未部署。原生仓库整体 diff 检查仍有本批未改动的 `src/utils/WordCount/wordCountCore.ts` EOF 空行问题；不声称全仓库 diff／lint 无历史问题。

日志位于工作区根目录：`.lite-markdown-full-tests.log`、`.code-markdown-tests.log`、`.lite-markdown-types.log`、`.code-markdown-types.log`、`.lite-markdown-source-lint.log`、`.lite-markdown-lint.log`、`.code-markdown-lint.log`、`.lite-markdown-build.log` 和 `.lite-markdown-worker-bundle.log`。持续目标保持进行中；复杂角色完整字段可视编辑、统计大文件校准、预览／批注重定向、独立扩展包和 Android 真机仍待推进。本批未提交 Git 或部署。


## 后续批次：Code 角色表格与复杂 JSON5 文档编辑

完成 Code 所属 `roleCardModel.ts`／`roleCardDocument.ts` 与原生编辑器接入，再由 ANH Lite 直接导入原 Code `RoleCardTable.vue`。原生不再把复杂自定义数组转成 string[]，也不再把外壳和嵌套结构展平保存。公用 JSON5 控件允许对象、混合数组、null 和非有限数值的显式编辑，解析失败保留输入、不提交文档。字段模型和递归克隆均以 Code 为唯一来源；原经典卡片也保留复杂值，防止切换 UI 后发生退化。

编辑按结构身份区分同名节点，差异回写保留源键、未知数据、样式扩展属性、注释、BOM／CRLF 与未修改数字文本。默认类型和父级推导值不写入。样式颜色旧字段与新字段按有效值处理，连续编辑以客户端提交快照为基准，避免镜像旧值回退。底层 CST 的特殊数值与数组 splice 问题已通过保留节点、定向更新和结果重解析解决；没有静默 JSON.stringify 或扁平化降级。新增角色遵循原容器，父节点删除不能隐式吞掉被保留的子节点。单角色根删除／增加、隐式重排／重挂接、非角色字典原始值的编辑继续要求在源文件明确操作。

原生改为每面板会话、JSON5 文本消息与修订令牌，成功应用 WorkspaceEdit 后才接受提案；异步保存串行化，外部源修改、文档写入失败及已释放面板不覆盖源文件。原随机姓名及查询键候选服务保留；Lite 当前仅显示手动查询键字段，没有加载原生分词／LLM 姓名生成依赖。

通用的 viewType、可释放注册和 `vscode.openWith` 归 Lite Editor；角色组件、源库规则、命令及定位归 ANH Lite。编辑器类型绑定标签页并持久化，分屏中的源文件与角色表格共享一个实际文档和撤销栈。Vue／Quasar／vue-i18n 的构建与类型解析统一到宿主，避免直接复用 Code 组件时产生两套响应式运行时。不是完整自定义 Webview 或扩展 Marketplace 安装实现。

真实浏览器夹具 `test/browser/roleCards.html`／`.ts` 使用真实 Web 文件适配器和 Monaco 文档。实测 characters 容器下嵌套同名角色的 JSON5 字段修改、切换源文件、撤销、重做、保存与重新读取磁盘；值从 level 3 到 8，null／Infinity、注释和其他节点不变。截图 `.lite-role-cards.jpg`，验收控制台无 error。Android APK／设备、CSV／Markdown／TOML 的可视字段编辑和移动端完整交互仍未验收，本批不会以读取兼容替代编辑兼容。


最终验证：Lite 全量 **41 个文件、433 项测试通过**；新增编辑适配、跨文档隔离、原命令与分屏 viewType 集成 **3 项**在名称定位接入后复验通过。Code 原生角色编辑协议及角色创建、层级、无损文件／UUID 和说明生成相关 **22 项测试通过**。Lite、Code 原生、Code webview 类型检查通过；Lite 全量源码 lint、本批独立测试／浏览器夹具 lint、Code 本批源码与角色组件 lint 通过。两端 SPA 生产构建通过，Lite 生成角色 Worker 执行检查通过；保留既有 Node adapter externalize、浏览器数据库更新及包体积提示。已跟踪的本批文件 diff 检查通过，未提交或部署。

日志在工作区根目录：`.lite-role-full-tests.log`、`.lite-role-editor-core-tests.log`、`.lite-role-editor-host-tests.log`、`.code-role-editor-tests.log`、`.lite-role-editor-types.log`、`.code-role-editor-types.log`、`.code-role-webview-types.log`、`.lite-role-editor-lint.log`、`.lite-role-editor-fixture-lint.log`、`.code-role-editor-lint.log`、`.code-role-webview-lint.log`、`.lite-role-editor-build.log`、`.code-role-webview-build.log` 和 `.lite-role-editor-worker.log`。

## 后续批次：共享查询键生成与角色库持久化保真

从原 `utils/roleLookupKeyGeneration.ts` 提取浏览器可运行的原规则到 Code 所属 `compat-core/roleLookupGeneration.ts`，新增独立包子入口，避免普通工作台或角色 Worker 提前加载转写字典。原生模块只保留 VS Code 设置读取、Kuroshiro 日语读音字典和 LLM 请求；同步候选及自动生成合并规则委托共享模块。验证原生公开同步候选函数就是共享函数、拼音请求不进入原生字典、原资源设置继续控制自动生成且现有查询键拼写保留。

ANH Lite 使用 Code 所属 `commands/portableRoleLookupCandidates.ts`，通过通用 `window.showQuickPick` 提供分组、多选、描述和详情搜索。原 `RoleCardTable.vue` 生成按钮恢复，候选使用原名称和别名，标准／紧凑／首字母变体及混合文字规则与 Code 一致。确认后只追加选择值，现有查询键继续保留；源文件、卡片、撤销和保存共用实际文档。Lite Editor 无 ANH 转写规则新增，相关适配仍归 ANH Lite。

异步操作捕获会话、实际文档版本和角色 ID，并在加载字典后、选择结束后再次检查编辑器／工程生命周期。修改原文、刷新、另一次卡片编辑、关闭或切换工程后拒绝旧选择；取消不编辑。实际浏览器发现 Vue props 回显可能在异步调用者续行前重建编辑会话，现改为接收编辑器已发布的同一会话，保留原结构 ID 和选中角色。已验证嵌套同名角色连续追加拼音、罗马字后仍可继续编辑。默认文本编辑器同时识别 JSON5 和 OJSON5，避免正常角色源文件被当成未知二进制格式。

共享安全 JSON5 CST 更新器从卡片文档提取为 `compat-core/json5Document.ts`，新增角色和资源声明复用相同节点更新／最终结构校验。UUID 写回先保留原树、克隆模型并记录节点身份，避免修改嵌套子节点时重建整条记录或丢失注释。删除原全量 update 以及 JSON.stringify 比较，避免特殊数值转 null 被等值比较掩盖。数组、roles／characters、字典、单角色包装、显式资源规则前插和嵌套 UUID 回写均覆盖原 NaN／Infinity、负零、十六进制／指数数字写法、注释、BOM 和 CRLF 保留。

最终 Lite 全量 **43 个文件、441 项测试**通过；Code 原生查询键、创建事务、角色编辑器、共享核心及原生角色文件／UUID 保真回归共 **31 项测试**通过。两端类型检查、Lite 全量源码 lint、本批新测试／浏览器夹具 lint 和 Code 本批源码／测试 lint 通过。实际浏览器使用真实 OPFS、原 Code 角色表格、通用 QuickInput 和共享 Monaco 文档，验证嵌套同名角色候选多选追加、生成后角色选择稳定，以及保存／读取磁盘后的原容器和复杂字段保留；截图位于根目录 `.lite-role-lookup.jpg`。开发服务器新增导出缓存重启后检查无错误。

原生专属 Kuroshiro 字典、LLM、随机名称服务、Lite 角色自动生成设置的实际加载链路、Markdown／CSV／TOML 任意字段可视回写、独立扩展打包和 Android 真机仍待后续；没有宣称全部角色编辑或全部平台等价。持续目标保持进行中，本批未提交或部署，保留已有移植改动。

验证日志位于根目录：`.lite-lookup-tests.log`、`.lite-lookup-focused.log`、`.code-lookup-tests.log`、`.lite-lookup-types.log`、`.code-lookup-types.log`、`.lite-lookup-lint.log`、`.lite-lookup-test-lint.log`、`.code-lookup-lint.log`、`.lite-lookup-build.log`、`.lite-lookup-worker.log` 和 `.lite-lookup-dev.log`。

最终 SPA 生产构建成功，输出 `dist/spa`，保留既有 Node 文件适配器 externalize、浏览器数据库和包体积提示。查询键字典产物独立按需加载（约 494 KB，gzip 约 193 KB）；生成角色 Worker 的执行检查通过，没有引入原生字典／LLM 或提前加载查询键模块。未部署。


## 后续批次：原版随机角色生成与查询键自动加载

原 Code 名字生成引擎、策略和类型迁入 `compat-core/nameGenerator.ts`／`names.ts`，原生服务成为语言和字典宿主的薄封装。原角色编辑器中的角色卡投影与输入规范化抽为 `generatedRoles.ts`，两端复用同一字段、别名、拼写键和生成元数据；UUID 由各宿主使用原 SHA-256 姓名哈希协议提供。完整名字生成原先循环 N 次、每次又生成 N 个，现在每次只生成 1 个，避免 N² 的额外工作及统计膨胀；省略文化参数时按原声明使用中文。不存在的 Faker v10 `hi`／`is` 模块不进入字面量导入表，保留英语回退；其他原有文化映射缺口未扩大宣称。

Code 所属 `nameGeneratorLocales.ts` 使用字面量动态导入，浏览器直接导入此 TS 源码，保留独立懒加载字典块。原错误 CommonJS ambient Faker 声明移除，类型使用实际依赖。动态导入禁令只在该字典文件内明确例外，防止普通静态导入把所有字典提前装入手机工作台。Vite 开发预打包补上两个新增 CommonJS 包子入口；真实浏览器发现的缺少具名导出问题已重试修复。

ANH Lite 直接导入未改写的原 `RandomRoleGenerator.vue`，默认折叠；领域服务、选项和角色适配均留在 `src/anh/`。Lite Editor 只提供已有实际文档、Monaco 编辑和标准宿主 API。候选内部数据与客户端快照分离，加入时检查文档版本、编辑会话、当前生成批次及工作区身份；同一批自身成功加入后更新基线，允许连续加入。已使用、同名／同 UUID、源文变化、撤销、重新读取、关闭、切换工程和被新批次替代的请求都会拒绝。单角色根等隐式结构转换继续要求源文件显式调整。

`loadRoleLibrarySnapshot` 读取通用配置中的原自动生成设置，在原解析／合并／继承顺序执行共享规则，不写文件。先加载设备用户设置，再合并独立工程快照，不切换全局当前工程；默认关闭，工程 false 覆盖用户 true。原 SmartRoleAdder 对主角色已存在的查询键数组保持优先，与 Code 一致。

真实浏览器使用原角色表格、原生成组件、实际 Monaco 文档及 Web OPFS 文件适配器，生成两个中文角色并连续加入、保存、读取磁盘，两次撤销恢复原文、两次重做恢复结果。原 characters 容器、嵌套同名角色、复杂数组、null、显式 false、Infinity 和注释保留；截图 `.lite-role-name-generator.jpg`。单元及真实文件系统集成另覆盖中文／日语／英语／法语／俄语实际 Faker 数据、奇幻策略、不提前加载字典、SHA-256 身份、候选快照修改隔离、过期请求矩阵和多个原角色库格式的自动生成设置。

持续目标保持进行中。Kuroshiro／LLM、Markdown／CSV／TOML 任意字段可视回写、统计大文件校准、预览／批注重定向、独立扩展包和 Android APK／真机仍待继续；本批未提交或部署。


本批最终验证：Lite 全量 **44 个文件、449 项测试通过**；Code 原生服务、原角色编辑协议、查询键、创建事务与共享核心相关 **32 项测试通过**。两端类型检查、Lite 全量源码 lint、本批独立测试／浏览器夹具／配置 lint 通过；既有巨型 `codeWorkspace.test.ts` 全文件仍有历史 lint 错误，本批新增两项测试所在区域无 lint 错误。Code 本批相关 lint 无 error，提取投影代码有一项原有风格 curly warning。SPA 生产构建及生成角色 Worker 实际执行检查通过，未发布。生成服务约 26 KB（gzip 约 8 KB），中文、日语等字典为独立按需加载产物；普通角色 Worker 不引入随机名字字典。

日志位于工作区根目录：`.lite-name-all-tests.log`、`.lite-name-focused.log`、`.lite-name-final-focused.log`、`.code-name-tests.log`、`.lite-name-types.log`、`.code-name-types.log`、`.lite-name-lint.log`、`.lite-name-scoped-lint.log`、`.lite-name-test-lint.log`（含历史问题）、`.code-name-lint.log`、`.lite-name-build.log`、`.lite-name-worker.log`、`.lite-name-dev-restart.log`。本批已跟踪修改文件 diff 检查通过；保留之前移植改动。

## 后续批次：共享批注显示、标准命令与失效回滚

Code 原生控制器与 ANH Lite 共用 `portableCommentAnchors.ts` 和 `portableCommentPresentation.ts`。原生 addThread 使用同一选区／64 字符上下文／空行段落编号；原生 relink 控制器调用抽出的原精确与上下文 helper。显示类保留多范围 underline／highlight、overview ruler、gutter、完整对话 hover、原 Information 诊断，并修复原仅查找第一个编辑器导致分屏漏标记的问题。批注内容以不受信任 Markdown 显示。

ANH Lite 控制器使用标准 Code 编辑器／文档／命令 API，移除通用 Monaco 组件内专用的批注 registry。原 open／add／resolve／reopen 命令接入；持久化继续使用既有原 Code 批注格式与两种追踪数据库。通用装饰桥支持类型级明暗图标和 overview ruler，自动启用所需 glyphMargin，并在最后一个相关装饰释放后恢复。

异步读写捕获文档版本、工程身份和请求批次。创建确认 document.save 成功，迟到输入、文档更改／关闭、工程切换及扩展释放后不能写入。原面板回复／状态／删除也携带生命周期断言，事务途中失效回滚原 Markdown 和 metadata。JSON、SQLite 两数据库参数化测试重开原 Code 存储，核对线程、UUID 与未知字段。

真实 OPFS 浏览器夹具 `test/browser/comments.html`／`.ts` 验证双 Monaco 视图与真实面板：新增后两侧各一个标记；前插段落后重新定位；原命令解决／重开同步清除／恢复诊断；面板回复同一线程，实际 Markdown 文件包含两条消息。切换原 style.mode 后两侧 DOM 均为 rgba(0,0,0,0.06) 背景；关闭一侧不清除另一侧诊断，关闭工程后诊断清空。截图 `.lite-comments-split.jpg`。Android APK／真机仍未验收。

边界：Lite 的显示定位不写回猜测位置，不执行原生完整持久化 relink／段落回退／自动清理；预览与虚拟文档有效源的完整重定向仍待推进。此次不声称完整批注 Webview／同步滚动或完整装饰 API 已移植。

验证：Lite 全量 45 文件、457 测试；Code 本批原生控制器及共享核心 14 测试通过。两端类型检查、Lite 全量源码 lint 和本批独立测试／夹具 lint 通过；Code scoped lint 0 error、69 项 curly warning。日志：`.lite-comments-full-tests.log`、`.lite-comments-focused.log`、`.code-comments-tests.log`、`.lite-comments-types.log`、`.code-comments-types.log`、`.lite-comments-lint.log`、`.lite-comments-scoped-lint.log`、`.code-comments-lint.log`。构建日志为 `.lite-comments-build.log`，角色 Worker 检查为 `.lite-comments-worker.log`。持续目标保持进行中，未提交或部署。

本批 SPA 生产构建及生成角色 Worker 实际执行检查通过，产物位于 `dist/spa`。构建仍报告既有 Node 平台适配器在浏览器构建中 externalized 的提示，不影响本批编译结果；未执行 Android 构建或发布。

## 后续批次：共享源文档、标准标签组与富文本接续

Code 所属 `context/documentRedirect.ts` 统一 source URI、事件、异步打开与所有权释放；同一 URI 重新绑定后，旧面板销毁也不能清掉新面板的源。`effectiveDocument.ts` 合并批注／预览／文本编辑器的优先级，显式源未加载时返回 undefined，避免旧活动编辑器遮住源。原 previewRedirect／commentRedirect 保留公开入口作为薄封装，原生激活注册打开、关闭、工程变化和卸载清理。Code 原 `docRolesModel` 与两端文章角色、统计接入共享 getter／事件，修正原批注 getter 提前 fallback 的优先级问题，以及原生“任意预览活跃”误把普通编辑器判成预览的问题。

职责继续分层：

| 所属层 | 实际实现 |
| --- | --- |
| Code 共享领域 | `context/documentRedirect.ts`／`effectiveDocument.ts`，原角色模型和写作统计的有效源消费 |
| ANH Lite | Code 所属 `lite/documentContext.ts` 监听标准标签 API，对 milkdown、andrea.preview、andrea.roleJson5Editor 绑定源；真实批注面板 focus／pointer 捕获绑定 |
| Lite Editor | 通用 `codeTabGroups.ts`、共享 Monaco 文档、富文本编辑同步和异步创建／销毁，不持有 ANH 角色或统计规则 |

`window.tabGroups` 映射真实递归分屏及独立标签实例，稳定保留 Group／Tab／未变化 input 身份，区分每组活动标签与焦点组；提供标准 TabInput 类型、dirty 及 opened／changed／closed 事件。设置标签使用无文档 URI 的 Webview input。状态在 Vue post flush 后发布，事件只在完整快照就绪后发出；没有固定／预览标签功能时状态为 false。close 支持标签／组／数组及 preserveFocus，最后一个脏视图才提示保存；失败、缓冲区变化、工程替换、无效或移动句柄拒绝后续关闭。多目标关闭按序执行，不宣称全批次原子回滚。

浏览器验收发现富文本输入只更新 canonical store，没有进入未挂载 Monaco 的实际 TextDocument；标准 document.save 因而可能保存旧文。`monacoDocuments.ts` 现在同步监听开放文档内容，使用 pushEditOperations 保留共享撤销栈，清理时释放监听；Monaco 组件不再 setValue 回写同一内容。Milkdown 改为同步 ProseMirror 文档发布，并监听外部 modelValue：源文件编辑、共享 undo／redo 立即回显；接收原文只渲染不回写规范化结果，自己 echo 不重新解析尾段，移除延迟 markdownUpdated 的旧快照覆盖风险。外部修改目前是全文替换的独立撤销单元，没有宣称最小 diff、逐键分组或光标完全等价。

`milkdownLifecycle.ts` 等待 create settled 后 destroy，重复清理复用同一 Promise；初始化失败仍保留调用者错误并清理一次。单元测试覆盖初始化途中关闭、初始化失败、新旧视图交叠。真实浏览器另验证连续三次快速重建后仍可输入、共享撤销／重做和保存，本轮无新增控制台 warning／error。

`test/browser/documentContext.html`／`.ts` 创建独立 OPFS 工程，读取原 .vscode/settings.json 与角色库；左实际 Monaco 显示桌面正文，右实际 Milkdown 编辑手机灵感。新增“安娜也补充了一条灵感。”后原角色树显示安娜与贝拉，词计从 20 到 30；共享撤销删除句号、重做恢复，标准文档保存后读回实际 Markdown，新增段落完整保留。聚焦左侧批注源时标题／角色／计数切到桌面正文（8 字），返回富文本恢复手机源；关闭工程后角色树清空、统计隐藏。截图在根目录 `.lite-document-context-rich.jpg`。此夹具使用真实扩展控制器与文件适配器，不代表完整生产工作台或 Android 真机全部交互已验收。

最终验证：Lite **48 个文件、470 项测试通过**；Code 本批源重定向、批注及共享核心 **16 项测试通过**。两端类型检查、Lite 全量源码 lint、本批新测试／浏览器夹具 lint、Code 本批 scoped lint 通过。一次与生产构建并行的全量测试中，原文章角色展开状态测试超过默认 5 秒；在无生产构建竞争时复验全量后全部通过，该测试约 1.8 秒，没有放宽超时或修改断言。日志位于根目录 `.lite-document-context-all-tests.log`、`.lite-document-context-types.log`、`.lite-document-context-lint.log`、`.lite-document-context-scoped-lint.log`、`.code-document-context-tests.log`、`.code-document-context-types.log`、`.code-document-context-lint.log`；生产构建与 Worker 日志为 `.lite-document-context-build.log`、`.lite-document-context-worker.log`。

完整原 Code previewPane 渲染／Webview／同步滚动、批注持久化 relink／段落回退／自动清理、统计大文件校准、独立扩展包和 Android APK／真机仍待后续；源视图目前使用显式白名单，不声称任意自定义视图自动支持。持续目标保持进行中，本批未提交或部署，保留全部既有移植修改。

最终 SPA 生产构建成功，输出 `dist/spa`；生成的角色 Worker 通过实际执行检查（NFC 范围、扩展查询键、正则和重建词过滤）。保留既有 Node 平台适配器 externalize、浏览器支持数据过期及 chunk 大小提示，未执行发布或 Android 构建。

## 后续批次：共享批注自动重定位、清理与恢复

Code 原 `CommentsController.relinkAllAnchors` 的实际范围重定位代码提取到 `src/comments/portableCommentRelink.ts`。保留精确匹配最近出现、严格距离与上下文检查、原上下文关键词回钩、非严格模式逐空行段落回退和四种 cleanup 设置。原生控制器调用同一共享计划函数，删除旧重复算法／单选区回退；ANH Lite 的 Code 所属控制器在正文修改后 250ms 去抖持久化。可见性、主题和普通读取刷新只更新显示。无变化不写更新时间，输入线程及消息不被计划函数修改，未知 anchor 属性保留，损坏锚点跳过自动清理。

原设置 `comments.relink.strict` 和 `comments.cleanup.mode` 继续由原 manifest 及标准配置 API 提供。四种模式为 delete-thread、delete-range、mark-resolved、none。delete-thread 写原 deleted 软删除标记、移除对应 Markdown 章节，保留元数据、独立内容和索引；delete-range 清理不可定位范围；mark-resolved 保留线程及原锚点；none 保留不可定位线程。部分范围仍可定位时按原规则更新有效范围。

ANH Lite 宿主在工作区 mutation gate 内重新读取当前追踪身份、索引、Markdown 和元数据，再计算计划；只写锚点／状态／更新时间／软删除标记，保留原消息快照、未知字段和数据库字节。Code 原生存储采用同一计划与原记录，检查基线及捕获的文档版本／工程／控制器生命周期，普通写入失败或中途失效回滚本次修改。Lite 在关闭或卸载时取消待执行去抖；原生端执行前检查文档关闭／版本与工程身份。已退休读取不发布结果。并发回复串行读取最新锚点，避免旧控制器快照覆盖新消息。

原 `compat-core/commentMarkdown.ts` 增加共享的原始章节移除／追加函数，操作目标线程而保留其他 Markdown 字节。Lite 原软删除从索引移除 ID 的行为修正，面板加入“显示已删除”与“恢复”；已删除列表只在明确查看时扫描原 data 目录，按当前文档 UUID 过滤，覆盖早期缺失索引链接的 tombstone。恢复重建同一线程的原消息、修复缺失索引项、保留 UUID／未知字段／无关章节，并使用相同事务失效保护。Code 原生 `restoreDeletedThread` 同步修复只取消标记而不恢复 Markdown 的问题；`updateThreadsByDoc` 保留已删除索引项，MD 读取排除 deleted 元数据。

测试覆盖精确多范围、UTF-16／CRLF、上下文回钩、四种清理模式、可选段落回退、不变与损坏锚点、原生控制器实际委托、原生持久化／回滚／恢复。Lite 实际 JSON 和 SQLite 工程覆盖相同规则、原数据库字节不变、未知字段／消息／索引／无关章节保留、旧缺失索引恢复、跨文档恢复拒绝、并发回复、外部修改拒绝和写入期间失效回滚。控制器另测去抖合并、可见性不写入以及编辑／关闭／新请求／工程切换／卸载后拒绝过期写入。

真实浏览器夹具 `test/browser/comments.html`／`.ts` 使用原格式 OPFS 工程、实际双 Monaco、标准命令和真实批注面板。前插一行后两侧恢复各一个标记，实际 metadata 的 start.line 从 0 到 1；全文替换后默认模式写 deleted:true，索引仍含原 ID，独立消息完整保留；面板恢复后同 ID 的 Markdown 线程和原消息重建、deleted:false，关闭工程移除面板并清理诊断。原文已经替换时严格规则不伪造原文标记。截图 `.lite-comment-relink-deleted.jpg`／`.lite-comment-relink-restored.jpg`。首次运行发现开发服务器共享 CommonJS 包的旧预打包缓存缺少新导出，刷新缓存后完整复验通过；临时 optimizeDeps.force 设置已撤回，最终验收无新增控制台 warning／error。

本批持续复用 Code 所属源，Lite Editor 未增加 ANH 重定位或存储规则。永久垃圾回收、完整批注 Webview／同步滚动、统计大文件校准、独立扩展包与 Android APK／真机仍待继续，普通事务回滚不承诺进程崩溃原子性。持续目标保持进行中，未提交或部署。

验证日志在工作区根目录：`.lite-comment-relink-focused.log`、`.lite-comment-relink-full-tests.log`、`.lite-comment-relink-types.log`、`.lite-comment-relink-lint.log`、`.lite-comment-relink-test-lint.log`、`.code-comment-relink-types.log`、`.code-comment-relink-tests.log`、`.code-comment-relink-lint.log`；构建／Worker 日志为 `.lite-comment-relink-build.log`、`.lite-comment-relink-worker.log`。

最终验证：Lite 全量 **49 个测试文件、492 项测试通过**；Code 本批原生批注、重定位、源重定向与共享核心 **27 项测试通过**。两端类型检查、Lite 全量源码 lint 及本批测试／夹具 lint 通过；Code 本批 scoped lint 为 0 error、70 项 curly warning。首次默认并发全量运行有一项恢复测试超过默认 5 秒，限制为 4 个 worker 后全量复验成功，没有放宽超时或修改断言。SPA 生产构建及生成的角色 Worker 实际执行检查成功，保留既有 Node 平台适配器 externalize、浏览器支持数据过期及 chunk 大小提示。未部署或执行 Android 真机验收。

## 后续批次：原版关系格式、共享图谱与手机布局

原关系模块实际实现迁入 Code 所属共享源：

| 共享源 | Code 原生与 ANH Lite 的接入 |
| --- | --- |
| `compat-core/relationshipTypes.ts` | 原协议类型，原 `types/relationshipTypes.ts` 保留再导出 |
| `relationshipManager.ts`／`relationshipIdentity.ts` | 原关系索引和查询、原 UTF-8/base64 ID；原生持有原 singleton，Lite 为每个快照创建隔离实例 |
| `relationshipParser.ts` | 原 NodeRoleParser 的 nodes/lines 与列表字段解析；原生继承共享类并只保留 I/O／JSON5 解码，Lite 从平台文件读取后调用同一方法 |
| `generatedRelationships.ts` | 原 relationshipLoader 的父级、继承和派生生成、手工关系优先和去重；原生全量／增量加载与 Lite 都调用同一函数 |
| `relationshipGraph.ts` | 原 510 行图谱数据提供器，注入关系管理器；原生类及 factory 成为保持原调用方式的薄封装 |
| Code `packages/webview/src/pages/RoleRelationshipGraphPage.vue` | Lite 直接导入原 Vue 页面，增加可选传输宿主；原生默认仍使用 VS Code Webview 消息桥 |

原类型、API 路径、名称优先级、metadata 覆盖顺序、显式 false／0 和图谱关系合并保留。图谱继续包含角色内引用、relations 标记与关系表三种来源，过滤非角色库类型，沿用原 degree／weight／稳定 ID。损坏节点、连线或列表条目跳过；列表解析后清掉上一张画布的临时节点映射。共享 ID 纯 TextEncoder 实现与原 Buffer 生成器对中文、emoji、孤立代理项及长文本逐一对比，输出不变。

Lite 的原角色资源发现复用原生关系文件识别规则，读取 novel-helper 内关系表及显式 includes 的外部关系表。命名关系 JSON5 不再被识别成角色。每个角色库快照生成独立关系管理器，先注册角色 UUID／名称，再加载关系文件并补生成关系；移除文件或切换工程后不会保留上一工程的数据。角色继承同时继承原父级信息，测试明确保留这一原 Code 行为，不能把对应多出来的包含关系当成重复错误。

ANH `src/anh/relationshipGraph.ts` 连接实际平台文件、共享图谱和原消息协议；只接受已加载角色来源的打开请求，异步读取、刷新与源文件打开都捕获工程／请求／释放身份。错误资源保留有效图谱并显示原文件路径。原 `andrea.openRoleRelationshipGraph` 经标准命令系统进入原页面。ANH 在扩展 mountContributions 注册对话框，卸载时关闭并移除；Lite Editor 的 `workbenchOverlays.ts`／`WorkbenchOverlays.vue` 仅提供通用组件挂载点，主布局不导入图谱领域页面。这里的内部挂载点不是新增 VS Code API，不声称完整 createWebviewPanel 已实现。

原页面的 window message 监听现在具名释放，嵌入模式使用独立订阅，不依赖 window 全局广播。释放 Sigma 后清空引用，使延迟 fit／resize 回调不再触及已销毁渲染器。浏览器手机验收实际发现原 CSS 将图谱所在第一行设成 0、设置所在第二行设成 1fr，折叠触发 Sigma “Container has no height”；已直接修复原页面为第一行 1fr、第二行 0，并将 42vh／58vh 改为容器百分比。手机不再额外超出对话框头部高度；按钮补充可访问名称，画布边距留出角色标签空间。

真实浏览器夹具 `test/browser/relationships.html`／`.ts` 创建原格式 OPFS 工程：同一 roles／characters 容器、canvas.rjson5、关系.json5，含注释、CRLF、未知字段、null／false／Infinity。显示 3 个角色、5 条关系，图谱默认 9 条边；关掉角色内引用和 relations 后为 5 条；环形布局、全部连线、关系标签及原角色详情可用；打开角色文件进入真实 Monaco 文档，再读实际文件确认三个文件内容完全未变。390×844 视口展开约 341px 画布、折叠 812px，重新展开和关闭／重开也通过；修复后日志无新增 warning／error。正式生产工作台开发入口另从真实命令面板执行原命令，确认已注册，未打开工程时显示“请先打开工作区”，关闭后对话框移除。

截图：根目录 `.lite-relationships-graph.jpg`、`.lite-relationships-source.jpg`、`.lite-relationships-mobile.jpg`、`.lite-relationships-command.jpg`。单元和实际文件测试覆盖两种表、原生 I/O 包装器、三种边源与原 ID、手工优先、生成关系、未知数据保留、工作区隔离、文件移除、损坏资源、异步刷新倒序、卸载／工程切换及迟到源文件打开。

Lite 全量 **51 个文件、504 项测试通过**，新增 12 项关系读取与宿主测试；Code 关系、批注、源重定向与共享核心 **35 项测试通过**，其中本批原生／共享关系测试 8 项。后续为测试 lint 的无语义修改复验本批 12 项全部成功。Code 原生和 Webview、Lite 类型检查以及两端本批 scoped lint／Lite 全量源码和本批测试夹具 lint 均通过；最终生产构建记录在下文追加。

验证日志：工作区根 `.lite-relationships-focused.log`、`.lite-relationships-host-tests.log`、`.lite-relationships-full-tests.log`、`.lite-relationships-types.log`、`.lite-relationships-lint.log`、`.lite-relationships-test-lint.log`、`.code-relationships-compile.log`、`.code-relationships-tests.log`、`.code-relationships-lint.log`、`.code-relationships-webview-types.log`、`.code-relationships-webview-lint.log`；构建／Worker 为 `.lite-relationships-build.log`、`.lite-relationships-worker.log`，开发服务为 `.lite-relationships-dev.log`。

当前图谱保持原查看器能力，没有写回工程；原关系表可视编辑器、完整关系增强属性、时间线、全部 Webview API、独立发布包、统计大文件校准和 Android APK／真机仍待继续。普通浏览器尺寸验收不等同于原生触摸／软键盘／文件权限验收。持续目标保持进行中，未提交或部署。

最终代码的类型检查、Lite 全量源码 lint、Code 原生 35 项相关测试和 scoped lint 均通过；原 Code Webview 类型与本批页面 lint 通过。最终 SPA 生产构建成功，输出 `dist/spa`，原图谱独立按需加载产物约 205.21 KB（gzip 53.77 KB）；生成角色 Worker 的 NFC 范围、扩展键、正则及重建过滤执行检查通过。构建保留既有 Node 文件适配器 externalize、浏览器支持数据过期及大 chunk 提示。本批最终构建、Worker 会话 exit 0，未发布。

## 后续批次：原版时间线流程图、甘特图与共享文档

Code 所属新增 `compat-core/timelineTypes.ts`、`timelineDocument.ts` 和 `timelineController.ts`。原生 `TimelineJson5EditorProvider` 删除重复的解析／写入、坏文件空回退及定时静音逻辑，原三个消息直接交给共享控制器，保留原 HTML、资源读取和跳转。Webview 类型从共享源再导出。ANH Lite 的 `src/anh/timelineEditor.ts` 只负责真实文档／保存、资源读取、跳转及生命周期，未另建时间线存储格式。

共享文档会话以原源文本为基线，返回 detached JSON5 clone，保留根扩展字段，按事件／连线 ID 和绑定 UUID+type 配对 CST 节点。重排、删除、改 ID、可选属性和 NaN／Infinity／-0 不经过 JSON.stringify。非空坏源、缺少原数组、缺失／重复 ID 和缺少连接端点拒绝编辑，空文件允许显式初始化。源文本改变、旧视图 revision 和控制器释放后拒绝写入。串行队列捕获消息内容，自己的模型回显通过 pendingText 区分，外部源修改和 undo 发布新 revision；保存确认不提前成功。

实际回归发现 @croct/json5-parser 的 object.delete 只更新语义属性时可能丢失中间逗号。共享 `json5Document.ts` 现在同步删除 property token 和一个相邻分隔符，保留其余注释／空白；首、中、尾、连续和全部属性删除均有测试，时间线和角色卡共同受益，未采用全量 stringify 回退。

Lite 直接 lazy import 原 `TimelinePage.vue` 和 `TimelineGanttPage.vue`。两者提供可注入的 `timelineHost`，native 默认仍通过 acquireVsCodeApi；原节点动作改为实例注入，VueFlow 使用每标签页唯一 ID，不再依赖全局事件与节点 localStorage。原 DevUI 时间轴组件改为显式按组件导入，原 TaskGantt／TaskEditor／WindowModal 继续复用。新增兼容依赖 @vue-flow 系列与 vue-devui；Vite 去重 Pinia、VueFlow 并预构建共享时间线 subpath。

`registerAnhTimelineEditors()` 供正式扩展激活和真实浏览器夹具共同注册原两个 viewType。Code portable 贡献加入 `andrea.timeline.openFlow`／`andrea.timeline.openGantt` 和 `.tjson5` 标题按钮，私有宿主入口只负责解析文件再调用标准 `vscode.openWith`。Lite Editor 的通用文档／标签／扩展宿主不加入时间线业务。`TimelineEditor.vue` 的流程图、甘特图、源文件切换显式传所属组，保存使用自己的已捕获文档；共享模型提供统一 dirty／撤销／保存历史。

资源加载按 Promise.allSettled 保留部分成功结果，角色使用原 UUID。章节同时支持原 JSON 和 SQLite tracking snapshot，使用原 pathMappings 定位当前工程，不使用旧设备 filePath，不为未追踪文件造 UUID。跳转目标来自当前资源 allowlist，异步阶段检查工程 root／workspaceId、资源批次与 dispose。源文件迟到请求和旧工程资源不能打开新工程文件。

手机验收修复原事件表单 min-width:600px 溢出，表单限宽并在手机纵排；绑定增加触屏可用的直接打开按钮。甘特图按容器宽度切换上下检查器，低高度允许滚动且保留至少 480px 图表区域。流程图采用嵌入容器高度链、手机迷你地图限宽，展开时间轴最多占容器 45%，动画后 fitView，只改变显示而不写节点坐标。WindowModal 明确可选 layerManager 默认 null，沿用原无 dashboard 宿主时的层级逻辑。

真实浏览器 `test/browser/timeline.html`／`.ts` 使用实际 OPFS、EditorWorkbench、Monaco、正式编辑器注册和标准 openWith。原文件含 CRLF／注释／扩展字段／特殊数值／带时区日期，另有角色库、旧设备路径 JSON 数据库和第一章正文。开启时磁盘无变；甘特图修改父事件标题“手机记录的旅途灵感”并保存后，仅 `plot.tjson5` 变化，其余三个文件未变，字面量／未知字段／原日期全部保留。源文件可直接查看同一修改；分屏右流程图改子事件、左甘特图即时同步，真实 undo 两边恢复；390×844 手机表单、原设置／任务弹窗、图表、时间轴展开和绑定章节跳转通过，实际打开当前临时工程的第一章而非旧 C 盘路径。手机时间轴展开后画布约 235px 高；关闭工程后显示 No Open Files，最终阶段无新增控制台 warning／error。截图为根目录 `.lite-timeline-gantt.jpg`、`.lite-timeline-split.jpg`、`.lite-timeline-mobile.jpg`、`.lite-timeline-gantt-mobile.jpg`。

验证：Lite 全量 **52 个文件、515 项测试通过**；本批宿主 11 项覆盖模型撤销、JSON／SQLite 路径与资源、错误源修复、分屏过期编辑、关闭／切换／释放和迟到请求。Code 本批共享时间线 9 项、原生共享角色卡 4 项与共享核心 12 项，共 **25 项通过**。角色文档／持久化及时间线 focused 26 项亦通过。全量测试、类型和 lint 日志位于根目录 `.lite-timeline-all-tests.log`、`.lite-timeline-types.log`、`.lite-timeline-all-lint.log`、`.lite-timeline-lint.log`、`.code-timeline-compile.log`、`.code-timeline-tests.log`、`.code-timeline-lint.log`、`.code-timeline-webview-types.log`、`.code-timeline-webview-lint.log`；生产构建及 Worker 日志为 `.lite-timeline-build.log`、`.lite-timeline-worker.log`。

后续仍包括关系表可视写回、完整关系增强属性、预览 Webview／同步滚动、全部宿主 API、独立发布包、统计大文件校准及 Android APK／真机的触摸、软键盘与权限验收。浏览器手机视口不能代替 Android 真机验收。持续目标保持 active，本批未提交或部署。

最终检查：Lite 全量源码及本批独立测试／夹具 lint、Lite 类型检查、Code 原生编译与 scoped lint、Code Webview 类型检查与本批 scoped lint 均成功。SPA 生产构建输出 `dist/spa`，生成角色 Worker 的 NFC 范围、扩展键、正则与重建过滤实际执行检查通过，构建和 Worker 会话 exit 0。保留既有 Node 平台文件适配器 externalize、浏览器支持数据更新与 chunk 大小提示，未发布。所改 tracked 文件 diff --check 没有空白错误。

## 后续批次：原版关系表可视编辑器与共享写回

本批直接移植 Code 实际原生路由 `RelationGraphPage.vue`，使用 relation-graph-vue3、原工具栏／NodeEditDialog／EditorSettingsDialog。原页面可注入每标签页消息 host，默认保持 native API；`NativeRelationGraphPage.vue` 只注入原 UniversalEditorModal，避免 Lite 载入原生 Vditor 编辑器依赖。Lite 的角色源操作使用真正的文档标签，无副本弹窗。原顶部／工具栏保存替换原假成功提示，实际 saveAck 成功后才确认。

Code 所属 `compat-core/relationshipDocument.ts` 提供画布校验、无损源会话及 renderer 差异投影。根扩展字段、节点／连线／data 未知属性、null／false／0 与特殊数值保留；节点按 ID、连线按原 ID 或端点／文本／data／出现次序匹配，避免 generated ID 写入原无 ID 连线；两个不同显式 ID 不会 fallback 配对。renderer 省略字段不会删除原数据，默认值与 opacity／isHide／selected 过滤状态不写回。原注释、CRLF、BOM 和字面量通过 CST 更新保留。新增嵌套数据测试发现 JSON5.stringify(-0) 变 0，新增共享 `stringifyJson5Value` 递归保留负零；角色卡和时间线写回共用修复。

从时间线抽出 `visualDocumentController.ts`，两个原生 Provider 和 Lite 都使用同一串行队列、原文基线、revision、自回显识别、实际写入／保存确认与 dispose 规则。Lite 提取 `src/anh/visualDocument.ts` 连接真实 Monaco／CodeTextDocument。图形写入和真实 undo 可刷新其他分屏，源刷新清空旧画布再添加，避免节点叠加。非空坏源、重复／缺少节点 ID、重复线 ID、悬空端点拒绝写回；原列表关系格式保留既有读取支持和源文件入口，不转换成空画布。

ANH Lite 注册原 viewType 与 `andrea.relationship.openEditor` 命令贡献，标准 openWith 绑定所属标签组。`relationshipEditor.ts` 保留原角色包／UUID／custom／extended，角色源跳转有当前来源 allowlist 和工程／请求／释放检查。Lite Editor 仅承担通用文档、分屏、标题／命令与扩展容器。画布 JSON 面板解析 JSON5，替换／追加经过共享校验，表单只更新修改字段；顶部保存 flush 待处理画布变化并更新面板基线，不产生第二份存储。

真实 OPFS 夹具 `test/browser/relationshipEditor.html`／`.ts` 使用 EditorWorkbench、Monaco、正式注册与标准 openWith。原关系文件含 CRLF／注释／0xAA／Infinity／NaN／-0／扩展字段，另有原角色库与正文。初始加载磁盘无变；安娜节点改名并实际保存后只有 cast.rjson5 变化，角色库和正文不变，原 tokens 保留。右分屏改贝拉，左右同步；真实 undo 两边恢复。JSON5 面板改连线文本，顶部保存后确认未保存为否。跳转打开本次工程 novel-helper/cast.ojson5；源文件视图为同一关系文档。

390×844 验收原工具栏折行、完整节点表单限宽、JSON5／过滤覆盖面板可关闭。浏览器发现分屏转手机时节点留在旧视口外，原页面增加可释放 ResizeObserver／animationFrame，仅重新居中和缩放，不更新源坐标；工具栏适应屏幕也改为按全图居中。节点长按由画布菜单修正为按节点 ID 打开原节点菜单，触摸取消／多指和旧源 generation 有保护；未声称已完成 Android 真机触控验收。过滤隐藏贝拉再保存，原源未增加过滤状态；恢复显示后截图。关闭工作区显示 No Open Files，浏览器验收阶段 warning／error 为零。截图为根目录 `.lite-relationship-editor-split.jpg`、`.lite-relationship-editor-mobile.jpg` 与 `.lite-relationship-editor-mobile-form.jpg`。

测试：Lite 全量 **53 文件、522 项通过**；本批宿主 7 项及时间线／角色卡／角色持久化 focused 共 33 项通过。Code 原生编译及本批共享关系 8、时间线 9、角色卡 4、共享核心 12，共 **33 项通过**。覆盖未知字段／特殊数值／注释、增删重排、平行线、renderer 丢字段及默认值、源失效、save false、分屏 revision、undo、源跳转 allowlist 与工程切换／dispose 迟到操作。新增负零 serializer 后已全量回归角色读写。

日志根目录：`.lite-relationship-editor-all-tests.log`、`.lite-relationship-editor-focused-tests.log`、`.lite-relationship-editor-types-final.log`、`.lite-relationship-editor-all-lint-final.log`、`.lite-relationship-editor-test-lint.log`、`.code-relationship-editor-tests.log`、`.code-relationship-editor-lint.log`、`.code-relationship-editor-types-final.log`、`.code-relationship-editor-webview-lint-final.log`、`.lite-relationship-editor-build.log`、`.lite-relationship-editor-worker.log`。最终静态／生产检查结果另行追加。

持续目标保持 active；完整关系增强字段、预览 Webview／同步滚动、全部宿主 API、独立发布包、统计大文件校准和 Android APK／真机继续后续移植。本批未提交或部署，保留两仓既有修改。

最终检查全部成功：Lite 类型与全量源码 lint、独立测试／夹具 lint、Code 原生编译和 scoped lint、Code Webview 类型和本批页面／表单／工具栏 lint。最后的保存路径也更新原 JSON5 面板基线，避免快速保存取消 debounce 后面板仍显示旧数据；原工具栏适应屏幕移除不再需要的 async 后复验通过。最终 SPA 构建及角色 Worker 执行会话 exit 0，原关系画布按需 JS 513.66 KB（gzip 130.40 KB），CSS 6.43 KB（gzip 1.67 KB）；未引入 NativeRelationGraphPage／UniversalEditorModal／Vditor 产物。构建保留既有 Node 平台适配器 externalize、浏览器支持数据与大 chunk 提示。本批 tracked 文件 diff --check 和新增文件尾空白检查通过；Code 仓库全局检查仍有此前 `src/utils/WordCount/wordCountCore.ts` 的末尾空行，本批未改动。无提交、无部署。


### 后续批次：标准 WebviewPanel 与原版写作预览

继续目标，已完成 Code 原预览控制器／页面／脚本的同源移植。Lite Editor 提供标准 Webview 标签、消息／资源桥、本地 serializer 恢复、选区／可见范围事件和工作区保存对话框；ANH Lite 注入原角色搜索、字体、工程资源和文档重定向。原生 Provider 同步使用共享控制器，未引入第二套预览算法或工程结构。

新增 `src/preview/previewController.ts`、compat-core `preview-controller` ESM 子入口、`scripts/build-preview-core.cjs`；原生 wrapper 保留原入口。Lite 注册在 ANH 扩展 context 中，普通编辑器底层不依赖 ANH 内容。ESM 子入口从 Vite 依赖预优化排除，解决宿主 API 被重复打包；原 TypeScript 检查配置不变。原解析器和角色字段表随共享控制器构建。

原 Webview 控制器的定时器、异步字体／角色、跟随换源和关闭清理已修复。文档上下文通过原 owner bind 注入；面板旧 teardown 不会清掉新视图。新 iframe 的 HTML／token 一次提交，修复 async 资源加载时旧正文残留。页面 retainContext 用稳定 DOM 保留，移动标签会用设备状态重建。

本地资源受 owner、根目录、遍历和工程身份限制；初始 src／link 及动态 HTML 消息中的图片使用同一资源权限。设备本地恢复最多 20 面板，单份 getState 或 localStorage 快照限制约 1M 字符；使用串行快照队列。保存对话框拒绝越界路径、明确确认覆盖，并在异步输入／stat／确认后检查工程身份。面板不会进入普通文档持久化、保存、跟踪或 GC。

浏览器真实 OPFS 验收：原两篇正文、ojson5 角色库和 SVG。实时插入／真实 undo、分页高亮、跟随第二章、关闭再打开、跨组移动／合并和隐藏保持页码均成功。原 Code 分页补丁会同时插入父 data-line 和子 pre，导致正文重复；已在原 `media/preview.js` 修复并新增真实 DOM 回归。字体与预设控件在原 HTML 加入响应式折行，两端共享。390×844 设置面板 clientWidth=scrollWidth=343、语音栏宽353、插图实际 naturalWidth260。阅读设置和预览操作后四个磁盘原文件无变，关闭工作区释放面板；最终浏览器 warning／error 零。

结果：Lite 全量 **57 文件、541 项通过**；最终重点预览回归 **5 项通过**，Lite 类型／全量源码 lint／本批测试与夹具 lint 和 Code scoped lint 通过。Code 原生编译及原分页 smoke 成功（281 块、最大72字符、过长块0、偏移问题0）。日志：根目录 `.lite-preview-all-tests-final.log`、`.lite-preview-regression-final.log`、`.lite-preview-types-final.log`、`.lite-preview-lint-final.log`、`.lite-preview-test-lint.log`、`.code-preview-compile-final.log`、`.code-preview-lint.log`、`.code-preview-pagination.log`。截图 `.lite-preview-desktop.jpg`、`.lite-preview-mobile.jpg`、`.lite-preview-mobile-settings.jpg`、`.lite-preview-mobile-image.jpg`。

能力边界与剩余工作见兼容文档第50节：尚有 Patchouli、脚本处理器、全部宿主 API、系统字体、图标／查找／完整资源语义、关系增强属性、独立发布、Android APK 与真机验收。目标继续 active；保留两仓既有修改，没有提交或部署。最终生产构建与 Worker 检查结果随后追加。


最终 SPA 构建 exit 0，Vite 生产编译成功；ANH 扩展入口 505.20 KB（gzip 150.35 KB），使用本批最后的原预览 HTML／脚本。生成角色 Worker 执行检查 exit 0，NFC 范围、扩展查找键、正则与重建词过滤均通过。日志为 `.lite-preview-build-final.log` 和 `.lite-preview-worker.log`。Code 最终分页 smoke `.code-preview-pagination-final.log` 同样成功。保留既有 Node 适配器 externalize、浏览器支持数据和大 chunk 提示，未部署。

本批相关 tracked 文件与新增源码尾空白检查通过；Code 全局 diff --check 仍报告此前 `src/utils/WordCount/wordCountCore.ts` 的末尾空行，本批未改该文件。持续目标保持 active。

### 后续批次：大文件状态栏计数与后台精确校准

继续 active 目标，将原 Code TimeStats 的大文件策略移入 `compat-core/largeWritingCount.ts`，原生控制器同时使用共享配置、大小／占位估算和次数／时间校准判定。Code 所属 `lite/writingStats.ts` 复用相同策略与原全文计数器、状态格式和里程碑持久化，Lite Editor 不增加领域规则。默认阈值 64 KiB，80 次变化或距上次精确统计 60 秒触发校准，沿用原 `AndreaNovelHelper.timeStats.largeFile.*` 配置键。

Lite 初次长文显示 `≈`，随后建立非成就基线；后续按 UTF-16 增量估算，后台精确统计完成后去除标记。保存强制统计当前缓冲区，关闭近似模式后每次稳定编辑均精确校准。估算期间完整统计字段为上次快照并统一标注待校准，不宣称各计数单位都已实时增量更新。后台变化／设置重建基线不触发里程碑，正常输入只按精确跨越写入；新输入打断旧持久化时重试原起点。

`src/anh/writingCount.ts` 和 `.worker.ts` 是 ANH Lite 平台传输，独立 Worker 通过 `@anh/compat-core/text-stats` 叶子导出使用原纯计数器，不带角色引擎。每个请求捕获未保存正文，结果按文档对象、版本、工程／释放身份校验。过期快照不发布，IME 稳定后重试；关闭／退休／卸载取消请求和待执行任务。Worker 失败或超时后使用共享分片精确计数，片间让出主线程、保留 ASCII 单词边界及 UTF-16 代理对，支持 AbortSignal。

Lite 全量 **59 文件、550 项测试通过**，Code 共享统计 **8 项通过**；Lite 类型、全量源码 lint、本批测试／脚本 lint、Code TypeScript 编译及 scoped lint 成功。JSON 与 SQLite 的原 UUID／统计／历史保真测试一并通过，数据库格式未变。日志位于根目录 `.lite-writing-count-all-tests.log`、`.lite-writing-count-focused.log`、`.lite-writing-count-types.log`、`.lite-writing-count-all-lint.log`、`.lite-writing-count-scoped-lint.log`、`.code-writing-count-types.log`、`.code-writing-count-tests.log`、`.code-writing-count-scoped-lint.log`。生产构建／Worker 结果随后追加。

新增 `scripts/verify-writing-count-worker.mjs` 与 `test:writing-count-worker-bundle`，执行生产浏览器 Worker 的真实产物，验证捕获正文、完整汉字、长文、英文词、标点和空文本。此方式验证打包与消息处理，不替代 Android WebView／实体设备。

边界：历史增删／速度的 `StableWritingCounter` 仍在去抖时同步精确扫描，本批完成状态栏全文校准的后台化；未宣称所有长文开销均已消除。剩余包括 Patchouli、用户脚本、完整关系增强属性、全部宿主 API、独立发布及 Android APK／真机验收。本批无新增浏览器交互验收，未提交或部署，持续目标继续 active。

最终兼容性复查移除对新式 `AbortSignal.throwIfAborted()` 的依赖，改为共享 `aborted`／可选 reason 检查，支持没有该方法的旧 WebView；新增相应取消断言。最后 focused **4 文件、21 项通过**，Lite 类型／相关 lint 和 Code 编译／scoped lint 再次通过。生成的计数 Worker 约 1.05 KB；最后生产产物完成后追加执行检查结果。

最终 SPA 生产构建 exit 0，实际生成的计数 Worker 执行检查 exit 0（捕获正文／完整汉字／长文／英文／标点／空文本）；原角色 Worker 的 NFC 范围、扩展键、正则与重建过滤复验 exit 0。计数 Worker 1.03 KiB、gzip 0.50 KiB，未引入 Node 文件系统依赖。日志为 `.lite-writing-count-build.log`、`.lite-writing-count-worker.log` 和 `.lite-writing-count-role-worker.log`。构建保留既有平台 Node 适配器 externalize、浏览器支持数据与大 chunk 提示。本批相关 tracked diff 和新增源码尾空白检查通过；未提交、未部署，持续目标保持 active。

### 后续批次：Code 原版 Patchouli 阅读器

ANH Lite 直接构建 Code 原 `PatchouliPreviewPage.vue`、阅读设置及 `@anh/patchouli-reader`；新增 `packages/webview/src/patchouli-preview.ts`、`scripts/build-patchouli-preview.mjs` 和 compat-core 资源子入口。Lite 的 `src/anh/patchouliHtml.ts` 只提供隔离 HTML wrapper，`patchouliAssets.ts` 按需提供原 JS／CSS，继续使用标准 WebviewPanel 与资源桥。原命令 `myPreview.openPatchouli`／serializer 已注册；没有新造工程格式或阅读器实现。

通用 Lite Editor Webview 桥补充不持久化的 sessionStorage 和 JSON 消息复制，解决 Quasar 在 opaque iframe 中的 SecurityError 和 Vue reactive state 的 DataCloneError。保持 sandbox allow-scripts、实例 token、localResourceRoots 和工程生命周期校验。预设使用 Quasar Dialog，拒绝空白／重复名称，释放页面时关闭迟到弹窗。阅读状态在 setup 捕获、实际渲染后恢复，换源重置并清除旧角色／语音上下文。

原阅读器修复隐藏时零尺寸导致分页丢失；隐藏期间变化延迟到可见时补渲染。面板跨组重建仍从 getState 恢复第 2 页。共享宿主同时修复重复 Beside 空组、换源映射／缓存／定时器清理和 source ownership。

末页浏览器验收暴露两个原高亮问题，均修在 Code 共享源码：同源行父／子节点重复着色造成偏移错乱；PRE 跨页拆分后源行位于外层包装器、内部消费字符数丢失造成漏着色。新增 `patchouliRoleTargets.ts`，只选择最内层片段并合并绝对／相对偏移；原分页器保存 mdSplitOffset 并去掉重复 PRE 包装。回归测试执行真实 DOM 选取与原文定位，第 2 页和末页人工验收均无无关文字着色。

真实 OPFS 验证未保存内容／undo、跟随第二章、隐藏保留页码、隐藏换章、跨组移动／合并、关闭重开、预设新建／重复拒绝／删除和关闭工程。四个原文件磁盘核对无变。390×844 设置面板宽338且无横向溢出，语音栏宽366且无横向溢出，原 SVG 实际解码260×80，最后浏览器 warning／error 零；已恢复默认 viewport。截图根目录 `.lite-patchouli-mobile.jpg`、`.lite-patchouli-mobile-image.jpg`。

最终 SPA 构建成功；阅读器资源按需 chunk 约2.98 MB（gzip 1.75 MB），保留原 logo／标题图及字体，体积优化仍待做。生产角色 Worker 与计数 Worker 执行检查 exit 0。构建保留既有 Node 适配器 externalize、浏览器支持数据与大 chunk 提示。日志根目录 `.lite-patchouli-build.log`、`.lite-patchouli-role-worker.log`、`.lite-patchouli-count-worker.log`；测试与类型／lint 最终结果随后追加。

边界：未完成脚本引擎、完整宿主 API、关系增强属性、独立扩展发布和 Android APK／真机／系统语音；空章／相同正文跨源和全部格式组合尚未穷举浏览器验收。未提交或部署，目标继续 active。

最终 Lite 全量 **60 文件、555 项测试通过**，原 Patchouli／Webview／分页定位重点 **3 文件、18 项通过**；Lite vue-tsc、全量源码 lint、本批测试／夹具 lint、Code 原生 TypeScript 与宿主／构建脚本 scoped lint、Code web vue-tsc／本批 scoped lint 均通过。日志根目录 `.lite-patchouli-tests.log`、`.lite-patchouli-focused.log`、`.lite-patchouli-types.log`、`.lite-patchouli-full-lint.log`、`.lite-patchouli-test-lint.log`、`.code-patchouli-types.log`、`.code-patchouli-lint.log`、`.code-patchouli-web-types.log` 和 `.code-patchouli-web-lint.log`。最后 SPA 使用修正后的跨页偏移与原阅读器，`patchouliAssets` 2977.18 KB、gzip 1747.35 KB；生产角色／计数 Worker 均通过。

### 后续批次：Code 原脚本核心与 Lite Editor 标准输出

提取并复用 Code 所属的 ScriptExtensionRegistry／createScriptExtensionApi、脚本识别、原处理器命令和 activeDoc 文档选择／转换；原生端已回接这些共享模块。ANH Lite 仅提供工程读取、QuickJS Worker、JSON 上下文与生命周期，不增加工程格式。默认目录、配置键及 JSONC 设置沿用 Code。

Lite Editor 增加标准 OutputChannel／输出面板和切换输出命令；通用树视图增加 inline 项，脚本菜单从 Code manifest 生成。ANH Lite 提供原脚本树／运行／新建／重载和处理器选择，纯文本预览导出与 documentSaved／extensionActivated 接同一原注册表。正常脚本失败隔离，死循环／内存异常终止运行器并要求重新加载；旧工程输出和结果丢弃。实测发现并修复无关设置广播导致重载的问题；只在 scripts.root 实际变化时响应配置事件。

浏览器 OPFS 夹具原样执行 Code 的 01–04 样例，验证当前正文、处理器、保存钩子、旁组新结果、菜单行内运行、新建／重复拒绝、JSONC 注释／原文件保留和卸载释放。390×844 输出面板宽390、内容区域宽375，clientWidth 与 scrollWidth 相同。截图 `.lite-scripts-mobile.jpg`；默认视口已恢复。测试页只执行仓库样例，不读取或执行用户现有工程脚本。产物验证脚本 `scripts/verify-script-worker.mjs` 执行真实浏览器 Worker、浏览器 Emscripten 模块及生成 WASM，已验证原 run／hook／processor／Typst 注册回调。

边界详见兼容性第53节：Node/MCP、完整宿主与文档 API、run 中动态注册、完整 Typst 编译导出、TypeScript 转译和 Android 真机尚未完成。仍需继续收敛两端宿主 API、关系增强属性及独立扩展发布。未提交、未部署，持续目标保持 active。最终验证结果随后追加。


初始化失败回归：Worker／WASM 加载失败会释放运行器并向显式重载调用者报告；内置纯文本导出与空钩子仍可运行，不让脚本平台故障阻断原有导出。新增回归通过，最终脚本专项为 **4 文件、17 项**。

最终全量验证：独立运行 `vitest run --maxWorkers=2 --minWorkers=1`，**64 文件、572 项通过**；脚本专项 **4 文件、17 项通过**。此前在生产构建同时运行默认并发全套时，有5项既有磁盘事务测试触及5秒上限；独立重跑已全部通过，未修改超时阈值或跳过用例。

Lite vue-tsc、全量源码 lint、本批测试／夹具 lint 均通过；Code 原生 TypeScript 检查和本批 scoped lint 通过。日志位于工程父目录 `.scripts-lite-types-final.log`、`.scripts-lite-lint-final.log`、`.scripts-test-lint.log`、`.scripts-last-test-lint.log`、`.scripts-native-types-final.log` 和 `.scripts-native-lint-final.log`。

最终 SPA 生产构建 exit 0；生成的脚本 Worker（43,701 字节）及唯一 release sync QuickJS WASM（503,134 字节）执行原样样例通过，角色／计数 Worker 的实际产物检查也均 exit 0。保留既有 Node 平台适配器 externalize、浏览器支持数据与大 chunk 提示。最终日志 `.scripts-build-final.log`、`.scripts-all-tests-isolated.log`、`.scripts-focused-final.log`；执行产物验证命令为 `test:script-worker-bundle`、`test:role-worker-bundle`、`test:writing-count-worker-bundle`。本批没有提交或部署，持续移植目标保持 active。

### 后续批次：脚本运行行为与 Code 文档 API 收敛

补齐 run／callback 动态贡献及闭包所有权；普通执行失败前注册的贡献继续有效，激活失败仍隔离。运行前按路径／源码集合比较，仅变化时重建运行器；重复运行未变化的脚本保留模块状态，删除脚本或修改依赖会清理旧贡献。明确全沙箱重建与 Code 单文件模块缓存的差异。

新增 Code 所属文档快照模块，补齐文本范围、行、UTF-16／CRLF 偏移与单词查询、URI／文档元数据。位置／范围直接复用同一共享 Code API 工厂，纯文本／Typst 结果规则由 native 与 Lite 共用。Worker 支持动态注册的结果信封，普通错误不终止运行器，致命错误立即终止并取消队列。完整宿主权限和可写文档没有伪装实现；细节见兼容性第54节。

本批不包含新的 UI 变更或 Android 真机验收。实际生产 Worker 的检查新增模块计数、运行时注册、回调内注册和文档快照 API，继续执行 Code 的01–04原样样例。类型、测试、构建和产物结果随后追加。未提交或部署，持续目标保持 active。

最终验证：Lite 全量 **64文件、580项测试通过**（上批572项，新增8项）；Lite vue-tsc、全量源码 lint、本批测试／产物检查脚本 scoped lint、Code native TypeScript 及共享核心／原生接入 scoped lint 全部通过。测试覆盖未变化源码保留状态、改依赖／移除文件清理、异步动态贡献／闭包来源、执行失败前注册、激活失败隔离、刷新过期结果、致命错误取消队列，以及 UTF-16／CRLF 文档读取和只读拒绝。

最终 SPA 生产构建 exit 0。`verify-script-worker.mjs` 执行最终压缩后的浏览器 Worker、唯一 release sync WASM、Code01–04原样样例及新增动态行为全部通过，证明序列化的共享 API 工厂在生产压缩后仍可在 guest 内运行；角色／写作计数 Worker 产物检查均 exit 0。构建保留既有 Node adapter externalize、浏览器支持数据及大 chunk 提示。日志位于父目录 `.scripts-parity-tests.log`、`.scripts-parity-lite-types.log`、`.scripts-parity-native-types.log`、`.scripts-parity-full-lint.log`、`.scripts-parity-test-lint.log`、`.scripts-parity-native-lint.log` 和 `.scripts-parity-build.log`。本批没有提交或部署，目标继续 active。

### 后续批次：原版 Typst 模板与共享渲染

将原 Code Liquid／脚本渲染链实际提取到 `typst/portableRenderService.ts`，模板发现／路径解析和正文上下文归入同目录共享模块。原生 `exportService`、模板 registry、导出和预览回接同一规则，保留原 CLI 编译。`@anh/compat-core/typst` 提供 ESM 子入口，Lite 平台层只连接工作区 I/O、原脚本注册表、Liquid 文件接口与生命周期。五套模板直接使用 Code 原资源，两端 Liquid 固定10.25.7，不新造工程目录、模板格式或数据库。

同源标准命令 `andrea.typst.generateSource` 在两端生成可编辑 untitled Typst 标签并在旁组显示。复用原模板、标题／&Def、Obsidian／注释、filters 和 renderer none／source／post-process；原04脚本的 after hook 用真实 QuickJS 验证。正文变更、取消、工程切换和卸载拒绝旧结果，外部模板同名覆盖内置，坏 package 隔离。异步模板扫描按代次发布。源文档生成不隐式写工程或复制资产，没有新保存导出流程。

专项 **2文件、15项通过**，全量 **66文件、595项通过**；Lite vue-tsc、全量源码 lint、本批测试／夹具 lint、Code native TypeScript 及本批 scoped lint 均 exit 0。日志在父目录 `.typst-render-tests.log`、`.typst-render-lite-types.log`、`.typst-render-full-lint.log`、`.typst-render-lite-lint.log`、`.typst-render-native-types.log` 和 `.typst-render-native-lint.log`。

真实浏览器 OPFS 原格式夹具验证 sample 生成、旁组编辑器、磁盘原文件不变和 JSONC 注释保留；390×844 页面无整体横向溢出，编辑组可在既有工作台内部横向移动。最后页面控制台 warning／error 为零，视口已恢复。截图 `.lite-typst-source-mobile.jpg`。模板解析和浏览器工程均已验证，不等同 Android APK／真机验收。

本批不包含 PDF／PNG／SVG／HTML 编译、完整 Typst memory FS／实时预览或字体／编译资源部署方案。原 imgpath 同 basename 资产碰撞行为尚未改进。完整 Node/MCP 宿主、可写脚本文档／FS provider、角色增强属性和独立 ANH 扩展发布仍待后续。没有安装 Typst compiler WASM；QuickJS 继续只使用既有 release sync WASM。未提交或部署，持续目标保持 active；生产构建与产物验证结果随后追加。

最终 SPA 生产构建 exit 0，生成脚本 Worker／唯一 QuickJS WASM、角色搜索 Worker 和写作计数 Worker 的实际产物检查全部 exit 0。分别覆盖原脚本样例／模块状态／动态注册／文档快照、NFC 范围／扩展键／正则／重建过滤、未保存正文／长文／汉字／英文／标点／空文本。日志为父目录 `.typst-render-build.log`、`.typst-render-script-worker.log`、`.typst-render-role-worker.log` 和 `.typst-render-count-worker.log`。构建保留既有 Node 平台适配器 externalize、浏览器支持数据及大 chunk 提示。两端本批 scoped diff --check 和新增源码尾空白检查通过；没有提交或部署，持续目标继续 active。

### 后续批次：同源关系属性增强与查询服务

上一目标轮完成共享 Typst 渲染、生产验证和文档，判定为 progress。本批继续原目标，核对当前源码后确认 Lite 已有关系图谱／关系表读写，但角色快照缺少 Code 原关系派生属性。将原增强器及查询服务实际迁入 Code 所属 `compat-core/roleRelationshipEnhancer.ts` 和 `relationshipQueryService.ts`，原生 wrapper 同时回接。Lite 在同一原解析／合并／继承／关系表／生成关系流程后运行共享批量增强；Lite Editor 不增加角色领域规则。

保留原编号关系属性、方向、UUID 优先／名称 fallback、旧分组接口和完整纯查询服务，包括名称／UUID／类型、源／目标、模糊搜索、统计和有环关系网络。每个工程独立注入管理器／角色来源，native 继续原全局管理器。独立名称查询别名修复 this 丢失，原 native 类名和静态接口保留。

共同修复原清理函数按前缀删除作者自定义字段的问题：只追踪／释放当前运行器生成的键，保存并恢复冲突原值和 descriptor，后续宿主修改不丢弃。重复增强先清理旧派生属性；Code 增量加载在原 UUID 合并／继承复制之前清理，以免旧派生属性进入新对象。没有新增文件格式、数据库列或自动持久化；Lite 原文件保真集成断言通过。

专项2文件12项通过；Lite 全量 **67文件、603项通过**。覆盖编号／方向／平行关系、重复名称和 metadata UUID、旧名称回退、配置、删除／重命名／移除 UUID、作者字段恢复、后续宿主修改、工作区隔离、查询和环形网络。Code native 原 wrapper／全局管理器／名称别名回归及角色加载测试、类型／lint 和生产结果随后追加。日志父目录 `.relationship-enhancer-focused.log`、`.relationship-enhancer-tests.log`、`.relationship-enhancer-native-tests.log`、`.relationship-enhancer-native-compile.log`、`.relationship-enhancer-lite-types.log`、`.relationship-enhancer-lite-lint.log`、`.relationship-enhancer-full-lint.log` 和 `.relationship-enhancer-native-lint.log`。

真实浏览器 OPFS 工程读取3角色／5关系／10派生属性，原 Code Provider 与 Lite TreeView 展开显示属性值，原 Markdown 同时显示。移除两张测试表后3关系／6属性且旧朋友字段消失；恢复后5关系／10属性，原文件逐字节一致。390×844 下树／说明宽343px，页面 clientWidth／scrollWidth 均375px（有垂直滚动条）；关闭工程清除树和说明，最后控制台 warning／error 为零。截图 `.lite-relationship-properties-mobile.jpg`，视口已 reset。开发缓存刷新只临时开启 optimizeDeps.force，验收前已移除该临时配置。

本批未提交或部署，持续目标保持 active。剩余仍包括完整 Typst 编译与字体资源、Node/MCP 宿主、可写脚本文档／FS provider、独立 ANH 扩展包、Android APK／真机等，不把本批关系属性补齐等同整个移植完成。

最终 Code 原生关系／角色加载 **14项测试通过**；Code TypeScript 完整编译、Lite vue-tsc、Lite 全量源码及本批测试／夹具 lint、Code 本批共享核心／原生 wrapper／加载器 scoped lint 均 exit 0。两端相关 tracked diff --check 及新增源码尾空白检查通过。SPA 生产构建 exit 0，保留既有 Node adapter externalize、浏览器支持数据及大 chunk 提示；脚本 Worker／唯一 QuickJS WASM、角色搜索与写作计数 Worker 的最终产物执行检查均 exit 0。日志父目录 `.relationship-enhancer-build.log`、`.relationship-enhancer-script-worker.log`、`.relationship-enhancer-role-worker.log` 和 `.relationship-enhancer-count-worker.log`。本批没有提交或部署，目标继续 active。

### 后续批次：标准文件系统提供器与 Typst 内存文档

沿用原持续目标。Lite Editor 承接通用 `FileSystemProvider` 注册、读写／复制路由、RelativePattern 监听及自定义协议文本生命周期；ANH Lite 注册 Code 所属 Typst 内存盘，不在编辑器层加入 Typst 模板／写作规则。Code 原内存盘 wrapper 回接同一可移植实现，保留公开路径／方法，修复同名章节碰撞和百分号二次解码；原预览更新改用实际内存 URI。

同源 `registerTypstSourceCommand` 新增可选内存盘和 `andrea.typst.generateMemorySource` 标准命令；Code 原生和 Lite 均接通。原 untitled 命令保留；重生成前保护已有 dirty 内存文档。提供器文档的标准编辑／撤销／保存、BOM、冲突检查、外部刷新、只读、提供器退休及工程切换检查一并接入。临时文档排除真实工程根、文件身份／写作数据库、工程变更通知和恢复列表。

浏览器首次复查发现 Monaco 未注册语言会退回 plaintext，补上 Lite Editor 创建模型时保留显式语言 ID，以及 `.typ` 文件识别；没有新增或宣称 Typst tokenizer。现有模型／分屏继续共用同一文档和撤销栈。

新增 `codeFileSystems.test.ts` 5项；`codeWorkspace.test.ts` 增6项真实文档集成，`anhTypst.test.ts` 增1项内存命令／dirty 保护。首轮全量出现新测试错误模拟标题选择和一项旧批注测试5秒超时；修正模拟值后使用 `--maxWorkers=4` 避免大并发资源竞争，没有放宽测试断言或超时。最终验证结果随后追加，日志位于父目录 `.provider-*`。

浏览器真实 OPFS 工程验证原模板生成、分屏编辑／保存、磁盘原文件不变和恢复记录排除；手动编辑后再次生成明确拒绝覆盖。卸载提供器后原缓冲区保留，实际输入不再修改内容，控制台 warning／error 为零。390×844 下页面 clientWidth／scrollWidth 均390px，分屏沿用工作台内部横向滚动；截图 `.lite-typst-memory-mobile.jpg`、`.lite-typst-memory-desktop.jpg`，临时视口已恢复。最终语言身份修正的浏览器检查随后追加。

边界详见兼容文档57节：普通工程 watcher／原生 file 删除重命名复制、回收站仍未承接；Typst 提供器沿用原禁止目录／删除／重命名策略。内存保存不会写入工程，重启不恢复；完整编译／实时预览／字体资源、Node／MCP、完整脚本文档工作流、独立扩展发布和 Android APK／真机仍待后续。没有提交或部署，目标继续 active。

最终 **68文件、615项 Lite 测试通过**（`npx vitest run --maxWorkers=4`）；Code 完整 TypeScript 编译、Lite vue-tsc、Lite 全量源码 lint、本批独立文件系统／Typst 测试 lint、Code 同源模块和原生入口 scoped lint 全部 exit 0。最终 SPA 构建及脚本 Worker／唯一 QuickJS WASM、角色搜索 Worker、写作计数 Worker 产物检查全部 exit 0，保留既有 Node adapter externalize、浏览器支持数据和大 chunk 提示。日志为父目录 `.provider-all-tests.log`、`.provider-lite-types.log`、`.provider-full-lint.log`、`.provider-focused-test-lint.log`、`.provider-code-compile.log`、`.provider-code-lint.log`、`.provider-build.log`、`.provider-script-worker.log`、`.provider-role-worker.log`、`.provider-count-worker.log`。

最终浏览器在保存前明确断言 `generatedMemory.languageId === 'typst'`，实际界面显示“内存保存：通过；语言：typst；dirty：false；恢复记录：已排除”。再次核对磁盘原内容无变、JSONC 注释保留，390px 页面无整体横向溢出，控制台 warning／error 为零；两张截图已更新并视检，视口恢复。源码变更后的这次复验没有把仅有语言身份描述为语法高亮。相关 tracked diff --check 通过；未提交或部署，持续目标仍 active。


### 后续批次：同源选区格式与自动滚动

沿用原持续目标，上一批标准 FS provider 与 Typst 内存文档已完成验证。本批先检查脚本树／运行器：树已打开真实工程脚本，可以通过现有文档层编辑保存；Code 没有可直接复制的独立脚本文档 FS provider，运行时 Node ctx.fs／MCP 仍需要单独的 Worker 宿主桥。本批未冒充已完成这部分，转而完成原 Code Markdown 选区工具与自动滚动。

Code 原格式算法和注册控制器分别归入 `typeset/markdownFormatOperations.ts`／`markdownToolbar.ts`，native Provider 包装回接，ANH Lite extension.ts 直接注册。同一份源码保留14种格式、原命令／设置和标准状态栏／CodeActions，增加文档／选区／版本／工程与输入取消检查，不临时篡改选区。修正动作 kind 与声明不一致、图片清除遗留感叹号；块格式改为真实行长度并保持原CRLF。

Code 原 AutoScrollProvider 类在两端直接激活，去除 Node 类型依赖。修正后台文档触发、单一行数基线、删行不更新和延迟回调滚动到新标签页的问题，计时器绑定编辑器／文档版本／工程／可见性；关闭后台文档不干扰前台。配置写入改为逐键串行并检查工作区代次，保留原配置结构；有工作区写 Workspace，否则 Global。统一原默认ratio1与manifest最大0.7的矛盾，范围0.1–1并加入100%预设，自定义值严格验证。

浏览器首次验收发现同一编辑器恢复焦点也会收到 Lite 活动编辑器事件，造成菜单误取消；两个共享控制器改为比较编辑器／文档身份，新增两项回归。新真实文档测试还暴露原 Monaco mock 将CR当行内容且固定LF；mock按真实Monaco排除CR并返回实际EOL，测试保持原CRLF断言，没有放宽格式保真要求。

最终新增 **27项**共用工具／滚动专项及 **1项**真实工程编辑／撤销／保存／分屏集成；专项两文件150项通过，Lite全量 **69文件、643项通过**。Lite vue-tsc、全量源码lint、本批测试／夹具lint，Code完整TypeScript编译及相关Provider／typeset／extension scoped lint全部通过。最终SPA构建exit0，脚本Worker／唯一QuickJS release sync WASM、角色搜索及写作计数Worker实际产物检查均exit0。构建仍有既有Node adapter externalize、浏览器支持数据和大chunk提示。

真实OPFS夹具 `test/browser/writing.html`／`.ts` 使用双Monaco、原工作区JSONC与原命令，验证粗体编辑／保存、两边原文件首行一致、dirty:false和设置注释保留；启用自动滚动并输入85%自定义比例成功，正文追加触发活动编辑器滚动，旁页内容不变。卸载后移除命令／输入／状态栏，正文与分屏保留。390×844根页面clientWidth／scrollWidth均390px，最终夹具控制台warning／error为零，视口已reset。两张截图 `.lite-writing-tools-desktop.jpg`／`.lite-writing-tools-mobile.jpg` 已保存并视检。

日志位于父目录 `.writing-all-tests.log`、`.writing-final-target-tests.log`、`.writing-code-types.log`、`.writing-lite-types.log`、`.writing-code-lint.log`、`.writing-lite-lint.log`、`.writing-test-lint.log`、`.writing-build.log`、`.writing-script-worker.log`、`.writing-role-worker.log`、`.writing-count-worker.log`。本批不包含富文本格式工具栏、完整Typst编译／字体资源、Node／MCP宿主或脚本可写FS桥、普通工程watcher／原生文件身份安全的删除重命名复制、独立扩展包或Android APK／真机验收。未提交或部署，持续目标继续active。

### 后续批次：Code 工程配置诊断、补全与分屏标题标记

沿用既有 active 目标，接续上轮尚待验证的工程配置移植。两端使用 Code 所属 `projectConfig/registerProjectConfigFeatures.ts`，直接注册原 Markdown／JSON5 检查与补全以及标题装饰；Code 原生 `activate.ts` 回接同一入口。关键词／别名、额外字段和补全模板提取至 `portableConfigDefinitions.ts`，原 Node 读取模块继续复用。Lite Editor 只承接已有通用 Code API，ANH Lite 在扩展激活时注册这些领域功能。

封面检查从 Node 文件接口改为标准 `workspace.fs.stat`；远程 HTTP／data 封面不发起读取，区分文件缺失与资源不可用。共享 `ConfigDocumentDiagnostics` 为每个文档独立去抖，按文档对象、版本、请求代次、工作区代次和卸载身份丢弃迟到结果。编辑立即删除旧诊断；关闭后同 URI 重开不受旧请求影响。标题装饰根据当前验证快照更新所有可见分屏，重新验证前清除旧标记，卸载释放资源。

浏览器实际发现原标题补全的替换范围包含 `##`，但默认过滤只按中文标签，导致标题候选隐藏。已在 Code 共享补全提供器加入对应 `filterText`，两端同获修复。Lite 更严格的可选属性／数组访问类型检查已适配；全量回归暴露旧 Code API 测试 URI mock 缺少标准 path，已补齐 mock，没有为模拟对象放宽生产代码。集成测试中 Promise 形状的宿主 mock 和 spy 方法断言保留明确 lint 说明。

本批新增15项共享配置测试及1项真实文件系统集成，全量 **70文件、659项测试通过**；Code 原生共享核心与工程资源 **16项通过**。测试覆盖原 CRLF、关键词别名、未知字段与注释保留、必需标题／UUID／标签、封面缺失与权限、远程免读取、编辑／关闭／同 URI 重开／离开再返回工程／卸载、逐文档去抖、分屏、JSON5类型和路径、原补全片段、真实编辑／撤销／保存。首轮全量因旧 mock 缺 path 失败，修复后完整重跑成功，没有跳过测试或放宽超时。

真实浏览器 OPFS 夹具 `test/browser/projectConfig.html`／`.ts` 使用标准工作台、双 Monaco 与原配置。修复 UUID 后两边变绿，撤销后两边恢复红标；保存保留 CRLF，JSON5 注释／0xAA／未知字段原文无变。实际输入 `##` 显示原标题／关键词补全，JSON5 原字段补全也可见。390×844 页面 clientWidth／scrollWidth 均390px，保留工作台内部横向分屏滚动；卸载后装饰节点与诊断均为零，关闭工程后无旧诊断，最后控制台 warning／error 为零并恢复视口。截图父目录 `.lite-project-config-desktop.jpg`、`.lite-project-config-mobile.jpg` 已保存并视检。

Lite vue-tsc、全量源码 lint、本批测试／夹具 lint、Code 完整 TypeScript 编译及共享模块 scoped lint 均通过。测试 lint 整理后最终重点三文件 **178项通过**，日志为 `.project-validation-final-focused.log`。最终 SPA 生产构建 exit0；脚本 Worker／唯一 QuickJS release sync WASM、角色搜索 Worker 与写作计数 Worker 的真实产物执行检查均 exit0。构建保留既有 Node adapter externalize、浏览器支持数据与大 chunk 提示。日志位于父目录 `.project-validation-all-tests.log`、`.project-validation-focused.log`、`.project-validation-lifecycle.log`、`.project-validation-lite-types.log`、`.project-validation-full-lint.log`、`.project-validation-test-lint.log`、`.project-validation-code-compile.log`、`.project-validation-code-lint.log`、`.project-validation-code-tests.log`、`.project-validation-build.log` 和 `.project-validation-*-worker.log`。

本批不等同完整 ANH Core 已移植；完整 Typst 编译／字体、Node／MCP和脚本可写 FS 桥、普通工程 watcher／原生文件身份事务、独立扩展发布及 Android APK／真机仍需继续。未提交或部署，持续目标保持 active。

### 后续批次：共享语言配置与自动配对

上一批完成工程配置验证，判定为 progress；本批继续同一目标。Code 原配对注册／设置／工作区生命周期提取至 `typeset/autoPairConfiguration.ts`，原生 `autoPairs.ts` 与 ANH Lite 扩展入口同时回接，保留原配置键及两种 pair 配置形状。Lite Editor 增加标准语言配置 API、枚举、配置翻译和可释放贡献，不加入第二套领域配对规则。现有移动 composition／beforeinput 仍是宿主输入适配，不能据此视为 Android IME 已验收。

真实浏览器暴露 Monaco 的 Markdown 延迟加载会以相同优先级覆盖扩展配置，表现为自定义开符替换选区而不包裹。独立前端适配用语言配置服务的200优先级注册扩展，默认配置仍为100；新增回归验证晚加载默认规则、卸载恢复、已有贡献重放和部分失败回滚。配置翻译包含数字 token／历史规则、可变值复制、缩进／Enter、注释、正则与折叠。

原生 Enigo 仍仅由桌面入口加载，键盘输入处理移入可注入测试的 `nativeQuoteCompletion.ts`。延迟按键校验原编辑器／文档／版本／光标／生命周期，使用插入开符之后的位置，只在预期内容和光标吻合时回移。无 native hook／加载失败保留普通中文引号配对；迟到的 hook 被释放。新增假键盘覆盖成功、后续输入、切换、关闭、过期、卸载、光标改变、已有闭合符、失败 fallback 和定时器清理。没有发送真实物理键或验证 Android 真机键盘。

真实 OPFS 浏览器验证自动闭合、已有闭合符跳过、撤销、动态切换【】到《》、选区包裹并保存原文件，JSONC 注释保留，另一分屏内容不变；卸载后自定义包裹停止。390×844 根宽度／scrollWidth 均390px，最终控制台 warning／error 为零，视口恢复。截图父目录 `.lite-language-pairs-desktop.jpg`／`.lite-language-pairs-mobile.jpg` 已保存并视检。

新增21项测试；最终全量 **71文件、680项通过**，重点三文件 **65项通过**。Lite vue-tsc、全量源码 lint、本批测试／浏览器夹具 lint、Code 完整 TypeScript 编译及本批 scoped lint 全部通过。日志在父目录 `.language-pairs-all-tests.log`、`.language-pairs-focused.log`、`.language-pairs-lite-types.log`、`.language-pairs-lite-lint.log`、`.language-pairs-test-lint.log`、`.language-pairs-code-compile.log` 和 `.language-pairs-code-lint.log`。生产构建与实际 Worker 结果随后追加。未提交或部署，持续目标保持 active。

最终 SPA 生产构建 exit0；脚本 Worker／唯一 QuickJS release sync WASM、角色搜索 Worker 与写作计数 Worker 的实际生产产物执行检查均 exit0。构建保留既有 Node adapter externalize、浏览器支持数据及大 chunk 提示。日志为 `.language-pairs-build.log`、`.language-pairs-script-worker.log`、`.language-pairs-role-worker.log` 和 `.language-pairs-count-worker.log`。本批未进行 Android APK／真机和真实原生键盘验收；完整 Typst 编译／字体、Node／MCP与脚本可写 FS、普通工程 watcher／原生文件事务和独立扩展发布仍待后续。没有提交或部署，持续目标保持 active。

### 后续批次：原样脚本异步文件写入与真实宿主 RPC

上一目标轮完成共享语言配置及浏览器／生产验证，判定为 progress；本批继续同一完整目标。研究原 `runtimeEnhanced.ts` 后确认文件写入入口是 `ctx.fs`，没有另造脚本专用写作 API。Code 所属 `scripts/scriptFileSystem.ts` 提供两端共用的 promises API 工厂，原生继续保留完整 Node fs 对象及 Buffer／Stats／编码语义；Lite 在 guest 内调用同一工厂，将 JSON 请求传给当前真实工作区文件适配器。新增05原样样例，两端均读取 `activeDoc.fullPath`，追加正文并重新读取。

Lite 补齐异步宿主 RPC、QuickJS Promise 恢复与 Worker 回复旁路，复用唯一 release sync WASM，未引入第二种引擎。文件调用绑定活动运行请求、扩展加载代次、session和工作区；主线程完整调用超时与 guest CPU 限制分别保留。重新加载／卸载／过期不能提交旧 I/O，未等待的宿主操作在调用结束后退休。`registerAnhScripts` 用同步工作区身份监听永久退休旧宿主，修复离开再返回相同 root 和 workspaceId 可恢复旧资格的问题。

实现7个原 Node 形状异步方法：readFile、writeFile、appendFile、readdir、stat、mkdir和access。Lite 限定当前工程、UTF-8／二进制和明确支持的选项；不伪装完整 Node、Buffer 或外部 fs。写入使用既有 workspace mutation gate，保留原字节／BOM／CRLF，检测读后磁盘变更，保护 dirty／readonly 正文并刷新干净模型。Node 检查真实路径、拒绝外部链接和别名；平台没有的创建／变更时间不伪造。文件与基线／请求数量有界。原只读文档快照仍然只读，sync／callback fs、MCP／OS／env、脚本完整 vscode import、删除／重命名／复制事务仍待后续。

真实浏览器 OPFS 运行05原样脚本成功追加并读回正文，dirty保持false、JSONC注释保留。人工输入未保存正文后再次运行被拒绝，原输入及磁盘均未被覆盖；撤销后原01脚本继续运行，证明普通错误不终止运行器。卸载剩余处理器0，最终控制台 warning／error零，390×844根宽度与scrollWidth均390px，视口恢复。截图父目录 `.lite-script-fs-desktop.jpg`、`.lite-script-fs-conflict-desktop.jpg`、`.lite-script-fs-mobile.jpg`。未提交或部署，持续目标保持 active；最终自动化／生产结果随后追加。

新增18项测试，最终 Lite 全量 **72文件、698项通过**。12项新文件系统测试验证实际临时磁盘、QuickJS原样05样例、BOM／CRLF、二进制、并发追加、Stat／Dirent、native Buffer／额外编码、dirty／readonly／非UTF-8保护、外部冲突、wx／缺失父目录、工程／请求过期、排队写入、外部链接／内部别名、平台未提供的时间戳和大小限制；其余6项覆盖异步guest恢复、结构化错误、未等待请求退休、主线程请求所有权、reload取消及相同root／workspaceId来回切换。最终重点5文件165项通过后补齐最后的并发队列收敛，全量698项再次通过。Lite vue-tsc、全量源码 lint、本批测试／夹具／生产检查脚本 lint、Code 完整TypeScript与共享模块／原生接入 scoped lint 均exit0。日志在父目录 `.script-fs-all-tests.log`、`.script-fs-final-focused.log`、`.script-fs-types.log`、`.script-fs-full-lint.log`、`.script-fs-tools-lint.log`、`.script-fs-code-types.log` 和 `.script-fs-code-lint.log`。

最终 SPA 生产构建exit0。实际压缩脚本Worker／唯一release sync QuickJS WASM继续通过原01–04样例、模块状态、动态贡献、文档快照；新增执行原05脚本，对比相同共享facade上的真实Node与生产Worker结果，BOM／CRLF／追加内容与返回对象一致，并验证跨Worker保留ENOENT。角色搜索与写作计数Worker产物检查均exit0。日志为 `.script-fs-build.log`、`.script-fs-script-worker.log`、`.script-fs-role-worker.log` 和 `.script-fs-count-worker.log`；构建保留Node平台分支externalize、浏览器支持数据与大chunk提示。源码／文档diff检查通过，未提交或部署，持续目标保持active。完整Typst编译／字体、Node／MCP／同步fs、完整脚本vscode API、普通watcher和文件身份事务、独立扩展发布、Android APK／真机仍待后续。

### 后续批次：普通工程监听与原生资源刷新（2026-11-20）

继续 active 目标，完成普通工程 FileSystemWatcher 并接通 ANH 资源消费者。Lite Editor 提供标准事件／glob 与原生／Web 平台适配；Code 所属 `watchResourceChanges` 被原生脚本视图、TemplateRegistry 和 ANH Lite 共同引用。Node 使用 fs.watch，Android 物理目录接系统 FileObserver，Web／SAF／原生不可用则真实扫描；原生成功后每10秒补漏，Web每1.5秒。释放、root／id来回切换、迟到启动／扫描、缺失目录重建、错误基线、目录链接、条目／层级／observer限额均有实现与测试。

脚本保存源码变化自动重建贡献，Typst 模板自动重新发现，Obsidian 原索引监听正文与 ignore 文件。扩展引导同步观察 rootEntry／workspaceId，合并重载请求，异步创建上下文拒绝过期工程。原生 Git 的物理路径映射提取为通用服务，格式和后端不变。详见 [本批实现记录](code-lite-workspace-watchers-2026-11-20.md)。

浏览器在实际 OPFS／Monaco／Worker 上直接写入脚本与模板，不发编辑器文件通知，验证脚本V1→V2及删除、模板创建／删除后自动刷新。人工输入的未保存正文保留、磁盘正文和JSONC注释保持原样，卸载贡献0，console warning／error零。截图父目录 `.watch-browser-live.jpg`、`.watch-browser-disposed.jpg`。Android新插件使用真实Android35 SDK、Capacitor类库和JDK21 javac编译exit0；Gradle wrapper下载超时，离线替代缺依赖，ADB未连接设备，未宣称APK／真机已通过。

首轮全量同时跑生产构建时为74文件720项通过／2项失败。其中原评论测试5秒超时，隔离复跑20项通过，未改超时；另一个原索引测试暴露编辑器通知加OS通知造成第二次查询返回空的真实竞态。修复Code所属PortableObsidianProjectIndex，让被新revision中断的查询等待当前重建，保留并发强制刷新意图，并给持续写入设置有界重试；新增确定性并发测试验证Code／Lite共用逻辑。随后限制测试并发重新跑完整回归，最终结果随后追加。本批未提交或部署，持续目标继续active。

最终完整回归 **77文件、727项全部通过**，比上一批新增29项；`--maxWorkers=4`只限制并发，不修改测试逻辑、断言或超时。随后为lint调整新索引测试的spy类型／绑定，5项索引测试再次通过，行为没有更改。Lite vue-tsc（包含新测试）、全量源码lint、本批测试／浏览器夹具lint、Code完整TypeScript和共享源码／原生接入scoped lint均exit0。日志父目录 `.watch-all-tests-final.log`、`.watch-index-tests-final.log`、`.watch-types-complete.log`、`.watch-full-lint.log`、`.watch-tools-lint.log`、`.watch-index-tests-lint-complete.log`、`.watch-code-types-final.log`、`.watch-code-lint-final.log`；Java插件编译日志 `.watch-android-javac.log`，未完成的Gradle尝试分别记录在 `.watch-android-compile.log` 和 `.watch-android-cached-gradle.log`。本批改动的tracked文件diff检查通过；仓库其他既有改动的空行／换行提示未改动。

共享索引修复后的最终SPA生产构建exit0（`.watch-build-final.log`）。随后实际压缩脚本Worker／WASM、角色搜索Worker、写作计数Worker三个产物检查全部exit0，原01–05脚本、native文件字节／返回值一致性、ENOENT RPC、角色范围与长文计数继续通过；日志 `.watch-script-worker.log`、`.watch-role-worker.log`、`.watch-count-worker.log`。源码构建保留Node平台分支externalize、旧浏览器支持数据和大chunk提示。完整Typst编译／字体、同步Node／MCP／完整脚本vscode API、文件身份事务、独立扩展分发、Android APK／真机仍待后续。本批不提交或部署，目标继续active。

### 后续批次：普通工程文件事务与 Code 身份接续

继续同一持续目标，上一批已完成普通工程监听，本批结果为 progress。`workspace.fs.delete`／`rename`／`copy` 的占位已接通实际文件操作，资源管理器重命名、拖动、剪切粘贴、复制和删除使用同一入口。Lite Editor 实现通用事务、会话和文档保护，ANH Lite 的身份参与者按扩展贡献生命周期挂载／释放，Code 持有共享身份规则，两端不增加新工程格式。

重命名保留 UUID、写作历史、里程碑、未知元数据和摘要，目录使用实际大小写；复制获得新身份和独立历史，删除更新原 JSON／SQLite 的映射、分片和写作聚合，批注原文件保留。复用 Code 新建／移动元数据规则，并修复原 JSONShardedBackend 重写索引丢失未知字段与条目扩展字段的问题。JSON 分片删除纳入 ProjectTextTransaction 回滚。Node move 只有 EXDEV 才退回复制删除。

事务先在系统临时目录／Android Cache／OPFS 工程外建立副本，检查树结构与 SHA-256。部分 I/O 失败或数据库发布失败后恢复已知内容；外部同时修改则保留现场及副本，并返回位置。排队操作同步捕获工作区身份，离开后返回同一 root／workspaceId 也不恢复旧资格。重命名保留 UID、模型、撤销、分屏标签页和未保存正文，新路径可继续保存。删除／覆盖保护 dirty／readonly 文档。显式 useTrash 不支持时明确拒绝；不伪造标准 workspace.fs 不应产生的编辑器文件操作事件。

新增17项测试，完整回归 **78文件、744项通过**（`.fileops-all-tests.log`）。测试使用真实磁盘和 Code 两种原后端重开，包含元数据／批注／历史／未知字段、二进制、覆盖、分片删除回滚、部分 I/O、外部冲突、大小写路径、独立编辑器、分屏模型／撤销／新路径保存及工程切换。最终 Code 索引保留修正后，数据库相关3文件36项再次通过（`.fileops-final-focused.log`）。Lite 最终 vue-tsc、全量源码 lint、测试／浏览器夹具 lint 和 Code 完整类型检查通过；Code scoped lint exit0，仅原 JSON 后端已有两条 curly 提示。详细结果和剩余范围见 `docs/code-lite-file-operations-2026-11-20.md`。

真实 Web 夹具使用唯一临时 OPFS Code 工程，两个真实 Monaco 分屏。实际键盘输入灵感后删除被拒绝，目录重命名保留同一模型／UUID／两标签页及 dirty，保存到新路径后 dirty false。随后复制新 UUID／独立历史、删除副本都通过；批注与 JSONC 注释保留。最终浏览器控制台 warning／error 0，截图父目录 `.fileops-dirty-rename.jpg`、`.fileops-web-final.jpg`。开发服务器依赖预构建缓存仍持有旧导出，已将其备份到当前工作区内 deps-before-fileops-20261120 并重新生成，没有修改工程格式。

首轮 SPA 构建已成功，最终浏览器大小写别名保护补丁后的构建／实际 Worker 检查结果稍后追加。尚未完成 Android APK／真机；SAF 无法映射物理目录时需要另一个恢复后端。当前事务处理普通异常，不保证断电／崩溃恢复或跨外部进程原子性；大型文件摘要读取有内存成本。WorkspaceEdit 文件操作、完整脚本 fs／vscode／Node、Typst 编译字体、追踪过滤策略和独立扩展分发继续留在目标中。本批未提交或部署，目标保持 active。

最终 SPA 构建 exit0（`.fileops-build-final.log`），并确认产物包含最终浏览器大小写别名保护。三个实际压缩 Worker 验证全部 exit0：原01–05脚本与唯一 emitted QuickJS WASM、异步 fs／native 返回与字节一致性、角色匹配范围、未保存正文与长文计数均通过（`.fileops-script-worker.log`、`.fileops-role-worker.log`、`.fileops-count-worker.log`）。最终原生工作区 API 的16项编辑器测试再次通过（`.fileops-ui-tests-final.log`）；114项不相关测试在此次定向验证跳过，此前完整744项已通过。Lite最终类型与全量源码lint日志 `.fileops-types-complete.log`／`.fileops-full-lint-complete.log`，测试与夹具lint `.fileops-tools-lint.log`；Code完整类型与scoped lint为 `.fileops-code-types-complete.log`／`.fileops-code-lint-complete.log`。本批 tracked 文件 diff检查通过，仅换行转换提示。持续目标保持 active。


### 后续批次：有序 WorkspaceEdit 与 Code 关系图关联文件保存

上一批普通文件事务为 progress，继续同一持续目标。Code 所属 compat-core 新增有序 WorkspaceEdit／TextEdit 与执行规则；Lite Editor 接入文本／资源批次、EOL、六个标准文件事件、waitUntil 附加编辑和取消预算、提供器文档重定位，文件树新建文件／移动／复制／删除也使用该链。ANH Lite 继续通过扩展参与者维护原 JSON／SQLite 创建和覆盖身份。

Code 关系图的 saveFileContent 原流程提取为共享 saveWorkspaceFile；原生 Provider 与 Lite 协议适配同时回接。仅 FileNotFound 创建，错误和实际保存失败不再伪装成成功；按视图排队、工作区资格和同源路径限制保留。visualDocument 同步退休离开再返回的旧会话。

真实 OPFS 双 Monaco 验收实际输入未保存灵感、创建后编辑／重命名后继续编辑、UUID／分屏模型保留、引用 waitUntil 更新、文本与 CRLF 一次撤销、关联角色文件保存、资源失败停止及实际落盘。最终控制台 warning／error 0，截图 `.workspace-edit-browser-final.jpg`。最终自动化／构建结果随后追加。

仍待继续：Notebook／Snippet WorkspaceEdit、整个资源批次的全局撤销、新建目录手势事件、完整脚本 vscode／Node／MCP、Typst 完整编译字体、独立扩展分发与 Android APK／真机。本批不等同完整 ANH Core 已移植；没有提交或部署，目标保持 active。详细记录 `docs/code-lite-workspace-edit-2026-11-20.md`。


最终自动化：新增31项，全量 **79文件、775项通过**（`.workspace-edit-tests-final.log`）；没有放宽超时或跳过失败测试。首轮在并发运行类型／lint时有两项既有测试超时，随后分开运行完整通过；新增JSON测试种子漏保存 Code 后端索引的问题也已修正，并用JSON／SQLite原后端重开验证。

Lite最终 vue-tsc（`.workspace-edit-types-final.log`）、完整源码及本批测试／浏览器夹具 lint（`.workspace-edit-lint-complete.log`）、最终 CodeAction 入口／测试 lint（`.workspace-edit-code-actions-lint.log`）、Code完整 TypeScript（`.workspace-edit-code-types-complete.log`）和本批 scoped lint（`.workspace-edit-code-lint-complete.log`）均通过。最后的 CodeAction 资源保护补丁已经包含在775项的完整测试中。生产构建与实际 Worker 结果随后追加。


最终 SPA 生产构建 exit0（`.workspace-edit-build.log`）；三个实际压缩 Worker 的执行检查均 exit0：脚本／唯一 QuickJS release sync WASM 与 native fs 字节结果、角色搜索及写作计数（`.workspace-edit-script-worker.log`、`.workspace-edit-role-worker.log`、`.workspace-edit-count-worker.log`）。构建保留既有 Node adapter externalize、浏览器支持数据和大 chunk 提示；本批没有部署。

最终验证完成，持续目标保持 active。开发服务器保留在9001（会话7242，`.workspace-edit-dev-final.log`）；没有操作用户9000端口的服务。未提交；没有 Android APK／真机验证。

### 后续批次：Code 原样脚本的资源事务

继续同一持续目标，上一批为progress。Code所属 `scripts/scriptFileSystem.ts` 的共享工厂扩展为13个异步方法；原生Code继续用native fs，Lite适配新增rename/copyFile/cp/unlink/rm/rmdir。Code原仓库原样06示例在Node、QuickJS与浏览器OPFS运行同一份源码。通用物理事务仍由Lite Editor承担，ANH Lite维护原JSON/SQLite身份，不增加工程格式。

重命名保留UUID/写作历史/未保存分屏模型；复制独立身份，目录cp合并保留无关目标与目录身份；删除更新映射/分片/摘要。脚本读取基线随重命名/覆盖/删除调整，实际物理修改前重查，拒绝过期读取和dirty目标。每个实际文件/子树复用恢复事务，整个cp合并仍是非原子调用。

新增13项，全量 **79文件、788项通过**（`.script-mutations-all-tests.log`）；脚本文件系统定向25项通过（`.script-mutations-database-tests.log`）。真实Code JSONShardedBackend/SQLiteBackend建种子并重开，验证身份/历史/目录复制合并/删除及发布失败回滚，JSONC/批注/未知字段保留。完整回归没有放宽超时或跳过失败测试。

真实浏览器在9001独立一次性OPFS工程，以实际Worker执行未修改06脚本，核对BOM/CRLF与二进制实际字节；两个Monaco分屏实际输入未保存灵感后脚本重命名，原模型/标签/UUID和dirty保留。删除dirty正文被拒绝，新路径保存、复制独立UUID与删除数据库同步通过。最终控制台warning/error 0，截图父目录 `.script-mutations-browser-final.jpg`。

完整类型/lint/生产构建及实际Worker产物结果随后追加。详细限制见 `docs/code-lite-script-file-transactions-2026-11-20.md`。完整Typst编译字体、更多Node/vscode/MCP、Notebook/Snippet、资源全局撤销、独立扩展分发与Android APK/真机继续留在目标中。本批未提交或部署，持续目标保持active。

最终Lite vue-tsc、完整源码lint、本批测试/浏览器夹具/产物检查脚本lint、Code完整TypeScript和共享脚本源码scoped lint全部exit0（父目录 `.script-mutations-types-complete.log`、`.script-mutations-full-lint.log`、`.script-mutations-tools-lint.log`、`.script-mutations-code-types.log`、`.script-mutations-code-lint.log`）。最终SPA生产构建exit0（`.script-mutations-build.log`），三个实际Worker检查全部exit0：压缩脚本Worker/唯一QuickJS WASM实际运行原01–06脚本，新六种资源RPC与native Node返回对象/实际字节一致；角色搜索和写作计数产物继续通过（`.script-mutations-script-worker.log`、`.script-mutations-role-worker.log`、`.script-mutations-count-worker.log`）。没有提交或部署；Android APK/真机尚待验收，持续目标保持active。

### 后续批次：真实 CodeAction 的资源与 EOL 编辑

继续同一持续目标。Lite Editor 的 CodeAction 桥接补齐有序 WorkspaceEdit 的资源/EOL/确认注解入口，普通文本保留 Monaco 原预览和撤销；ANH Lite 仍通过身份参与者维护原 Code JSON/SQLite。源码归属和工程格式没有另造一套。选中/排队时检查源及已打开目标版本，失败不继续命令，防止重复应用；工作区同步 revision 退休离开再返回的旧动作，同时允许已选动作在菜单关闭后完成。

完整回归 **79文件、803项通过**（`.action-resources-all-tests.log`），比上一批增加15项。9项新增实际工作区用例覆盖两种Code原后端重开、身份/历史/未知字段、双分屏模型/dirty、实际落盘、事件顺序、确认、队列/生命周期。Lite最终 vue-tsc、全量源码lint、测试/浏览器夹具lint全部exit0（`.action-resources-types-final.log`、`.action-resources-full-lint.log`、`.action-resources-tools-lint-final.log`）。本批没有Code源码变更。

真实浏览器通过 Ctrl+. 选择动作，验证文本和LF→CRLF共同应用、一次Ctrl+Z恢复文本和LF，再实际输入未保存灵感并创建便签→重命名→编辑→删除；UUID、两标签页、模型、dirty及新路径保存、JSONC注释都通过，截图父目录 `.action-resources-browser-final.jpg`。发现Monaco0.55.1内置补全状态在联合撤销后抛出两条StringEdit范围错误，实际数据检查通过；不宣称控制台零错误，不隐藏或禁用补全绕过它。夹具Windows默认CRLF假设已用显式LF初始化修正。

详见 `docs/code-lite-code-action-resources-2026-11-20.md`。生产构建/实际Worker结果随后追加。上述Monaco问题、资源完整预览/整体撤销、Notebook/Snippet、Typst完整编译字体、更多Node/vscode/MCP、独立扩展分发及AndroidAPK/真机继续留在目标中。未提交或部署，持续目标保持active。

最终SPA生产构建exit0（`.action-resources-build.log`），三个实际压缩Worker检查全部exit0：原01–06脚本与唯一QuickJS WASM、异步fs/资源操作的native返回/实际字节一致性、角色搜索和写作计数（`.action-resources-script-worker.log`、`.action-resources-role-worker.log`、`.action-resources-count-worker.log`）。构建保留既有Node分支externalize、浏览器支持数据与大chunk提示。没有追加源代码变更，因此不重复已通过803项的全量回归。本批完成验证，持续目标继续active；Monaco内部错误及其他剩余能力没有标记完成。

### 后续批次：修复 Monaco 联合撤销的内容批次

上一轮为progress；继续同一目标并修复真实验收暴露的问题。Monaco0.55.1延迟事件拼接正文与EOL的顺序批次，内联补全却按同时编辑转换，导致StringEdit范围重叠。利用事件已有detailedReasonsChangeLengths，在每批内保留原逆序规则，再通过Monaco自身compose合成；不屏蔽错误、不关闭补全、不拆成两次撤销。该修复属于Lite Editor，不另造ANH Lite规则或工程格式。

依赖补丁持久保存到patches/monaco-editor+0.55.1.patch，固定Monaco0.55.1，build:compat先自动patch-package --error-on-fail覆盖安装/开发/测试/生产。独立官方原包应用补丁后与当前安装源码一致。生成补丁时Windows临时清理EBUSY不影响已生成的补丁；使用相对patch目录的独立重放已通过。检查最新registry0.57.0仍有同样未分组消费者，没有盲目升级替代修复。

新增5项转换器/真实StringEdit回归，原路径复现错误，修复后覆盖Unicode、同位置插入、增删长度、连续批次与两方向EOL。最终完整回归 **80文件、808项通过**（`.monaco-batches-all-tests.log`），无跳过失败或放宽超时；Lite vue-tsc、本批测试/夹具lint通过（`.monaco-batches-types-final.log`、`.monaco-batches-tools-lint.log`）。浏览器真实Ctrl+.、Ctrl+Z/Ctrl+Y/再次Ctrl+Z、内联补全提供器请求、未保存灵感/资源顺序/双分屏/UUID/实际保存/JSONC全部通过，最终warning/error为0，截图父目录 `.monaco-batches-browser-final.jpg`。

详细原因与边界见 `docs/code-lite-monaco-content-batches-2026-11-20.md`。完整源码lint/生产构建/实际Worker结果随后追加。本批无Code所属源代码变更，没有提交或部署；资源整体预览/撤销、Notebook/Snippet、Explorer新建目录事件、Typst完整编译/字体、更多脚本Node/vscode/MCP、独立分发及AndroidAPK/真机继续保留。持续目标保持active。

最终完整源码lint exit0（`.monaco-batches-full-lint.log`），SPA生产构建exit0（`.monaco-batches-build.log`），实际压缩资产包含按详细批次长度调用的Monaco补全消费者。三个实际生产Worker执行全部exit0：原01–06脚本和唯一emitted QuickJS WASM、异步fs/资源操作的native返回/字节、角色搜索与长文计数（`.monaco-batches-script-worker.log`、`.monaco-batches-role-worker.log`、`.monaco-batches-count-worker.log`）。既有Node分支externalize/浏览器支持数据/大chunk提示保留。本批修复与验证完成，目标继续active；开发服务留在9001（会话23800，`.monaco-batches-dev.log`），用户9000服务未操作。


### 后续批次：Explorer 目录手势与 Code 追踪忽略策略

继续同一 active 目标。FileExplorer 新建文件/目录统一进入标准文件手势，目录新增 willCreate/waitUntil/didCreate、会话保护和既有恢复事务。Fs.mkdir 可选 exclusive，原生成功后才认领目录；竞争写入不删除外部目录，外部加入子文件后失败则保留内容和恢复证据。ANH Lite 原 Code 目录元数据/UUID 与正文接续，重命名保留，复制已跟踪目录独立；通用平台事务仍归 Lite Editor。

Code 原 ignoreUtils 判断完整抽至 Code 所属 compat-core/ignorePolicy，原生 Code 包装层和 Lite 同时复用，不另造规则。新目录身份遵循 Git/FT/internal/reference 规则而不受 WC 统计忽略干扰，规则文件每次手势重读；既有文件/复制文件的较窄追踪策略暂未整体替换。实际 Code JSON/SQLite 两种后端与原生 IgnoreUtils/CombinedIgnoreParser 对照的目录定向25项通过（.directory-gestures-policy-tests.log）。

真实 OPFS 双 Monaco 通过实际中文未保存输入、新建目录标准事件及引用编辑、正文移入/目录重命名、原 UUID/模型/两标签页/dirty 接续、新路径实际保存、复制独立身份/删除及 JSONC 注释保留；原始 workspace.fs.createDirectory 不冒充手势事件。最终 warning/error 为0，截图父目录 .directory-gestures-browser-final.jpg。夹具调用与 Explorer 相同导出入口，没有直接点击完整 Explorer 组件。

Lite vue-tsc、完整源码 lint、本批测试/浏览器夹具 lint、Code 完整 TypeScript 和共享代码 scoped lint 全部 exit0（.directory-gestures-types-final.log、.directory-gestures-full-lint.log、.directory-gestures-tools-lint-final.log、.directory-gestures-code-types.log、.directory-gestures-code-lint.log）。SPA生产构建及三个实际 Worker 全部exit0（.directory-gestures-build.log、.directory-gestures-script-worker.log、.directory-gestures-role-worker.log、.directory-gestures-count-worker.log）。

首次全量测试与生产构建并发时出现4项5000ms超时（包括既有批注/脚本文件系统及本批目录用例），并触发超时后的临时目录清理错误；保留首次日志 .directory-gestures-all-tests.log，没有放宽超时/断言或跳过失败用例。待构建结束后以 maxWorkers=2 独立重跑完整测试，最终结果随后追加。

详细范围及限制见 docs/code-lite-directory-gestures-2026-11-20.md：Web 无原子 exclusive mkdir，未知归属目录不自动删除，本批未执行 Android APK/真机/输入法/原生Git新验收。资源整体预览/撤销、Notebook/Snippet、Typst编译字体、更多Node/vscode/MCP、独立扩展分发继续留在目标中。无提交或部署，目标保持active。


最终独立全量回归 **80文件、819项通过**，增加11项（.directory-gestures-all-tests-final.log），maxWorkers=2、原5000ms超时与全部断言保持；此前超时的批注/脚本文件系统/目录测试均在完整回归中通过。CodeWorkspace159项、文件事务25项、脚本文件系统25项、批注存储20项全部通过。生产构建、实际Worker、类型及lint结果如上，无后续源码修改需要重跑。补充 Code compat-core README 的共享忽略策略说明。开发服务仍在9001，未操作用户9000服务。本批为progress，持续目标继续active；没有提交或部署。


### 后续批次：完整资源规则与可卸载的保存参与者

上一批为progress，继续同一active目标。自动新建文件/目录、复制发现和自动保存接入Code原ignorePolicy/portableIgnore，不再使用Lite独有md/markdown/txt追踪正则。支持Code实际默认资源列表和参考扩展名过滤，复制对目标路径判断，原始字节保留，未追踪目录也按Code规则发现身份；每个复制事务只读一次规则。显式已有身份类型接续与批注/写作统计请求保持独立，不把基础FileTracker过滤冒充所有显式入口。

Lite Editor新增通用workspaceSaveParticipants，移除fileSaver直接调用ANH数据库/统计的实现；ANH Lite的documentSave由扩展贡献挂载/卸载。请求时捕获编辑快照；每次注册有独立身份，排队卸载重挂不能复活旧回调，执行中卸载在数据库提交前取消，已保存正文保留并报告身份更新取消。无参与者时普通正文可保存而不创建ANH数据库。通用路径换算移至workspacePaths、旧导出继续兼容；元数据使用Code工厂，小写扩展名并保留原UUID/未知字段。store的写作记录仍连接ANH，尚未宣称独立发布包完成。

新增7项，最终完整回归 **80文件、826项通过**（.tracking-policy-all-tests.log），maxWorkers=2、原默认超时/全部断言保持。两种原JSONShardedBackend/SQLiteBackend重开资源身份；定向文件事务/脚本文件系统/保存/保存安全65项通过（.tracking-policy-focused-complete.log）。最终仅改旧storage mock的Promise写法修复lint，保存10项再次通过（.tracking-policy-save-final.log）。最初定向测试暴露Node测试未提供storage适配与未安装manifest时参考扩展默认[]，已分别补齐测试宿主和显式原设置；不更改Code规则绕过失败。

真实OPFS/双Monaco浏览器实际中文输入、保存身份、JSON5/OJSON5创建复制和Git/FT/reference排除均通过；卸载保存参与者后再次实际输入、正文实际落盘且数据库快照不变，重挂后原UUID/模型/双分屏保留、SHA-256与正文一致、JSONC注释保留。最终warning/error为0，截图父目录.tracking-policy-browser-final.jpg。夹具显式挂载/卸载保存参与者，未据此宣称完整生产扩展卸载UI验收；初始相对脚本URL加载失败修正为项目绝对模块URL后完成验收。

Lite vue-tsc（.tracking-policy-types-complete.log、.tracking-policy-types-browser.log）、完整源码lint（.tracking-policy-full-lint.log）、本批测试/浏览器夹具lint（.tracking-policy-tools-lint-final.log）均exit0。最初使用原后端typeof import把Code原生源码拉进Lite更严格的test编译，已使用原共享IDatabaseBackend/DatabaseConfig构造接口描述实际动态导入，不修改原生Code去迎合宿主类型选项。Code仅更新compat-core README的实际共享范围。

最终SPA生产构建exit0（.tracking-policy-build.log），三个实际压缩Worker全部exit0：原01–06脚本/唯一QuickJS WASM/native返回与字节、角色搜索、写作计数（.tracking-policy-script-worker.log、.tracking-policy-role-worker.log、.tracking-policy-count-worker.log）。构建保留既有Node外部模块/浏览器支持数据/大chunk提示。

详细实现/范围见docs/code-lite-tracking-policy-save-2026-11-20.md及compatibility第69节。开发服务仍为9001，用户9000服务未操作。无提交/部署，本批无AndroidAPK/真机/输入法/原生Git新验收。资源整体预览/撤销、Notebook/Snippet、Typst完整编译字体、更多Node/vscode/MCP、独立扩展分发和通用store写作记录职责继续留在目标中。目标保持active，本批为progress。

### 后续批次：通用文档事件与可卸载的 ANH 写作记录

继续同一 active 目标。workspace store 移除对 ANH 写作计数/清理函数的直接调用，发布正文变化前与规范文档最终关闭事件；FileExplorer 路径换算直接引用通用 workspacePaths。ANH Lite 的 writingActivityRecorder 承接原队列和计时器，复用 Code 原 StableWritingCounter、设置、会话与持久化规则，旧 fileTracking 导出兼容保留。同根重复注册共享一组订阅并引用计数，工作区捕获和特殊资源过滤归扩展；最后释放清理计数器，但保留受管理会话的已捕获增量供原控制器最终排空。生产 boot 随贡献生命周期注册，独立编辑不生成 ANH 队列，重新挂载基于当前正文而不补记间隔。

新增8项，最终完整回归 **81文件、834项通过**（`.activity-bridge-all-tests-final.log`，97.07s），maxWorkers=2、默认超时和断言保持。较早完整833项也通过（`.activity-bridge-all-tests.log`）；最终新增原manifest回归后的定向14项通过（`.activity-bridge-defaults-tests.log`），随后完整834项确认。覆盖重复挂载/分屏/IME、最后关闭与会话排空、卸载重挂、捕获根路由、特殊资源、两种JSON/SQLite实际宿主及默认粘贴设置。

真实OPFS/双Monaco直接运行Code原registerLiteWritingStats与实际宿主。第一次输入含额外换行时正文净增6/新增统计5，诊断确认8个原始事件全部允许；Code manifest旧includePaste默认false覆盖新选项，换行贡献的1按原规则扣除，不是事件丢失。保留原规则，增加默认5/显式开启后6的回归。正式浏览器流程直接输入不带额外换行的中文：首次6、关闭一屏保留原模型、原控制器卸载收尾、间隔正文实际保存且DB快照不变、重新挂载跳过间隔、原UUID保留、恢复6、最终累计12/队列排空/JSONC注释保留。最终warning/error为0，截图父目录`.activity-bridge-browser-final.jpg`。夹具直接安装卸载贡献及原控制器，没有宣称完整生产卸载UI或Android真机验收。

最终Lite vue-tsc（`.activity-bridge-types-final2.log`）、完整源码lint（`.activity-bridge-full-lint.log`）、本批测试/浏览器夹具lint（`.activity-bridge-tools-lint-final2.log`）全部exit0。最终SPA生产构建exit0（`.activity-bridge-build.log`），三个实际压缩Worker全部exit0（`.activity-bridge-script-worker.log`、`.activity-bridge-role-worker.log`、`.activity-bridge-count-worker.log`）：原01–06脚本/唯一QuickJS WASM/native返回和字节、角色搜索、长文计数。无本批Code所属源码修改，既有构建外部模块/浏览器数据/大chunk提示保留。

详细实现见docs/code-lite-writing-activity-bridge-2026-11-20.md及compatibility第70节。开发服务仍9001（会话23800），用户9000服务未操作。没有提交或部署；AndroidAPK/真机/软键盘/原生Git未新增验收。独立包分发、资源整体预览/撤销、Notebook/Snippet、Typst完整编译字体和更多Node/vscode/MCP继续保留。该批是progress，持续目标保持active。

### 后续批次：原生片段与 Code 原定义补全

继续同一active目标。Lite Editor新增TextEditor.insertSnippet及显式模板editor.action.insertSnippet，委托Monaco原snippetController2处理占位符/镜像/Tab/转换/撤销，支持当前或显式多位置/范围及选项。命令绑定所属标签；剪贴板异步读取前捕获不可变输入，返回后重查工作区/精确标签/模型版本/光标/只读资格，迟到输入拒绝。命名片段注册库尚未接通，缺少显式模板明确报错。

稳定内部模型URI保留，固定Monaco0.55.1补丁新增WeakMap资源变量解析入口并支持释放，monacoDocuments查询当前规范文档的文件名/目录/完整相对路径/工作区名称目录。重命名不替换模型或撤销栈；变量转换仍由原TextMate parser完成。根目录、Windows盘符、点文件与仅句柄工程有回归。官方原包独立重放整个补丁，三个修改文件与安装源码逐字节一致（.snippets-patch-replay.log）。

ANH Lite可移植扩展入口直接注册Code原registerDefCompletions，复用六个中英文声明片段；共享原提供器增加声明上下文与完整&前缀范围。初接入暴露无条件Def片段污染既有角色/Wiki补全，修正共享源码，无匹配返回undefined，原CodeWorkspace159项断言保持。

新增14项，最终全量 **83文件、848项通过**（.snippets-all-tests-final.log，101.74s，maxWorkers=2，原默认超时/断言保持）。定向4文件211项通过。Lite最终vue-tsc（.snippets-types-complete.log）、完整源码lint（.snippets-full-lint.log）、本批测试/夹具lint（.snippets-tools-lint-final.log）、Code完整TypeScript（.snippets-code-types-final.log）及共享源码scoped lint（.snippets-code-lint-fixed.log）均exit0。

真实OPFS/双Monaco直接调用标准命令，实际Ctrl+Z一次恢复，再插入并输入莉莉/Tab/剧场/Tab，验证镜像与分屏同步。未保存正文重命名后调用TextEditor.insertSnippet得到新文件名/相对路径/工作区名，实际输入&D选择原Title片段并填章节标题。最终实际落盘与正文一致、原UUID/模型/JSONC注释保留。最终源码完整重验warning/error为0，截图.snippets-browser-final.jpg。早期验收误在菜单点击已接受后再按回车，断言拒绝标题换行；撤销修正后成功，最终完整重验无此多余输入。

最终SPA生产构建exit0（.snippets-build.log），三个实际压缩Worker全部exit0（.snippets-script-worker.log、.snippets-role-worker.log、.snippets-count-worker.log）：原01–06脚本/唯一QuickJS WASM/native返回与字节、角色搜索、写作计数。既有Node适配器externalize/浏览器支持数据/大chunk提示保留。开发服务仍9001，用户9000服务未操作。

详见docs/code-lite-snippets-2026-11-20.md及compatibility第71节。WorkspaceEdit的SnippetTextEdit/NotebookEdit、命名片段库、资源整体预览/撤销、独立扩展分发、更多Node/vscode/MCP、Typst完整编译字体继续保留；本批没有AndroidAPK/真机/输入法新增验收。未提交或部署，该批为progress，持续目标保持active。

### 后续批次：通用组锁与 Code 原智能分屏锁

继续同一active目标，上一批为progress。Lite Editor新增每组锁按钮/菜单及标准workbench lockEditorGroup/unlockEditorGroup/toggleEditorGroupLock/focusGroup，命令绑定来源标签的组。默认文件树打开、showTextDocument、openWith和新面板路由避开锁定组，优先未锁定组，必要时拆出空组；明确分组/列号、已有标签、拖拽继续按指定位置执行，锁不改变正文只读属性。

通用组锁按稳定对象和单调版本提供自动锁凭据，重复同值的手动操作也使旧凭据失效；清理不移动焦点，不解开后续手动锁。工程切换清理自动锁且永久退休旧凭据，离开再返回同一根也不能恢复。手动锁保存在设备原布局状态，自动锁不序列化为永久手动锁，无ANH工程/数据库新格式。

ANH Lite直接运行Code原SmartTabGroupLockManager和SmartTabGroupLockStatusBar，原manifest配置及内置/自定义视图、scheme、角色编辑器排除规则共用。共享原类增加可选目标锁宿主，Code原生默认仍使用串行内置命令并恢复原焦点；Lite通过通用凭据取得锁。修复原逻辑只在初始启用时订阅、禁用不清理、仅活动组维护、按数组下标认组、延迟锁返回后卸载泄漏等问题；状态栏监听实际异步状态变化。可移植扩展入口等待原控制器初始化，旧工程集成测试同步改为await。

新增11项，全量 **84文件、859项通过**（.group-lock-all-tests-final.log，94.85s，maxWorkers=2，原默认超时/断言保持）。此前858项也完整通过。新增命令聚焦测试暴露旧Monaco测试桩缺少真实focus方法，补齐桩而没有修改生产focus行为或弱化断言。最初新测试缺少Pinia及读取异步TabGroups过早，补齐真实宿主与nextTick等待后通过；原CodeWorkspace159项完整通过。

Lite vue-tsc（.group-lock-types-complete.log）、完整源码lint（.group-lock-full-lint.log）、本批测试/夹具/命令lint（.group-lock-tools-lint-complete.log）均exit0；Code完整TypeScript与scoped lint初版通过。第一次生产构建exit0（.group-lock-build.log），但暴露共享类引用Lite不提供的Notebook/Diff静态导出警告；改为Reflect可选构造器查询及普通输入回退，没有导出虚假Notebook能力。之后共享管理器/标准命令2文件51项通过（.group-lock-final-guard-tests.log），最终Code类型/lint和生产构建随后追加。

真实OPFS/Monaco/Webview验收原Code控制器锁定专用预览，普通打开正文进入另一组；实际输入手机记录灵感，卸载/重挂后原模型/dirty/焦点保留，后台预览再次锁定；标准命令同值手动接管锁后卸载，手动锁保留，正文实际保存且原UUID/JSONC注释一致。最终完整刷新流程20:38:45Z之后无新增warning/error；旧开发HMR在20:35:41Z捕获两条Monaco restoreViewState Canceled错误，保留.group-lock-console-final.json中的全部原始记录，不以过滤后的零新增冒充整个标签从未出错。HMR取消现象本批未修复。截图.group-lock-browser-final.jpg。

原生Code命令回退的公开API不提供手动锁所有权，本批版本化接管保护是Lite宿主能力，不能宣称原生端也获得同等检测。夹具直接安装卸载本贡献，未宣称完整生产卸载UI验收。开发服务仍9001（会话23800），未操作用户9000服务。详见docs/code-lite-smart-group-lock-2026-11-20.md及compatibility第72节。

AndroidAPK/真机/输入法、独立扩展分发、Notebook/Snippet WorkspaceEdit、资源整体预览/撤销、命名片段库、完整Typst编译字体、更多Node/vscode/MCP与HMR恢复取消问题继续留在原目标中。没有提交或部署，本批为progress，持续目标保持active。

最终Code完整TypeScript（.group-lock-code-types-final.log）与scoped lint（.group-lock-code-lint-final.log）再次exit0。最终SPA生产构建exit0（.group-lock-build-final.log），已确认没有Notebook/Diff缺失导出警告，既有Node适配器externalize/浏览器支持数据/大chunk提示保留。三个实际压缩Worker均exit0（.group-lock-script-worker.log、.group-lock-role-worker.log、.group-lock-count-worker.log）：原01–06脚本/唯一QuickJS WASM/native返回与字节、角色搜索、长文计数。最终源码另开干净浏览器标签完整重复正文输入/重载/手动锁接管/实际保存流程，全部warning/error为0（.group-lock-clean-console-final.json），最终截图.group-lock-browser-final.jpg已更新；此前HMR原始日志完整保留。本批验证完成，持续目标仍active。

### 后续批次：原 Code 处理器文档保存

继续同一active目标。研究原mcp/runtimeEnhanced、scriptExtensions和脚本文档后，保持ctx.activeDoc摘要及input.doc真实文档的区别；不发明ctx.vscode或把摘要冒充可编辑文档。Code所属scriptDocumentSnapshot提供createScriptDocumentSaveSession与可刷新读取快照；新增原样07-save-document-processor.js，同一份源码在native Code注册表、QuickJS、真实浏览器和生产Worker执行。

Lite Editor新增按pending invocation限定的保存消息/handle与通用内部saveCodeTextDocument守卫，真实TextDocument/函数留在宿主。ANH Lite为本次处理器绑定真实文档及Code序列化基线，版本/文字/URI/文件名/关闭/工程世代重查；旧文档对象不能保存后续文档。保存串行并刷新读取状态/dirty/version，false不冒充成功。fileSaver可选guard在mutation gate排队结束、物理写入前重查，现有ANH保存参与者继续维护原JSON/SQLite/UUID/统计。

新增10项，完整回归 **85文件、869项通过**，112.55s，maxWorkers=2，原默认超时与断言保持（.script-document-all-tests.log）。首次生产检查暴露共享ESM的codePrimitives导入无扩展名，已在Code所属源码补.js并重建；最终定向4文件65项再通过（.script-document-last-tests.log）。Lite最终vue-tsc、完整源码lint、本批测试/夹具/产物工具lint、Code完整TypeScript和scoped lint均exit0（.script-document-types-final.log、.script-document-full-lint-final.log、.script-document-tools-lint-final.log、.script-document-code-types-final.log、.script-document-code-lint-final.log）。早期unbound-method/夹具类型错误修复后重验，失败日志保留。

实际OPFS/Worker/双Monaco在JSON、SQLite分别通过：手工输入手机灵感，原样07调用input.doc.save，核对保存返回/快照刷新/实际磁盘/模型/Code UUID/JSONC。通过真实保存参与者准备信号观察已进入队列的保存，卸载脚本后释放gate，未写盘且未保存灵感保留。最终warning/error=[]（.script-document-browser-console.json），截图.script-document-browser-final.jpg。早期夹具微任务轮询导致临时页面阻塞，改为进入信号后在独立最终页面验收；未当作产品已通过的旧页面结果。

最终SPA生产构建exit0（.script-document-build-final.log），三个实际压缩Worker全部exit0（.script-document-worker-final.log、.script-document-role-worker-final.log、.script-document-count-worker-final.log）。原01–07/唯一emitted QuickJS WASM/真实异步FS与资源事务/文档保存的native返回和实际字节继续匹配，角色搜索与长文计数通过。既有Node适配分支externalize/浏览器支持数据/大chunk提示保留。开发服务仍9001，用户9000未操作。

边界：读取为快照，在save后刷新；原生Code可保存最新对象而Lite对过期隔离快照额外拒绝。只能取消尚未开始的排队物理写入，已开始的底层I/O不承诺回滚。任意脚本编辑正文、完整Node/path/os/env/MCP、任意vscode import、独立扩展分发、命名片段库、Notebook/Snippet WorkspaceEdit、资源整体预览/撤销、Typst完整编译字体、Android APK/真机/输入法及HMR恢复取消问题仍在原长期目标中。详见docs/code-lite-script-document-save-2026-11-20.md及兼容性第73节；没有提交或部署，该批为progress，持续目标保持active。

### 后续批次：Code 原声明片段与工程片段

继续同一active目标。Code所属compat-core新增片段格式归一化和完整前缀匹配，生成器从原manifest及def-md/def-txt文件生成声明和原文。ANH Lite仅提供原资源，Lite Editor通用registry处理声明生命周期、工程 `.vscode/*.code-snippets` JSONC/缓存/监听、按名称和无参数选择器标准命令、SnippetString补全。工程文件不重写，无新增Lite格式；异步期间原文档/版本/URI/语言/选择区/工程/来源世代重查。停用不删除声明，注销退休来源；修复旧source二次释放误删同ID新source。

新增17项，最终全量 **86文件、886项通过**，106.21s，maxWorkers=2，原默认超时和断言保持（.named-snippets-all-tests-final.log）。首轮885通过1失败暴露重复释放错误，修正后全量通过；旧日志保留。Code完整TypeScript/scoped lint、Lite最终vue-tsc/完整源码lint/最终改动及工具lint均exit0。最终SPA生产构建与原01–07脚本/QuickJS WASM/角色/计数三个实际Worker全部exit0，日志前缀.named-snippets。

真实OPFS/双Monaco验收原扩展未激活时声明可用、按名称原Title片段、实际第一章/Tab、工程选择器莉莉/Tab/走廊/Tab、真实文件写入自动刷新后mylg补全及小雨/Tab/车站/Tab。激活停用保留/注销释放、最终保存真实字节、原UUID/模型/标签/设置及片段JSONC注释通过。最终干净标签warning/error=[]，截图.named-snippets-browser-final.jpg，日志.named-snippets-browser-console.json。初轮旧CJS预打包缺少新函数，备份旧工作区deps缓存并重启任务9001服务后独立标签验收；原失败记录.named-snippets-browser-stale-cache.json保留，用户9000进程未操作。当前开发会话53065，日志.named-snippets-dev-final.log。

新增浏览器验证JSON，既有JSON/SQLite全量回归通过，未冒充本批重做SQLite手动流程。设备全局片段管理、完整fuzzy/tab-completion/文件模板命令、独立扩展分发、更多Node/vscode/MCP、SnippetTextEdit/NotebookEdit、资源整体预览/撤销、完整Typst编译字体、Android APK/真机/输入法及HMR取消仍保留。详见docs/code-lite-named-snippets-2026-11-20.md及兼容性第74节；无提交/部署，本批progress，长期目标保持active。

### 后续批次：原声明快捷键与智能回车命令

继续同一active目标，上一批为progress。生成器提取Code原manifest的两条keybindings，Code所属compat-core提供平台覆盖/按键及双键组合解析。Lite Editor各Monaco编辑器通过公共addAction安装原when及命令enablement，实际建议列表/只读/多选择区/Vim上下文仍由Monaco维护，扩展setContext与config按源编辑器同步。原Enter调用Code原smartEnterImpl，Ctrl+Alt+I调用原quickSettings；旧Lite物理Enter快捷绑定删除，移动端保留真实beforeinput并查询同一实际动作条件。

声明在扩展注册时可用、停用后保留、注销释放；无命令不安装/不吞键。稳定editorInstanceId路由，内部guarded命令在排队及异步配置读取后检查原编辑器/工作区世代和贡献/条件，工作区离开再返回或同uid重开编辑器不复活请求。移动辅助在ANH卸载后不再段落/配对/延迟IME改写，纯Lite编辑回退原语言行为。原contextKeys读取当前文档设置，可移植入口管理anh.enabled生命周期。

全量 **87文件、900项通过**，109.86s，maxWorkers=2，原默认超时/断言保持（.keybindings-all-tests-final.log）。真实Windows浏览器暴露首个无换行段落的LF计划与CRLF模型光标偏移问题，修正Code所属planTypesetEnter，可选模型EOL仅用于尚无换行正文；两端原命令/移动适配传入真实EOL。新增2项后相关4文件71项通过（.keybindings-crlf-tests.log），未将定向结果称为902项全量。Code最终完整TypeScript/scoped lint、Lite vue-tsc/完整源码lint/最终源码测试夹具lint均exit0，日志前缀.keybindings。

实际OPFS/双Monaco验证原manifest/原智能回车及CRLF光标末尾、Ctrl+Z一次撤销、Ctrl+Alt+I打开原快速设置并写段间空行2、Ctrl+K/Ctrl+I组合键原args及来源标签、停用声明保留但仅原生换行、重挂后新设置切段、最终实际磁盘/Code UUID/原模型/JSONC注释和未知字段，注销释放。最终完整刷新流程warning/error=[]（.keybindings-browser-console.json），截图.keybindings-browser-final.jpg。早期fixture假定LF揭示Core问题；另一处无空格字符串检查误判合法JSONC格式化，改为解析字段值及保留原注释，完整重验通过。无产品保存断言放宽。专用开发9001会话2590，日志.keybindings-dev.log；旧依赖缓存在工作区内备份，用户9000进程未操作。

最初生产构建因旧fixture参数类型错误exit1；修正后重建又为补充移动when保护主动停止，不能计作通过。最终生产构建/Worker结果另追加。详细接口、证据和边界见docs/code-lite-keybindings-2026-11-20.md及兼容性75节。用户keybindings.json管理/任意全局面板/扫描码/更长组合、独立ANH Lite分发、更多Node/vscode/MCP、SnippetTextEdit/NotebookEdit、资源整体预览/撤销、完整Typst编译字体、Android APK/真机/输入法和HMR取消继续保留；本批无提交/部署，持续目标保持active。

最终SPA生产构建exit0（.keybindings-build-verified.log），三个实际生产Worker全部exit0（.keybindings-script-worker.log、.keybindings-role-worker.log、.keybindings-count-worker.log）：原01–07/唯一emitted QuickJS WASM/文档读写保存及异步资源事务的native返回与字节、角色搜索和长文计数保持。最终源码/测试/夹具lint exit0（.keybindings-final-source-lint.log），Code本批文件git diff --check通过；既有Node分支externalize/浏览器支持数据/大chunk提示保留。本批验证完成，仍为progress，目标保持active，没有提交或部署。


### 后续批次：原批量导出、文本事务资格与通用 Webview 主题

继续同一active目标。Code原batchExport控制器抽为commands/portableBatchExport，native入口保留原目录对话框/Typst模板、脚本渲染器、编译器和临时目录。ANH Lite通过同一个原HTML/原排序器/原Markdown及Obsidian解析器实现真实TXT批量导出，不拷贝或另造规则。普通vscode.workspace.fs承担异步读取；Lite输出通过已有文本事务，增加可选贡献有效性检查并深入实际发布阶段，避免卸载后排队写入。首根工作区/输出目录/已保存源版本及旧text块规则/平台限额明确记录。

共享控制器补齐选择和目录资格、平铺重名/所选源覆盖、目标基线与覆盖确认、dirty保护、部分失败进度、关闭/卸载/工作区生命周期。Lite编译格式禁用且宿主拒绝伪造请求，未伪造PDF能力。真实面板暴露隔离iframe缺少CSS变量导致黑字，修复放到Lite Editor通用Webview层；复制真实宿主变量、字体和标准深浅类，受令牌保护的内部主题消息保持现有脚本页面/表单/状态且不交给扩展。

新增20项，最终全量 **88文件、922项通过**（.batch-export-all-tests-final.log，104.24s，maxWorkers=2），此前920项全量和最终定向178/28项通过。Code完整TypeScript/scoped lint exit0；Lite vue-tsc与完整源码及本批测试/夹具lint exit0，日志前缀.batch-export。早期测试桩的Windows盘符和Obsidian选项、JSDOM消息源类型已修正。浏览器一次过早切工程正确取消正在保存的验收任务；夹具新增操作互斥，按顺序完整复验，无放宽生产保护。

最终真实OPFS/Monaco/原面板对JSON和SQLite均验证两章导出、原解析结果/CRLF/emoji/Wiki、源字节不变、未保存灵感与随后真实保存/Code UUID/JSONC，深浅主题切换保留目录/选择。390×844根宽度和scrollWidth均390px；最终warning/error=[]，截图.batch-export-desktop.jpg、.batch-export-mobile.jpg、.batch-export-light-theme.jpg，日志.batch-export-browser-console.json。专用开发9002会话92686（.batch-export-dev-final.log）；9001当时被占用，旧自建首次开发会话9465已停止，用户9000未操作。依赖缓存工作区内备份保留。

生产构建和实际Worker检查结果随后追加。详细实现/边界见docs/code-lite-batch-export-2026-11-20.md和兼容性76节。完整Typst编译字体/独立扩展分发/更多Node-vscode-MCP/Notebook与SnippetTextEdit/资源整体预览撤销/全局用户片段及键位管理/Android APK真机权限输入法/HMR取消问题继续保留。本批progress，目标保持active，没有提交或部署。


最终审查补齐旧面板关闭后错误回调的归属检查，取消/监听错误不能污染新面板。原16项导出测试增加关闭后立即重开、无迟到错误断言，与12项Webview共28项再次通过（.batch-export-final-guard-tests.log）。Code最终类型/scoped lint及Lite完整源码/本批测试lint再次exit0。最初生产构建为此修正主动停止（.batch-export-build.log），不能计作成功；最终构建使用已完成的build:compat产物后执行quasar build（.batch-export-build-verified.log），结果另追加。


最终SPA生产构建exit0（.batch-export-build-verified.log），已完成的build:compat也exit0（.batch-export-compat-final.log）。三个实际生产Worker均exit0（.batch-export-script-worker.log、.batch-export-role-worker.log、.batch-export-count-worker.log）：原01–07脚本、emitted QuickJS WASM与native返回/真实文件字节、文档保存及资源事务、角色搜索和长文计数保持。既有Node分支externalize/浏览器数据/大chunk提示保留。最终本批tracked文件git diff --check通过。本批验证完成，仍是progress；没有提交/部署，原完整持续目标保持active。

### 后续批次：原客户端 LLM 与选区翻译

继续同一 active 目标。Code原typoClientLLM的供应商预设/配置/翻译prompt和纠错合约抽为原仓库portableClientLLM，Code native最薄包装保持原导出及detector/姓名生成调用。portableTranslation从原typoService抽原目标/结果picker与动作，Lite仅在ANH上下文注册真实原命令和停止命令，原prompt资源直接打包。日志增加实例生命周期，标准编辑器/配置/状态栏/clipboard由既有Lite Editor实现提供。

两端修复false/0默认值、显式禁用思考参数、SSE多字节/CRLF/多行/EOF、DONE和reader清理、Gemini原生camelCase/thought布尔。真实AbortController覆盖超时/配置/卸载/工作区/停止，结果发布重查。选区翻译捕获文档/版本/URI/工程和选择区，期间写作或换标签不迟到替换，正常编辑一次撤销。完整扫描/角色抑制/诊断修复/UUID持久化与HTTP server仍未接Lite，不宣称stub是检测器。

初始38项新增通过；完整回归90文件960项，105.23s（.client-llm-all-tests.log）。随后native旧上下文配置归属审查修正，补4项native入口测试；相关3文件42项通过（.client-llm-native-final-tests.log，其后测试加载边界修复后.native-final-fixed-tests.log仍42项通过）。Code完整types/scoped lint通过（.client-llm-code-types-final-verified.log、.client-llm-code-lint-final-verified.log）。Lite先前types/full lint通过；新增native测试直接静态导入使浏览器类型图追踪整个Code主扩展而失败，第一次生产构建.client-llm-build-verified.log也因此exit1，未当作成功。测试改为Vitest运行时加载真实native模块，Code仍独立完整类型检查；最终Lite vue-tsc exit0（.client-llm-types-final-fixed.log），没有放宽配置或过滤生产类型错误。其后final生产构建和完整lint/Worker结果追加。

真实浏览器复用原9002，JSON/SQLite各自原Code工程OPFS、真实Monaco、原picker/状态栏/真实loopback SSE验证译文CRLF/emoji/EOF、实际Ctrl+Z、请求进入API后编辑手机灵感、迟到结果拒绝、正常save/Code UUID/JSONC与未知字段。手机390×844根/scrollWidth均390px；最终warning/error=[]（.client-llm-browser-console.json），截图.client-llm-translated-desktop.jpg、.client-llm-desktop.jpg、.client-llm-mobile.jpg。本次另起dev请求9002实际9006的会话46838和loopback9013会话94350已在验收后停止；未停止旧9002或用户9000。没有真实密钥/用户写作发送到外部供应商。

详见docs/code-lite-client-llm-2026-11-20.md及兼容性77节。原网络fetch/CORS/Android网络约束真实生效，未增加nativeHTTP/APK或真机验收。独立扩展分发/完整Typst编译字体/更多Node-vscode-MCP/Notebook与SnippetTextEdit/资源整体预览撤销/全局用户片段与键位管理/Android真机输入法/HMR取消问题继续保留。本批progress，原无限额目标保持active；无提交/部署。

本批最终生产构建exit0（.client-llm-build-final.log），最终compat构建exit0（.client-llm-compat-verified.log）；实际script/role/count三个生产Worker均exit0（.client-llm-script-worker.log、.client-llm-role-worker.log、.client-llm-count-worker.log），原01–07/QuickJS WASM/native结果和真实字节/保存与文件事务/角色与计数保持。最终Lite完整源码+全部本批测试/夹具/验收服务lint exit0（.client-llm-full-lint-verified.log）；原生测试加载接口补this:void后未禁用规则。两端完整types、Code scoped lint通过；首次因新增测试边界导致的类型和生产失败日志保留。既有Node externalize/浏览器数据/chunk警告保留。未提交/部署，APK/真机未新增验收；本批progress，原持续目标保持active。

### 后续批次：原完整错别字扫描、缓存与手动模式

继续同一 active 无限额目标。Code 原段落/句子/FNV/UTF-16 纠错定位、三种角色抑制、诊断 metadata、HTTP 协议、快速设置及 version1.0 UUID 缓存抽为原仓库共享模块；Code native 入口薄包装和 ANH Lite 接入同一服务。Lite Editor 提供通用标准 API，ANH Lite 读取原 JSON/SQLite tracker 身份和原角色索引，缓存发布走实际文本事务；没有增加 Lite 工程格式或伪造文档 UUID。

原扫描/重扫命令等待真实结果，分组并发有上限，干净段落复用，强制重扫删除旧错误。取消贯穿 fetch、部分/最终诊断和缓存发布；文档版本/关闭/停止/工程/卸载失效不迟到写盘。损坏/未来版本/错误 UUID/外部并发修改缓存保持原字节；首次扫描无 UUID 的内存结果在真实 tracker 可用后接续保存。HTTP 失败和缺少 corrections 的响应不再回退 batch 演示 stub 或缓存假干净结果。原快捷设置修复影子 guard、主菜单嵌套被互斥拒绝，以及异步清理返回后误清新工程的风险。

浏览器发现 Web URI fsPath 前导斜杠与原始 root.path 不一致，改走 workspace.asRelativePath；夹具初次错误地按文件 URI 查询 inmemory Monaco 标记，改为实际文档绑定模型查询，没有放宽真实标记断言。原角色来源通知在手动模式只重算缓存抑制；普通保存重载相同配置不再伪造 onDidChangeConfiguration，相同值/JSONC 注释/对象键顺序忽略，实际值和数组顺序变化仍广播。新增 ESM 入口列入已有宿主依赖预打包排除规则。

最终全量94文件1001项通过，105.39s、maxWorkers=2（.typo-scan-all-final.log）。初次995通过、2个旧文件事务测试5秒超时的失败日志保留；降低并发的999项全量及后续配置修正204项定向也通过。两端完整types、Code scoped lint、Lite完整源码和本批测试/夹具/验收服务lint全部exit0，日志后缀final-verified。compat构建exit0（.typo-scan-compat-verified.log）；首次生产构建为补充清理归属检查主动停止，.typo-scan-build-stopped.log不计成功，最终产物/Worker结果随后追加。

真实OPFS/Monaco/原CodeAction provider与loopback9014在JSON和SQLite分别验证原协议扫描、真实标记和UUID缓存、干净段落复用、Ctrl+.原「替换为: 附近」、真实Ctrl+Z一次撤销、请求进入服务后新增手机灵感、迟到取消、实际保存/原UUID/JSONC注释和未知字段、保存后不额外请求。390x844手机根宽/scrollWidth都390px，最终导航warning/error=[]，桌面和手机原嵌套模式菜单可用。截图.typo-scan-quickfix.jpg、.typo-scan-desktop.jpg、.typo-scan-mobile.jpg、.typo-scan-settings-mobile.jpg。任务专用开发9017会话39747和验收API9014会话94414已停止，未停止用户9000/旧9002。

报告docs/code-lite-typo-scan-2026-11-20.md和兼容性第78节。过期缓存是mtime/maxAgeDays延迟失效和成功扫描后替换，未保留旧后台全目录立即删除；原段落hash/快照复用保留，旧纯空白编辑专门调度捷径未单独保留。平台fetch/CORS/Android网络策略生效，未增加nativeHTTP、真实供应商逐项验收、实际VSCode Extension Host手动验收或Android APK/真机。独立扩展分发、完整Typst编译字体、更多Node/vscode/MCP、Notebook/SnippetTextEdit、资源整体预览撤销、全局片段/键位和真机输入法/HMR取消等继续保留。本批progress，原目标保持active；没有提交或部署。

最终SPA生产构建exit0，明确Build succeeded（.typo-scan-build-final.log）；随后顺序运行实际生产script/role/count三个Worker，全部exit0（.typo-scan-script-worker.log、.typo-scan-role-worker.log、.typo-scan-count-worker.log）。原01–07脚本/生产emitted QuickJS WASM/native返回与真实字节、文档保存和异步资源事务、角色NFC/扩展键/正则/词段过滤及长文/未保存缓冲区计数保持。既有Node externalize/浏览器数据/大chunk提示保留。两端最终完整types和lint、94文件1001项全量、JSON/SQLite真实浏览器及手机宽度验证完成；本批progress，原目标保持active，无提交/部署/APK或真机新增验收。

### 后续批次：原角色查询键生成、无损写回与通用进度

Code 原可选 LLM 生成提取为 portableLookupKeyGeneration，原 native wrapper 保留 Kuroshiro/Kuromoji 注入；Code 和 Lite 共用同一服务。原 batch 命令提取为 portableLookupKeyCommands，使用 Code 所属 LookupKeyDocument/RoleCardDocument 保留原结构、中文字段、角色 UUID、BOM、注释、Infinity/NaN/未知数据；Markdown 仅插入字段，修复同一位置插入导致新值串字段、围栏长度识别，拒绝未闭合围栏。Code 自己也调用共享命令，不另造 Lite 工程格式。

Lite Editor 增加真实标准 withProgress/ProgressLocation；通知可取消、可累积百分比，Window 使用状态栏，viewId/SourceControl 暂回退可见通知。ANH 适配器接原命令及角色卡片菜单，ANH 请求注册表使原 stopAllRequests 同时取消所有新 lookup 客户端及批量命令。版本/活动标签/根目录/关闭/卸载与取消资格贯穿 awaits 和实际编辑，一次 TextEditor.edit 可撤销；重复生成无变化。源会话失效仍明确拒绝，用户普通取消仍无变化。

新增4文件26项；最终全量98文件1027项通过，107.34s、maxWorkers=2（.lookup-keys-all-verified.log）。最初全量1026通过、1项原角色会话失效行为失败，已修正并先单独复验工作区162项，再最终全量通过。两端完整types、Code scoped lint、Lite完整源码和本批测试/浏览器夹具/验收服务lint exit0。报告docs/code-lite-lookup-keys-2026-11-20.md和兼容性79节；生产构建及实际Worker结果随后追加。

真实OPFS/Monaco/原多选候选在JSON和SQLite分别验证批量生成、原复杂OJSON5结构/注释/Infinity/角色UUID、实际Ctrl+Z一次精确还原、幂等、实际磁盘保存、Code文档UUID和JSONC原注释/未知设置。真实本地OpenAI-compatible请求进入服务后验证通知取消、停止全部、继续输入手机灵感、迟到结果拒绝与保存。390x844根宽/scrollWidth均390px，最终导航warning/error=[]；截图.lookup-keys-desktop.jpg、.lookup-keys-mobile.jpg、.lookup-keys-progress-mobile.jpg。任务专用dev9017与API9014，不停止用户9000/旧9002。

Lite本批不打包native日语字典，保留原本地转写与显式LLM推定；Code继续native字典注入。平台fetch/CORS与Android网络策略有效；无nativeHTTP/真实供应商/实际VSCode Extension Host手动运行或APK/真机新增验收。独立扩展分发、完整Typst编译字体、更多Node/vscode/MCP、Notebook/SnippetTextEdit、资源整体预览撤销、全局片段/键位和真机输入法/HMR取消等继续保留。本批progress，原无限额目标active；无提交/部署。

本批最终compat和SPA生产构建exit0，明确Build succeeded（.lookup-keys-build-final.log）；随后实际生产script/role/count三个Worker均exit0（.lookup-keys-script-worker.log、.lookup-keys-role-worker.log、.lookup-keys-count-worker.log）。原01–07脚本、生产emitted QuickJS WASM/native返回与真实字节、文档保存/资源事务、角色搜索/长文计数保持。任务专用dev9017会话59315与API9014会话3613已停止，用户9000/旧9002未动。本批tracked文件diff --check通过；Code全仓既有wordCountCore.ts EOF空行提示未改无关文件。两端完整types/lint、98文件1027项全量和真实双数据库/手机流程通过；本批progress，原持续目标active，无提交/部署或新增APK/真机验收。

### 后续批次：原数据库路径维护与写作汇总修复

继续同一 active 目标。Code 原路径恢复/冲突选择/修复计划/元数据恢复及写作汇总抽为原仓库 trackingMaintenance，Code 原生 DataManager 自身也调用；原三个维护命令抽为 portableTrackingMaintenance，ANH Lite 随扩展上下文注册。Lite Editor 只提供既有标准命令、文档与进度能力，ANH 适配器继续使用原 JSON/SQLite 事务和文件格式。

Lite 恢复旧桌面绝对根和 Windows 小写索引的实际大小写；歧义拒绝发布，缺失 JSON 分片用原 UUID/正文 SHA-256 恢复，不给已有文件重建身份。共享标题解析修正 CRLF，保留首个最高级标题。写作历史/里程碑/未知元数据及汇总字段保持；JSON 索引未知字段、SQLite 未知表和原 Code 后端重开均有验证。

同时发现并修正原生维护清理调用的身份删除隐患：新增只清理映射的 DataManager 入口，原维护命令改用它，保留旧显式身份删除 API。Code 自身回归验证原 UUID/历史/项目与文件汇总保留、过期映射/取消拒绝，以及旧根后缀恢复。两端检查 dirty 数据库文档，Lite 同时检查 store/Monaco，并在 SQLite 异步准备后、实际写入前再检查；切换工程、卸载和迟到确认不能继续旧命令。

最终完整 Lite 回归 **101 文件、1049 项通过**，111.53s、maxWorkers=2、原默认超时与断言保持（.tracking-maintenance-all-tests.log），新增3文件22项。Code 完整编译及核心/原 DataManager **19项通过**（.tracking-maintenance-code-compile-verified.log、.tracking-maintenance-code-tests-verified.log）；修正原写作汇总测试未 dispose manager 导致临时目录删除后定时写入的清理问题，最终无该 ENOENT。两端完整类型、Lite 完整源码/本批测试夹具 lint、Code 相关原文件 lint 全部通过。

真实 OPFS/双 Monaco 对 JSON/SQLite 分别实际输入手机灵感，运行原确认/进度命令，验证旧桌面根/实际大小写/原 UUID/历史/汇总/真实保存/双分屏/JSONC。JSON 数据库源码实际编辑后再次运行原命令，磁盘与未保存编辑保持；最终导航 warning/error=[]（.tracking-maintenance-browser-console.json）。390x844 根宽/scrollWidth 均390px；截图.tracking-maintenance-browser-final.jpg、.tracking-maintenance-dirty-browser.jpg、.tracking-maintenance-mobile.jpg。初次测试宿主平台误选/CRLF/JSON空格断言及夹具类型/分屏重置问题已修正并重验，失败日志保留。

最终 compat/SPA 生产构建 exit0，明确 Build succeeded（.tracking-maintenance-build.log）；实际 script/role/count 三个生产 Worker 全部 exit0（.tracking-maintenance-script-worker.log、.tracking-maintenance-role-worker.log、.tracking-maintenance-count-worker.log）。原01–07脚本/生产 QuickJS WASM/native返回和真实字节、文档保存/资源事务、角色搜索与长文计数保持。已有 Node externalize/浏览器数据/chunk 提示保留。

详见 docs/code-lite-tracking-maintenance-2026-11-20.md 和兼容性第80节。原生后端多步维护不承诺跨操作全局事务或已开始 I/O 的取消回滚；本批无 Android APK/真机/输入法/Git 新验收。独立扩展分发、更多 Node/vscode/MCP、Notebook/SnippetTextEdit、完整 Typst 编译字体、资源整体预览/撤销及全局片段/键位等继续保留。任务专用9018开发服务验收后停止，已有9004服务未操作。没有提交或部署，该批为 progress，原持续目标保持 active。

### 后续批次：Android 原生宿主和真实 Code 数据库往返

本批对既有移植建立 Android 运行证据，未另起移动端格式。发现并修复 MainActivity 在 bridge 构造之后才注册四个本地插件，以及 AllFilesPermission 缺少 @PluginMethod 导致接口不导出的实际问题。JGit 使用 Android JVM，增加 NIO desugaring 并用 canonical 目录边界检查替代主插件中的 toPath 依赖；SQLite 使用系统 API，物理 watcher 使用 FileObserver。Lite Editor 提供通用宿主，ANH Lite 沿用 Code Core/工程数据。

新增实际 Activity/bridge 和五项 instrumentation：本地插件导出、打包页面挂载及 JS → Java、JGit init/commit/push/clone/pull/脏内容保护、原 Code 创建 DB 的系统 SQLite 接续/旧快照拒绝/未知表列保留、递归新增目录和停止监听。Git 检查 Unicode/CRLF、JSONC 和 SQLite 二进制原字节。Gradle 测试资产从当前共享 schema/算法和原 Code SQLiteBackend 生成，不手抄 schema。

隔离 Android16/API36.1 x86_64 模拟器实际 OK (5 tests)，79.534s（.android-native-instrumentation.log）。拉回合成 DB 后，原 Code SQLiteBackend 重新打开并验证 UUID/桌面路径/写作历史/索引/项目和文件汇总及未知数据，通过（.android-native-code-roundtrip.log）。当前 Capacitor UI 构建和 sync 通过；先缓存8.14.4构建，再固定8.11.1/JDK21两包构建，BUILD SUCCESSFUL（.android-native-exact-assemble.log）。wrapper改同版本bin、官方SHA256和60s下载超时，原Code完整编译和四个脚本eslint通过。

新增 npm run build:android / test:android 及平台无关Gradle wrapper调用和二进制拉回核对脚本。临时镜像仅用于本地依赖下载且校验官方hash，不提交镜像配置或本机SDK/JDK路径；失败/中断日志保留。Gradle connected测试驱动下载等待中断，不计通过，真实运行来自固定版本APK的Android标准runner。专用模拟器5580在运行与DB拉回完成后关闭；未操作用户AVD/服务/工程。Android Lint后续结果追加。

详见 docs/code-lite-android-native-2026-11-20.md 与兼容性81节。debug APK本地生成，未提交/发布/部署；未新增物理手机/输入法、公网Git凭据、SAF Git/worktree或独立扩展分发验收。原持续目标保持active，本批为progress。

本批最终 Android Lint 固定8.11.1完整通过，BUILD SUCCESSFUL，0 errors / 15 warnings（.android-native-lint-online.log，app/build/reports/lint-results-debug）。最初离线缺Capacitor自身测试coroutines依赖，已补齐后重验；原图标/Manifest/未用资源与JGit jar两条TrustAllX509TrustManager提示保留，没有屏蔽检查。本批不把本地remote验收扩大称公网TLS/凭据已验收。debug APK SHA256 0575f9e6807680abb49a04b61a9e6fe6956921da7031b11225e4ea32033aff03，20,639,164字节；五项真实Android测试和Code原后端回读通过，专用模拟器已关闭。原目标保持active，未提交或部署。


### 后续批次：Code 完整数据库传输与 Lite 管理命令

完成 Code 所属 databaseTransfer.ts 和可移植数据库控制器；Lite 接入原 switchBackend/migrate/showStatus/healthCheck/compare 五命令，沿用原 JSON/SQLite、UUID/写作历史/汇总和 JSONC 工作区设置。迁移先重核对并复制验证，最后发布设置，拒绝覆盖不同目标，保留源。原 Code 数据层同时修正遗漏写作汇总、抽样校验、映射 UUID 比较、JSON 递归删除和别名折叠，SQLite 原行额外列及无关表保留。

最终 Lite 全量104文件1076项通过，Code原写作/DataManager15项通过，两端完整类型/Code编译和本批Lite lint通过；Code scoped lint零error及六条既有curly warning。真实浏览器OPFS/SQL.js完成JSON→SQLite→JSON和原命令比较，完整接续一致。首轮时限失败已独立及全量重验，日志保留。任务专用9017已停止，原用户服务未动。

详见docs/code-lite-database-management-2026-11-20.md与兼容性82节。Lite优化、Code运行中后端切换生命周期、物理扩展schema跨格式转换和本批Android向导实机验收尚未完成，不把逻辑检查称物理完整性校验，不承诺多文件掉电原子性。原持续目标active，未提交/部署；生产构建结果随后追加。


本批最终 compat/SPA 生产构建成功（.database-production-build.log），实际 script/role/count 三个生产 Worker 检查全部 exit0（.database-script-worker.log、.database-role-worker.log、.database-count-worker.log）。既有 Node externalize/浏览器数据/大 chunk 提示保留。任务专用9017已停止，临时Vite配置移除；原目标仍active，无提交/部署或新Android验收。

### 后续批次：共用 SQLite 物理优化

Code 原 SQLiteBackend 和 ANH Lite 共用 Code 所属 sqliteMaintenance 及原 optimize 命令控制器。真实完整性检查/原行与逻辑校验/VACUUM/ANALYZE 后保留原工作区文件和未知 SQL 扩展。Android 系统 SQLite、Code node:sqlite、Web SQL.js 各自实现平台连接；Lite Editor 只供应标准命令/确认/进度/文件接口，ANH 数据路径约束仍属于 ANH 宿主。

已完成浏览器 OPFS 原命令优化与两种格式接续；固定 Gradle8.11.1 当前 APK/测试包构建成功，Android16隔离模拟器 6 项真实原生测试通过，67.313s，优化后原数据库由 Code SQLiteBackend 拉回重读通过。包括未知 BLOB/列保留、真实空闲页回收与统计、旧快照/非法或缺失路径保护，原 Git/桥/监听回归保持。专用模拟器和9017服务已停止。

初轮针对性55项通过；Android TS调用前逻辑检查和路由测试随后补齐。最终回归/类型/lint/构建与Worker证据随后追加；失败/中止记录保留，不计成功。既有测试补冷加载有限等待和暂停写入 finally 释放，避免测试失败留下悬挂工作区门锁。详见 docs/code-lite-sqlite-optimization-2026-11-20.md 与兼容性83节。

Code 运行时后端切换需统一 tracker 队列/JSON定时保存/统计时钟，尚未完成，不用只换对象假装热切换。原持续目标保持active，本批为progress，没有提交或部署。

本批最终完整回归105文件1087项通过（.sqlite-optimize-final-full-tests.log），重点171项通过；最终Lite完整类型/本批lint、Code完整编译和scoped lint零error通过。最终Capacitor UI/sync、Gradle8.11.1 APK/测试包/Android Lint（0 errors / 15既有warnings）和SPA生产构建全部通过，实际script/role/count三个生产Worker均通过（.sqlite-optimize-verified-*.log）。原01–07脚本、生产QuickJS WASM/native返回与文件字节、角色搜索和长文计数保持。最终APK含后补TS逻辑保护，Java经过6项模拟器实测，最终重打包后未重复安装运行；产物hash与证据见报告。原目标继续active，没有提交或部署。

### 后续批次：两端共用数据库命令与原生活动会话

Code 现在和 ANH Lite 使用原仓库 portableDatabaseCommands 的同一套六个原命令。补齐原 manager 的串行操作边界、后台子操作排空、JSON 定时落盘暂缓与关闭清理；先在临时目标完整复制并校验，再发布 JSONC 设置与切换连接。新的写作统计、重命名和同步临时身份持久化在最终选定后端继续，不重建追踪器或写作时钟，源数据库保留。

同时修正原 manager 和 JSONBackend 的别名合并、元数据主路径和索引扩展丢失；路径归一化冲突不再删除另一个身份及历史。启动后台加载纳入初始化边界，目录哈希进入真实后端写入，持久化失败阻止不完整迁移。直接保存 backend 设置会恢复原活动类型并引导正式命令，恢复过程不强制保存数据库，自己的切换不会再次弹迁移提示。

最终Lite全量106文件1113项通过（420.53s，.live-database-final-full-tests.log），新增原生会话26项、原Code核心/DataManager19项通过。新增最终目标打开失败的连接清理、部分发布遇冲突时保留外部原地修改字节的验证；两端完整类型与本批lint通过，Code零errors、两条既有curly warnings。首轮全量夹具失败已修正并完整重验，失败日志保留。详见 docs/code-lite-live-database-session-2026-11-20.md 与兼容性84节。

本批没有新增Android Java/APK/物理手机、公网Git或Code Extension Host手动界面验收，不承诺外部进程原子比较交换、断电全局事务或任意自定义SQL schema跨格式转换。Lite Editor继续提供平台和Code兼容API，ANH Lite继续使用Code的规则/命令/工程格式；独立扩展分发及原目标其他事项保持待办，持续目标active，无提交或部署。

后续优先核查：本批已验证原 manager 已接受的操作排空，但真实 Code 退出入口仍有独立缺口：extension.ts/deactivate 不返回主入口结果，activate.ts/deactivate 同步，timeStats.deactivateTimeStats 将最终冲刷放入0ms定时任务，FileTracker.dispose 尚不等待 processingQueue 或尚未触发的 create/delete 定时器。它们在 manager 队列之前；下一批应先把原扩展退出→统计最终冲刷→文件事件排空→manager关闭接成可等待链，新增实际入口/事件队列测试。不把本批运行中热切换验收等同于整个进程退出持久化验收。

### 后续批次：最终写作统计与原生退出保存链

已处理上批发现的真实入口缺口：extension 激活/停用都返回主入口 Promise，停用调用生产 nativeWritingShutdown 协调器。原 timeStats 最终冲刷后清理资源，再排空原 FileTracker processingQueue 与尚未触发的 create/delete 事件，最后原 manager 保存并关闭。重命名继续合并对应原始事件、保留 UUID，目录子项移动等待完成，重复关闭共用同一个 Promise；上下文先清理也走同一个最终统计任务。

Code 当前缓冲区的原生大文档计数使用与 Lite 相同的 Core 协作分析算法，初始基线捕获原缓冲区，校准保护版本，未保存内容不会被磁盘旧文本覆盖。关闭文档/扩展强制精确冲刷，补齐近似校准尚未到期的英文/emoji 边界。关闭文档也等待零延迟任务；异步写入期间保留已接受计数和不可变的原会话/字数/里程碑快照，最终失败拒绝而不重复计数。ignored-writing 原日志显式冲刷；正常停用时清理 IME/idle/ticker 定时器与原连接。

真实原 Code timeStats、FileTracker、全局入口、DataManager、两种原后端和生产关闭协调器一起测试；实际 extension.ts 的返回/拒绝传播和 Lite 既有控制器的延迟写入/重复停用也有契约验证。排队计数按UUID绑定，同路径删除后新建的另一身份不继承旧缓存。

最终全量 **108文件1148项通过**，1313.64s（.shutdown-full-tests-verified.log，maxWorkers=1、testTimeout=60000）；最终专项 **40项通过**，其中30项真实原生工作区、4项入口、6项可移植控制器（.shutdown-identity-tests.log）。原Code核心/DataManager **19项通过**（.shutdown-verified-code-tests.log）；最终Code完整编译、Lite完整vue-tsc及本批lint通过，Code原activate等保留58条既有warnings，最后timeStats修正单独lint零错误/警告。首轮108文件1144项及中间专项/夹具失败日志保留，后补边界已在最终全量覆盖。详见 docs/code-lite-writing-shutdown-2026-11-20.md 与兼容性85节。

本批没有新 Android Java/APK/物理手机、公网Git、生产构建或实际Code Extension Host界面验收，不承诺系统强杀/断电时能执行异步JS，不强制保存正文缓冲区。Lite Editor 平台和 Code 兼容 API、ANH Lite 扩展与 Code 原结构的边界保持；更多 Node/vscode/MCP、完整Typst与字体、独立扩展发布等原目标继续。没有提交或部署，持续目标保持 active。


### 后续批次：标准 TreeView 拖放与 Code 业务复用

Lite Editor 不再拒绝 TreeView 拖放控制器，提供标准 DataTransfer 原对象/MIME API、异步与取消边界、桌面拖动及触屏选取/放置入口。Code 原字数树移动/排序逻辑抽为 portableTreeDragAndDrop，原生 Code 也改用标准 WorkspaceEdit；修正目录递归判断和失败项目排序，保留原 MIME、提示和 v3 排序文件。ANH Lite 直接加载的原 portableScriptTree 已使用同一控制器，移动通过已有工作区事务宿主完成。

Code 完整 WordCountProvider 及原 FileExplorer 的持久手动排序未在本批宣称完成；包管理器/WebDAV 的其余 Node/账户依赖也仍待处理。详见 docs/code-lite-tree-drag-and-drop-2026-11-20.md 与兼容性86节，最终验证记录收于该报告。无提交、部署或新 Android APK，持续目标保持 active。


本批最终专项 **3文件37项通过**（含原目录UUID/索引/手动标记保持），相关其余8文件137项回归通过；首轮夹具漏常量失败已修复，最终合计覆盖174个不同用例，未重新运行前批全量。Code完整编译、Lite完整vue-tsc、共享Core/preview构建、本批Lite源码及测试lint和SPA生产构建均通过。Code相关源码lint零errors，保留58条既有风格warnings。日志、分阶段结果及边界均收于本批详细报告。

### 后续批次：共享排序核心与工作区持久排序

将原章节 sorter 整体抽入 Code compat-core，原生 Code 和 Lite 共用算法；WordCountOrderManager 使用共享 v1/v2/v3 模型和原 UUID/文档，补齐跨工作区根重绑定、未知字段保留、防冲突保存与原生退出 flush。Lite Editor 提供通用 Explorer 排序贡献接口，ANH Lite 注册章节排序、目录手动模式及实际拖放持久化，不在编辑器内重写 ANH 规则。

排序更新纳入现有 JSON/SQLite 身份事务 callback，数据库提交失败补偿排序、再由已有文件层恢复物理文件；保留外部新修改。根迁移在追踪元数据丢失旧绝对路径线索之前发布，延迟操作防离开再返回同工作区。完整 WordCountProvider 和全部原上下文命令仍待继续。详见 docs/code-lite-workspace-order-2026-11-20.md，持续目标 active。

本批最终专项 **4 文件 / 70 项通过**（105.16s，.order-tests-verified.log）。Code 完整编译、Lite 完整类型、共享 Core、两端本批 lint 和 SPA 生产构建全部通过；Code 零errors、58条既有风格warnings。夹具修正和分阶段证据保留，未重跑前批108文件全量。无新 Android APK/真机、Code Extension Host 手动验收、提交或部署，持续目标 active。

### 后续批次：共用 Code 写作树与精算缓存接续

原 WordCountProvider 的节点、getChildren、文件缓存决策与目录聚合已提取为 Code 所属共享函数并实际接入两端。ANH Lite 的异步控制器使用平台 FS 和 Worker、原树ID/命令/配置/UUID/展开状态；新建及完整目录拖放排序走既有文件/身份事务。原编码探测、角色叙述字段计数也共享源码；贡献生成器补齐原视图菜单和名称，仍按真实命令注册状态展示。

修正 Lite 保存正文更新哈希却保留旧计数的接续问题；字节变化立即使缓存失效，精算只在原 hash/mtime/size 和源字节验证通过时写回同一 JSON/SQLite metadata。保留原写作历史及扩展字段，未保存数据库编辑/只读/会话退休拒写。专项123项及清单专项66项通过，去重169用例；最终类型、lint和生产产物证据见 docs/code-lite-writing-tree-2026-11-20.md 与兼容性88节。

完整 native 启动快照/扫描/队列、Lite真实GitGuard持久缓存重用、其余原上下文命令、独立扩展分发及其他平台 API 仍待继续。没有把共享算法加异步适配称为全部原 Provider 完整移植，没有新 Android APK/真机或 Code Extension Host 手动验收。无提交/部署，持续目标 active。

本批最终两端完整类型、本批源码/测试/配置lint均通过，零错误/警告；SPA生产构建及实际计数、角色搜索、脚本/WASM三个产物门禁通过。验证未启动dev服务，重型任务顺序运行，最后无Quasar/测试/编译/lint遗留进程。最终证据收于本批报告，原完整移植目标继续active。

### 后续批次：实际资源重扫与共用角色库

在已完成原排序、文件菜单、剪贴板及六个新建命令后，继续把实际资源标记遍历和重扫命令抽为Code所属共享源码。Code原生自动标记/手动重扫与Lite portable写作树共用规则，原命令保持扫描→树刷新→角色重载→提示顺序；Lite原同ID仅刷新树的占位实现已替换。手动扫描读取真实目录，不复用旧列表，读取失败、停用与根切换不伪装成完成。

ANH Lite角色树/导航与高亮现在共用实际加载结果和代次；原手动刷新强制读盘，保留自动读取的并发合并/两秒缓存及旧DOM失效接口。真实JSON/SQLite工程测试确认角色文件新增/删除后两边消费者一致；通用链接元数据归Lite Editor，业务识别和解析继续复用Code结构。

15文件370项通过；最后补强温缓存强制刷新后，相关4文件260项再通过，去重371用例。两端完整类型、共享Core/preview、相关lint、SPA生产构建和三个真实Worker/WASM产物门禁通过，Code原activate保留58条既有风格warnings。详细证据、分阶段失败和修正见 docs/code-lite-resource-rescan-2026-11-20.md 及兼容性93节。

本批没有启动dev服务，重型检查串行且BelowNormal，Vitest单worker，收尾项目开发/检查进程0，可用内存约15.84GB。无新APK/真机、真实Code Extension Host界面验收、提交或部署。原生loadRoles(true)仍仅触发原异步加载，完整原生启动快照/扫描队列、Lite GitGuard持久缓存、其他平台API与独立扩展分发继续；完整持续目标保持active。


### 后续批次：GitGuard 与安全持久字数复用

Code / Lite 共用原 Git 基线、源字节与扩展绑定、真实 SHA256 / stat 和可变 metadata 校验；Android 现有 JGit、浏览器实际目录 Git 与 Node 原生 CLI 分别提供平台状态。JSON / SQLite 仍使用同一 Code metadata，UUID / 写作历史 / 未知字段保留。移除原反向 Git 缓存判断，启动快照 / 批量预取 / 抽样和后台计数均须通过验证，强制重算不能被底层缓存截住。

实际原生 Worker 测试补出并修复停止后复活与 error / exit 两个重启定时器；故障 Worker 退出池、任务回退真实计数，新请求才重建；缓存 Worker 停用或故障结束 ready 等待。共享算法与平台传输保持分层。相关13文件255项通过，最终门禁证据另见第94节报告。没有将本批称为完整原生 Provider 或 VS Code Git API 移植；无提交 / 部署，持续目标 active。


第94节最终补强专项3文件44项通过，连同13文件255项回归去重覆盖256用例；Code完整编译、Lite完整vue-tsc、两端本批lint零错误/警告，共享Core/preview、SPA生产构建与真实count/role/script-WASM三个产物门禁全部通过。全程无dev服务，重型检查串行BelowNormal、Vitest单worker，最后项目检查进程0。细节与分阶段日志见第94节报告；完整原生启动/扫描队列、其他平台API和独立扩展分发继续，原持续目标active。

### 后续批次：共用 Code 字数任务队列与原数据库精算写回

两端普通计数接入 Code 所属共享队列，去重、强制升级、退休拒绝和真实 I/O 槽位限制由同一源码维护；ANH Lite 保留代次隔离和平台计数信号。原生大文件精算移除重复后台实现，接入同一原文件计数 / 校验 / 持久化路径，原 JSON / SQLite metadata 与 UUID / 写作历史保持接续，失败不落假零值，成功重试解除估值标记。

Provider 生命周期补齐监听、延时任务、树事件和队列关闭；实际扩展 subscriptions 负责计数 Worker 释放，旧上下文不能误关新会话。相关8文件210项与补强专项3文件35项通过，去重213用例，两端完整类型、共享Core/preview和本批lint通过。原生专项隔离完整首次扫描与目录聚合，不能据此称整个 WordCountProvider 已完成移植；独立实际Worker测试覆盖编译产物及关闭路径。

范围、夹具修正和日志见第95节报告。没有启动开发服务，重型检查顺序且BelowNormal、Vitest单worker。完整原生启动扫描/快照/目录队列、其余平台API、独立扩展分发以及Android/Extension Host实际验收继续；完整持续目标保持active。

第95节最终SPA生产构建和真实count/role/script-WASM三个产物验证全部通过；构建既有的浏览器外置、baseline与chunk提示不作为跨平台实际验收证据，收尾过程继续保持单个重型检查。

第95节收尾项目开发/构建/测试/验证任务0个，可用内存约12.74GB，证据`.count-queue-process-final.log`；没有留下本批检查进程，完整目标继续active。

### 后续批次：共用 Code 目录重算事件链

Code 和 ANH Lite 实际接入同一目录队列、原单层聚合和向父级传播规则；原生重复实现移除，Lite 精算完成后只重算受影响目录 / 祖先。读取中再变更取消旧版本并等待真实I/O结束，失败保留旧聚合，不产生错误零值；根目录边界按规范路径/URI键验证，保留平台大小写语义。目录强制标记解除前捕获每个文件force，精算仍走共享文件队列和原JSON/SQLite持久化。

相关4文件142项通过，覆盖真实Code目录队列/原管理器/两种后端、Lite真实工程、取消/停用/离开再返回、强制后代计数和估值父级汇总。测试没有替代首次完整启动扫描与实际UI验收；原生首次扫描/快照控制器、其他平台API、独立扩展分发与Android/Extension Host实际验收继续。详细记录与最终门禁见第96节报告，完整持续目标active。

第96节最终Code完整编译、Lite完整vue-tsc、共享Core/preview、本批lint零错误/警告、SPA生产构建和真实count/role/script-WASM三个产物验证全部通过。两仓本批diff --check和新增文件空白检查通过，最终项目开发/构建/测试/验证任务0个，可用内存约13.54GB，无dev服务、无并行重型检查，无提交或部署。原完整目标继续active。

### 后续批次：共用原版启动快照与安全恢复

Code / Lite 同用 Code 的原快照路径、旧字符串列表与v1记录；格式、边界、去重、序列化和验证恢复迁入Code所属共享源。Code原生启动内联恢复已替换，缓存代次与平台根路径比较防退休误写；退出时覆盖已计算但未渲染的文件，用临时文件替换保护原快照。Lite在计数前验证预热、完成后写回同一v1格式，工作区写入门与原事务处理取消、冲突和编辑保护，沿用原enabled/deleteOnDisable设置。

相关4文件194项通过，覆盖真实Code源验证/原管理器/两种后端、Lite真实Git工程、伪造统计不采用、源变更失效、离开后返回、排队取消、设置和未保存/只读保护；两端完整类型、共享Core/preview及本批lint通过。完整原生启动发现/预取/进度编排、其他平台API、独立分发与实际Web/Android/Extension Host验收继续，详情与最终门禁见第97节报告，完整目标active。

第97节最终SPA构建、真实count/role/script-WASM三个产物验证、两仓本批diff --check及新增文件空白检查通过。最后项目开发/构建/测试/验证任务0个，可用内存约12.83GB，证据`.snapshot-process-final.log`；无dev服务、无并行重型检查，无提交或部署。原完整目标继续active。

### 后续批次：共用启动扫描和有界预取

两端实际调用 Code 的 `wordCountStartup`，原生删除独立 glob 转换并沿用正常忽略解析；Lite 替换首次递归预取，启动顺序对齐真实发现后恢复原快照。文件 I/O 默认4槽，原生批量数据库候选上限64、并行重复stat上限4；旧扫描/预取按代次退休，空工程和缓存命中也完成启动。成功发现的目录按子先父后的顺序进入共享事件队列，已排队父项不再被反复挪到队尾。Lite目录读取失败保留旧总数，根读取失败不写空快照。测试默认worker设为1，避免本地默认跑满核心。两种原数据库、UUID、历史及原快照路径/格式继续共用，没有新增Lite格式。

详细证据与限制见第98节报告；原生其他后台预取调用尚未合并全局槽位，不能把单次4槽当成所有原生I/O总上限。完整原生后台编排、其他平台API、独立分发和实际跨平台验收继续，完整目标不变。

第98节最终6文件242项回归通过，默认单worker；两端完整类型、最终共享Core / preview及本批lint通过。SPA生产构建和实际count / role / script-WASM三个产物验证通过。最终项目后台开发 / 测试 / 构建 / 验证进程0个，可用内存约13.15GB（`.startup-process-final.log`）。无dev服务、无并行重型检查，无提交 / 部署 / 新APK或新增真机验收，完整持续目标继续active。

### 后续批次：共用缓存验证池与原生后台准备

Code的 `WordCountVerifiedCacheQueue` 在每个Provider内跨代复用，四槽共享于快照、预取和计数的持久化缓存查询；来源验证仍调用原规则，退休物理I/O结束前不释放槽位。`prepareWordCountStartup` 统一发现后快照钩子、预取/强制/未命中规则。原生删除 `calculateStatsAsyncBatch` / `calculateStatsAsync` / `analyzeFolderDynamic` 活动实现，真正限制后台扫描为串行队列；目录发布负责文件调度和force清除，激活校验复用原稳定计数与持久化并拒绝无基线/忽略/不支持文件。两种数据库身份与格式不变。

完整证据见第99节报告。这里的跨代四槽限定于持久化缓存来源验证，不能代表Portable跨代实际文件计数也已统一；启动进度、重叠目录范围进一步合并、其余平台API、独立分发与实际跨平台验收继续，完整目标不变。

第99节最终8文件280项回归通过，两端完整类型 / 共享Core / preview / 本批lint通过；Code完整编译产物已更新，SPA生产构建和实际count / role / script-WASM三个产物验证通过。收尾项目构建 / 测试 / 开发 / 验证Node任务0，可用内存约13.39GB（`.backend-process-final.log`）。无dev服务、顺序BelowNormal、默认单worker；无提交 / 部署 / APK或新增实际平台界面验收，完整目标继续active。


### 后续批次：Code / Lite 共用初始化文件业务（第105节）

Code原图形向导与Lite初始化实际接入同一Code所属文件计划；Markdown生成、JSON5配置、原示例及忽略规则不再各自实现。已有工程元数据、UUID、未知章节 / 字段和资源按字节保留，角色伴随样例跟随实际已有配置。Lite通过现有编辑器文件批次 / 写入锁 / 失败恢复提交，检查脏文档、完整读取基线与工作区身份；Code提供原生文件适配，原向导Git改用无shell参数调用并保留明确的local作用域。

相关5文件72项测试通过，含原向导控制器、真实Lite项目Store、原生磁盘输出、便签与大纲，以及JSON / SQLite工程和五种角色格式的批次回归。具体源码、编译 / lint日志及边界见 docs/code-lite-project-initialization-2026-11-21.md。完整Hello、原向导Webview / Git身份平台接口、解析器进一步共享、其他平台API、独立Lite Editor / ANH Lite分发和实际跨平台验收继续；完整持续目标保持active。本批无dev服务，重型检查串行BelowNormal、Vitest单worker，无提交 / 部署 / 新APK。

### 后续批次：原版图形向导与跨平台 Git 身份（第106节）

Code / Lite 共用原图形向导控制器、原页面 / 脚本、命令与视图协议；Lite移除独立初始化表单，通过ANH文件批次保存原工程与注释设置。Android仍用真实JGit，Web用实际授权目录，Code / Node用CLI；local与应用范围global身份明确，初始提交拒绝无身份 / 无仓库 / 无变更，后续普通提交沿用作者。Web真实索引冲突查询与三端暂存前保护修复自动提交误解决冲突的风险。

相关10文件67项通过，包括原HTML / JS真实表单消息、Lite实际Webview宿主与原生Git提交、Web和原生Git实际合并冲突的只读拒绝。两端类型 / 编译、共享Core / preview、lint、原资源Vite打包验证及Android插件真实类库编译见 docs/code-lite-project-wizard-2026-11-21.md。小型Vite验证修复新增Node导入阻断Web打包的问题，未启动开发服务或完整SPA / APK构建；检查串行BelowNormal、Vitest单worker。

Git / 文件 / 设置各阶段独立，不能声称全操作事务；Android / Extension Host实际界面验收仍需进行。完整Hello首页、工程Markdown解析共用、其余平台API、Lite Editor / ANH Lite独立分发与跨平台工作接续继续，完整目标保持active；无提交或部署。

第106节最终两端全量类型 / 编译、共享产物、相关源码lint、资源Vite验证与diff检查通过；原页面与实际原生Git冲突最终复验11项通过，未增加67项的去重计数。收尾项目Node / esbuild任务0个，七个工具Node驻留共35.4MB，可用内存约12.05GB；历史失败测试临时目录删除被自动审批拦截后保留，未影响工程验证。下一步仍是完整Hello首页及其工作区创建 / 最近项目宿主，而非另造Lite页面。

### 后续批次：ANH Lite 自身入口和扩展生命周期（第111节）

ANH适配器、宿主命令、菜单和编辑器资源进入自身activate / deactivate，实际调用Code原portable业务入口；启动文件只注入原清单、i18n与开发者重载。Lite Editor的通用工作区加载器串行等待停用并合并切换。失败激活也先等待异步业务收尾再移除宿主，命令 / 时间线第二项冲突回收局部注册；原Code导航收尾失败仍停用写作统计，离开后返回同根也不显示旧Hello。

最终3文件191项回归、Code全量编译、Lite全量类型及本批两端lint通过。详细边界见docs/code-lite-extension-entry-2026-11-21.md。检查串行BelowNormal / 单worker / 2GB堆，测试协调进程及唯一worker驻留合计约456MB，无开发服务器。尚未独立扩展包分发、完整SPA / APK构建或新增Android / Code Extension Host手动验收；无提交 / 部署，完整移植目标继续active。
