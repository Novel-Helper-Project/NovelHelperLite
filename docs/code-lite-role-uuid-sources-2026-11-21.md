# Code / Lite 复杂角色库 UUID 写回（2026-11-21）

## 原库接续的真实缺口

原读取器把根对象映射的键当角色名，例如 `{安娜:"另一段文字"}`、`{安娜:42}`、`{安娜:null}` 和 `{安娜:[1,2]}` 都能加载名为“安娜”的角色。旧 UUID 写回却按字符串值匹配，或忽略非对象值。这些角色出现在树里，但添加角色追踪时失败。原嵌套映射在 `name` 为空 / 非字符串时采用映射键，写回同样没有遵循这一规则。

修改前用实际上一批编译产物复现了上述五种根映射和一种嵌套空名称情况：原加载器均能返回角色名，`updateRoleUuidText` 均报“目标缺失或有歧义”。因此本批修复写回身份选择，不修改原库的读取含义。

## 共享实现

Code 所属 `jsonRoleParser.ts` 提供 `jsonRoleSources` 和 `jsonRoleSourceValue`，由原读取入口和 UUID 写回共同使用。保留原顺序：根数组、`roles` 数组、`characters` 数组、单角色对象、根对象映射。根映射对象的显式 `name` 仍可覆盖键；标量则使用键，数组按原对象展开含义投影，忽略的元数据仍按原读取规则处理。

`roleUuidText.ts` 在原始克隆上按这些源位置更新 UUID，并继续调用同一 JSON5 具体语法树修改算法。全部 11 种嵌套角色容器沿用原空名称回退；根映射字符串值中与目标同名的普通文字不会再被误当成目标。重复声明和同名角色的矛盾 UUID 请求在生成结果前拒绝。

对象节点只增加 / 修改 UUID，不补写派生父引用、默认名称或类型。目标是标量 / 数组映射时，保存身份需要把该目标具体化为原加载器能读的对象；数组的原索引值保留。其他节点不重建，原注释、未知字段、字面量、BOM 和 CRLF 延续第121批的无损编辑机制。没有引入 Lite 私有的 UUID 或工程格式。

原生 `roleUuidManager` 和 Lite `roleTracking` 已经调用这个 Code 共享写回入口，本批无须添加另一条平台写入链。Lite 继续使用原工程文件事务、脏缓冲拒绝及原角色追踪存储格式。

## 验证范围

新增 Code 原生测试涵盖根映射的标量 / 数组 / 对象、所有子容器、空 / 非字符串名称、显式覆盖、根容器优先顺序、特殊自有字段、父 UUID 继承，以及重复 / 矛盾请求。Lite 增加共享模型测试及真实工程的“添加追踪角色 → 写回源库 → 重新加载同一 UUID”用例。

这是复杂 JSON / JSON5 / OJSON5 角色身份持久化修复，不是完整扩展 API、全部角色图形编辑功能或 Android 真机验收的完成声明。数据库后端协议和格式未改动；持续目标保持 active。

原生三文件 103 项通过（本批新增身份写回 21 项，其余为定义定位和无损编辑回归）：`.role-uuid-source-native-tests.log`。Lite 六文件 302 项通过，包含真实工程三个新增追踪保存用例、共享持久化、资源发现、角色卡、查询键和库行为：`.role-uuid-source-lite-tests.log`。

Code 全量编译和共享 Core 构建通过，日志 `.role-uuid-source-code-compile.log`、`.role-uuid-source-core-types.log`。检查继续串行、BelowNormal、2 GB JS 堆，Vitest 单 worker；测试期间运行器、worker 和 esbuild 一次采样驻留合计约 441 MB。无开发服务器、完整 SPA / APK 构建、提交或部署。

Lite 完整类型检查通过（`.role-uuid-source-lite-types.log`）；本批 Code 三文件及 Lite 两测试 / 浏览器脚本 lint 零错误 / 警告（`.role-uuid-source-code-lint.log`、`.role-uuid-source-lite-lint.log`）。实际 Code 加载器、UUID 写回和文档模型打包为单个无 Node 导入的浏览器 ESM，执行身份往返和字面量保护成功（`.role-uuid-source-browser-bundle.log`），不等同于实际图形界面验收。

本批源码 / 文档差异及新文件空白、冲突标记检查通过。`.role-uuid-source-process-final.log` 记录 2026-11-21 08:10（Asia/Shanghai）项目 / 非工具 Node 与 esbuild 为 0；工具 Node 7 个、驻留约 51.5 MB，系统可用内存约 11.6 GB。
