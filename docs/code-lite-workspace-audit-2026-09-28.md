# Code / Lite 工作区兼容性审计（2026-09-28）

> 本文记录共享核心移植前的审计基线。后续已处理的角色/资源/高亮/模板问题及剩余边界见 [共享核心移植记录](code-lite-shared-core-2026-09-28.md)。下文旧能力矩阵不应单独用作当前状态说明。

## 结论

**当前 Lite 不能宣称完整兼容 Code 工作区。** 正文、便签、自由大纲、跟随大纲、任务和计划已经使用 Code 的目录及主要文件结构，但「文件没有丢失」「能解析主要字段」「行为完全一致」是三个不同的验收条件。后两项仍有明确缺口。

本次对照 Code `0.5.9`、提交 `8bb11ae`，Lite 修改前基线为 `677afc3`。旧规范基于 Code `0.5.8 / c1814f4`；其中的阶段勾选不能视为当前版本验收结果。

范围：本地两个仓库的项目检测、向导、配置、资源发现、角色解析/继承/高亮、便签/大纲、dashboard、评论/追踪数据、文件系统、Git 和编辑器保存路径。没有修改用户小说工程，没有访问远程仓库，没有完成 Android 实机或 Code 扩展宿主的端到端往返验收。

## 能力矩阵

| 数据 / 能力 | Lite 当前支持 | 写入及保留边界 | 完整接续结论 |
| --- | --- | --- | --- |
| 正文 Markdown / TXT | 文件树、编辑器、文件保存 | 本轮保护未保存缓冲区与异步保存；编码/换行/大文件仍需真实语料矩阵 | 基础支持，非全量验收 |
| `anhproject.md` | 项目字段和部分别名、UUID | 初始化现在不覆写已有文件，保留自定义章节及原字节；生成新文件是 Lite 移植实现 | 部分兼容 |
| `project-config.json5` | 四种资源目标、关键词、lookup 配置 | 保留未知属性；已有配置初始化不覆写；重新序列化不保留注释排版 | 部分兼容 |
| Hello / 初始化向导 | 打开工作区、检测、创建基础结构等入口 | 不是 Code 最新 UI/行为的逐项复刻；自定义目标与默认模板创建策略需继续核对 | 未完整 |
| Code 0.5.9 资源 manifest | 显式四类目标及旧关键词扫描 | `resourceDiscovery/includes/excludes/autoDiscovery` 仅作为未知字段保留，没有执行 Code 语义 | **阻断完整兼容** |
| 多格式角色库 | JSON/JSON5/OJSON、Markdown、CSV/TSV、TXT、有限 TOML 等主要形态 | 普通文件可编辑；没有可保证复杂结构、注释无损的整库结构化写回 | **复杂形态不完整** |
| 角色层级 / 继承 / 派生 / 组合 | 有限子节点键、引用键、UUID 合并 | 中文层级别名、对象子节点、父关系传播、Code lineage/merge 规则不齐 | **阻断完整兼容** |
| 角色高亮 | Aho-Corasick、NFC、分词、正则、前背景分层 | 候选优先级、前景占区间、样式回退、标签和诊断与 Code 有差异 | **不是最新算法等价实现** |
| `novel-helper/notes/**/*.md` | 树形导航、便签看板、编辑、快速记录 | 本轮新增内容仅写普通 Markdown；不新增项目数据库 | 主要文件契约支持，待三端 UI 往返 |
| `novel-helper/free-outline/**/*.md` | 列表、目录、新建、编辑 | 打开视图不再自动创建空目录 | 主要文件契约支持 |
| 跟随大纲 | 文件 `_outline.md`、目录 `_dir_outline.md` 映射 | 本轮读取 `.vscode/settings.json` 的 `AndreaNovelHelper.outlinePath`，排除对应大纲树；只接受工作区内相对路径 | 部分兼容；VS Code 用户设置、多根设置未覆盖 |
| dashboard 任务 / 日计划 / 年计划 | Code 路径、统一任务、旧任务归一化、年计划字段 | 未知字段主要通过 spread 保留；JSON5 注释会丢失；旧日计划读取时可能触发复制迁移；并发写无完整保护 | 格式主要支持，行为未完整 |
| `.wcignore` / `.ftignore` / `.anh-ignore` | `.wcignore` 的部分跟随树过滤 | 否定规则和完整 glob 语义未对齐；后两者无完整实现；不能替代 `.gitignore` | 未完整 |
| 评论 / 批注 / 拼写数据 | 可以作为普通工程文件保留 | 没有 Code 评论 UI、稳定 docUuid 绑定和跨端写入实现 | **阻断完整接续** |
| `novel-helper/.anh-fsdb`、字数/历史统计 | 文件可存在于工程 | 没有完整 tracker、JSON/SQLite 数据库行为；默认 Git 忽略该目录 | **不会因同步正文而自动接续** |
| 关系 / 时间线 / 脚本 / MCP 等 | 资源文件可以保留，关系与时间线不会误当角色 | 专用视图、执行宿主和联动功能未迁移 | 未完整 |
| `.code-workspace` 多根工作区 | 当前单目录模型 | 不解析多根目录/设置，Web 也不能任意访问根目录外资源 | 未支持完整工作区语义 |
| Web Git | 纯 JS isomorphic-git，直接读写所选目录和 `.git` | 二进制 adapter 有测试；需要浏览器授权和远程 CORS；不是 WASM，也不是系统 Git | 常规仓库基础支持 |
| Android Git | Java Capacitor 插件调用 JGit | 本轮用 Filesystem URI 映射实际目录，拒绝 SAF `content://`、父级仓库回溯和 `.git` 指针文件 | JVM 原生实现，非系统 git/libgit2；待实机 |

