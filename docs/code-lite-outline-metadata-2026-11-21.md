# Code / Lite 跟随大纲元数据提示

Code 原生和 ANH Lite 共用 `andrea-novel-helper/src/Provider/view/trackedOutlineTooltip.ts`，原生侧移除独立的提示格式化实现，只提供原 tracker 的元数据和物理大纲存在状态。原单位、零值回退、万 / k / 千显示的小数规则、时间格式、Markdown 转义和字段顺序均保留。

Lite 的 `src/anh/notesTrees.ts` 通过既有 `readTrackingDatabase` 读取原 JSON / SQLite 数据库；不生成 UUID、不重算字数、不创建缺失数据库、不修改原文件。大纲存在时优先显示其统计，否则回退源文档；不存在的大纲不会使用数据库中残留的 UUID / 大小。损坏数据库显示转义后的读取错误，保留磁盘内容。

共享 `NotesTreeProvider.getTreeItem` 接受同步 / 异步元数据回调，仍经标准 TreeDataProvider 接口进入 Lite Editor 已有通用 TreeView 和 Markdown 提示组件；没有增加 ANH 专用渲染协议。目录仍按层读取。Lite 每个刷新周期共用一个只读数据库快照，配置 / 文件变化 / Git 同步刷新时失效，不为每个子节点重读数据库。共享提供器拒绝退休 / 刷新前的异步结果回写。

Code / Lite 均监听字数配置刷新；Lite 大纲根沿用 Code 空值默认、反斜杠及前导斜杠处理。完整工作区的其他格式和工具仍由原有模块负责，本批没有替换存储结构。

## 验证

- `.outline-metadata-regression.log`：9 文件 **297 项通过**，包括完整 Code 工作区、通用 TreeView、便签 / 大纲、每日计划、文件操作 / 保存 / 监听器及两种追踪数据库。
- 本批新增 8 项真实工作区 / 配置测试：Code 原 JSON / SQLite 后端播种后经实际 TreeView 显示原 UUID / 统计，整个工作区字节不变；自定义反斜杠根、一次刷新共用快照、物理大纲缺失、数据库更新后的刷新、同根往返退休、损坏数据库、原单位 / 零值规则、未追踪项目不创建数据库及不可信 Markdown 转义。
- `.outline-metadata-lite-types-final.log` / `.outline-metadata-code-compile.log`：Lite 全量类型及 Code 全量编译通过，覆盖两端实际调用共享函数。
- `.outline-metadata-code-lint.log` / `.outline-metadata-lite-lint.log`：本批两端源码、测试和浏览器验证脚本 lint 零错误 / 警告；浏览器脚本补齐必需跟随树配置后由 `.outline-metadata-browser-lint-final.log` 单独复验。
- `.outline-metadata-browser-bundle-final.log`：Vite 将实际 Code 树 / 动作 / 元数据源码打包为单一浏览器 ESM，无 Node 全局和运行时导入；执行原月份 / 日期、父节点、元数据字段和异步 getTreeItem。首轮受控浏览器宿主遗漏必需的规则回调，补齐宿主配置后通过，产品接口保持原契约。

自动化使用真实临时工作区、Code 原数据库后端和 Lite 实际读库 / 配置 / TreeView 服务；文档显示门面受控。Android 原 SQLite 插件未在本批修改，现有读取分支使用 `OPEN_READONLY`，但 Node 集成和浏览器打包不代替 Android 真机 / Code Extension Host 界面验收。尚未统一的原生操作适配、其他平台 API、独立扩展包分发及完整跨平台验收继续，完整目标保持 active。

所有重型检查串行、BelowNormal、Node 堆上限 2GB，Vitest 单 worker。回归期间协调进程与唯一 worker 实测驻留合计约 409MB。无开发服务器、完整 SPA / APK 构建、提交或部署。

本批源码、测试、脚本和文档空白 / 冲突标记检查通过。`.outline-metadata-process-final.log` 确认收尾项目 / 非工具 Node 与 esbuild 数量为 0；7 个工具 Node 驻留合计 38.6MB，系统可用内存约 12.2GB。
