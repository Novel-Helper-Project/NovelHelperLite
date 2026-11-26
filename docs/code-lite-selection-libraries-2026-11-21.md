# Code 选区建角色、词汇、敏感词移植（2026-11-21，第136批）

Lite 接入原 `AndreaNovelHelper.addRoleFromSelection`、`AndreaNovelHelper.addVocabulary`、`AndreaNovelHelper.addSensitiveWord`。原生 Code 注册和 Lite 通过 Code 所属的同一控制器执行原三个工作流程，Lite 使用 `@anh/compat-core/selection-role-creation` 标准包入口；命令标题、编辑器菜单贡献和设置仍来自 Code 原清单。

## 复用与修正

- 原三个命令源文件改为流程工厂，保留角色类型、从属、简介、颜色提示，词汇 / 敏感词的固定类型、敏感词默认红色及成功提示。原生入口改为薄适配器，不再分别持有文件修改逻辑。
- 与上批姓名向导共用 `roleCreationTarget.ts`。三类库分别采用原设置、默认文件名、文件名过滤、最近选择及五种可创建格式；原生扫描允许敏感词文件，再由共用选择器执行各类型过滤。
- 原资源清单写入函数增加可选库类型参数，默认仍为 `role`，旧调用不变。词汇写入 `vocabulary`、敏感词写入 `sensitive`；沿用原 first-match、显式资源发现、自动规则优先级及排除规则，拒绝把已声明为其他类型的文件悄悄改名或重新归类。
- Code 原生继续使用原 SHA-256 姓名身份函数；Lite 使用同样的字节与格式规则。角色、词汇、敏感词都使用原角色数据结构，不新建 Lite 数据格式。
- Lite 的生成姓名和选区创建共用一份文件平台适配器，调用原多文件事务、工作区写入队列和角色库失效刷新。Code 原生共用原角色创建文件事务和刷新流程。
- 源选中文字在开始时捕获，提示后核对原编辑器、选区、文档版本和工作区。空选区不打开文件创建提示；可选字段取消立即结束，不先创建空库。重复启动合并，退休 / 卸载取消待选输入，注册失败清理已注册命令。
- 角色库与清单基线在收集详情前捕获，提交前保护未保存缓冲和外部修改；部分写入失败或工作区 / 扩展退休后使用既有事务回滚。创建不修改或自动保存源正文。

## 验证与范围

检查继续串行、BelowNormal、Node 堆 2048 MB、Vitest 单 worker；没有开发服务器、完整 SPA / APK 构建、提交或部署。

- 真实 Lite 工作区执行原输入流程，覆盖 JSON / SQLite 两种跟踪数据库 × 三种库类型 × JSON5、OJSON5、Markdown、CSV、TOML 五种格式，共 30 组创建组合。新增记录可被原 Code 所属读取器读回，原正文、角色库与数据库文件字节不变，原清单注释与未知字段保留。
- 取消、脏配置、外部配置修改、源选区变化、工作区切换、卸载，以及角色库已写入后配置失败 / 退休的恢复均有真实工作区验证。编辑器界面由窄 TextEditor 测试适配器提供，文档、提示、文件系统、事务、解析器和数据库为实际实现。
- 共用流程覆盖五种文件格式、各类型文件过滤、七个可选取消步骤、源变动、空选区、清单冲突、重复启动、退休与注册失败回滚。实际 Code 原生注册适配器通过同一组工作流程运行，并核对原 SHA 身份；该适配器测试注入文件平台边界，原生事务另行执行原单测。
- 原生角色格式 / 清单 / 多文件事务 13 项通过，包含三类库声明、自动规则优先级、原注释保留、脏缓冲、冲突与写入失败恢复。
- 本批还回归姓名生成与标签建角色、完整扩展启停，避免共用文件选择器及原生扫描改动影响原入口。

最终相关回归 3 文件 **148 项通过、272 项未运行**（`.selection-create-regression-final.log`），原生 13 项通过（`.selection-create-native.log`）。共享 Core 主模块 / preview 构建、Code 完整编译、Lite 完整类型及本批两端定向 lint 通过；对应父目录 `.selection-create-core.log`、`.selection-create-preview.log`、`.selection-create-code-compile.log`、`.selection-create-lite-types.log`、`.selection-create-code-lint.log`、`.selection-create-lite-lint.log`。Code 定向 lint 不包括存在历史样式警告的 `activate.ts`。

`scripts/verify-selection-role-core.mjs` 实际打包公开包入口并以浏览器 ESM 执行三个命令，验证无 Node 运行时导入、正确库类型声明、原身份字段、默认红色与卸载清理；文件与文本修改器在此专项中为注入的平台边界，实际解析 / 文件写入由上述工作区集成测试覆盖。姓名生成公开入口亦重新通过浏览器 ESM 回归，证据为 `.selection-create-browser.log`、`.selection-create-name-browser.log`。这两项不代表实际浏览器界面交互验收。

用户反馈高占用后重新核对进程：截图里的六个高占用 Node 已退出，16:54:46 项目 / 其他非 Codex Node、esbuild 为 0，7 个工具 Node 合计驻留 48.2 MB，可用物理内存 10.95 GB（`.selection-create-process-final.log`）。后续浏览器验证与 lint 均继续串行执行，结束后再次核对，不启动长期监听服务。

16:57:41 最终复核项目 / 其他非 Codex Node、esbuild 仍为 0，工具 Node 驻留 48.2 MB，可用物理内存 11.2 GB；本批所有检查会话已结束。相关跟踪 / 新增文件空白及新增验证脚本语法检查通过，同一进程日志保留两次审计。

完整 UI、Android 原生文件权限 / 输入法、真实 Extension Host、跨设备 Git 往返及独立扩展分发继续验收；这些逻辑和宿主测试不构成全平台完成声明。Lite 继续使用原乐观冲突检查，不承诺多文件掉电原子性或跨进程独占写入。持续目标保持 active。
