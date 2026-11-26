# Code 功能引导与内置文档接入 ANH Lite（2026-11-21）

## 共享源与实际接入

Code 的 `guidePage.ts` 和 `docViewerPage.ts` 现在是原生资源宿主的薄入口，实际命令、Webview、目录、文档注入、主题同步、状态恢复和释放流程位于同一份 Code 所属 `src/guide/portableGuidePages.ts`。Code 自己也调用这份控制器；ANH Lite 通过 `@anh/compat-core/guide` 调用，未另写一份业务页面。

Lite 扩展激活时注册原 `AndreaNovelHelper.showGuide` / `showGuideDoc` 命令及 `andrea.guide` / `andrea.guideDoc` 序列化器，保留原命令面板贡献。页面直接打包 Code 的 `media/guide.*`、`media/doc-viewer.*`、全部 `media/docs/*.html` 和原图片 / 图标。Lite 的新增模块只负责资源读取与扩展接线；通用编辑器层不包含 ANH 文档目录或新工程格式。

Code 原文档目录只列了 71 篇，而已有 84 篇源文档。本次把自动 Git、自动滚动、自定义快捷键、数据库、文件追踪、查找键、名字生成器、Obsidian 兼容、角色卡管理、角色追踪、设置参考、标签和版本更新这 13 篇补进共用目录，两端同时得到修正。测试比较实际源文件名单，而非仅断言一个固定数字。

## 宿主 API 与资源桥

- Lite `env.openExternal`：Web 打开浏览器标签页并清除 opener，弹窗阻止返回 false；Android 调用本地 `ExternalNavigationPlugin`，通过系统 `Intent.ACTION_VIEW` 打开 HTTP / HTTPS / mailto / tel。当前不支持本地文件等其他协议，返回 false。没有新增 WASM 或 Git 依赖，原生 Git 仍是既有 JGit。
- Webview 的外链点击现在进入宿主，避免把原文档 iframe 导航走；原 command 链接继续按已有白名单处理。
- 原文档把图片 URI 放在内联脚本的 JSON 中，浏览器资源桥此前只处理 DOM 的 src。现在同一桥会在脚本执行前解析这些资源，并继续使用原 `localResourceRoots`、所属面板和读取字节限制。越界资源转为 about:blank，不交给资源读取器。共享控制器映射每个完整图片 URI，避免在已编码的目录 URI 后直接拼字符串。
- `CodeSettings` 接入通用注册表的 `@ext:` 过滤，按真正贡献设置的扩展筛选，并支持文本词搜索。相同键仍遵循原先注册者优先；即使 schema / 默认值不变，贡献所有者变化也通知界面更新。原引导页的 ANH 设置入口由此可以使用原标准查询。

## 原路径释放与生命周期

“释放文档”继续使用 `novel-helper/docs/`，复制原 HTML 和原二进制图片至 `images/` 子目录；写入由两端标准 `workspace.fs` 负责。沿用明确的覆盖确认，捕获确认前的工作区，在读取 / 建目录 / 写入之间检查工作区与页面生命周期；未保存文档在读源前及真正写入前均检查。双击不会并行释放，失败明确报告已完成文件数。

这是逐文件发布，不能宣称整批事务或对外部进程提供原子比较交换。测试证明在确认期间切换工作区不开始列举 / 写入，读源过程中出现未保存修改不会覆盖该文件；未测试断电恢复。

关闭页面或扩展卸载清理主题监听、消息监听、命令、序列化器和面板；迟到的模板读取不再恢复页面。保留一个面板并在再次执行时 reveal；原文档当前页状态可通过标准序列化器恢复。

## 验证记录

`.guide-port-regression-verified.log`：五文件 **46 项通过**，包含原页面脚本实际在 JSDOM 运行、引导命令 / Wiki / 设置桥、源文档完整性、JSON 中完整图片 URI、主题消息、真实临时目录的原 HTML / SVG / PNG 释放、退休拒写、未保存保护、序列化恢复、资源权限和外链转发、配置注册 / 扩展生命周期。新增 Web / Android 运输选择测试模拟平台 API，不等于实际浏览器或设备验收。

`.guide-port-assets-final.log`：实际 Vite 输出核对 **84 篇文档、42 个原图片文件、18 个图标**，内容逐字节一致，另核对原页面 HTML / JavaScript。使用临时模块加载实际打包结果，结束后删除临时文件；没有开发服务器或完整 SPA 输出。可通过 `npm run test:guide-assets` 重现。

`.guide-port-android-compile.log`：新增 Java 插件使用真实 Android 35 SDK、项目已编译 Capacitor 类库及 javac 编译成功，得到本地验证 class。`MainActivity` 已注册插件；未据此宣称完整 APK / 安装 / 系统应用跳转已经验收。

初次专项发现目录漏列 13 篇，补齐到共享目录；后续图片断言修正为检查宿主返回的完整 URI。首次资源校验尝试从 data URL 加载相对资源模块，因缺少有效 import.meta.url 基址而失败，改为临时文件模块后通过；这未改变产品资源路径。首次 Lite lint 报两处无 await 的 async，已改为显式返回 Promise。最终门禁和进程收尾证据见下方。

## 后续范围

本批移植的是功能引导和内置文档，包括 Hello / 初始化向导的说明文章；不把它当作完整 Hello 首页或初始化向导控制器的移植证明。原页面中其他功能按钮仍执行原命令，尚未实现的宿主命令继续明确失败。独立 Lite Editor / ANH Lite 分发、其余平台 API 和 Web / Android / Extension Host 实际操作验收继续，完整目标 active。

全程检查串行、BelowNormal、Vitest 单 worker；未启动 dev / preview 服务，无提交、部署或新 APK。

## 最终门禁与进程收尾

- `.guide-port-regression-release.log`：最终源码五文件46项全部通过，12.27秒；`.guide-port-assets-release.log`：最终资源模块再次通过实际 Vite 输出的全文 / 字节验证。
- `.guide-port-code-compile-final.log` / `.guide-port-preview-final.log`：Code 完整编译和实际共享 ESM 产物更新通过，已核对原生薄入口调用共享控制器、ESM 包含补齐的目录与释放流程。
- `.guide-port-lite-types-final.log`：Lite 完整 vue-tsc 通过，含本批测试及 Code 共享源码。
- `.guide-port-code-lint.log` / `.guide-port-lite-lint-final.log`：四份 Code 源码和十五份 Lite 源码 / 测试 / 验证脚本检查通过，零错误 / 零警告。
- 两仓本批 diff --check 通过，十二份新增 / 替换源码和报告另查尾空白与末尾换行通过。未批量格式化或处理其他未提交改动。
- `.guide-port-process-final.log`：项目 Node / esbuild 任务0个；保留七个 Codex 工具 Node，工作集合计约37 MB，可用内存约11.48 GB。没有残留本批开发、打包、测试或类型检查进程。

没有完整 SPA / APK / 实际设备与 Extension Host 操作验收；本批证据只支持上文明确列出的控制器、资源产物、宿主运输选择、编译和生命周期范围。完整持续目标继续 active。