## 有源代码依据的关键差异

### 1. 新版资源发现尚未移植

Code 真源：`src/projectConfig/projectJson5Config.ts`、`src/utils/utils.ts`，以及 `src/test/projectResourceManifest.unit.test.ts`。

Code 默认 `resourceDiscovery: 'marker'`，支持 `__init__.ojson5` 标记；`explicit` 只按 includes；`all` 对应旧启发式发现。includes 支持路径、目录、glob、kind 和 recursive，excludes 独立生效。Lite `src/services/roleCompatibility.ts: loadRoleLibrary` 没有这套规则。

例如 Code 使用 `{ resourceDiscovery: 'explicit', includes: [{ path: '设定/人物/**/*.md', kind: 'role' }] }` 时，Lite 不能保证找到相同角色集合；excludes 被忽略时也可能出现多余高亮。保留配置原文不等于执行配置。

### 2. 复杂角色格式仍有漏读

Code 真源：`src/utils/roleHierarchy.ts`、`roleLineage.ts`、`roleMerger.ts` 及 `src/utils/Parser/`。Lite 对应 `src/services/roleCompatibility.ts`。

可复查的最小层级输入：

```json5
[
  { name: '家族', uuid: 'family', 子角色: [{ name: '阿宁' }] },
]
```

Code 的 `flattenJsonRoleTree` 处理 `子角色/子角色列表/childRoles/subRoles/nestedRoles/...`，并传递父角色信息。Lite 顶层数组目前直接转换条目，不展开子节点；包装数组展开器也只支持有限键且仅处理数组。因此「家族」能出现，不代表「阿宁」被正确加载。

Code 还支持 `super/baseRole/prototype/superRole`、`derivedFromRole/variantOf`、对象引用和中文别名。Lite 目前只收集有限字段并按字符串拆分。现有简单 inheritance 测试不能证明复杂继承兼容。TOML 也属于 Lite 自写子集解析，不能宣称完整 TOML 支持。

### 3. 高亮算法仍是分叉实现

Code 真源：`src/utils/roleUsageCollector.ts`、`roleDecorationLayers.ts`、`src/events/updateDecorations.ts`。Lite 对应 `roleHighlightCore.ts` 和 `roleHighlight.ts`。

- Code 普通角色默认优先级 100、敏感词 0，正则为 `(priority ?? 500) + 500`；Lite 普通/正则候选都默认 999。
- Code 先裁决普通前景占区间，再让正则填补未占用片段；Lite 对候选统一切片裁决。复用同类算法名称不代表输出逐字符相同。
- Code 有 `role.style` 时不回填旧样式字段；Lite 仍回退顶层颜色。
- 绑定标签、未绑定标签、颜色标签、敏感词诊断不完整；扩展 lookup 前缀未完整接入高亮调用。
- 上轮已取消角色源文件整体跳过高亮；旧文档中“角色源文件不高亮”不再描述当前实现。

### 4. 同步文件不等于接续全部行为

Code 评论依赖 `src/comments/`、tracker 文件身份及 `src/database/`。Lite 保留这些文件不会主动实现它们的引用更新。重命名、移动文件后的评论定位、统计连续性等必须另行验证。`.anh-fsdb` 默认被 Git 忽略，更不能承诺它随正文往返。

Git 仍需后续处理：请求期间切工作区、编辑器/便签/任务与 Git 写盘的统一互斥、ahead/behind 错误被当作 0、空远程错误字符串判断、作者配置。LFS、submodule、symlink、worktree、Git hooks/filter、签名、SSH 和凭据助手不在已验收范围。服务端非快进拒绝不能替代完整本地状态检查。

## 本轮已经修复

