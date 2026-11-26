# 标准资源管理器定位接口（2026-11-21，第116批）

Lite Editor 实现 `commands.executeCommand('revealInExplorer', uri)`，并同步接入命令查询与重复注册保护。ANH 使用 Code 所属 `trackedOutlineActions.ts` 的原定位顺序：先写作资源管理器 / 包管理器，均不可用时回退到标准文件树。此批不新增 ANH 私有定位协议，也不修改项目格式。

## 实现

- `src/services/codeExplorer.ts` 拥有单根工作区资源解析、可卸载的视图注册、最近请求归属和界面定位控制器。检查实际文件系统条目；虚拟、越界、缺失资源或未就绪的视图明确失败。
- 复用既有工作区路径边界检查；补齐 UNC 根和 authority 的大小写比较。Windows / UNC 按原生大小写规则解析后采用真实目录项名称，Android / 浏览器路径保留大小写，URI path 不再次解码。
- `FileExplorer.vue` 注册通用视图宿主：展开祖先、保留其他展开项、直接选中并聚焦 / 滚动目标。通过已有 `open-sidebar-tab` 展开外层汉堡侧栏、切换 Explorer；不调用文件打开处理器。
- 已存在但尚未出现在树中的资源先刷新树。刷新提交检查工作区打开代、当前根和请求归属；卸载时使未完成任务失效。
- 同根往返、工作区身份改变、视图卸载 / 替换和较新请求使旧定位永久失效。异步目录读取、刷新、DOM tick 与聚焦之后均校验归属。
- 侧栏在等待宽度持久化读取前注册面板打开监听，避免启动时丢失程序请求。

## 验证范围

最终相关6文件302项回归通过，日志位于工作区父目录 `.explorer-regression-final.log`。其中包含实际 Naive UI 树的6项 DOM 用例，以及标准命令、真实工程、大纲原控制器回退和既有工作区 / 树 / 监听回归。

Lite 全量 `vue-tsc --noEmit` 通过，日志 `.explorer-lite-types-final.log`。本批没有修改 Code 所属源码，未重复运行无关的原生编译。

本批7个源文件 / 测试文件的 ESLint 检查通过，零错误 / 警告，日志 `.explorer-lite-lint-final.log`。检查严格串行、BelowNormal、单测试 worker，最终运行通过 `NODE_OPTIONS` 将主进程和子 worker 堆均限制为2GB；一次抽样中主进程加唯一 worker 约414MB。没有启动开发服务、完整SPA / APK构建、提交或部署。

`test/codeWorkspace.test.ts` 使用真实临时工程 / Node 文件系统和实际 Code 命令注册表，验证原共用定位流程的标准回退、无文件打开 / 写入、目录与根、字面百分号、大小写、UNC、非法目标、同根往返及并发退休。Android / 浏览器路径语义使用受控目录项验证，不作为真机验收。

`test/codeExplorerView.test.ts` 在 jsdom 中挂载实际 Naive UI `NTree` / `NScrollbar`，调用产品使用的同一视图控制器，验证隐藏面板展开、祖先展开、真实选中样式、DOM 聚焦 / 滚动调用、根定位、缺项刷新和退休保护。未启动开发服务，没有完成真实浏览器几何滚动或 Android 触控验收。

已有大纲元数据缓存测试原先把建库触发的第二轮真实文件通知也计入“单次刷新只读一次”。现在只在该缓存共享断言期间停用其实际文件监听；下方真实文件通知 / 刷新失效用例继续运行。

## 边界

仍为单根工作区；不实现系统文件管理器 `revealFileInOS` 或任意外部目录。此批是通用 Lite Editor 接口，ANH 工程文件和两种数据库结构不变。完整 ANH Core 移植目标保持 active；其他平台接口、独立分发和真机 / Extension Host 验收继续。
