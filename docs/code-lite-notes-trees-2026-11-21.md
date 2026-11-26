# Code / ANH Lite 共用便签侧栏树（2026-11-21，第113节）

## 共享源与实际接入

Code 原 `notesSidebarView.ts` 内的树元素、便签 / 自由大纲树、跟随大纲树和每日计划分组提取到 Code 所属 `src/Provider/view/portableNotesTree.ts`。Code 原生注册实际使用这个提供器，删除原独立树类；ANH Lite 的 `src/anh/notesTrees.ts` 注册同一提供器，平台层只供应根目录、当前工作区和忽略规则。

四个原视图 ID、TreeItem 的原 `contextValue` / command / arguments、目录优先及中文排序、Markdown 过滤、跟随源格式和 `.wcignore` 规则保留。TreeItem 增加稳定 ID，展开与选择不再依赖重建元素的对象身份；按层读取，展开时才读取子目录。父节点遵守视图与根边界，失效工作区和已释放提供器丢弃异步结果。目录符号链接不进入递归，通用 `workspace.fs` 同时保留实际平台返回的 SymbolicLink 类型位。

每日计划沿用原 `planSidebar.groupByTime`：文件名日期优先，其次原 `date:` 文本，最后本地时区 mtime；按月份分组、月份和文件名倒序。关闭分组时恢复普通 Markdown / 文件夹树；原分组模式只列计划根目录文件的行为保留，不把子目录内容混进月份。

Lite 原 `NotesOutlinePanel` 删除独立递归列表、文件打开 / 保存和弹窗流程，改为通用 `CodeTreeViewsPanel` 的四视图容器，使用 Code 原菜单贡献。手机便签看板入口继续保留，仍读取原 Markdown 便签。通用树组件增加可选视图范围过滤，便签与角色面板各管理自身可见性；原 reveal 请求根据视图进入相应侧栏。

## 原命令和写入保护

`portableNotesActions.ts` 由原生和 Lite 实际共用便签重命名、删除及每日计划命名流程。保留原输入 / 确认和命名选项，同时保护脏文档、弹窗期间外部变化、工作区退休和目录边界。Windows / UNC 比较按平台规范折叠大小写；真实重命名后盘符大小写不同导致脏检查漏判的问题已复现并修复。

Lite 接通原每日计划 / 文件夹、在文件夹中新建、跟随章节 / 目录、源文档打开及原树定位命令。新建文本使用 Code 原模板和 ANH 既有事务，文件夹使用通用文件操作；重名拒绝覆盖。每个命令取得后立即进入扩展 subscriptions，后续注册冲突可随失败激活回收前面的注册。

每日计划使用原 `novel-helper/dashboard/plan` 和 `layout.json`，文件重名按原规则增加序号；目录重名也保留。Lite 新建计划与更新 `selectedPlanFile` 纳入同一普通失败恢复事务，保留布局未知字段。损坏布局先报错，不创建计划或覆盖原布局。排队写入在进入文件门后重新检查会话；离开又返回同一根也不写旧计划。事务不等于断电原子写入或跨宿主锁。

## 验证

- `.notes-trees-regression-final.log`：最终 8 文件 271 项通过，包含完整真实工作区、原版四树、共享重命名 / 删除 / 计划命名、真实便签看板存储、配置与忽略规则、通用树、文件操作、保存安全、文件监听和完整捆绑扩展激活 / 失败回收。
- 新增 10 项真实工作区验证：原视图与条目 / 稳定身份、跟随源过滤、月份 / 日期优先级与关闭分组、重命名后实际文档接续与脏保护、同根往返退休、原模板和计划选中状态、嵌套创建、弹窗期间外部修改、目录重名与损坏布局、真正已进入文件门队列的旧计划退休。排队测试先验证创建函数已被调用，再切换工作区，避免把弹窗阶段取消当成文件队列退休。
- `.notes-trees-code-compile-final.log` / `.notes-trees-lite-types-verified.log`：Code 全量编译、Lite 源码与测试全量类型通过。
- `.notes-trees-code-lint.log` / `.notes-trees-lite-lint-verified.log`：本批两端源码、组件、测试和浏览器验证脚本 lint 零错误 / 警告。
- `.notes-trees-browser-bundle.log`：`scripts/verify-notes-tree-core.mjs` 经 Vite 构建实际 Code 原树和动作源码为单一浏览器 ESM，确认无 Node 全局或运行时模块导入；实际执行月份分组、原日期优先级、TreeItem 命令与父节点恢复。标准宿主使用受控数据，不等于真实渲染页面。

相关回归初轮发现旧 `quickNotes` 测试在引入有效 Code 用户设置后没有设备存储；为无设备设置的 headless fixture 补 `storage.get`，继续通过真实工作区 JSONC 验证相对路径限制。没有把存储读取失败吞进产品，也没有降低文件保护断言。

两仓本批 diff 与新增源码 / 测试 / 报告空白检查通过。所有重型检查串行、BelowNormal、Node 堆上限 2GB、Vitest 单 worker；完整回归协调进程与唯一 worker 驻留合计约 484MB。无开发服务器与 Quasar 构建派生的并行检查进程。

`.notes-trees-process-final.log` 确认收尾项目 / 非工具 Node 和 esbuild 任务为 0；10 个工具 Node 驻留合计 48.8MB，系统可用内存约 11.39GB。

## 边界与继续事项

共享树允许原生提供同步跟随大纲元数据 tooltip；Lite 本批条目 tooltip 仍显示路径，尚未接入原 UUID / 字数元数据展示。原生追踪章节创建、文件定位和其他平台存储适配还没有全部统一成同一控制器；本批共享的是四棵树、通用元素与上述动作。手机看板仍是 Lite 便利 UI，但不另建存储格式。

自动化集成使用真实临时工作区、文件、配置、文档、通用 TreeView、事务和完整捆绑扩展生命周期；显示文档使用受控 UI 门面。浏览器打包执行不能代替完整渲染 UI、实际 Code Extension Host 或 Android 真机验收。没有启动开发服务器、构建完整 SPA / APK、提交或部署；其余平台 API、元数据 UI、独立扩展包和全工程跨平台接续继续，完整持续目标保持 active。