1. `fileSaver` 保存结束只更新指定 uid/path 的已保存版本；切换标签和继续输入不会错误标记或覆盖当前文本。
2. 重开 dirty 标签、同步后重新读取，以及读取途中继续输入，均保留未保存缓冲区。
3. Git 面板发现编辑器存在未保存文字时拒绝拉取；这不是所有写入来源的全局锁。
4. Android JGit 使用 Capacitor `getUri` 的真实目录；只接受当前工作区 `.git` 目录，不向父目录找仓库、不隐式创建不存在目录、不把状态检查异常当作需要初始化。
5. Web 已暂存的修改现在可提交；包含 `.git` 的目录不再被当作克隆空目录。
6. 初始化已有 `anhproject.md` 时不覆写原文。项目路径拒绝绝对路径、盘符及 `.`/`..`；对根目录外资源明确报错，不能悄悄换成根目录内路径。
7. 便签/自由大纲只读浏览不创建目录；跟随大纲支持项目内自定义目录，并排除该树防止递归跟随自身。
8. 便签侧栏与看板异步刷新过滤过期请求；切换工作区不混入旧列表。新打开的便签/大纲保存前比较磁盘版本，发现外部修改则拒绝覆盖。

磁盘比对与写入之间不是跨进程原子事务；外部程序恰好同时写入仍需后续文件系统能力解决。已有普通文件树或恢复标签的保存回调也不能自动获得便签视图的全部保护。

## 新便利贴功能

- 顶栏“便签看板”与“随手记”入口；便签侧栏也能打开看板。保留原汉堡按钮折叠侧栏设计。
- 卡片显示标题、正文摘要、修改时间、相对位置；支持标题/正文/文件夹多词搜索、最近修改/标题排序、本设备置顶。
- 灵感、场景、对白、待办四类模板；手机小屏全屏输入，标题可留空。
- `Ctrl/⌘ + Shift + J` 打开随手记，正文内 `Ctrl/⌘ + Enter` 保存。
- 输入立即保存本设备草稿；收起不会丢弃。保存失败保留草稿。工作区目录句柄隔离同名目录草稿，Android 同时区分存储 base 与相对路径。
- 便签落盘为 `novel-helper/notes/YYYY-MM-DD 标题.md`，内容为 `# 标题` 加正文；同名追加 `-2/-3`。同一应用内快速重复保存串行化，不覆盖前条。
- 只读列表会读取 Code 现有子目录中的 Markdown。新增便签不改角色库、评论、未知配置或二进制资源。

草稿、置顶只保存在本设备浏览器存储；清除应用数据会丢失，不能拿它们代替正式保存。工作区内没有新增 Lite 专有格式。正式保存后的 Markdown 才参与 Git 同步；手机记下后需保存并提交/推送，回 Code 拉取后继续。

实现有意不添加整库重写、批量删除等操作。目录句柄持久化不可用时提示及时保存；多标签页同时操作和大规模便签性能还没有端到端验收。

## 验证与后续验收

新增测试覆盖真实临时目录中的便签路径、重复标题、全文搜索、模板、子目录、自定义大纲路径、路径越界拒绝、未知文件和二进制字节保留、已有项目元数据不覆写。另有保存切标签/继续输入、dirty 重开/重读、同名目录草稿身份、Android 目录映射、已 staged Web 提交及 `.git` 空目录拒绝回归。

本轮验证结果：

| 检查 | 结果 |
| --- | --- |
| `npm test` | 11 个测试文件，51 项全部通过 |
| `npx vue-tsc --noEmit` | 通过 |
| `npm run lint` | 通过 |
| `git diff --check` | 通过 |
| `npm run build` | SPA 构建成功，输出 `dist/spa` |
| JDK 21 + `gradlew :app:compileDebugJavaWithJavac` | 成功 |

构建仍有浏览器数据过期、Node adapter 外部化和大分块提示；没有为消除提示而扩大本轮修改。上述测试主要验证 Lite 回归和文件契约，**不是 Code 扩展宿主完整对照测试**。Java 编译通过不等于 Android 权限或远程仓库往返验证。本次没有浏览器交互实测，也没有产出新的已验收 APK。

下一轮按以下顺序推进：

1. 从 Code 抽出版本化共享资源 manifest、角色 hierarchy/lineage/merge 和高亮核心，Code 与 Lite 都调用；用 Code 输出的黄金样例做直接差分验收，停止继续维护两套语义。
2. 对齐 dashboard 并发写与全局同步互斥；对配置、权限、远程错误实行明确失败，不伪装成功。
3. 定义评论/文件 UUID/追踪数据库跨平台契约；完成前保持专用写入关闭。
4. 在真实 Code、Web、Android 上完成同一工程往返：保存→提交→推送→拉取→读取/再次编辑，加入断网、冲突、重命名、多根/根外资源、二进制和权限拒绝矩阵。全部通过后才发布“完整工作区兼容”。
