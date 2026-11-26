# Code / Lite 角色卡源身份一致性（2026-11-21）

修复角色卡视图与原角色加载器的名称差异。修改前实际编译产物中，`{安娜:"另一段文字",旁注:"安娜"}` 的加载结果是“安娜 / 旁注”，角色卡却是“另一段文字 / 安娜”；嵌套映射的空名称会漏卡，根映射显式 `name:null` 又会多出原加载器不采用的卡片。原来对字符串卡片补充描述时还可能把错误名称写成显式 `name`，改变原库身份。

Code 所属 `RoleCardDocument` 现直接调用第122批共用的 `jsonRoleSources` / `jsonRoleSourceValue`，按原根容器优先顺序及映射投影建立卡片；嵌套映射对空白名称恢复原键回退。路径和真实原始节点继续负责保存，展示投影不替代源树。Code 原生角色卡协议和 Lite 现有编辑适配器无需另写一套业务逻辑。

给原字符串映射添加描述时，显式名称采用原映射键；未编辑的值不具体化。原数字、布尔、null 和数组映射继续可以读取，图形修改仍拒绝覆盖其原始数据，用户可在源编辑器显式调整结构。原根字段的无效名称和未采用容器保持原文；重复字符串值删除后保留其他卡片ID，特殊自有键不会改变对象原型。

未知字段、注释、BOM / CRLF、十六进制和原转义字段名继续由共享具体语法树保留。嵌套空名称只在投影中回退，修改描述不补写名称或继承字段。既有角色卡字段别名 / 样式编辑语义保留，本批不重新定义原角色读取器支持的字段别名。

新增原生测试验证根映射、全部11种子容器、显式名称覆盖、容器优先顺序、特殊字段、重复值ID和受保护值；实际原生保存协议覆盖同一源库。Lite实际编辑适配器新增两种后端配置下的映射角色卡流程，验证脏缓冲、撤销、过期会话拒绝、显式保存和重新加载，旧磁盘文件在显式保存前不变。

这批覆盖共享模型及宿主链路；不代表Android真机、原生Extension Host界面或完整浏览器界面验收完成。没有增加Lite专属角色库、追踪或数据库格式，完整移植目标继续active。

原生四文件60项通过（`.role-card-sources-native-tests.log`），Code全量编译与共享Core构建通过（`.role-card-sources-code-compile.log`、`.role-card-sources-core-types.log`）。所有重型检查仍串行、BelowNormal、2GB JS堆，Vitest单worker；无dev服务、完整SPA / APK构建、提交或部署。

Lite六文件305项回归通过（`.role-card-sources-lite-tests.log`），覆盖实际工程、持久化、资源发现、角色卡、查询键与角色库。新增两条工程用例分别配置JSON / SQLite，但没有在这两条用例中另建数据库；不能把它们单独称为两种真实数据库完整性验收。整组保留此前真实数据库接续的回归测试。

Lite全量类型检查通过（`.role-card-sources-lite-types.log`），本批Code四文件及Lite两测试 / 浏览器脚本lint零错误 / 警告（`.role-card-sources-code-lint.log`、`.role-card-sources-lite-lint.log`）。实际Code模型打包为无Node导入的单个浏览器ESM，执行角色卡名称与原加载器比较、编辑后重载及未知字面量保护成功（`.role-card-sources-browser-bundle.log`）。

本批差异空白 / 新文件冲突标记检查通过。`.role-card-sources-process-final.log`记录2026-11-21 08:21（Asia/Shanghai）项目 / 非工具Node与esbuild为0；工具Node7个，驻留约51.5MB，系统可用内存约11.53GB。测试期间一次采样运行器、单worker与esbuild合计约448MB，均为BelowNormal。
