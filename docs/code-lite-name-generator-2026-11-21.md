# Code 姓名生成与完整角色向导移植（2026-11-21，第135批）

Lite 已接入 Code 的全部五个原姓名生成命令，以及随机角色、分步角色两个完整向导。原生 Code 与 Lite 实际执行同一批 Code 所属工作流程，Lite 通过 `@anh/compat-core/name-generator-commands` 标准包入口注册；不再只提供角色卡中的简化生成入口，不新增工程格式。

## 共用实现

- 五个原命令：`andrea-novel-helper.generateRandomNames`、`quickGenerateName`、`showNameGeneratorStats`、`generateRandomCharacter`、`generateStepByStepCharacter`。贡献沿用原清单，普通生成、复制、插入、详情、统计均保留。
- 原 `nameGenerator` 目录的界面、选择、翻译、统计、角色流程改为带宿主的工厂，原生注册入口成为薄适配器。共用原文化、风格、姓名生成核心和设置；两个 Lite 生成入口共用服务，Faker 语言字典仍按需加载。
- 分步向导保留先姓 / 先名、自定义姓 / 名、混合文化、翻译、罗马字转写、版本选择和角色信息收集。保留原 SHA-256 姓名身份规则、别名、spelling / romanized / pinyin 查找键及生成元数据。
- Code 原生文件事务从标签建角色宿主提取，两种角色创建入口共用；Lite 复用既有工作区队列、多文件事务和脏缓冲保护。角色文件与 `project-config.json5` 的资源声明在采集信息前捕获原文，最后一次性提交；取消不提前创建空文件。
- 原 JSON5、嵌套 OJSON5、Markdown、CSV、TOML 写入与读取器直接复用，保留旧角色、未知配置字段 / 注释和原显式资源发现规则。Markdown / TOML 的扩展字段名读取沿用 Code 的小写归一化，文件中仍保留原生成字段拼写。
- 请求范围控制器负责标准输入框取消、AbortSignal、工作区退休、重复启动、卸载和详情 / 统计面板释放。插入绑定原编辑器、选区及文档版本，多个名字合为一次有序编辑，不自动保存正文。

## 共用原流程修复

- 生成角色原先同一次操作重复生成两批姓名，现返回进度任务的实际结果，只生成一次。
- “不包含姓氏”现作用于实际输出；数量必须为 1–50 的整数。
- 可选角色信息或罗马字步骤取消时立即结束；翻译取消不会在后续名字上反复重试。
- 混合文化向导选择映射姓名后，保存 / 插入使用确认的姓名，保留原始复合名供别名与版本选择。
- 姓名详情 / 统计页的动态文字转义。Markdown 新角色末尾不再附加会被原读取器当作最后一个扩展字段内容的分隔线；旧记录保持原文。

## 验证

全部检查串行、BelowNormal、Node 堆 2048 MB；Vitest 单 worker。没有开发服务器、完整 SPA / APK 构建、提交或部署。

- Lite 相关 3 文件 75 项通过，另 272 项工作区用例未运行。包括全部五个命令、四种分步顺序、自定义姓名、混合文化映射的保存 / 插入、翻译 / 罗马字别名和查找键、面板转义、退休、并发内容变更及扩展启停。
- 真实 Lite 工作区宿主执行原输入向导，覆盖 JSON / SQLite 两种跟踪数据库 × 五种角色文件格式。原角色库和数据库字节不变，新角色可被 Code 所属原读取器读回；原显式资源配置及未知字段保留。
- 取消、脏配置、外部配置更改、工作区切换和卸载均无意外创建。额外验证角色文件已落盘后配置写入失败 / 工作区切换 / 卸载的回滚，恢复配置原文并移除半成品。
- 原生 Code 12 项角色格式 / 多文件事务回归通过，包含脏缓冲、快照冲突、退休和后续文件写入失败恢复。共享核心主模块、preview ESM、Code 完整编译 / 类型、Lite 完整类型和本批两端 lint 通过。
- `scripts/verify-name-generator-core.mjs` 将实际共享包入口构建为独立 ESM，确认没有 Node 运行时导入，并执行五命令注册、复制、统计面板和清理。它验证浏览器模块边界，未代替真实 UI 验收。
- 证据在父目录 `.name-commands-{regression-final,workflows-final,native-final,core-final,preview-final,code-compile-final,code-types-final,lite-types-final,code-lint-final,lite-lint-final,browser-final}.log`。

工作区测试宿主未挂载 Quasar 通知插件，测试仅替换标准 `withProgress` 的显示层并执行其原任务；其他输入、文件事务、数据库和角色解析为实际 Lite 实现。LLM 测试使用确定响应与可取消请求，不代表外部翻译服务验收。

## 持续边界

本批没有新增 Android 真机、原生 Extension Host 或真实浏览器交互验收；原生事务仍沿用既有文件系统能力，Lite 事务仍采用原乐观冲突检查，不宣称具有跨进程独占原子写入能力。其他 Core / 平台 API、独立扩展分发及跨设备工程接续的实际验收继续，完整目标保持 active。

16:29:39 收尾：项目 / 其他非 Codex Node 与 esbuild 为 0；工具 Node 7 个、合计驻留约 48 MB，可用物理内存约 11.8 GB。全部检查会话已经结束，本批相关跟踪 / 新增文件空白检查及验证脚本语法检查通过。进程证据见父目录 `.name-commands-process-final.log`。
