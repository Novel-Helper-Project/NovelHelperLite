# ANH Lite 扩展入口与工作区生命周期（2026-11-21）

## 实际改动

`src/anh/extension.ts` 成为 ANH Lite 的普通 `activate(context)` / `deactivate()` 入口，实际调用 Code 所属 `src/lite/extension.ts`。Hello、原图形向导、项目设置、脚本、预览、Typst、批量导出、校对、查找键、数据库维护和写作树等适配器从 Quasar 启动文件迁入扩展入口。业务仍读取既有 Code 工程与数据库，没有新增 Lite 格式。

`src/anh/manifest.ts` 复用 Code 生成的配置、命令声明及片段资源，提供捆绑扩展描述符。`src/anh/contributions.ts` 负责自定义编辑器、菜单、文件操作、文档保存、写作活动与关系图覆盖层。每项注册立即进入扩展 subscriptions，后续注册失败也能释放已取得的资源。关系图组件改为延迟导入。

Lite Editor 的 `codeWorkspaceExtensions` 只负责通用工作区监听、串行停用 / 激活、连续切换合并及卸载；不包含 ANH 功能注册。启动文件仅安装原页面 i18n、注入扩展描述符、开发者重载入口和应用退出清理。

## 清理与退休

- ANH 私有宿主命令随扩展激活和释放，消除启动时全局注册而未持有 disposable 的情况。宿主命令或第二个时间线编辑器发生冲突时，回收之前的局部注册，并保留外部注册。
- 通用扩展宿主对已进入但失败的 activate 也 await 模块 deactivate。先完成异步业务收尾，再逆序清空 subscriptions，最后 await 宿主贡献释放；异步清理失败不覆盖原激活异常。
- 原 Code portable 入口即使导航 shutdown 失败，也继续 await 写作统计停用；清空旧控制器引用后允许下一轮激活。导航和写作统计仍使用原业务服务。
- 工作区切换只在上一轮真正结束后激活新一轮，排队中间版本不启动。ANH 入口同步记住任何根 / 工作区身份变更，即使离开后立即回到同一个根，也不发布旧 Hello 启动；卸载后不会重新排队激活。
- 保持声明式配置 / 片段 / 快捷键在普通 deactivate 后仍可查询，只在 unregister 时移除，与既有扩展宿主语义一致。

## 验证

- `.extension-lifecycle-tests.log`：通用生命周期和工作区加载器 2 文件13项通过。
- `.anh-entry-tests.log`：真实工作区首轮4项通过，验证完整入口连续加载 / 卸载、命令冲突 / 编辑器冲突恢复和旧 Hello 启动退休。
- `.anh-extension-regression.log`：最终3文件191项通过，包含原有完整真实工作区回归和新增6项真实入口验证。追加覆盖晚期 Core 激活失败时先收尾后移除宿主，以及真实导航 shutdown 失败后写作统计仍得到 flush、命令释放后可以再次激活。测试故障注入产生的预期错误输出不代表未处理失败。
- `.anh-extension-code-compile.log` / `.anh-extension-lite-types.log`：Code 全量编译、Lite 全量类型通过。
- `.anh-extension-code-lint.log` / `.anh-extension-lite-lint.log`：本批两端源码与相关测试 lint 零错误 / 警告。

所有重型检查串行、BelowNormal、Node 堆上限 2GB、Vitest 默认单 worker，无开发服务器。回归运行中协调进程和唯一 worker 驻留合计约456MB，避免按 CPU 核数创建大量测试进程。

两仓本批 diff 检查及新增源码 / 测试 / 报告空白检查通过。`.anh-extension-process-final.log` 确认项目 Node / esbuild 任务0个、其他非工具 Node 任务0个；7个工具 Node 驻留共36.1MB，系统可用内存约12.23GB。

## 边界

本批落实捆绑 ANH Lite 的入口和资源所有权，尚未实现可独立下载 / 安装的扩展包分发；仍有宿主平台 API 和工程接续的实际 Android / Code Extension Host 验收需要继续。自动化生命周期测试不能替代全部平台功能验收。无提交、部署或新 APK，完整移植目标继续 active。
