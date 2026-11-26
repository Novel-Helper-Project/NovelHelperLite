# Code / Lite 共用 JSON5 无损编辑（2026-11-21）

## 修复的问题

原角色库使用 `json5` 读取，但图形编辑保存直接调用 `@croct/json5-parser`。合法的 `[{name:'安"娜',description:"旧"}]` 和 `[{na\u006de:"安娜",description:"旧"}]` 可以加载，却因语法树依赖的字符串 / 转义标识符支持缺口而无法保存。源位置兼容不等于编辑兼容；本批补齐实际保存链。

## Code 所属实现与复用

`andrea-novel-helper/src/compat-core/json5SourceLocations.ts` 新增 `parseJson5DocumentTree`。先由原 `json5` 校验，依赖支持的文档继续使用原具体语法树；遇到合法 JSON5 的依赖缺口时，复用已有字面量适配层解析临时文字，再通过依赖公开的节点构造器恢复原 token。解码值供修改逻辑使用，原始字段拼写、数字、字符串、注释和空白供输出使用。不会把临时规范化文字写回工程，也不修改依赖的只读字段。

`json5Document.ts` 和 `roleCardDocument.ts` 的所有语法树解析入口改用同一函数，包括新增字段 / 数组元素所生成的值。Code 原生与 Lite 继续复用同一文件模型；关系图、时间线、角色卡及项目设置沿用已有修改、事务、脏缓冲和过期检查，没有增加 Lite 私有工程格式。

覆盖单引号内双引号、转义字段名、保留字、特殊字符串转义、行连接、`.5` / `1.`、十六进制、NaN / Infinity / -0、emoji、BOM 和 CRLF。只修改用户变更的值，未触及的未知字段与字面量保留。新增 / 删除 / 重排仍使用原对象身份与具体节点协调算法。

## 实际链路验证

Code 新增原生单元测试验证具体语法树往返、实际角色卡会话重复编辑、结构变更、关系图 / 时间线和损坏 / 过期源拒绝；原生角色卡控制器另测实际保存消息。

Lite 在真实临时工程里组合 JSON / SQLite 数据库与 JSON5 / OJSON5 角色库，调用实际角色卡编辑器，验证未保存缓冲、撤销、重新加载、过期会话拒绝及磁盘保存。关系图 / 时间线使用实际视觉宿主消息；项目设置通过原表单流程修改转义字段，随后仅保存元数据，验证 JSON5 源字节不再变化。

## 检查结果与范围

- Code 原生三文件 87 项通过：`.json5-edit-native-tests.log`。
- Lite 六文件首次 325 项通过：`.json5-edit-lite-regression.log`；新增项目设置用例后，最终五文件 58 项通过：`.json5-edit-models-final-tests.log`。最终唯一用例合计 326 项（工程文件 268 项 + 其余五文件 58 项），不重复累加两轮。
- Code 全量编译、共享 Core 实际构建、Lite 全量类型检查通过：`.json5-edit-code-compile.log`、`.json5-edit-core-types.log`、`.json5-edit-lite-types.log`。
- 本批 Code 五文件、Lite 四测试文件及浏览器检查脚本 lint 零错误 / 警告：`.json5-edit-code-lint.log`、`.json5-edit-lite-lint.log`。
- `scripts/verify-json5-document-core.mjs` 直接打包实际 Code 模型为单个无 Node 导入 / 动态导入的 ESM，再执行角色、关系图、时间线编辑及源位置 / 过期 / 损坏保护：`.json5-edit-browser-bundle.log`。

浏览器模块构建执行不是实际浏览器图形界面、Android 真机或 Extension Host 界面验收。本批不重做其他角色格式的编辑器，也不宣称完整扩展 API 或独立分发已经完成；持续移植目标保持 active。

全部重型检查串行、BelowNormal、2 GB JS 堆，Vitest 单 worker；无开发服务器、完整 SPA / APK 构建、提交或部署。收尾进程记录见 `.json5-edit-process-final.log`。

收尾源码差异 / 新文件空白与冲突标记检查通过。2026-11-21 07:56（Asia/Shanghai）进程审计显示项目 / 非工具 Node 与 esbuild 为 0；工具 Node 共 7 个，驻留约 51.3 MB，系统可用内存约 11.52 GB。
