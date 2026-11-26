# Code / ANH Lite 共用项目 JSON5 运行时解析（2026-11-21）

Code 所属 `src/compat-core/projectJson5.ts` 提供原工程 JSON5 解析、默认对象和默认角色查找键合并。原生 `projectJson5Config`、`projectKeywordConfig` 与 Lite `projectCompatibility`、实际角色资源发现均调用共享实现；Lite 的解析入口是直接别名，删除独立规则。没有新增 Lite 工程格式。

## 接续行为

- 路径整理、内置查找键别名、多语言分隔符、Unicode NFC 去重、当前项目扩展键前缀沿用 Code 规则。数组查找键条目保持字面值，字符串值才按分隔符拆分。
- `resourceDiscovery` 优先于旧 `autoDiscovery`，includes / excludes 使用原共享正规化；资源关键词使用 Code 整行注释规则。
- 修复 Code 冷启动前缀依赖旧工作区的问题：当前工程声明 `refkeys` 时，`refkeys_author` 首次读取便保持原字段名，不再误变成 `lookupKeys_refkeys_author`。解析不再隐式读取全局前缀状态；原生仍发布该状态给既有匹配流程。
- 未知 JSON5 字段放入 `extra`，读取不改写原文件。Lite 已有渲染器补回 discovery / manifest 字段，字符串使用 JSON 转义，避免查找键里的反斜杠被误改为路径斜杠。
- 原生无效文件继续按既有策略返回默认对象，Lite 继续向宿主报告解析错误；这是宿主策略的保留，不是两种工程格式。渲染器不等于保留注释 / 排版的无损编辑器，原项目设置 UI 尚待下一批移植。

## 验证

- `.project-json5-regression.log`：11 文件112项通过，覆盖原生临时磁盘读取、实际 Lite 资源发现、初始化 / 原向导 / Hello、角色和默认键命令。
- `.project-json5-final-tests.log`：仅移除测试中两处多余类型断言后，18项最终复验通过；Lite 本批 lint 零错误 / 警告。
- `.project-json5-legacy-compare.log`：从 Git HEAD 取出旧 Code 独立加载器，在前缀状态明确设置为当前工程的条件下，648组路径 / 别名 / 发现与清单值对照一致。另外单独复现并修复旧冷读取前缀错误；不声称保留该错误行为。
- `.project-json5-core.log` / `.project-json5-preview.log` / `.project-json5-code-compile.log` / `.project-json5-lite-types.log`：共享 CJS / ESM、Code 全量编译和 Lite 全量类型通过。
- `.project-json5-code-lint.log` / `.project-json5-lite-lint.log`：本批两端 lint 零错误 / 警告。
- `.project-json5-browser-bundle.log`：实际 Vite 独立 ESM 构建并执行通过，零外部 / 动态导入，无 Node 模块替身；验证当前前缀、发现、路径和关键词。

本批检查串行、BelowNormal、2GB堆上限和单worker，无dev服务、完整SPA / APK构建、提交或部署。没有新增 Android 真机 / Code Extension Host 手动验收。原项目设置页面、其他平台 API、独立 Lite Editor / ANH Lite 分发和实际跨平台工程接续继续推进，完整目标 active。

两仓本批diff和新增文件空白检查通过；连同随后第110节原项目设置收尾，`.project-json5-process-final.log` 确认项目Node / esbuild任务0个，7个工具Node合计35.5MB，可用内存约12.56GB。
