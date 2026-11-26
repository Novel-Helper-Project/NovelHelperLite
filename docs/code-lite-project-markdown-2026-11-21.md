# Code / ANH Lite 共用工程 Markdown 解析（2026-11-21）

## 实际接入

Code 原 `ProjectConfigManager` 中的元数据解析及 `projectKeywordConfig` 中的有效关键词读取已提取到 Code 所属 `compat-core/projectMarkdown.ts`。原管理器和关键词服务实际调用共享入口；Lite 的 `parseAnhProject` 与角色资源发现也调用同一份实现。Lite 删除独立章节表、日期回退和字段别名解析，项目元数据类型直接使用共享类型。

原配置字段定义、章节别名和关键词正规化函数移入 `compat-core/projectConfigDefinitions.ts`，Code 原导入路径保留转出层，继续供补全、装饰和诊断使用。没有另建 Lite 专用工程格式。

## Code 行为与接续

- 项目元数据使用最后一个非空匹配章节，包括中英文别名和重复标题。空章节不清除已有元数据；原缩进、空行处理、CRLF 内容和 `## ` 标题识别规则保留。
- 标签保持 Code 原来的英文逗号 / 换行分隔规则；整行 `//` 注释不会贡献标签。Lite 不再把中文标点或分号另作标签分隔符。
- Code 原本就区分元数据中的关键词展示与实际资源发现：元数据按最后非空别名读取，实际发现优先标准章节，且空标准章节可以覆盖别名。现在两端分别调用同一共享入口，避免只展示一致、实际加载文件仍不同。
- 已有 UUID 和时间继续读取；缺失 UUID / 时间由平台注入的生成器与时钟补全返回值，读取不写回文件。非法时间保持 Code 原来的 Invalid Date 行为，不由 Lite 静默替换成当前时间。
- 真正临时磁盘上的读取测试核对原文仍逐字节保留，包括未知章节。项目配置编辑后的通用无损写回不属于本批功能。

## 验证

- `.project-parser-regression.log`：8 文件 77 项通过。包含原生磁盘上的 Code 管理器与 Lite 返回值比较、实际 Lite 资源发现、配置补全 / 诊断、初始化、角色兼容和原 Hello / 向导。
- `.project-parser-legacy-compare.log`：从 Git HEAD 取出改动前 Code 元数据实现，在隔离执行环境中与新共享解析器比较512组 LF / CRLF 组合；所有字段结果一致。固定时钟及 UUID 消除平台生成值的差异。
- `.project-parser-keywords-legacy.log`：从 Git HEAD 取出改动前有效关键词读取器，与新共享实现比较162组标准 / 别名 / 重复 / 空章节 / 注释组合，全部一致。独立旧实现对照避免仅用两个都调用新实现的宿主互相证明。
- `.project-parser-core.log` / `.project-parser-preview.log`：共享 CommonJS 和 ESM 产物生成通过。
- `.project-parser-code-compile.log` / `.project-parser-lite-types.log`：Code 全量编译、Lite 全量 vue-tsc 通过。
- `.project-parser-code-lint.log` / `.project-parser-lite-lint.log`：本批两端源码及新增测试 lint 零错误 / 零警告。
- `.project-parser-browser-bundle.log`：实际 Vite 产物构建并执行通过；共享解析器独立 ESM 无外部导入、无 Node 内置模块替身，没有启动服务或写出构建目录。

检查串行、BelowNormal，类型 / lint / 浏览器验证使用2GB堆上限，Vitest默认单worker。本批无提交、部署、新APK或新增 Android 真机 / Code Extension Host 手动验收。

源码、测试及报告空白检查通过。`.project-parser-process-final.log` 确认收尾项目 Node / esbuild 任务0个，7个工具Node常驻内存合计35.5MB，系统可用内存约12.9GB。

## 后续

`project-config.json5` 的运行时解析和默认索引键进一步共用、其余平台API、独立 Lite Editor / ANH Lite 分发和实际跨平台工程接续仍需推进。完整移植目标继续 active。
