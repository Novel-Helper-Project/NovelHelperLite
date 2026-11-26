# Code 全局角色面板移植（2026-11-21，第124批）

ANH Lite 现在注册原命令 `andrea.openGlobalRolePanel` 和原视图 `andrea.globalRolePanel`。页面直接来自 Code 的 `packages/webview/src/pages/GlobalRolePanelPage.vue`；角色搜索、别名 / 描述 / 阵营搜索、类型 / 包筛选、收藏、分页、角色详情、Markdown 和原始数据编辑没有第二套 Lite 页面或工程格式。

## 共用部分与宿主边界

Code 所属 `src/Provider/view/portableGlobalRolePanel.ts` 统一命令、单面板管理、serializer、消息协议、角色完整快照 / 增量更新、原文件授权、原始数据会话及异步生命周期。原生 `globalRolePanel.ts` 改为该控制器的适配器，Lite 的 `src/anh/globalRolePanel.ts` 使用同一包导出。

角色沿用现有 Code 格式读取器和 Lite 的同一角色库缓存 / 发现入口；本面板没有另建角色数据库。快照保留可序列化自定义字段、嵌套对象、显式零值和布尔值；角色名称、类型、UUID、源路径、包路径、正则等身份字段保持字面值，描述 / 扩展 Markdown 中的图片继续解析。

Code 原生图片使用原生文件查询与 Webview URI；Lite 使用标准 `workspace.fs` 读入本地图片，转成可通过消息桥展示的 data URI，重复资源缓存。工作区图片读取单个上限16 MiB、会话图片缓存总量32 MiB，角色库失效会清空缓存。远程图片地址保留。Lite 文件访问仍受工作区权限限制；这不扩大为任意外部目录访问能力。

`packages/webview/src/global-role-panel.ts` 只负责挂载原 Vue 页面及所用 Quasar 组件 / 指令。单页 Vite 构建脚本将原页面、MarkdownRenderer、Vditor / Lute、样式和图标字体打入共享包资源；正常 `build:compat` 和共享包 build 已接入该步骤。复用现有扩展资源提供器的路由，没有重复注册提供器，也没有启动开发服务器。

## 原始数据保存与原页面修复

原保存流程会读取当前文档后直接覆盖，加载后发生的外部编辑没有基线保护。本批两端使用同一加载基线和请求编号；保存必须匹配加载原文及当前会话，并由各宿主现有文件事务再次校验磁盘和脏编辑缓冲。只允许加载当前角色库的源文件。源文件从角色库移除、加载未完成、正在保存、面板关闭或工作区离开后返回，均不能继续写入旧会话。

监听器不再按1500ms窗口静默忽略事件。保存期间的变更在写入后重新比较实际内容；自己的保存不显示为外部冲突。外部修改保留已有草稿并阻止过期保存；删除后重建同一文件也不会把已有草稿当作初次加载覆盖。事务保留既有普通失败恢复机制，不宣称跨进程原子比较写入或崩溃原子性。

原页面同时修复：完整修改快照替换旧角色，删除的字段不再残留；无 UUID 角色按名称确定选中状态；刷新后更新已选详情；清理卸载时的消息监听；过滤后页码回到有效范围；多选类型 / 包过滤清空为数组而非null，并立即保存偏好；重新加载草稿需要确认；保存回执带实际提交内容，避免把后续输入错误标记为已保存。图片可在同一页面查看，手机宽度下选择角色会折叠列表，保留汉堡按钮切换行为。

## 验证范围

专项共26项：共享协议及实际构建原页面19项、原生适配器真实磁盘5项、真实 Lite 工程2项。`test/globalRolePanel.test.ts` 执行实际单页构建产物的搜索、收藏、Markdown 渲染、详情字段删除、手机选择状态、图片预览和 Raw 消息行为；协议覆盖快照乱序、任意路径拒绝、删除 / 重建、源授权撤销、同路径重载、并行保存、外部冲突、关闭与工作区回切。

`test/globalRolePanelNative.test.ts` 使用实际原生文件事务，验证 BOM / CRLF / 注释、外部修改、脏文档、取消和本地图片路径。`test/codeWorkspace.test.ts` 的两项专项使用真实 Lite 文件适配器、原角色发现和标准 Webview，读取原 `.ojson5`、嵌套未知字段、本地 SVG，经过实际扩展资源提供器读取原页面 JS/CSS，并保存 / 用 Code 解析器重读同一源文件；另一项保护实际脏缓冲和排队中的过期写入。

专项命令对上述三文件按 `global role` 筛选；其中原有273项未运行，不能将本批称为完整工作区回归。测试资源链路所需的原始 CSS 文本导入现由 Vitest 配置保留，普通 CSS 仍按默认规则跳过。

本批不修改 JSON / SQLite 数据库格式，新增工程用例没有各自建立两种数据库；不宣称 Android 真机、原生 Extension Host UI、完整浏览器布局或独立扩展分发验收完成。完整移植目标继续 active。

所有重型检查串行、BelowNormal、Node JS 堆上限2 GiB，Vitest 单 worker；未执行完整 SPA / APK 构建、提交或部署。最终检查和进程审计见本批日志及兼容性第124节。

最终26项专项通过见 `.global-role-final-tests.log`；Code全量编译、Lite全量类型检查、原页面独立类型检查分别见 `.global-role-code-types.log`、`.global-role-lite-types.log`、`.global-role-page-types.log`。共享控制器ESM及实际原页面单页构建通过（`.global-role-final-build.log`），JS约4.88 MB、CSS约645 kB，按需交付到Webview。Code共享层、Code原页面及Lite本批源码 / 测试的lint分别记录在 `.global-role-code-lint.log`、`.global-role-page-lint.log`、`.global-role-lite-lint.log`；最终日志都位于两个仓库的父工作目录。

收尾差异空白检查通过。`.global-role-process-final.log` 记录2026-11-21 09:01（Asia/Shanghai）项目 / 非工具Node和esbuild为0，工具Node7个、驻留合计51.7 MB，系统可用物理内存11.28 GB。
