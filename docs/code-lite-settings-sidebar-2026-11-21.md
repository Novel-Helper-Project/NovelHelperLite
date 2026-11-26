# 原版设置侧栏共用提供器（第144批）

此前 Lite 的 `andrea.settingsView.focus` 是打开完整设置标签页的替代命令，原清单声明的设置侧栏没有实际提供器。本批移除该替代行为，注册原 `andrea.settingsView`，让标准侧栏容器与 focus 命令显示原版设置页面。

## 实现

- Code 所属 `portableSettingsView.ts` 抽出原设置侧栏的标准 WebviewView 提供器与注册入口，公开为 `@anh/compat-core/settings-view`。Code 原生包装类、注册入口与 Lite 共用同一生命周期、消息处理和原 `PortableSettingsProvider`。
- Lite 使用已有原设置页面构建产物、资源桥、原配置 schema、快速配置键和消息协议。完整设置、快速设置和侧栏复用同一平台设置宿主，不新增工程配置格式或业务页面。
- 视图保留 `retainContextWhenHidden`；替换解析、取消、卸载和注册失败均释放消息 / 工作区监听并取消模型发现请求。生成 HTML 后再次校验会话，防止发布生成过程中已经退休的页面。
- 工程设置继续写入 `.vscode/settings.json`，保护未保存 Monaco 草稿；保留 JSONC 注释、CRLF、未知键、语言覆盖与嵌套值，并更新干净编辑器文档。全局设置继续写入设备用户配置。
- 沿用宿主的工程身份和写入队列检查，离开再返回同一工程也使旧会话永久失效；排队中的旧全局写入不会因返回原路径而重新生效。原增强编辑器设置和完整设置标签页仍由各自原命令打开。

## 验证

全部命令串行、BelowNormal、Node 堆 2 GB，Vitest 单 worker，没有启动开发服务器、完整 SPA / APK 构建、提交或部署。

- `.settings-view-preview.log`：共享 preview 编译通过，新增公开导出可解析。
- `.settings-view-providers.log`：原快速设置 / 向导、编辑器设置、原生包装与共享侧栏提供器两文件 33 项通过。覆盖原注册参数、解析后注册失败清理、替换会话的排队写入、取消模型请求及 HTML 生成中退休。
- `.settings-view-workspace.log`：实际 Lite 配置 / WebviewView / 消息传输与临时工作区，6 项通过、374 项未运行。覆盖原侧栏和页面、真实资源读取、JSONC / 嵌套值 / 全局设置、retain 视图、脏文件保护和工程往返时排队全局写入退休。与前项去重共 39 项。
- `.settings-view-code-compile.log`、`.settings-view-lite-types.log`：Code 完整编译、Lite 完整 vue-tsc 通过。
- `.settings-view-code-lint.log`、`.settings-view-lite-lint.log`：本批两端源码、相关测试和新增验证脚本定向 lint 通过。
- `.settings-view-browser.log`：公开包独立打包为单一浏览器 ESM 并执行原注册 / 消息协议、嵌套值、工作区与全局作用域、增强设置命令、会话退休与清理；产物零外部 / 动态 / Node 导入。首次验证发现测试 shim 缺少原本使用的 `env.language`，补齐后通过，产品模块无需增加平台依赖。

ESM 验证使用注入宿主执行，不等同于真实浏览器页面或 Android 真机验收。本批不更改数据库格式，没有新增 JSON / SQLite 专项。完整多视图布局、其他 API / 激活协议、独立扩展分发、其余原版模块与真实跨设备 Git 接续仍需继续；完整目标保持 active。

相关九个源码 / 配置 / 测试 / 新报告文件尾随空白及新脚本语法检查通过。20:27:09 收尾确认项目 / 其他非工具 Node 与 esbuild 为 0，7 个工具 Node 驻留共 47.9 MB，可用物理内存 8.12 GB；所有检查会话已结束，见父目录 `.settings-view-process-final.log`。
