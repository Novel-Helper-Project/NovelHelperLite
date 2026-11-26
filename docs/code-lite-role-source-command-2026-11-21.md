# 共用 Code 文件定位命令（第118节）

## 业务与边界

`andrea.openFileAt` 原来只在 Code 原生入口注册，并且直接依赖原生 Hover 缓存和主扩展。现在命令仍归 Code 的 `src/commands/openFileAt.ts` 所有，ANH Lite 的 portable 入口直接注册同一源码。Lite Editor 继续只提供标准 commands / workspace / TextEditor API，没有新增 ANH 私有文件定位桥。

原生适配器 `src/commands/nativeOpenFileAt.ts` 提供 Hover 命中查询；Lite 使用现有导航服务的 `getHit`、`findPortableRoleDefinition` 和既有角色库。两端都通过已有 `roleDefinitionOffset` 定位，并读取当前 TextDocument，包括未保存内容。工程路径、文件格式和数据库布局保持原样。

## 原命令行为

- 接受 `[fsPath, line, character]`、`(fsPath, line, character)`、带原别名的对象，以及 JSON 字符串数组 / 对象。修复原实现声明支持但实际无法处理普通位置参数的问题。
- 行列沿用零起点，省略和 JSON 的 null 行列沿用零值。拒绝负数、非整数、布尔、NaN / Infinity、空路径和 NUL；显式无效参数不改为跳转光标下的其他角色。
- 无参数时只查询捕获的活动编辑器、光标和文档版本；定位使用原角色定义查找链，包含原资源路径及按角色类型的配置 / TXT 回退。
- 字段定位失败但角色带有 sourcePath 时，保留原打开源文件首行的行为；例如旧对象映射角色库仍可打开，不能据此声称该形态已支持精确字段位置。
- 用实际文档验证行列后以 `preview:false` 打开并定位。纯定位不保存正文、角色库、项目配置或数据库。
- 每次请求拥有取消令牌和工作区监听器。扩展卸载、工作区变化和新请求会取消旧请求；查找期间源文档关闭 / 编辑、光标移动或编辑器变化时不打开旧结果。展示完成后也重新检查取消和目标文档版本，再修改选择 / 滚动。
- 保留已有命令注册，不在卸载后补注册。真实读取错误仍向调用方传播；已取消请求的读取失败不继续提示或展示。

## 验证范围

相关验证见本批 `.open-file-at-*` 日志。新增的实际工作区用例使用真实文件系统、Lite 文档 / 命令接口、完整 ANH portable 激活和原角色解析器。JSON5、Markdown、TXT、CSV、TOML 资源的路径、零起点位置和文件 / 配置原字节均有断言；另验证 OJSON5 对象映射首行回退与未保存的角色源文本。

原生测试加载真实 native 适配器、原 Hover 命中逻辑与原 live-document 定义查找，标准宿主 API 使用测试替身。浏览器验证将真实 Code 命令构建为无外部运行时依赖的 ESM，实际执行原链接格式、位置、取消和卸载。

自动化测试不能代替 Android 真机或 Code Extension Host 界面验收。打开视图本身由编辑器宿主负责；若请求在 `showTextDocument` 已发出后取消，命令停止后续选择和滚动，但不撤销宿主已经打开的标签。原生文件定位可读取用户指定的本地路径，Lite 仍受其已授权工作区文件 API 限制。其他平台 API、独立扩展分发和完整跨平台工作接续验收仍在进行，完整目标保持 active。

## 结果与日志

- `.open-file-at-regression.log`：相关5文件363项回归通过，覆盖工作区、通用导航、命令 / API和扩展生命周期。随后补充首行回退，最终 `.open-file-at-focused-verified.log`：2文件42项专项通过；这些专项大多包含在前述回归中，不能相加作为去重总数。
- `.open-file-at-native-tests-verified.log`：原生适配器与既有角色导航共7项通过，包括原生对象映射首行回退、真实 Code 定位器和未保存 TextDocument。
- `.open-file-at-browser-bundle.log`：真实 Code 命令的浏览器 ESM 构建和执行通过，没有 Node 内建依赖、动态导入或外部运行时导入。
- `.open-file-at-code-compile-verified.log`：Code 全量 TypeScript 编译通过，原生输出已更新。Lite 全量类型结果见 `.open-file-at-lite-types-complete.log`。
- `.open-file-at-lite-lint-final.log` / `.open-file-at-code-lint-scoped.log`：本批4个 Lite 测试 / 脚本、5个 Code 命令 / portable / 测试源码零警告。原生 `activate.ts` 额外检查有0错误、58条既有警告，因此包含它的零警告检查未通过；`.open-file-at-activation-lint-baseline.log` 将本批两处接线修改在内存中还原后逐一比对，证明58条警告的规则、文本和行列全部相同。

检查串行、BelowNormal、2GB堆，Vitest单worker；测试协调进程与唯一worker的一次采样合计约412MB。没有启动开发服务器、完整SPA / APK构建、提交或部署。进程收尾审计见 `.open-file-at-process-final.log`。

最终Lite全量类型通过；收尾项目 / 非工具Node与esbuild为0，工具Node共7个、驻留约40.6MB，可用物理内存约11.98GB。
