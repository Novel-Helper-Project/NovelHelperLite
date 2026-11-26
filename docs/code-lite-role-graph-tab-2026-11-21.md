# Code / Lite 共用角色关系图谱标签页（2026-11-21，第131批）

角色关系图谱此前已经复用 Code Vue 页面及数据算法，但 Lite 的正式入口仍是独立弹窗及独立消息处理。本批把原生 Code 和 Lite 接到同一 Code 所属控制器；Lite 的 `andrea.openRoleRelationshipGraph` 现在打开标准 `andrea.roleRelationshipGraph` Webview 标签页，使用原命令和恢复类型。

## 共享实现与边界

- `src/compat-core/roleRelationshipGraphSession.ts` 共用原消息协议、请求编号、图谱发布、资源错误和源文件打开流程。慢读取只保持一个真实在途读取及最新待刷新请求；旧结果不发布。只允许打开当前已发布节点中的源文件，刷新会使旧导航失效；关闭、工作区退休和卸载后不发布旧消息。
- `src/Provider/view/portableRoleRelationshipGraph.ts` 共用命令、单例、serializer、面板监听和销毁。恢复替换旧面板时只清理旧所有者；构造失败及注册失败释放已取得的资源。再次执行命令刷新并聚焦同一标签页，保留用户已经选择的分屏。
- 原生 `roleRelationshipGraphView.ts` 改为薄适配器，继续读取原全局角色 / 关系提供器，使用原 `buildHtml`、路由、图标和文档 API。Lite 的 `src/anh/relationshipGraph.ts` 只提供真实工作区读取、路径归一化和文档打开；同步 watch 使离开再返回同一根的旧会话仍然退休。
- 图谱类型抽入 Code 的 `roleRelationshipGraphTypes.ts`，原 Core 导出位置保留，前端重新导出同一份类型。共享协议的类型依赖无需导入原生启动入口或整个图谱实现。

正式 Lite 入口不再注册关系图谱弹窗 overlay，也不通过浏览器事件打开弹窗。旧的独立页面 / 弹窗组件仍供原浏览器测试夹具使用，其 in-process bridge 也委托同一个 Code 会话控制器；没有保留第二套业务协议。

## 原页面与资源

直接构建 Code 原 `RoleRelationshipGraphPage.vue`，保留 Sigma、原布局 / 筛选 / 关系详情 / 悬浮卡片及手机宽度样式。新增单页入口和定向构建，接到 Code Core 与 Lite 的已有 `build:compat` 链；资源通过原扩展资源路由交付。没有启动完整 SPA 构建或开发服务。

原页面发送请求编号并忽略不匹配的旧回执。侧栏折叠和卡片滚轮修饰键偏好通过标准 Webview `getState` / `setState` 保存，保留未知状态字段并兼容旧 localStorage；不允许 localStorage 的沙箱也能使用。Webview 页面卸载会清理 Vue 页面及原绘图生命周期。

角色与关系仍从 Code 原 `.ojson5`、`.rjson5`、JSON5 等资源及原解析 / 增强规则取得，不增加 Lite 数据格式。本批不改变追踪数据库，也没有新增 JSON / SQLite 写入或迁移。

## 验证

最终相关6文件55项，按最终源码去重：

- `roleRelationshipGraphPage.test.ts` 12项：共享协议、请求关联、慢读取合并、源白名单、刷新 / 工作区 / 关闭保护、错误及重试；原命令、单例、serializer、所有权和失败清理；实际原生适配器；实际构建页面挂载、偏好恢复、过期错误和卸载。
- `relationshipGraphHost.test.ts` 9项：真实数据提供器、原源打开合同、延迟读取 / 切换 / 卸载、合并刷新、资源问题及未打开工作区的可见错误。
- `relationshipsCompatibility.test.ts`、`relationshipEnhancer.test.ts`、`codeWebviews.test.ts` 另26项：原复杂角色 / 关系资源和通用 Webview 回归。
- `codeWorkspace.test.ts` 定向8项：2项真实 Lite 图谱工程及6项实际扩展生命周期；另286项未运行。实际原角色库 / 关系画布进入图谱，源文件字节不变；原 JS 资源逐字节比较。图谱移动至右侧分屏后原命令保留该分屏；源读取期间根往返不会显示旧文件。

最终测试日志为父目录 `.role-graph-regression-final.log`（47项）和 `.role-graph-integration-final.log`（8项）。较早日志含测试替身、旧弹窗断言和类型依赖修正前的失败，不作为最终证据。页面挂载测试仅提供 WebGL 构造器占位以加载库，不创建真实绘图上下文，不能作为 WebGL 图形或 Android 触控验收。

共享 Core / preview 构建、原页面定向构建 / 类型、两端完整类型及本批 Core / Lite / 原页面 lint、相关空白检查通过。最终类型 / lint 证据为 `.role-graph-{code-types,lite-types-final,page-types,code-lint,lite-lint-final,page-lint-final,lite-availability-lint}.log`。没有新增 Android 真机、原生 Extension Host UI 或完整浏览器几何布局验收，也未宣称新增两种数据库验证。

较重检查继续串行 BelowNormal、Node 堆上限2048 MB、Vitest 单 worker。无开发服务器、完整 SPA / APK 构建、提交或部署；其他平台 API、Lite Editor / ANH Lite 独立分发和实际跨设备接续仍属于完整持续目标。

14:37收尾审计：项目 / 其他非Codex Node及esbuild为0，工具Node7个，实际驻留合计47.6 MB，可用物理内存11.38 GB；本批所有检查进程已退出。证据 `.role-graph-process-final.log`。
