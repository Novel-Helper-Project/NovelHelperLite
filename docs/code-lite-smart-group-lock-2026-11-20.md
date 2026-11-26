# Code 智能标签组锁移植

本批继续 ANH Core 向 ANH Lite 的持续移植。Lite Editor 提供通用编辑器组锁、默认打开路由和标准命令；ANH Lite 直接运行 Code 原 `SmartTabGroupLockManager`、`SmartTabGroupLockStatusBar`，继续使用原 manifest 的设置、特殊视图分类和排除规则。

## 通用编辑器能力

每组增加锁按钮和菜单项；提供 `workbench.action.lockEditorGroup`、`unlockEditorGroup`、`toggleEditorGroupLock` 和按列号的 `focusGroup`。锁命令使用调用所属标签的组，未指定时使用活动组。普通文件树打开、`showTextDocument`、`vscode.openWith` 和新面板的默认打开路由会避开锁定组：优先复用未锁定组，必要时创建右侧空组。已存在于当前锁定组的标签仍能激活；明确指定列号、分组打开和拖拽仍按用户指定位置执行。锁定不等于只读，不限制编辑、保存和关闭。

通用标签组保留原公开 API，不伪造 VS Code 没有公开的锁属性。内部适配器按稳定组对象取得可释放的自动锁，检查实际 store 组身份；释放不切换焦点。每次手动锁/解锁都会增加版本，即使重复写入相同值也使旧自动锁失效。工程切换清理自动锁并永久退休旧凭据，离开再返回同一工程不能复活它。手动锁保存到设备原布局状态；自动锁不被保存成永久手动锁。没有增加 ANH 工程文件或数据库格式。

## 同一份 Code 管理器与状态栏

Code 原管理器增加可选的目标锁宿主。原生 Code 继续通过内置命令串行聚焦目标、锁定/解锁并恢复此前焦点；Lite 通过通用组锁凭据直接操作，不需要聚焦目标。原生公开 API 不提供锁状态/所有权，因此本批的版本化手动接管保护属于 Lite 宿主能力；原生回退不能据此宣称获得同等手动锁所有权检测。

共享生命周期同时修复原逻辑的几个问题：启动时关闭后再启用也会订阅标签变化；所有相关配置变化都重新分类；禁用/停用/卸载释放受管理锁；组删除或排序不再以数组下标作为身份；后台特殊组也参与维护；延迟取得锁后重新检查当前资格，卸载或配置变化不会留下孤立自动锁。状态栏订阅真实管理状态变化，异步取得锁后及时显示绿色“运行中”。不支持的 Notebook/Diff 输入类型不会因宿主缺少构造器而触发 instanceof 异常。

`src/lite/smartTabGroupLock.ts` 使用扩展 context 管理原控制器和状态栏；宿主在卸载后才返回时不再安装。Lite 可移植激活入口等待初始化完成，既有工程集成测试也显式等待同一入口。原排版设置中的智能锁开关及状态栏命令继续使用原 Code 的 command/configuration 系统。

## 验证与边界

新增11项回归：10项以真实 Lite store/TabGroups 运行共享管理器、原状态栏及可移植挂载入口，另1项验证标准命令按来源分屏路由和显式聚焦。覆盖初始关闭后启用、完整分类设置、后台组、手动接管、相同值手动写入、索引改变、延迟取得锁后卸载、工程离开再返回、原生命令路径及焦点恢复、自动/手动持久化、已有标签、未保存正文、原状态栏和卸载清理。

真实 OPFS/Monaco/Webview 验收：原 Code 管理器锁定独立预览，默认打开正文创建另一组，实际输入“手机记录灵感”后卸载/重挂，焦点/原模型/dirty保留；再用标准命令手动接管预览锁，卸载控制器后该锁仍在，实际保存正文并核对原UUID和JSONC注释。最终warning/error为0，截图父目录`.group-lock-browser-final.jpg`。夹具直接挂载/卸载本贡献，不冒充完整生产扩展卸载UI验证。

全量 **84文件、859项通过**（94.85s，maxWorkers=2，默认超时/全部断言保持）。Lite vue-tsc、完整源码lint、本批测试/夹具lint及Code完整TypeScript/scoped lint通过。首次构建虽成功，但暴露可选Notebook/Diff构造器的静态缺失导出警告，改用Reflect能力查询及普通输入回退；随后原管理器/标准命令相关2文件51项再次通过，最终生产包重新构建。

热更新旧标签时捕获两条Monaco restoreViewState的Canceled日志，早于最终完整刷新流程；按时间保存的日志证明20:38:45Z后的正式流程没有新增warning/error（父目录`.group-lock-console-final.json`保留原始记录，没有清空旧错误）。该HMR恢复取消现象未在本批修复，不把刷新后的零新增错误描述为整个开发标签从未报错。

最终Code完整TypeScript/scoped lint再次exit0（`.group-lock-code-types-final.log`、`.group-lock-code-lint-final.log`）。SPA生产构建exit0（`.group-lock-build-final.log`），可选构造器缺失导出警告已消失，既有Node适配器externalize/浏览器支持数据/大chunk提示保留。三个实际压缩Worker执行检查均exit0（`.group-lock-script-worker.log`、`.group-lock-role-worker.log`、`.group-lock-count-worker.log`）：原01–06脚本/唯一QuickJS WASM/native返回与字节、角色搜索、长文计数。最终源码在另一个干净浏览器标签完整重验通过，全部warning/error为0（`.group-lock-clean-console-final.json`），最终截图已更新；旧HMR错误仍保留在此前日志中。

Android APK/真机/软键盘仍待验收；原生 Code 宿主命令分支经过共享测试和TypeScript验证，没有在真实VS Code窗口新增验收。独立扩展包、完整Typst编译字体、更多Node/vscode/MCP、Notebook/Snippet WorkspaceEdit及资源整体预览/撤销等继续留在原目标中。没有提交或部署，目标保持active。
