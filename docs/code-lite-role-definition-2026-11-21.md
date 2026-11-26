# 复杂角色库共用定义定位（第120节）

## Code 源码与两端接线

Code 原生定义提供器、原 `andrea.openFileAt` 的 native / portable 角色解析适配、显式 `andrea.openRoleSource` 和角色树文本打开流程继续调用 Code 所属 `src/compat-core/roleDefinition.ts`。Lite 没有增加自己的角色定义语法或修改工程文件格式。

JSON 类库改用 Code 已有依赖 `@croct/json5-parser` 的语法树，按 `parseJsonRoleData` / `flattenJsonRoleTree` 的原容器规则查找声明：根数组、优先的 `roles` / `characters` 数组、单角色、根对象映射以及 `JSON_ROLE_CHILD_KEYS` 中的嵌套数组 / 对象映射。只沿角色容器查找，不递归读取任意元数据中的 `name` 或别名数组。

原规则中根对象映射和嵌套映射的区别保留：根映射的普通值用键命名，对象显式 `name` 即使无效也覆盖根键；嵌套映射的空 / 非字符串名称使用键，字符串子项使用字符串本身。重复字段取最终值，根数值键遵循 `Object.entries` 顺序，子容器遵循原常量顺序。测试将这些结果与真实共享加载器比对。

定位支持已有七种 JSON 扩展的源码查找、带引号 / 不带引号 / 转义键和值、原注释和 BOM。新增只读 `json5SourceLocations.ts` 适配已有语法树依赖的缺口：原 `json5` 先校验源文本，使用同一解码规则将内存副本中的属性名、字符串和数字字面量提供给原语法树；不自行实现对象 / 数组结构解析。合法的转义标识符、保留字属性、单引号内双引号、特殊字符串转义、`.5` / `1.` 等原库写法均保留可读。

每个名称 / 属性 token 的语法树位置映射回原 UTF-16 源位置，不使用序列化结果的位置。解析器按 Unicode 码点计数，适配层同时处理 emoji、换行和转义长度差异；原文本和未知字段没有写回或规范化。

## CSV / TSV

在已有 `delimitedRoleFile.ts` 中提供 `delimitedRoleDefinitionOffset`，复用同一个分隔符检测、带引号单元格扫描器、表头识别和名称别名。没有第二套 CSV 解析器。

带表头时只查实际名称列；重复名称列与原 `assignHeaderValue` 一样使用最后一个非空值。没有表头时只查首列。描述、别名、未知列和表头内的同名文字不会成为定义。CSV / TSV 均支持逗号 / 分号 / 制表符自动识别、引号内 CRLF、双写引号、中文名称表头和原始 UTF-16 源位置。

## 读取、打开与边界

本批仅更新读取后的定位，不改变原库加载 / 发现政策，不改写未知字段、源文件或设置 / 两种数据库。Lite 实际临时工程覆盖复杂对象映射、中文嵌套容器、描述先出现的 CSV / TSV 和百分号路径；从真实角色导航及两种源命令读取当前未保存 TextDocument，核对选择、脏内容和磁盘原字节。

Code 源码直接进入 Lite 的严格类型检查后，已有表格解析器补齐经过长度检查的索引类型，层级父引用接口允许原实现实际传入的 `undefined`。这两处是类型兼容修正，没有改变加载结果或格式。

树入口仍遵循原角色卡偏好和大文件阈值：文字模式超过阈值时仅搜索原前 8 KiB。该片段若是被截断的 JSON，不再用全局名字正则猜位置，文件仍打开且保持原选择；显式源命令读取完整文档，可在完整有效 JSON 上定位。真正损坏 / 不完整 JSON 同样无精确结构位置；显式源命令沿用首行回退。TXT、Markdown 和 TOML 原定位规则未在本批重做。

这不是完整 Code 扩展 / 全部工作区兼容性的最终验收。实际 Android / Extension Host 界面、其他平台 API 和独立扩展分发仍需继续，完整移植目标保持 active。

## 验证

最终 Lite 相关五文件 366 项通过，日志 `.role-definition-lite-regression.log`；Code 原生三文件 70 项通过，日志 `.role-definition-native-tests.log`。原生测试包含真实 native 打开适配器和共享定位器，宿主 API 使用替身；Lite 临时工程测试通过真实 portable ANH 入口和命令 / 文档注册表。

整组回归还修正既有大纲元数据测试的时序假设：实际文件删除通知可以退休首次读取，断言改为等待当前刷新结果，继续验证未追踪状态和实际字数。没有放宽生产代码的退休保护或移除断言。

最终 Code 全量编译、共享 Core 实际构建、Lite 全量类型检查通过，日志分别为 `.role-definition-code-compile.log`、`.role-definition-core-types.log`、`.role-definition-lite-types.log`。Code 本批六文件和 Lite 本批三文件 lint 均零错误 / 警告，日志 `.role-definition-code-lint.log`、`.role-definition-lite-lint.log`。

`.role-definition-browser-bundle.log` 证明 Code 原文件 / 角色源命令及实际新定位器打包成单个无 Node 导入的浏览器 ESM 模块，并在模拟标准宿主上执行原参数、树偏好、取消和复杂格式定位。它不是 Android / Extension Host 或实际浏览器界面验收。

所有重型检查串行、BelowNormal、2 GB JS 堆，Vitest 限一个 worker；不启动开发服务器或完整 SPA / APK 构建。无提交或部署。

最终差异空白 / 冲突标记检查通过；`.role-definition-process-final.log` 记录项目 / 非工具 Node 和 esbuild 为 0，工具 Node 7 个、合计约 50.9 MB，可用物理内存约 11.79 GB。本轮一次测试采样中运行器 / 单 worker / esbuild 合计约 445 MB，均为 BelowNormal。
