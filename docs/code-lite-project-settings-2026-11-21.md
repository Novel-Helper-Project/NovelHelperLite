# Code / ANH Lite 共用原版项目设置（2026-11-21）

## 实际移植

原 Code `Provider/view/projectSettingsPage.ts` 拆为 Code 所属的原 HTML / 内联脚本、`portableProjectSettingsPage` 控制器及 `compat-core/projectSettings` 文件模型。原生和 Lite 实际调用同一控制器与页面，继续使用 `andrea.openProjectSettings` 命令、`andrea.projectSettings` 视图、原消息协议和 `anhproject.md` / `project-config.json5`，不建立 Lite 专用设置文件。

Lite 的 `src/anh/projectSettings.ts` 只负责连接工作区事务、原项目 Store 刷新和标准文档 API；通用 Webview 标签页、命令面板和文件能力继续归 Lite Editor。ANH 扩展启动注册原命令，Code 原激活入口继续调用原注册函数。两端增加视图恢复，Code 声明对应 Webview 激活事件。

## 保存与工程接续

- 加载时捕获两份原文件作为服务端基线。保存拒绝过期表单和未保存缓冲区；页面关闭、扩展释放或工作区切换使旧会话退休。已打开页面重复执行命令只显示原标签页，不覆盖尚未提交的表单。
- Code 使用原生文件适配器及共享多文件提交 / 普通失败恢复，Lite 使用已有 `createAnhProjectTextBatch`、工作区修改队列与文件事务。两端均检查全部输入，即使其中一份无需改写。不能将普通失败恢复等同于断电原子事务，也不宣称跨宿主全局文件锁。
- 原设置页原先整份重写文件；现在 JSON5 使用已有 Code CST 更新器，仅修改表单中改变的已知字段。未知字段、未修改的清单对象和数值字面语法、注释得到保留；仅编辑项目名称时 JSON5 逐字节不变。修改本身涉及的值仍会正规化，不承诺所有语法布局在任何编辑后完全不变。
- Markdown 只修改发生改变的已知章节；保留原前言、未知章节和未改变章节的原文。重复的已知别名一起更新，清空值不会被旧别名恢复。原 UUID / 创建时间保留；无身份的旧文件在首次保存时持久化本次已加载的 UUID，避免下次加载换身份。
- 新文件继续使用 Code 原布局。默认查找键按行输入，保留数组中的字面逗号；修复新清单序列化丢掉显式 `recursive:false` 的问题。运行时默认键和发现策略仍由第109节共享解析器读取。
- 无效 JSON5 显示错误，并阻止整个保存；用户修正原文件后重新加载，不再默认用空对象覆盖损坏配置。原生和 Lite 使用同一行为。

## 验证与边界

- `.project-settings-regression.log`：8 文件256项通过，覆盖实际 Lite 工作区、原生设置页面、JSON5 / Markdown、初始化 / 原向导和角色资源发现。
- `.project-settings-lite-tests.log`：新增两项先单独通过；实际 Lite Webview 标签页执行原内联脚本，保存后由 Code 原生 `ProjectConfigManager` 读取同一工程，核对身份 / 自定义内容，并验证真实脏缓冲区保护。
- `.project-settings-final-tests.log`：最终18项通过。包含真实临时磁盘、原脚本表单往返、损坏文件不写入、外部修改、第二份文件失败恢复、关闭时正在执行的原生读写收尾、重复保存、原视图恢复和显式非递归清单。
- `.project-settings-core.log` / `.project-settings-preview.log`：共享 CJS / ESM 编译通过。
- `.project-settings-code-compile.log` / `.project-settings-lite-types.log`：Code 全量编译和 Lite 全量类型通过；修正 Lite 严格 optional 属性约束后最终为零错误。
- `.project-settings-code-lint.log` / `.project-settings-lite-lint.log`：本批两端 lint 零错误 / 警告。
- `.project-settings-browser-bundle.log`：真实 Code 模型及原 HTML 构建成独立浏览器 ESM，并执行保存计划；零外部 / 动态导入，无 Node 模块替身，保留原自定义章节、注释和十六进制语法。

检查串行、BelowNormal、2GB堆上限、默认单worker，没有启动dev服务。没有完整SPA / APK构建、提交或部署，也没有新增Android真机 / Code Extension Host手动验收。文档 / 原控制器的自动化验证不能替代完整跨平台工程接续验收；其余平台API和独立Lite Editor / ANH Lite分发继续推进，完整目标 active。

最终源码256项及单独18项通过，两仓本批diff与新增源码 / 测试 / 报告空白检查通过。`.project-settings-process-final.log` 确认项目Node / esbuild任务0个，其他非工具Node任务0个；7个工具Node合计35.5MB，系统可用内存约12.56GB。
