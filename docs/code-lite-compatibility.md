# Andrea Novel Helper Code -> Lite 兼容规范

状态：设计规范，**不是完整兼容验收声明**。资源、角色、高亮、模板，以及双数据库/UUID/批注/统计汇总已接入 Code 所有的共享核心；多根、完整重定位与分词器宿主行为等仍有缺口。最新进度见 [双数据库与批注移植](code-lite-database-port-2026-09-28.md) 和 [共享核心移植记录](code-lite-shared-core-2026-09-28.md)，移植前基线见 [2026-09-28 审计](code-lite-workspace-audit-2026-09-28.md)。

原规范参考：`andrea-novel-helper` 0.5.8，提交 `c1814f4`；本轮审计已对照 0.5.9 / `8bb11ae`。

下文“必须/应”及阶段清单表示目标；已有基础实现不代表全部边界兼容。

## 1. 目标与不可变原则

`andrea-novel-helper`（下称 Code）是项目结构、文件路径、字段语义、迁移规则和高亮行为的唯一规范源。Web Lite 和 Android Lite 是 Code 工程的跨平台客户端，不拥有独立工程格式。

兼容的定义不是“能打开 Markdown”，而是：

1. Lite 创建的工程能被同版本 Code 判定为已初始化。
2. Code、Web Lite、Android Lite 对同一 Git 工作树读写同一批文件。
3. Lite 不创建 `lite-*` 配置、数据库、任务、便签或角色库格式。
4. Lite 不把平台 UI 状态、权限、认证信息写入工程。
5. 读取必须兼容 Code 的当前格式和旧格式迁移；写入必须使用 Code 当前规范格式。
6. 未实现的 Code 数据不得在 Lite 保存时被删除、折叠或重排。
7. 任何宣称“完全接续”的版本都必须通过本文件第 14 节的双向 fixture 测试。

## 2. 平台实现边界

| 能力 | Code | Web Lite | Android Lite |
| --- | --- | --- | --- |
| 工作区文件系统 | Node 原生文件系统 | File System Access API | Capacitor Filesystem/SAF |
| Git | 系统原生 `git` | `isomorphic-git`（纯 JS） | Capacitor Java 插件 + JGit（Native JVM） |
| 工程解析 | Code TypeScript 与 `src/compat-core` | 角色/资源规则调用 `@anh/compat-core`；其余由宿主适配 | 与 Web 共用核心和 Lite 适配 |
| 编辑器高亮 | VS Code decorations | Monaco decorations | Monaco decorations |
| 凭据 | 系统 Git credential helper | 仅当前会话内存，不写入工程或普通存储 | 仅当前会话内存，不写入工程或普通存储 |

Android 不应把真实工作区镜像进 IndexedDB。JGit 直接操作用户选定工作区及其中的 `.git`。Web 无法使用系统原生 Git，因此使用 `isomorphic-git` 是平台约束，不是工程格式差异。

当前 Lite 已移除 IndexedDB 虚拟仓库镜像：Web 通过 `FileSystemDirectoryHandle` 让 `isomorphic-git` 直接读写用户选择的真实工作区和 `.git`；Android 通过 Capacitor Java 插件调用 JGit，直接操作应用可访问的真实工作区。两端共享安全同步状态机，但 Git 执行器按平台实现。

## 3. Code 项目识别

来源：`src/wizard/workspaceInitCheck.ts`

工程初始化成立必须同时满足：

1. 根目录存在 `anhproject.md`。
2. 根目录存在 `project-config.json5`。
3. 至少一个配置目标资源文件存在，或 `novel-helper/` 下存在可识别资源文件。

资源扫描扩展名为 `.json5`、`.txt`、`.md`、`.csv`、`.toml`。扫描跳过 `novel-helper/outline` 和 `novel-helper/.anh-fsdb`，并按角色、敏感词、词汇、正则关键词识别。

Lite 的 Hello 页面、打开工作区和初始化向导必须调用同一个项目检测函数，不能各自判断。

## 4. 根目录规范

| 路径 | 用途 | Lite 读取 | Lite 写入 | Git |
| --- | --- | --- | --- | --- |
| `anhproject.md` | 项目元数据和资源关键词 | 必须 | 必须，保留 UUID/创建时间 | 同步 |
| `project-config.json5` | 资源写入目标和 lookup 配置 | 必须 | 必须，JSON5 | 同步 |
| `.gitignore` | Git 版本控制边界 | 必须 | 向导仅增删规范行 | 同步 |
| `.wcignore` | 字数/写作统计忽略 | 必须 | 向导仅增删规范行 | 同步 |
| `.ftignore` | 文件追踪忽略 | 后续 | 不得与 `.wcignore` 混用 | 同步 |
| `.anh-ignore` | 阻止外部目录自动识别为资源目录 | 后续 | 按 Code 语义 | 同步 |

默认初始化内容：

```text
# .gitignore
novel-helper/.anh-fsdb/
.history/

# .wcignore
.vscode/
.out-of-code-insights/
```

这四种 ignore 文件语义独立。Lite Git、字数统计和文件追踪不得共用一个“忽略”结果。

## 5. `anhproject.md`

来源：`src/projectConfig/projectConfigManager.ts`

字段：

| 字段 | 标题别名 | 写入要求 |
| --- | --- | --- |
| `name` | `项目名称` / `name` | 必须 |
| `description` | `项目描述` / `description` | 必须 |
| `author` | `作者` / `author` | 必须 |
| `uuid` | `项目UUID` / `项目标识` / `uuid` | 更新时必须保留 |
| `cover` | `封面` / `cover` | 可选 |
| `summary` | `项目简介` / `简介` / `summary` | 可选 |
| `tags` | `标签` / `tags` | 逗号或换行读取，去重 |
| `characterFileKeywords` | Code 定义的中英文标题族 | 与 JSON5/设置合并 |
| `sensitiveWordsFileKeywords` | Code 定义的中英文标题族 | 与 JSON5/设置合并 |
| `vocabularyFileKeywords` | Code 定义的中英文标题族 | 与 JSON5/设置合并 |
| `regexFileKeywords` | Code 定义的中英文标题族 | 与 JSON5/设置合并 |
| `createdAt` | `创建时间` / `created` | 更新时必须保留 |
| `updatedAt` | `更新时间` / `updated` | 每次规范写入更新 |

UUID 默认 v4。读取缺失 UUID 时 Code 会生成临时 UUID；Lite 不应仅因打开文件就改写，只有明确保存/初始化时才持久化。

## 6. `project-config.json5`

来源：`src/projectConfig/projectJson5Config.ts`、`src/projectConfig/projectKeywordConfig.ts`

当前规范字段：

```json5
{
  rolesFile: 'novel-helper/character-gallery.json5',
  sensitiveWordsFile: 'novel-helper/sensitive-words.json5',
  vocabularyFile: 'novel-helper/vocabulary.json5',
  regexPatternsFile: 'novel-helper/regex-patterns.json5',
  defaultRoleLookupKeys: [],
  extendedLookupKeyPrefixes: [],
  characterFileKeywords: [],
  sensitiveWordsFileKeywords: [],
  vocabularyFileKeywords: [],
  regexFileKeywords: [],
}
```

资源目标优先级：

```text
project-config.json5 > Code 工作区设置 > Code 内置默认值
```

Lite 没有 VS Code 工作区设置层。Lite 读取时应使用：

```text
project-config.json5 > Lite 设备本地等价设置 > Code 内置默认值
```

设备本地等价设置不得写回项目。项目文件中的未知字段必须原样保留。路径统一按 `/` 解释，相对路径相对于项目根。

默认资源关键词：

| 类型 | 默认关键词 |
| --- | --- |
| 角色 | `character-gallery`, `character`, `role`, `roles`, `角色`, `人物` |
| 敏感词 | `sensitive-words`, `sensitive`, `敏感词` |
| 词汇 | `vocabulary`, `vocab`, `词汇`, `词庫`, `词库`, `术语` |
| 正则 | `regex-patterns`, `regex`, `正则`, `正則`, `正则表达式`, `正則表達式` |

关键词来源是 `anhproject.md + project-config.json5 + 平台设置` 的去重合并，不是互相覆盖。

## 7. Hello 与初始化向导

来源：`src/hello/helloPage.ts`、`src/wizard/projectInitWizardPage.ts`、`media/hello.*`、`media/wizard.*`

Hello 必须提供跨平台等价工作流：

- 新建写作工作区、打开工作区。
- 最近工作区（Code 最多 8 个）。
- 显示项目初始化状态。
- 显示 Git 安装/仓库/用户状态的对应平台状态。
- 初始化 Git、配置 Git 用户、打开项目初始化向导。
- 打开写作工作台、角色管理、关系图和文档入口。
- 监听 `anhproject.md`、`project-config.json5`、`novel-helper/**` 后刷新状态。

初始化向导的实际行为：

1. 可初始化 Git。
2. 可设置全局/仓库 Git 用户；Web 不提供系统全局设置时，只提供仓库级设置并明确标识。
3. 写入 `anhproject.md`。
4. 仅当 `project-config.json5` 不存在时创建，已有文件不得覆盖。
5. 可创建默认资源结构。
6. 增量更新 `.gitignore` 和 `.wcignore`。
7. 可执行 `git add .` 和初始提交。
8. “JSON5 默认用角色卡编辑器打开”是设备 UI 设置，不进入工程。

默认资源：

- `novel-helper/character-gallery.json5`
- `novel-helper/character-gallery.csv`
- 与角色库同 stem 的 `.md`
- `novel-helper/sensitive-words.json5`
- `novel-helper/vocabulary.json5`
- `novel-helper/regex-patterns.json5`

当前 Code 图形向导没有远程 URL 字段。Lite 不得把过期文档中“向导配置远程仓库”的描述当成 Code 行为；远程绑定应作为 Git 面板的独立步骤。

## 8. 写作仪表盘、任务与计划

来源：`src/Provider/view/writingDashboardView.ts`、`packages/webview/src/pages/writingDashboard/*`

```text
novel-helper/dashboard/
  layout.json
  tasks.json5
  plan/
    plan.md
    *.md
  year-plan/
    <YYYY>.json
```

### 8.1 任务

`tasks.json5` 顶层是数组。当前 Task：

```ts
interface Task {
  id: string
  title: string
  description: string
  status: 'todo' | 'doing' | 'done'
  priority: 'low' | 'medium' | 'high'
  tags: string[]
  group: string
  start: number
  end: number
  progress: number
  color: string
  subtasks: Array<{ id: string; title: string; done: boolean }>
}
```

旧 `ganttTasks` 和 `dailyTasks` 必须按 Code `normalizeState` 转入统一 Task；日常任务的 `group = '日常'`。Lite 不得创建自己的每日任务文件。

### 8.2 日计划

- 文件位于 `novel-helper/dashboard/plan/*.md`，默认 `plan.md`。
- 当前文件名记录在 `layout.json.selectedPlanFile`。
- 新文件取 basename、替换非法字符、补 `.md`；重名追加 `-2`、`-3`。
- 旧 `novel-helper/dashboard/plan.md` 复制迁移到 `plan/plan.md`。

模板：

```md
---
date: YYYY-MM-DD
tags: plan
---

## <标题>
```

### 8.3 年计划

文件为 `novel-helper/dashboard/year-plan/<year>.json`，年份 1900-3000。当前年份记录在 `layout.json.selectedYearPlanYear`。

年计划字段：`year`、`title`、`category`、`summary`、`progress`、`completedGoals`、`totalGoals`、`tags`、`goals[]`。

Goal 字段：`id`、`title`、`quarter: Q1|Q2|Q3|Q4`、`status: todo|doing|done`、`progress`。

### 8.4 `layout.json`

只保存 `windows`、`energyMetrics`、`logs`、`profile`、`clockSettings`、`selectedYearPlanYear`、`selectedPlanFile`。任务、计划 Markdown、年计划正文不得写进 `layout.json`。

## 9. 便签和大纲

来源：`src/Provider/view/notesSidebarView.ts`

| 视图 | 路径 | 规则 |
| --- | --- | --- |
| 跟随目录大纲 | 配置的 `outlinePath`，默认 `novel-helper/outline` | 映射稿件目录结构 |
| 自由大纲 | `novel-helper/free-outline` | `.md`，支持子目录 |
| 每日计划 | `novel-helper/dashboard/plan` | `.md`，按日期分组 |
| 普通笔记 | `novel-helper/notes` | `.md`，支持子目录 |

笔记/自由大纲创建内容为 `# <文件名>\n\n`；非法字符替换为 `-`，自动补 `.md`。列表目录优先，并按中文 locale 排序。

每日计划日期识别顺序：

1. 文件名中的 `20YY-MM-DD`、下划线或中文年月日变体。
2. frontmatter `date: YYYY-MM-DD`。
3. 文件 mtime。

自动日期文件名为 `YYYY-MM-DD.md`。

跟随大纲映射：

- 文件：`<原相对目录>/<basename>_outline.md`
- 目录：`<原相对路径>/<dirname>_dir_outline.md`

## 10. 评论、错字、脚本、模板和文档

### 10.1 评论

来源：`src/comments/*`

```text
novel-helper/comments/
  <docUuid>.json             # 文档索引，version 2.0
  data/<commentId>.json      # 锚点、状态、消息元数据
  content/<docUuid>.md       # 当前优先读取的 Markdown 内容
  content/<commentId>.md     # 独立内容兼容路径
```

评论锚点包含 UTF-16 行列范围、段落索引、原选中文本和前后文。Lite 写入必须保留未知字段和未识别 Markdown section。

评论文件属于用户工程数据，应同步。但 `docUuid` 来源于文件追踪库，见第 12 节的结构阻断项。

### 10.2 错字持久化

来源：`src/typo/typoStorage.ts`

```text
novel-helper/typo/data/<docUuid>.json
```

格式版本 `1.0`，保存 `lastScanAt` 和按段落 hash 索引的检测结果。此功能默认关闭，支持按天自动清理；它是可重新计算的诊断缓存，不是稿件真源。默认不要求 Git 同步，但 Lite 必须能无损保留用户已经选择同步的文件。

### 10.3 脚本与 MCP

- 默认脚本根：`novel-helper/scripts`。
- Code 读取 `.js` / `.ts`，脚本运行时契约另见 Code 的脚本运行实现和文档。
- MCP 配置：`novel-helper/mcp.json`。

脚本是用户项目资产，应同步。`mcp.json` 可能含本机命令、内网地址或秘密，默认必须进入“提交前敏感信息检查”，不能自动上传；Lite 不得自行改写为另一格式。

### 10.4 模板与发布文档

- Typst 外部模板默认位于 `novel-helper/templates/typst`。
- 模板包支持目录 `template.json + entry` 和单文件 `*.typ.liquid`。
- Code 可把内置文档释放到 `novel-helper/docs`，该目录一旦存在即按普通项目资产处理。

`scripts/`、`templates/`、用户修改后的 `docs/` 均应 Git 同步。纯粹由相同 Code 版本重新释放且未修改的文档可以由用户选择不提交，但 Lite 不得删除。

## 11. Git 规范

Code 使用系统 `git`，不是 WASM。手动同步顺序是：

```text
pull -> 检查变更 -> commit -> push
```

Code pull 要求工作区干净。Lite 的跨平台 Git adapter 最少支持：

- repository discovery、clone、init
- status、diff 摘要
- add/remove、commit
- remote、fetch、pull、push
- 当前分支、切换/创建分支
- ahead/behind
- 冲突文件和冲突状态报告
- 仓库级 author 配置

同步不得自动覆盖未提交变更。默认策略应先展示状态；只有工作树干净才 pull。需要提交本地变更时，顺序与 Code 一致，不采用当前 Lite 实验中的“先 commit 再 pull”。

凭据不写入项目文件、Git remote URL 或普通 Preferences 明文。当前 Web 和 Android 都只在当前运行会话中持有 token；后续若增加持久化，Android 必须使用 Keystore，Web 必须使用浏览器安全存储边界。日志和错误必须脱敏。

## 12. 工程真源、派生数据与已知阻断

### 12.1 默认必须同步的项目真源

- 用户稿件及用户创建的目录。
- `anhproject.md`、`project-config.json5`、四类 ignore 文件。
- 角色、敏感词、词汇、正则库。
- `novel-helper/dashboard/**`。
- `novel-helper/notes/**`、`free-outline/**`、`outline/**`。
- `novel-helper/comments/**`。
- `novel-helper/scripts/**`、`templates/**`、用户文档。
- 用户主动维护的其他项目资源。

### 12.2 默认设备本地

- Git token、密码、SSH 私钥和权限状态。
- Lite 标签页、侧栏宽度、最近文件、主题等 UI 状态。
- Android SAF 授权和 Web File System Access handle。
- “默认用角色卡编辑器打开”等平台偏好。

### 12.3 可重建或迁移数据

| 路径 | Code 语义 | 默认 Git 策略 |
| --- | --- | --- |
| `novel-helper/.anh-fsdb/**` | 文件 UUID、写作统计、索引和缓存 | Code 向导默认忽略，可选跟踪 |
| `novel-helper/file-tracking.json` | 旧文件追踪数据库，导入后删除 | 只做兼容读取/迁移 |
| `novel-helper/wordcount-order.json` | 字数树手工排序，含历史绝对路径 | 默认本地；存在时无损保留 |
| `novel-helper/typo/**` | 可过期、可重算的错字诊断 | 默认本地；用户可选择同步 |

### 12.4 评论跨设备阻断

Code 评论使用 `.anh-fsdb` 中的文件 UUID 绑定稿件。Code 向导同时默认把 `.anh-fsdb` 排除出 Git，因此“同步 comments 但不带文件 UUID 映射”不能保证换设备后自动找到稿件。

在不新增 Lite 专属格式的前提下，首个完整评论接续方案只能是：

1. Code 数据库后端使用默认 `json`，不能使用难以合并的 SQLite/WAL。
2. 向导选择把 `.anh-fsdb` 纳入版本控制。
3. Git 同步串行执行，禁止两台设备同时改写追踪库。
4. Lite 实现 Code JSON 分片索引的兼容读取和 UUID 查找。
5. 冲突时不得自动选边或重建 UUID，必须报告。

长期正确方案需要先在 Code 中建立可同步的稳定文件身份契约，再由 Lite 依赖它。该契约应在 Code 版落地，不能只在 Lite 发明。完成之前，产品不得宣称“评论完全跨平台接续”。

## 13. 复杂角色库与新版高亮（后置硬验收）

该阶段排在项目结构、Hello/向导、任务计划、便签大纲和 Git 之后，但不是可选项。

### 13.1 角色库读取

必须兼容：

- JSON5 数组、`{ roles: [] }`、`{ characters: [] }`。
- 顶层对象按 key 作为角色名、树形 JSON5。
- `.ojson5` 永远作为角色文件；`.rjson5` 是关系文件。
- Markdown 层级角色。
- TXT 一行一条，`#` / `//` 注释和行内注释。
- CSV、TSV、分号分隔。
- TOML `[[roles]]` / `[[characters]]`。
- lookup key 家族及 `extendedLookupKeyPrefixes`。
- 继承、派生、组合、同 UUID 合并、UUID 自动生成/修复。
- 正则角色、样式和任意扩展字段。

树形子节点键：`children`、`childRoles`、`subRoles`、`subroles`、`nestedRoles`、`roles`、`characters`、`子角色`、`子角色列表`、`下级角色`、`下属角色`。

子角色继承父引用、父 UUID 和关系；缺失时父名作为 `affiliation`。Lite 任何角色编辑器都必须做 lossless 更新，不能把复杂结构扁平化后整文件覆盖。

### 13.2 高亮

来源：`src/events/updateDecorations.ts`、`src/utils/roleUsageCollector.ts`、`src/utils/roleDecorationLayers.ts`、`src/utils/AhoCorasick/ahoCorasickManager.ts`

- 普通 name/aliases/fixes/lookup keys/bound tags 使用 Aho-Corasick。
- NFC 归一化并支持 `wordSegmentFilter`。
- 数字优先级越小越高；敏感词默认 0，普通角色默认 100。
- 正则候选优先级为 `(role.priority ?? 500) + 500`。
- 普通候选先按优先级、再按长匹配占区间，普通前景不重叠。
- 正则只填普通前景未占用片段，允许切成 partial。
- 背景色独立分层，最终把前景层和背景层切分为不重叠 decoration。
- `role.style` 存在时不再补顶层旧样式字段。
- 未绑定 `#tag`、颜色标签和敏感词诊断行为必须与 Code 一致。
- 敏感词定义文件自身不产生敏感词诊断；`fixes` 命中不产生该诊断。

当前 Lite 已将匹配算法拆到 `src/services/roleHighlightCore.ts`，包含 Aho-Corasick、NFC 原始偏移映射、中文 `Intl.Segmenter` 短词过滤、正则及前景/背景分层；`src/services/roleHighlight.ts` 负责 Monaco 适配。角色源文件现在也参与高亮。但候选默认优先级、前景占区间、样式回退与 Code 并不相同，标签和诊断也不完整，不能宣称已移植最新完整算法。需共享真源并逐字符差分验收。

## 14. 实现顺序和验收

### 阶段 A：共享兼容核心

- 项目检测、`anhproject.md`、`project-config.json5`。
- 路径规范和四类 ignore 语义。
- 所有写入 API 的未知字段保留与原子写入。
- Code fixture 作为测试输入。

### 阶段 B：跨平台入口

- Hello、最近工作区、打开/创建工作区。
- 初始化向导和默认资源。
- Code 创建 -> Lite 打开、Lite 创建 -> Code 判定 initialized。

### 阶段 C：日常创作数据

- [x] dashboard、统一任务迁移、日计划、年计划。
- [x] notes、free-outline、tracked outline。
- 评论格式先只读，解决文件身份契约后开放跨平台写入。

### 阶段 D：Git

- [x] Web `isomorphic-git` adapter 直接操作真实工作区和 `.git`。
- [x] Android JGit Capacitor 插件，直接操作应用可访问的真实工作区。
- [x] 干净工作树检查、fetch 后 ahead/behind、分叉停止、非快进保护和显式 pull/commit/push 顺序。
- [ ] Android 实体设备远程仓库往返及冲突/权限矩阵验收。
- [ ] 提交前敏感文件内容检查。

### 阶段 E：复杂角色库

- [x] JSON/JSON5/OJSON/OJSON5、Markdown、TXT、CSV/TSV/分号、TOML 与配置显式路径兼容读取。
- [ ] 完整 lookup key、继承/派生/组合、UUID 合并、优先级、样式和未知字段兼容解析（已有部分实现，层级和引用别名仍缺失）。
- [x] `.rjson/.rjson5` 关系资源、`.tjson5` 时间线资源与角色资源分类隔离。
- [ ] 继续扩充由 Code parser 生成的黄金 fixture corpus。
- [ ] 复杂结构和注释的 lossless 写回；完成前 Lite 不提供整库覆盖保存。

### 阶段 F：新版高亮

- [x] Aho-Corasick、正则、NFC、分词过滤。
- [ ] Code 等价的前景/背景双层 resolver 和 Monaco decoration 适配（已有 Lite 实现，裁决语义待对齐）。
- [ ] 扩充 Code 黄金 fixture，逐字符比较全部 decoration、标签和诊断行为。

### 最低双向测试矩阵

1. Lite 创建工程，Code `getProjectInitStatus().initialized === true`。
2. Code 创建工程，Web/Android Lite 得到相同项目元数据和资源目标。
3. 任一端编辑任务、日计划、年计划、便签、大纲，另两端正确显示。
4. 旧任务和旧计划路径经 Lite 打开后按 Code 规则迁移。
5. Git clone/pull/edit/commit/push 往返后，受管文件字节或语义无损。
6. `.gitignore`、`.wcignore`、`.ftignore` 的结果互不污染。
7. Web/Android 不把 token、权限或 UI 状态写入 Git。
8. Android Git 操作真实 `.git`，不依赖 IndexedDB 镜像。
9. 每类复杂角色 fixture 的解析结果与 Code 相同。
10. 每组重叠匹配的最终高亮区间与 Code 相同。
11. Lite 保存角色库时，未知字段、注释和复杂层级不丢失。
12. 评论跨设备测试必须包含稳定 docUuid；未解决第 12.4 节前该项必须失败并阻止发布“完全接续”标记。

## 15. 首期明确不做的替代方案

- 不把工程搬进 Lite 私有数据库作为唯一真源。
- 不创建 Lite 专属任务、便签、角色或高亮配置。
- 不在 Android 继续使用 Web 虚拟 Git 仓库。
- 不用 WASM 替代 Android Native Git。
- 不把 `.wcignore` 当 `.gitignore`。
- 不把复杂角色对象扁平化为只有 name/aliases 的数组。
- 不在尚未通过双向 fixture 时宣称与 Code 完全兼容。

## 16. Code 代码所有权与移植边界

Code 不是单一 Web 应用，而是三层结构：VS Code 扩展宿主、纯逻辑/持久化实现、独立 Quasar Webview。Lite 不能把整个 `src/` 直接编进浏览器，也不能只复制 Webview 页面而遗漏扩展宿主中的读写规则。

| Code 区域 | 当前职责 | Lite 策略 |
| --- | --- | --- |
| `src/extension.ts`、`src/activate.ts` | 扩展入口、全局状态、Provider/Command 注册 | 不移植；拆出其调用的领域逻辑 |
| `src/projectConfig` | 项目元数据、JSON5 配置、关键词合并 | 抽成共享兼容核心 |
| `src/wizard`、`src/hello` | 工作流和 VS Code UI 桥接 | 保留行为，Lite 重做平台 UI |
| `src/utils/Parser`、`role*`、`events/updateDecorations.ts` | 角色解析、合并、匹配和高亮层 | 抽成共享兼容核心，禁止 Lite 分叉实现 |
| `src/Provider/view/writingDashboardView.ts` | 仪表盘文件 I/O 与 Webview 消息桥 | 抽出 I/O/迁移，复用或移植页面 |
| `packages/webview/src/pages/writingDashboard` | Quasar 仪表盘 UI 和旧状态 normalize | UI 可复用；normalize 必须下沉共享核心 |
| `src/Provider/view/notesSidebarView.ts` | 笔记/计划/大纲路径规则与 VS Code TreeView | 抽出路径和排序规则，Lite 重做导航 UI |
| `src/comments`、`src/typo` | 持久化格式与 VS Code 诊断/评论控制 | 格式层共享；控制器按平台实现 |
| `src/utils/tracker`、`src/database` | 文件 UUID、统计与 JSON/SQLite 后端 | 先定义跨平台身份契约，再决定可共享子集 |
| `src/utils/Git`、`src/sync` | 系统 Git、AutoGit、WebDAV | 共享同步状态机；命令执行由平台 adapter 提供 |
| `src/Provider/**`、`src/commands/**` | VS Code API 适配 | 原样保留在 Code，不作为 Lite 核心依赖 |
| `media/**` | 旧式 Webview 静态资源、Hello、向导、文档 | 读取交互和文案，不把内联脚本当共享逻辑 |

### 16.1 共享核心的所有权

共享核心应先在 Code 仓库内建立并由 Code 自己使用，然后再作为版本化包提供给 Lite。这样 Code 的测试和行为仍然定义规范，Lite 只依赖规范包；不能先在 Lite 写一份“兼容实现”，再人工追赶 Code。

建议的领域边界：

```text
compat-core/
  project/       # 检测、anhproject.md、project-config.json5
  dashboard/     # tasks/layout/plan/year-plan normalize 与路径
  notes/         # 文件名、日期、排序和 outline 映射
  roles/         # 所有 parser、hierarchy、lineage、merge、lookup、UUID
  highlight/     # Aho-Corasick 候选与前景/背景层 resolver
  comments/      # JSON/Markdown 格式，不包含 VS Code Comment API
  ignore/        # git/wc/ft ignore 的独立语义
  fixtures/      # Code 生成的黄金输入和期望输出
```

共享核心只能依赖平台无关接口，例如 `readText`、`writeTextAtomic`、`list`、`stat`、`exists`。Node `fs`、VS Code API、File System Access API、Capacitor Filesystem 分别在 adapter 层实现。

### 16.2 Lite 现有架构落点

Lite 已有 `src/services/filesystem` 平台 adapter，是承接共享核心的正确边界；但当前 API 还需要补：

- 按项目根解析相对路径。
- 二进制读写，Git 不能只镜像 UTF-8 文本。
- 原子替换/临时文件提交。
- 明确的 `exists`、递归遍历、mtime 和错误类型。
- Android 可传给 JGit 的真实路径或稳定 URI 桥接。

在这些能力完成前，不应让高层项目服务直接判断 `webHandle`、`capDirectory` 或 `content://`。平台对象只留在文件系统 adapter 内。

## 17. Code 设置与编辑器 API 共用层（2026-11-18）

新增 [设置、装饰 API 与排版移植记录](./code-lite-api-port-2026-11-18.md)。Lite 已自动读取 Code 0.5.10 的全部 269 项设置定义，并提供连接真实存储/Monaco 的 VS Code API 子集。

前述“宿主模块不进入共享核心”仍适用于完整扩展启动与依赖 Node 的模块；仅使用已支持 API 的模块现在可由 Lite 直接加载。排版命令 `src/typeset/format.ts` 已采用这种方式，没有在 Lite 复制命令实现。切段计划和角色装饰选项则由 Code 所属的 compat-core 同时供两端调用。

这不等于完成 VS Code 扩展宿主、所有 Code 功能或多根工作区。具体 API、入口、作用域限制及设备验收边界见该记录。

## 18. Lite 标签页组与递归分屏（2026-11-19）

Lite 现在以标签页绑定视图，以标签页组承载递归分屏。同一文档在不同组中共享内容、保存状态和 Monaco 文本模型，各自保留光标、滚动与编辑模式。布局保存在设备会话，不改变 Code 工程文件。操作入口、数据安全约束与设备验收范围见 [标签页组与递归分屏记录](./lite-tab-groups-2026-11-19.md)。

## 19. Code 标题栏贡献点（2026-11-19）

标签页右上角由 VS Code 标准的 `contributes.commands`、`menus["editor/title"]` 和 `submenus` 声明驱动，处理函数继续注册到 Code 命令 API。Code 原 manifest 与中文 NLS 作为声明来源，菜单上下文与执行范围绑定到对应标签页。支持范围与模块示例见 [Code 标题栏 API 记录](./code-editor-title-api-2026-11-19.md)。

## 20. 命令面板与便携扩展宿主（2026-11-19）

新增 Ctrl/Cmd+Shift+P、F1 与触屏命令入口，共用命令注册表、Code 的 `commandPalette` 声明和标签页作用域。ANH 的便携入口位于 Code 仓库，由 Lite 的扩展宿主管理激活、状态与清理；原排版模块直接通过 `vscode` API 运行。QuickInput、文档与文件系统等接口、验证方式和当前未实现范围见 [命令面板与扩展宿主记录](./code-command-palette-extension-host-2026-11-19.md)。

## 21. ANH Core 持续移植目标（2026-11-19）

已设立持续目标，按 Lite Editor（通用编辑器和兼容宿主）、ANH Lite（写作扩展）及 Code 所属共享核心划分职责。本批将便签／大纲规则、创建工作流、任务模型及快速设置接入同一份 Code 源，并直接加载原智能回车、上下文键和排版状态栏。工程格式约束、验证结果及剩余工作见 [ANH Core 移植目标与记录](./anh-core-migration-goal-2026-11-19.md)。前文早期审计条目保留作历史记录；当前完成范围以各批移植记录为准。

## 22. 可变 QuickInput 与共享设置工作流（2026-11-19）

Lite Editor 已接入 `createQuickPick`、`createInputBox`、标准按钮和显隐生命周期。Code 与 ANH Lite 现在共用 `.wcignore` 管理、字体管理的源文件；原生文件和系统字体枚举保留在宿主，Lite 文件变更通过 ANH 事务适配。`.wcignore` 保存保留原注释、未知模式和换行风格，并检查磁盘冲突与未保存缓冲区。字体设置仍保存到 Code 原 `editor.fontFamily` 键。范围、生命周期验证和平台限制见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次可变输入忽略规则和字体管理)。

## 23. 原版角色树与共享显示设置（2026-11-19）

Lite Editor 新增标准 TreeView API 和通用树视图面板，ANH Lite 直接运行 Code 原角色 Provider 提取后的共享源。角色库的分组、优先级、特殊词库、嵌套属性及类型排序由同一实现负责；Code 原角色显示设置也通过同一命令系统在 Lite 运行。全部角色的独立自定义分组不再临时覆盖当前文章角色设置。当前文章命中控制器、完整 Markdown tooltip 和角色库可视编辑仍未接入。详细范围和验证见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版角色树与角色显示设置)。

## 24. 当前文章角色与 Code 命中结果（2026-11-19）

后续批次已接入原当前文章模型与 Provider，前一节的“当前文章命中控制器未接入”现已由本批推进。Code 原生入口和 ANH Lite 共用分组模型、文章树节点及检索后的范围／装饰结果构建器，Lite Editor 通过通用 TreeView 展示。文章展开状态保留原键并按文档隔离，兼容输入、筛词设置、隐藏时资源变更、关闭和工作区切换。Lite 候选检索、富文本文档重定向及完整高亮宿主仍有平台差异；具体实现、216 项 Lite／26 项 Code 测试及设备验收边界见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版当前文章角色模型与命中结果)。

## 25. Code 字数、状态栏与里程碑（2026-11-19）

Code 主线程、字数 worker 和 ANH Lite 已共用原全文计数算法，统一 Unicode Han 的覆盖范围。原里程碑设置、首次跨越判定、提醒和状态显示公式已抽出为 Code 所属共享源；Lite 沿用原命令、设置键及 JSON／SQLite 的 `writingStats.achievedMilestones`，保留文件 UUID、未知字段和已有统计。“查看详情”定位工作台写作统计页。Lite Editor 增加通用 `MarkdownString` 运行时对象，tooltip 暂仍显示文本。

完整时间统计状态机尚未移植：Lite 当前仍按原始编辑字符累计新增／删除与时间，Code 按稳定字数差采集，IME／焦点／空闲／粘贴／会话与大文件调度尚有差异。不能将共用状态格式和速度公式理解为两端计时数据已经完全一致。实际范围、228 项 Lite／30 项 Code 测试和设备验收限制见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次code-字数算法状态栏和里程碑)。

## 26. Code 稳定字数采集与粘贴规则（2026-11-19）

上一节所述的 Lite 原始字符计数已由后续批次替换。Code 与 Lite 共用稳定字数差、粘贴分类、独立累计／速度策略、速度桶及空统计持久化条件；Lite 按原 `imeDebounceMs` 去抖并在保存前结算。Monaco 多范围事件通过通用文档链保留，富文本无范围事件时采用最小文本替换回退。JSON／SQLite 均验证了新计数写入后 Code 能读回原 UUID、历史数据、未知字段及更新后的摘要。

会话时长仍采用 Lite 现有的编辑间隔采集，原会话启停、焦点／空闲、后台过滤、预览重定向、忽略聚合及大文件调度尚未完全统一。完整范围、237 项 Lite／32 项 Code 测试和设备限制见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次稳定字数采集输入法去抖和粘贴策略)。

## 27. 写作会话、焦点与提交后刷新（2026-11-19）

后续批次已为 ANH 管理的工作区替换编辑间隔计时，Code 原生入口和 Lite 共用会话时钟、唤醒策略与独立历史追加规则。Code 所属便携控制器接入活跃文章、焦点／空闲、关闭和工程切换；Lite Editor 提供标准窗口状态事件，ANH Lite 按捕获的工程与 UID 持久化原 JSON／SQLite 统计。计数变化不再生成零时长会话；卸载会等待最后提交，状态栏通过统计提交成功通知刷新，避免读取旧历史。

原生预览／批注重定向、忽略文件聚合、大文件 worker 与校准仍有差异，尚未进行 Android 真机验收。实际完成范围、失败队列和生命周期边界见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次写作会话窗口焦点与提交后刷新)。

## 28. Code 共享 AC 检索与角色 worker（2026-11-19）

Lite 自有候选检索已替换为 Code 所属共享索引，Code 主线程、原生角色 worker、Lite 高亮和文章角色命中实际调用同一份检索与筛词源码。Lite 高亮接入浏览器／WebView worker；请求协议、缓存重建、取消、超时及清理也与 Code 共用。NFC 命中保留原 UTF-16 范围，一次检索供装饰和敏感词诊断复用，未知角色元数据继续留在宿主原对象。

Lite 全量 251 项、Code 相关 39 项测试、两端类型检查、相关 lint 和 SPA 构建通过。生产 worker 为 13.33 KB，并通过实际产物执行检查；该检查使用 Node 线程中的消息桥接，不代表 Android 真机验收。

文章角色树当前仍同步调用共享索引；完整 hover、预览／批注重定向、大文件调度和整个高亮控制器尚未完全合并。平台与验证范围见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次code-ac-检索索引与跨平台角色-worker)。


## 29. 角色 Markdown 内容与通用显示（2026-11-19）

Code hover 与 ANH Lite 的编辑器装饰、全部／当前文章角色树已共用 Code 所属角色 Markdown 构建器，补全说明的内容格式化规则也从同一源码导入。原始别名、旧修复字段、来源、标签绑定、扩展字段与样式沿用 Code 规则；颜色块不依赖 Buffer，中文无空格列表在两端一同修复。

Lite Editor 提供通用 MarkdownString 渲染、主题图标、HTML 净化、基准 URI 与命令允许列表，领域内容由 ANH 提供。工作区角色说明不授予命令信任。Monaco 装饰保留标准说明对象元数据；相对本地图片资源桥与完整原生 hover 控制器仍待移植。

Lite 257 项、Code 42 项测试及类型／lint 检查通过，浏览器真实组件夹具验证显示和命令权限。Android 真机与 Monaco hover 弹层未做视觉验收，详细边界见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次code-角色-markdown-与-lite-editor-通用渲染)。


## 30. 原版角色补全与通用语言服务接口（2026-11-19）

Code 原生与 ANH Lite 共用原角色补全 Provider、前缀规则、Intl／正则分词及角色 Markdown；ANH Lite 通过原工作区库适配加载角色，保留配置键、别名／查询键、敏感词修复和原文件结构。Lite Editor 提供标准补全注册／选择器、候选类和片段对象，并适配 Monaco 的范围、枚举、元数据、附加编辑、异步说明与命令。

空符号、仅修复候选及重叠符号的原逻辑在共用源中一并修正，重新注册后的最新句柄也能正确释放。工作区缓存、编辑／取消／工程切换／卸载及读取失败重试由实际宿主测试覆盖。Lite 272 项、Code 47 项测试、两端类型及相关 lint 检查通过；浏览器验证真实 Monaco 的候选、完整说明、替换／撤销与 Tab 片段接续。

Lite 尚未加载原生 Jieba，使用共享 Intl／正则路线；未进行 Android 输入法／真机验收，也未实现全部 Code 语言服务 API。详细范围见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版角色补全-provider-与通用语言-api)。

## 31. 共享角色悬停、定义与通用导航接口（2026-11-19）

Code 原生和 ANH Lite 调用同一份 Hover／Definition Provider 与源文本定义定位器，保留原角色库、设置键、Markdown 说明、sourcePath 优先和传统 TXT 回退。定义读取当前文档中的未保存内容，角色后的标点不再误命中；ANH Lite 高亮装饰移除重复说明，由标准 HoverProvider 展示。

Lite Editor 提供标准悬停／定义／引用注册、Hover／Location、LocationLink／Markdown 转换、真实模型 URI 映射与工作台跨文件打开桥。悬停、F12 和未保存定义定位已有真实 Monaco 夹具及原格式文件系统集成验证；通用引用 API 已实现，角色全工程引用索引和控制器仍待迁移。

Lite 全量 288 项、Code 相关 53 项测试及两端类型／相关 lint 检查通过；最终 SPA 生产构建和浏览器角色 worker 产物检查通过。原生后台扫描控制器、预览／批注重定向、大文件调度与 Android 真机仍需后续验收；尚不代表完整 Code 语言服务等价。详细边界见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次共享角色-hoverdefinition-provider-与跨文档定位)。

## 32. 原版角色引用索引与跨文件查询（2026-11-19）

ANH Lite 已接入 Code 原角色引用存储、共享重建器及 ReferenceProvider，复用原重建／清空命令。索引仍为原 `workspaceState` 的 `roleUsage.index.v2` 载荷；原 JSON／SQLite 数据库仅提供已跟踪文件清单，未创建新引用数据库或改写角色库。扫描已跟踪及已打开文档，未保存内容覆盖磁盘，后台扫描不创建编辑器模型；取消、失效或读取失败会保留原索引。

两端遵守同一引用去重、内部目录过滤、定义包含规则、原文件类型与大文件阈值。Lite 恢复 Windows 原数据库折叠路径的真实大小写，歧义时拒绝重建；通用 Lite Editor API 负责引用结果的 Monaco 资源映射。真实 Monaco 夹具已验证 3 个文档中的 4 处引用及跨文件预览，JSON／SQLite 原格式接续另由文件系统集成验证。

完整角色追踪树／标签引用面板、预览／批注重定向和 Android 真机尚未验收。详细实现与限制见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版角色引用索引与跨文件引用)。

Lite 全量 297 项、Code 相关 60 项测试、两端类型检查及相关 lint 通过；SPA 生产构建和生产角色 worker 产物检查通过。持续移植目标仍在进行中。


## 33. 原版角色追踪树与稳定身份接续（2026-11-19）

角色追踪的共享模型、完整树节点和原命令工作流已接入 ANH Lite，Code 原生也调用同一 Provider。追踪仍使用原 `novel-helper/.anh-fsdb/role-tracking.json`（版本 1），保留根／分组未知字段，不另建数据库。JSON／SQLite 两种原后端的跨文件引用均可按文档和行列展开；丢失 UUID 显示占位，定义及引用打开走标准编辑器 API。

加入追踪前将 UUID 安全写入原角色库并重新解析确认，两端共用更新器和身份格式。JSON5、Markdown、原 TOML 语法、CSV／TSV 按原容器更新；CSV 原未知列、引号、多行和换行字节保留，无表头列表／TXT 保留原文。并发变化、脏缓冲区、歧义目标、未知版本、工程切换和卸载均阻止旧操作覆盖文件；原生写失败恢复内存 UUID。

Lite Editor 补齐四种标准滚动定位及多参数 `editor.action.showReferences` → 实际 Monaco 原生引用面板。真实浏览器夹具已验证共享追踪树和 3 文档／4 处引用，原格式文件与完整命令由集成测试验证。Lite 312 项、Code 81 项测试、两端类型／相关源 lint、生产构建与 worker 产物检查通过。Android 真机、标签引用工作流及完整复杂库可视编辑仍待后续迁移；详细限制见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版角色追踪树与稳定-uuid-写回)。


## 34. 原版标签索引、角色绑定与引用接续（2026-11-19）

Code 原生与 ANH Lite 共用原索引引擎、扫描器、绑定模型、标签树及 ReferenceProvider。继续读写原 `obsidian-index.json` 和 `tag-role-bindings.json`（均版本 1），保留未知字段；显式角色 UUID 绑定在改名后保持有效，丢失 UUID 不回退同名。索引扫描原支持文件，遵守两种忽略文件和内部目录过滤，不改写原 JSON／SQLite 数据库或角色库。

标签树、打开源文件／定义、合并引用、绑定／解绑已接通，绑定后立即刷新高亮和查询键。写入先检查原文快照与脏缓冲区；取消、工程切换、卸载和失败不会发布旧索引或覆盖新绑定。索引保存成功后才发布，派生缓存写入不触发资源重载，并保留写入期间到达的源文件变更。

真实 Monaco 夹具已验证共享绑定选择器、角色节点及合并引用：绑定时 3 文档／6 处，解绑后 2 文档／2 处。原格式文件接续另由真实文件系统集成覆盖。Lite 的标签新建角色、双链语言 Provider、扫描 worker 和 Android 真机仍未完成；详细范围见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版-obsidian-索引标签树与稳定角色绑定)。


最终 Lite 317 项／Code 90 项测试、两端类型检查、相关源码 lint、SPA 构建及实际生产角色 worker 检查通过。持续移植目标仍在进行中；历史集成测试文件的额外 lint 问题及平台边界记录于上方链接。

## 35. 共享 Wiki 双链、标题跳转与标准链接接口（2026-11-19）

Code 原生与 ANH Lite 共同注册同一份 DocumentLink／Definition／Completion Provider。双链、嵌入、别名、相对路径和标题继续读取原 Obsidian 索引；已打开的目标文档使用未保存标题。链接和 F12 带准确行列；标题／文件／标签补全显式替换完整 token，保留别名、括号、标点。同名文件显示目录并插入原工作区相对路径，无需转换工程。

Lite Editor 补齐标准 `DocumentLink`、`registerDocumentLinkProvider`、延迟链接解析和 Monaco 工作台链接打开桥。生成下划线不预加载全部目标模型；取消、编辑、关闭、释放和工程切换后旧结果被丢弃。Lite 路径限制在选定工作区，Code 保留原显式外部路径能力。禁用索引时沿用原文件补全回退与显式路径打开，标签补全为空。

真实 Monaco 夹具已验证链接／F12 精确定位、可撤销的标题补全、同名路径插入后打开正确文件及无重复 `#` 的标签补全。原文件接续由 JSON／SQLite 文件系统集成及原生入口测试覆盖。Lite 全量 335 项、Code 相关 97 项测试通过；详细边界见 [持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版-wiki-双链标题定位与标准链接-api)。Android 真机、标签创建角色及完整装饰控制器仍待后续验收；持续目标保持进行中。

两端类型检查、相关源码 lint、SPA 生产构建与实际角色 worker 产物检查通过；历史测试 lint 范围和平台限制见上方记录。

## 36. 共享标签创建角色向导与原库追加（2026-11-19）

Code 与 ANH Lite 共用 `portableTagRoleCreation.ts` 的完整向导及 `compat-core/roleCreation.ts` 的原格式追加器。原 `andrea.tags.createRoleFromTag` 命令已在 Lite 注册，可使用原标签菜单贡献。创建支持 JSON5、OJSON5、Markdown、CSV、TOML，保留已有库文本、注释与扩展数据；新 Markdown 角色写入持久 UUID。库文件、原资源 includes 声明和原标签 UUID 绑定在确认全部提示后一起提交，无需转换工程。

遵守原资源清单的先匹配优先级，拒绝排除路径和其他资源类型冲突；需要时将显式角色声明放到 auto 规则前。两端检查原文快照和脏缓冲区；Lite 写入中取消、工程切换或卸载后回滚已完成写入。损坏库不再由原生追加入口重建覆盖。无表头列表继续兼容读取，但拒绝向其追加需要 UUID 等完整字段的新角色，避免改变已有身份。

验证覆盖原 JSON／SQLite 两种数据库 × 五种角色库格式，原数据库和旧角色库保持；真实浏览器验证共享多步向导、UUID／资源声明／绑定数据及标签树角色显示。Lite 全量 **354 项**、Code 相关 **110 项**测试、两端类型检查、相关源码 lint、SPA 生产构建及生产角色 worker 检查通过。普通 I/O 回滚不保证进程崩溃时跨文件原子性；完整复杂角色字段可视编辑和 Android APK／真机仍未验收。详细记录见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次共享标签创建角色与原格式安全追加)。

## 37. 共享装饰控制器、敏感词诊断与分屏生命周期（2026-11-19）

Code 原生与 ANH Lite 共同使用 Code 所属 `events/portableRoleDecorations.ts`，覆盖角色前景／背景合成、原普通／颜色标签样式、敏感词严重级别与修复元数据、文件类型和大文件阈值、缓存、去抖及取消。Code 保留原生检索与出现记录存储；ANH Lite 适配原角色库及浏览器 Worker。Monaco 编辑器组件已移除 ANH 专用高亮入口，由扩展监听标准编辑器和文档事件。

Lite Editor 增加标准 DiagnosticCollection、诊断查询／变更事件和可见编辑器事件，诊断正确映射到真实 Monaco 文档，分屏分别拥有装饰。关闭最后一个视图才清理该文档诊断；旧版本、关闭、源库替换或卸载后的请求不能发布结果。浏览器 Worker 启动失败的并发回退已修复，角色改色后两侧不再因重复释放 Worker 留下旧颜色。

真实 Monaco 夹具验证两侧角色改色、输入更新、敏感词行上下文、大文件／文件类型清理与恢复，以及关闭分屏后诊断保留；截图为工作区根目录 `.lite-role-decoration-controller.jpg`。夹具使用固定内存角色库和真实标准扩展入口，不等同于 Android 真机或生产工作台全部分屏验收。写作统计的大文件校准、预览／批注重定向、复杂库全部字段可视编辑和独立扩展打包仍待迁移。详细范围和最终验证见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次共享高亮装饰控制器与标准诊断-api)。

最终 Lite **366 项**、Code **114 项**相关测试、两端类型检查、本批 lint、SPA 生产构建及生成的角色 Worker 执行检查通过。持续移植目标保持进行中，尚未标记完整 Code 或全平台等价。

## 38. 共享敏感词修复、角色替换与标准 CodeAction API（2026-11-19）

Code 原生与 ANH Lite 共同运行 Code 所属 `Provider/portableRoleFixActions.ts`。敏感词 QuickFix、角色 `fixes`／旧 `fixs`、主名和别名 Refactor 及原替换选择命令均已接入；两端按当前请求文档读取命中，避免标签页范围串用。聚合选择捕获文档、版本、原文和源库生命周期，取消、修改、关闭、切换工程或卸载后不执行旧替换。

Lite Editor 增加标准 `CodeAction`／Kind／TriggerKind 和注册接口，保留诊断修复元数据、类别筛选、禁用原因、首选标记和延迟解析。菜单选中后才加载目标模型，文本 WorkspaceEdit 交由真实 Monaco 批量编辑、预览及撤销；异步目标修改、无效／重叠范围、取消和释放均阻止旧编辑或尾随命令。文件操作和换行类型事务尚不支持，继续明确报错。

真实浏览器夹具已验证菜单替换／撤销、原版别名选择、两侧同步和过期选择保护；原 JSON／SQLite 工程集成验证 UTF-16 范围及角色库／数据库原文保持。Lite **386 项**、Code **126 项**相关测试及两端类型检查通过。Android 真机、完整菜单键盘导航和全部 CodeAction API 尚未验收；详细范围见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次共享敏感词修复角色修复词与别名操作)。持续移植目标保持进行中。

Lite 全量源码及本批相关 lint、Code 本批相关 lint、SPA 生产构建与生成角色 Worker 执行检查通过。未提交或部署。

## 39. 运行时扩展设置与通用配置模型（2026-11-19）

Lite Editor 的配置服务和设置界面已解除对静态 ANH 定义的直接依赖。Code 所属 `configurationModel.ts` 提供无内置 ANH 默认值的通用解析；Code 原入口继续注入原 manifest，Lite 则使用已注册扩展的 schema。ANH 的全部 269 项设置仍从同一 Code manifest／NLS 生成，通过标准 `packageJSON.contributes.configuration`／`configurationDefaults` 注册。

声明在扩展注册时生效，停用或激活失败后继续保留，注销时移除定义并派发配置变更；原设置值保持，重新注册后接续读取。支持对象／数组默认值、语言覆盖、作用域继承、配置快照和所有权恢复；Lite 内建 9 项实际编辑器设置与任意其他扩展的声明共用同一界面。继续保存原 `.vscode/settings.json`，保留注释、CRLF 和未知键。

原“段首空格数”在 Code manifest 改为可空且默认 null，使未设置时沿用编辑器缩进；显式 0 仍不缩进，已有数值保持效果。真实浏览器已验证 ANH 定义动态增减、停用保留、保存值在注销／重新注册后接续，以及非 ANH 扩展的设置展示；测试覆盖两种原数据库的工程回归。高级 schema 控件、完整配置权限语义、独立扩展包和 Android 真机仍待后续。详细范围见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次运行时扩展设置贡献与通用配置模型)。

Lite 全量 **396 项**、Code **129 项**相关测试、两端类型检查、相关 lint、SPA 生产构建与生成角色 Worker 执行检查通过。持续目标保持进行中；未提交或部署。

## 40. 角色工作区图片与通用 MarkdownString 资源桥（2026-11-19）

两端角色说明都沿用 Code 原内容生成器，并以角色源文件设置 baseUri。Lite Editor 通过原 workspace.fs 和 Web／Android 文件适配器读取工程图片，标准悬浮、延迟补全、装饰提示和侧栏说明共用同一个资源桥；保持角色源文、图片链接、HTML 开关和命令信任标记，不打开二进制文本标签页。

支持中文／空格、Windows／file 路径、相对图片、引用式图片和启用的 HTML img。Monaco 的百分号路径编码差异已通过原始／URL／Monaco URI 映射修正。取消、版本变化、工程切换和提供者释放后丢弃迟到结果；二进制读取完成后再次核验工程身份。资源仅限当前工作区，设置了单图、合计大小和读取数上限，缺失／越界资源显示占位。

真实浏览器 OPFS 工程已验证侧栏、悬浮、补全详情和独立装饰提示图片加载，以及关闭工程后的侧栏隔离；真实磁盘集成同时检查图片字节与两种数据库的原工程回归。Lite 全量 **418 项**、Code 本批相关 **30 项**测试、两端类型检查、相关 lint、SPA 构建和生成角色 Worker 检查通过。Android 真机、扩展安装目录图片、自定义文件系统 provider 和所有 Code 图片尺寸语法仍未验收或实现。详细范围与截图见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次工作区相对图片与通用-markdownstring-资源桥)。持续目标保持进行中；未提交或部署。


## 41. Code 角色表格与共享 JSON5 文档编辑模型（2026-11-19）

Code 所属 `compat-core/roleCardDocument.ts` 和 `roleCardModel.ts` 现在同时供 Code 原生角色编辑器与 ANH Lite 使用。Lite 直接导入原 `RoleCardTable.vue`、字段标签工具和原翻译；复杂对象、混合数组、null、NaN／Infinity 使用同一个 JSON5 字段控件。没有建立 Lite 专属角色库格式。

共享模型按原文结构定位编辑目标，支持数组、roles／characters 外壳、单角色、字典及既有多种 children 容器。运行时 ID 区分嵌套同名角色；回写只处理相对于客户端快照的字段变化，不写入默认类型、父级继承字段或运行时标识。保留未知字段、原中文／别名字段名、旧 fixs、复杂类型、注释、BOM、CRLF 和未修改的数字字面量。修正底层 CST 库全量 update 对非有限数值转 null、数组删项后节点重复的问题；结果重新解析核验，失败时不降级为扁平数组。删除父节点而保留其子节点、隐式根节点改形和扁平列表重排会拒绝，需在源文件中明确调整。

Code 原生编辑器改为面板局部、带版本令牌的会话；旧的提供者级 existingById 和整库扁平化转换已移除。JSON5 文本协议保留非有限数值，WorkspaceEdit 失败不接受新会话；外部编辑、旧请求、释放后保存均拒绝。表格和经典卡片保留复杂值及无关正则字段；分词过滤可保存显式 false。原生随机名称及查询键候选入口保留，Lite 尚未移植这些生成服务，候选按钮隐藏，已有查询键可手动编辑。

Lite Editor 增加通用 `vscode.openWith` 路由、可释放的编辑器注册和按标签页持久化的 viewType。ANH Lite 自行注册角色组件与命令；源文件和表格共享实际文档、dirty 状态、保存、撤销及重做，分屏可以各用一个视图。原命令 `andrea.roleJson5Editor.def`、命令面板“打开角色表格编辑器”和 JSON5／OJSON5 标签页标题按钮均接入；带角色名称的命令定位目标标签页。此处是通用视图选择桥，尚不等同于完整 VS Code 自定义编辑器／Webview API。

真实浏览器 OPFS 工程验证嵌套同名角色的复杂字段编辑、源文件切换、跨视图撤销／重做和保存回磁盘，注释、characters 外壳、null／Infinity 均保持。截图在工作区根目录 `.lite-role-cards.jpg`。其他 Markdown／CSV／TOML 角色格式继续由既有共享解析器读取，本批未增加它们的可视字段回写；没有宣称完整格式编辑或 Android 真机等价。持续目标保持进行中，未提交或部署。


本批最终 Lite 全量 **433 项**、Code 相关 **22 项**测试通过；两端及 Code webview 类型检查、相关 lint、两端 SPA 构建与 Lite 角色 Worker 执行检查通过。详细验证日志见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次code-角色表格与复杂-json5-文档编辑)。

## 42. 共享查询键生成与角色创建／UUID 保真写回（2026-11-19）

原 Code `roleLookupKeyGeneration.ts` 的拼音、假名、通用转写、混合文字分段、候选分组和去重规则已抽为 Code 所属 `compat-core/roleLookupGeneration.ts`。原生入口继续读取原设置，并在共享本地候选上添加原 Kuroshiro／LLM 可选服务。ANH Lite 直接调用同一共享算法，原角色表格的两个生成按钮已启用，通过标准 Code QuickPick 多选追加查询键。字典按需加载；现有查询键保留，结果写入原字段、共享文档和撤销历史。原生专属日语汉字读音字典、LLM 和随机名称服务尚未移植到 Lite；本批没有开启 Lite 自动生成或自动改写角色源文件。

异步选择绑定原文档、版本、角色 ID、编辑器和工程生命周期，编辑、关闭或切换工作区后拒绝旧结果。修复 Vue 文档回显抢先重建会话导致生成后角色失选的问题，连续生成沿用同一结构身份。JSON5／OJSON5 源文件加入默认文本格式列表。

上一批的安全 CST 更新器抽为 `compat-core/json5Document.ts`，由角色表格、新增角色、资源声明和 UUID 写回共用。移除后两条路径的普通全量 update 与 JSON.stringify 等值校验，避免把原有 NaN／Infinity 写成 null 或改变负零／数字字面量；保留原容器、注释、BOM、CRLF 和未知字段，结果重新解析核验，失败不落盘。

Lite 全量 **43 个文件、441 项测试**及 Code 本批相关 **31 项测试**通过，两端类型检查、本批源码和新测试 lint 通过。真实浏览器 OPFS 工程已验证嵌套同名角色多选生成、连续追加和保存回原文件，截图 `.lite-role-lookup.jpg`。Android APK／真机仍未验证；持续目标保持进行中，未提交或部署。

本批 SPA 生产构建和生成角色 Worker 的执行检查通过，未发布。候选字典产物为独立按需加载块（约 494 KB，gzip 约 193 KB），不进入角色搜索 Worker。


## 43. 原版随机角色生成与查询键自动加载（2026-11-19）

Code 原 `nameGeneratorService.ts` 和名字类型移到 Code 所属共享核心；原生入口只注入宿主语言与字典加载器。ANH Lite 直接导入原 `RandomRoleGenerator.vue`，共享文化／风格选项、生成策略、角色字段投影和输入规范化。浏览器使用 SHA-256 计算与 Code 相同的姓名哈希 UUID，生成元数据写回原字段。修复原完整名字生成的重复批次数量与统计膨胀，以及省略文化参数时未使用默认中文的问题；两端一起生效。

生成面板默认折叠，服务和语言字典按需加载。候选只在明确加入时修改实际文档；同一批可以连续加入，不接受已加入、同名／同 UUID 或被客户端修改的候选内容。原文变更、撤销、重新读取、另一次生成、关闭和切换工作区后拒绝旧请求。加入仍使用原共享 JSON5 文档模型，保留外壳、嵌套节点、复杂值、未知字段和撤销历史。

角色加载接入原 `lookupKeys.autoGeneratePinyin`／`autoGenerateRomanized` 设置，默认关闭。设备用户设置与工程原 `.vscode/settings.json` 共用通用配置模型，工程显式 false 可覆盖用户 true。与 Code 一样，在 UUID 合并前和继承后执行共享生成规则；保留原合并器对已有查询键数组的优先规则，只补充运行时角色数据，不自动改写源文件。JSON5／Markdown／CSV／TOML／文本读取链路都有集成覆盖。

真实浏览器 OPFS 已验证原面板生成、连续加入两个候选、保存并读取原文件、两次撤销恢复原文和两次重做。`characters` 外壳、嵌套同名角色、注释、显式 false 和 Infinity 保留，截图 `.lite-role-name-generator.jpg`。Android APK／真机、原生专属 Kuroshiro／LLM、其他角色格式的任意字段可视回写仍未完成；沿用原生成策略的文化映射与回退范围，不宣称每个选项均有独立字典。持续目标保持进行中，未提交或部署。


本批最终验证：Lite 全量 **44 个文件、449 项测试通过**；Code 原生服务、原角色编辑协议、查询键、创建事务与共享核心相关 **32 项测试通过**。两端类型检查、Lite 全量源码 lint、本批独立测试／浏览器夹具／配置 lint 通过；既有巨型 `codeWorkspace.test.ts` 全文件仍有历史 lint 错误，本批新增两项测试所在区域无 lint 错误。Code 本批相关 lint 无 error，提取投影代码有一项原有风格 curly warning。SPA 生产构建及生成角色 Worker 实际执行检查通过，未发布。生成服务约 26 KB（gzip 约 8 KB），中文、日语等字典为独立按需加载产物；普通角色 Worker 不引入随机名字字典。

日志位于工作区根目录：`.lite-name-all-tests.log`、`.lite-name-focused.log`、`.lite-name-final-focused.log`、`.code-name-tests.log`、`.lite-name-types.log`、`.code-name-types.log`、`.lite-name-lint.log`、`.lite-name-scoped-lint.log`、`.lite-name-test-lint.log`（含历史问题）、`.code-name-lint.log`、`.lite-name-build.log`、`.lite-name-worker.log`、`.lite-name-dev-restart.log`。本批已跟踪修改文件 diff 检查通过；保留之前移植改动。

## 44. 共享批注选区、正文标记与标准命令（2026-11-19）

Code 原批注选区协议、段落编号、精确文本／上下文定位函数抽到 `src/comments/portableCommentAnchors.ts`；正文装饰、对话 hover 和 Information 诊断抽到 `portableCommentPresentation.ts`。Code 原生控制器与 ANH Lite 直接使用同一显示类，原生存储的选区构建也使用共享函数。同一文档所有可见分屏都应用标记，保留原多选区、作者、时间、状态和样式设置。批注 Markdown 不授予命令执行权限。

ANH Lite 的控制器注册原 `andrea.comments.open/add/resolve/reopen` 命令，读取既有 Code Markdown 内容、线程元数据与 UUID 索引。Lite Editor 只提供标准 TextDocument／TextEditor、命令、诊断和装饰适配；移除 Monaco 组件里的专用批注注册。通用装饰 API 增加明暗主题图标和概览标尺支持，按实际装饰启用图标栏，释放后恢复本适配器开启的栏位。

读取绑定文档版本、请求批次和工程生命周期，编辑后立即清理旧标记；关闭、切换工程或释放后不发布旧结果。创建前确认正文保存成功，面板回复／状态／删除也捕获文档和工程身份。JSON／SQLite 两种数据库均验证过期操作拒绝、写入途中失效回滚，以及原 Code 存储重开后未知字段与 UUID 保留。

真实浏览器 `test/browser/comments.html`／`.ts` 使用 OPFS 原格式工程、两个实际 Monaco 视图及真实面板。已验证原命令新增、前插段落后定位、解决／重开、面板回复、读取实际 Markdown 文件、关闭单侧仍保留诊断、关闭工程清理诊断。两侧实际 DOM 的高亮背景均为原设置 `rgba(0,0,0,0.06)`；截图在工作区根目录 `.lite-comments-split.jpg`。

本批显示／定位复用原精确和上下文规则，但不把猜测位置写回，也未移植 Code 整套持久化重定位、段落回退及自动清理控制器。完整预览／虚拟文档的源文档重定向仍待移植；Android APK／真机尚未验收，不宣称与原生批注全部等价。

最终测试：Lite 全量 **45 个文件、457 项测试**、Code 本批原生控制器与共享核心 **14 项测试**通过；两端类型、Lite 全量源码及本批独立测试／夹具 lint 通过。Code 本批 scoped lint 为 0 error，69 项 curly 风格 warning。生产构建与 Worker 验证结果见持续移植记录；持续目标保持进行中，未提交或部署。

本批 SPA 生产构建和生成角色 Worker 执行检查通过，未发布；Android 构建与真机不在本次验证范围。

## 45. 共享源文档、标准标签组与富文本接续（2026-11-19）

Code 所属 `context/documentRedirect.ts` 和 `effectiveDocument.ts` 统一有效源规则：活跃批注源、活跃预览源、活动文本编辑器。原文章角色模型的批注 getter 提前回退活动编辑器、遮住预览源的问题已修正。显式源尚未打开时，共享合并 getter 不返回旧编辑器；异步打开、同 URI 的旧面板释放、文档关闭和工程退休均受身份保护。Code 原生与 ANH Lite 的文章角色和统计接入共享源事件。

Lite Editor 提供标准 `window.tabGroups`、`TabInputText`／`TabInputCustom`／`TabInputWebview`，描述实际分屏和标签身份、每组活动标签、焦点组、dirty 和增删改事件。关闭最后一个脏视图提供保存／不保存／取消；其他分屏还持有同一文档时保留文档。保存失败、对话期间修改、工程切换或失效句柄拒绝继续关闭。未实现的固定／预览标签状态不编造为开启。ANH Lite 自行监听标准标签，对已知富文本、ANH 预览和角色表格绑定源文档；通用宿主没有新增 ANH 领域状态，也不把富文本伪造成 TextEditor。

修复富文本修改仅进入 store、未挂载 Monaco 的共享文档仍保留旧文，导致标准 document.save 保存旧内容的问题。实际文档同步由 Lite Editor 管理，所有视图共用同一个模型、版本、dirty、保存与撤销历史；移除 Monaco 组件中会清空历史的内容回写。Milkdown 同步发布当前文档，接收外部源编辑及共享撤销／重做，移除可能在撤销后回写旧快照的延迟发布；仅接收原文不会自动格式化并回写文件，自己回显也不重新解析空尾段。外部改动目前按全文替换进入共享撤销单元，不保证与原生逐键分组或光标语义完全等价。

富文本创建和销毁串行化，初始化完成或失败后只清理一次，避免快速关闭／重建时 Milkdown SchemaReady 计时器被提前移除。真实浏览器 OPFS 原格式工程验证两个实际视图、角色树与统计、批注源优先级、快速重建、富文本输入、共享撤销／重做、保存并读回 Markdown，以及关闭工程后的角色／统计清理。本轮日志没有 warning／error，截图位于工作区根目录 `.lite-document-context-rich.jpg`。

最终 Lite **48 个文件、470 项测试**、Code 本批相关 **16 项测试**通过；两端类型、Lite 全量源码及本批独立测试／夹具 lint、Code 本批 scoped lint 通过。完整 Code previewPane／Webview、同步滚动、批注持久化重定位与自动清理、独立扩展包及 Android APK／真机仍待推进。持续目标保持进行中，未提交或部署；构建结果与日志见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次共享源文档标准标签组与富文本接续)。

本批最终 SPA 生产构建及生成角色 Worker 执行检查通过，未发布；保留既有 Node 适配器 externalize、浏览器数据更新和包体积提示。

## 46. 共享批注自动重定位、清理规则与恢复（2026-11-19）

Code 原 `CommentsController.relinkAllAnchors` 的精确文本、上下文和非严格段落回退提取为 Code 所属 `comments/portableCommentRelink.ts`。Code 原生与 ANH Lite 调用同一个计划函数；保留原 2,000 字符距离判断、8,000 字符上下文窗口、多选区和逐空行段落编号，以及原 `comments.relink.strict`／`comments.cleanup.mode` 设置。原生控制器中的重复算法和未使用的单范围回退移除。

Lite 编辑后按原 250ms 去抖持久化锚点；显示刷新不触发清理，关闭、版本变化、更新请求、工程退休与卸载后拒绝旧写入。写入在工作区事务门内重新读取当前记录，只改锚点、状态、更新时间或软删除标记，保留消息、未知字段、独立内容文件及数据库。无变化不改更新时间，损坏的锚点不因正文编辑被自动删除。普通 I/O 失败或提交期间失效会回滚本次修改，并检查外部修改基线。

四种原清理模式均已接通：删除线程使用原可恢复软删除、删除范围、标记解决、保留。原 Markdown 的无关章节逐字节保留，软删除保留文档索引。面板增加“显示已删除”和“恢复”，按需扫描原 data 目录，也能恢复旧 Lite 曾移除索引项的记录；恢复重建同一原 Markdown 线程和消息，保留 UUID、未知元数据及旧索引属性。Code 原生端同步修复“只取消 deleted 标记，Markdown 记录仍缺失”的恢复问题，以及后续状态更新丢弃已删除索引项的问题。

浏览器真实 OPFS 工程验证双视图标记、前插正文后锚点行号写回磁盘、全文替换触发软清理、保留索引／消息、面板恢复同一 Markdown 线程和关闭工程清理。截图在工作区根目录 `.lite-comment-relink-deleted.jpg` 与 `.lite-comment-relink-restored.jpg`。恢复批注保留原锚点；原文尚未恢复时，严格定位继续保持无标记。开发共享包缓存刷新后，最终验收无新增控制台 warning／error。

本批不包括永久垃圾回收、全部批注 Webview／同步滚动、Android APK／真机验收或进程崩溃时跨文件原子性。持续目标保持进行中，未提交或部署；最终测试与构建记录见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次共享批注自动重定位清理与恢复)。

最终验证：Lite 49 个测试文件、492 项测试与 Code 27 项相关测试通过；两端类型检查、Lite 全量源码和本批测试 lint 通过，Code scoped lint 无 error（70 项 curly warning）。SPA 生产构建及生成角色 Worker 实际执行检查通过，未发布。

## 47. 原版关系格式、共享图谱与手机布局（2026-11-19）

Code 原关系管理器、画布／列表解析器、父级／继承／派生关系生成与 510 行图谱投影迁入 Code 所属 `compat-core/relationship*.ts`／`generatedRelationships.ts`。原生 `NodeRoleParser` 只保留文件读取和 JSON5／JSON 解码，原导入路径、全局关系单例与图谱 factory 继续存在并调用共享实现；Lite 的每个工作区使用独立关系管理器。UTF-8／base64 标识规则与原 Buffer 结果完全一致，共享运行时没有 Node 或 VS Code 依赖。

Lite 读取原 `nodes/lines` 画布、数组或 `relationships` 列表、旧字段别名、UUID 名称映射和 metadata 覆盖顺序；保留显式 false、0 和列表未知 metadata。关系表识别复用原生 `.rjson5` 及含关系关键词的 `.json5` 规则，修正后者被 Lite 当角色文件读取的问题。按原生规则独立扫描 `novel-helper` 中的关系表，也支持显式 includes 的外部关系表；损坏表形成可见问题，不清空其他有效内容。读取不重写工程、角色库、关系表或两种追踪数据库。

ANH Lite 直接导入 Code 的 `RoleRelationshipGraphPage.vue`，保留原 Sigma／Graphology 渲染、关系来源筛选、搜索、多种布局、悬浮卡片、详情和源文件跳转。原页面增加可注入消息传输，原生默认继续使用 acquireVsCodeApi；卸载时取消订阅并释放渲染器。命令面板使用原 `andrea.openRoleRelationshipGraph`。当前图谱作为 ANH 扩展拥有的全屏对话框打开；Lite Editor 只提供通用工作台挂载容器，扩展贡献卸载时移除，不声称通用 WebviewPanel 或可拖动图谱标签已实现。

图谱宿主只允许打开本次加载角色的来源文件，异步加载、刷新和源文件跳转检查工程身份、请求批次及释放状态。原页面手机折叠行顺序错误会让画布高度变成 0，已在 Code 原页面修复，手机行高按容器比例计算；两端共用可访问按钮名称和画布边距调整。

浏览器真实 OPFS 原格式工程验证 3 个角色、5 条声明／生成关系和默认 9 条图谱边，关闭自动引用／relations 标记后剩 5 条；源文件跳转使用真实 Monaco 文档，三个原文件内容逐字节未变。390×844 手机视口展开时画布约 341px、折叠后 812px，反复开关后无新增控制台 warning／error。正式工作台命令面板也已验证原命令可打开页面，无工程时显示实际提示。截图位于根目录 `.lite-relationships-graph.jpg`、`.lite-relationships-source.jpg`、`.lite-relationships-mobile.jpg` 和 `.lite-relationships-command.jpg`。

本批未包括原关系表可视编辑器的写回、完整关系增强属性、时间线编辑器、独立扩展发布或 Android APK／真机验收。持续目标保持进行中，未提交或部署；验证及日志见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版关系格式共享图谱与手机布局)。

验证结果：Lite 全量 51 文件、504 项测试与 Code 35 项相关测试通过；Lite、Code 原生和 Code Webview 类型检查、Lite 全量源码／本批测试 lint 及 Code scoped lint 通过。最终 SPA 生产构建及生成角色 Worker 执行检查成功，原图谱按需加载 JS 约 205.21 KB（gzip 53.77 KB）。未发布。

## 48. 原版时间线流程图、甘特图与共享文档（2026-11-19）

ANH Lite 直接导入 Code 的 `TimelinePage.vue`、`TimelineGanttPage.vue`、原事件／条件节点、完整事件表单、DevUI 时间轴和 TaskGantt，不维护第二套时间线界面。原生 Provider 和 Lite 宿主共用 Code 所属 `compat-core/timelineDocument.ts`、`timelineController.ts` 与 `timelineTypes.ts`。原 `requestTimelineData`／`dataChanged`／`saveTimelineData` 协议继续使用，新增 revision 检查；两端使用同一文档读写规则。

保留原 `.tjson5` 的 events／connections、根扩展字段、未知事件／连线／绑定属性、注释、BOM、CRLF、JSON5 特殊数值和原日期文本。打开、切换视图和显示默认节点尺寸不写回文件；用户编辑使用共享 CST 差异写回。坏源、重复／缺失 ID、过期视图和关闭后的请求拒绝写入，不将读取失败变成可覆盖原文件的空图。修复共享 JSON5 删除属性时分隔符丢失的问题，增加首／中／尾及连续删除回归，角色卡使用同一修复。

Lite Editor 仍只管理通用文档、标签页组、撤销／保存和 `vscode.openWith`；ANH Lite 注册原 `andrea.timelineJson5Editor`／`andrea.timelineGanttJson5Editor`。时间线视图与源文件及其他分屏使用同一真实 Monaco 文档，切换视图显式绑定所属标签组。节点动作和消息按实例注入并释放，移除节点的 localStorage／全局事件路由。源文件修改／撤销会刷新各视图，旧 revision 的图形编辑被拒绝。保存确认只在实际写入／保存成功后返回。

角色绑定沿用原 UUID；章节绑定同时读取 JSON／SQLite 追踪数据库的原 UUID 和当前相对路径映射，不使用上一设备绝对路径、不生成替代 UUID。只有本次资源列表中的目标允许跳转，加载／跳转各阶段检查工程身份、资源批次和释放状态；数据库读取失败仍保留成功读取的角色资源。

手机与窄分屏复用原页面的响应式修正：甘特图检查器上下排列并可滚动，保留图表可用高度；事件表单限制屏幕宽度，增加直接打开绑定资源的按钮；流程图缩小迷你地图，展开时间轴后保留画布高度并重新适配。原 WindowModal 显式声明可选 layerManager，未提供时沿用现有层级 fallback。

真实 OPFS 工程验收包含原时间线、角色库、旧设备绝对路径的 JSON 数据库和章节正文：修改并保存标题后只有 `.tjson5` 变化；原注释／扩展字段／日期保留；两种视图分屏同步、真实撤销、源文件查看、当前工程章节跳转、390×844 手机表单／甘特图／时间轴及关闭工程均通过。最终手机阶段无新增控制台 warning／error。截图在工作区根目录 `.lite-timeline-split.jpg`、`.lite-timeline-mobile.jpg`、`.lite-timeline-gantt-mobile.jpg`。

Lite 全量 **52 文件、515 项测试**与 Code 时间线／角色卡／共享核心 **25 项测试**通过；类型、lint 和生产产物结果见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版时间线流程图甘特图与共享文档)。仍未包括关系表可视编辑器写回、全部 Webview API、独立扩展包与 Android APK／真机验收。持续目标保持进行中，未提交或发布。

## 49. 原版关系表可视编辑器与无损写回（2026-11-19）

ANH Lite 直接按需导入 Code 实际路由使用的 `RelationGraphPage.vue`、原工具栏、节点表单与设置面板，注册原 `andrea.relationshipJson5Editor`，命令和标题按钮通过标准 `vscode.openWith` 打开 `.rjson5` 或命名关系 `.json5`。原生 Provider 与 Lite 共用 Code 所属 `compat-core/relationshipDocument.ts`／`relationshipController.ts`。时间线和关系表的队列、revision、实际保存确认和释放检查归入共享 `visualDocumentController.ts`；Lite 的 `src/anh/visualDocument.ts` 只连接真实文档、撤销／保存与工程生命周期。Lite Editor 无关系领域存储或第二套工程格式。

写回保留根、节点、连线及 data 未知字段、显式 null／false／0、注释、BOM、CRLF 和 NaN／Infinity／-0。renderer 初始投影作为比较基线，显示默认色／大小／坐标、生成连线 ID 与过滤状态不自动写入原文件；实际编辑按原 CST 差异写回，平行连线按原身份追踪。新增嵌套对象暴露的 JSON5.stringify(-0) 问题已在共享 serializer 修复，角色卡和时间线共用。坏源、重复 ID、悬空端点与过期视图拒绝覆盖。列表关系格式保持读取兼容，可切原始源文件编辑；不自动转换成 nodes／lines 画布。

画布、JSON5 面板和源文件绑定同一真实 Monaco 文档；跨分屏刷新和 undo 共用文档历史。工具栏和顶部保存都在实际磁盘保存完成后显示确认。JSON 面板使用 JSON5 解析，编辑节点只提交表单实际变化。角色列表保持原 UUID／包结构，跳转只接受本次工程加载的角色来源，异步请求检查工作区和释放身份。Code 原生嵌套编辑弹窗由 native wrapper 注入；Lite 使用真实源文档标签。

浏览器真实 OPFS 工程验收：加载无写入，修改节点并保存后只有关系表变化；两分屏同步、撤销、JSON5 连线编辑、当前角色原文跳转、源文件切换和关闭工程均通过。390×844 表单与面板无横向溢出；修复原页面容器变化后节点留在旧视口外的问题，工具栏折行并补充可访问名称。过滤隐藏节点后保存，JSON5 未增加过滤字段。节点长按已按实际节点 ID 路由，Android 真机触控仍待验收。验收阶段无控制台 warning／error。

Lite 全量 **53 文件、522 项测试**、Code 关系表／时间线／角色卡／共享核心 **33 项测试**通过。最终类型、lint、构建和 Worker 结果见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版关系表可视编辑器与共享写回)。截图位于根目录 `.lite-relationship-editor-split.jpg`、`.lite-relationship-editor-mobile.jpg`、`.lite-relationship-editor-mobile-form.jpg`。完整关系增强属性、预览 Webview／同步滚动、独立扩展发布及 Android APK／真机继续留在持续目标中，未提交或部署。


## 50. 标准 WebviewPanel 与 Code 原版写作预览（2026-11-19）

Lite Editor 新增标准 `window.createWebviewPanel`、`registerWebviewPanelSerializer`、`TabInputWebview` 和工作区保存对话框。Webview 是真实扩展标签，不伪装成文本文件；同一面板跨编辑组移动时不会复制，隐藏且启用 retainContext 时保留原 iframe／页码。面板及其内部标识不会进入正文、工程文件或普通文档恢复列表。设备本地快照通过原 serializer 恢复页面状态和隔离的 localStorage，显式关闭会删除该面板快照。

ANH Lite 直接导入 Code 所属 `src/preview/previewController.ts`、原 `media/preview.html` 和 `preview.js`。原生 `Provider/view/previewPane.ts` 只保留 native 平台注入；同一控制器继续处理 Markdown／纯文本、72 字符分片、源行映射、增量补丁、分页／滚动、角色前景和背景及悬浮字段、复制与纯文本导出。Lite 使用现有角色库和 Worker，不另写搜索算法。源文档重定向由平台注入原共享实例，避免编译后产生第二个文档上下文。

共享控制器及其原纯解析器以 compat-core 的 `preview-controller` ESM 子入口构建，原生端仍编译同一源码。两端原有 TypeScript 检查规则保持不变；浏览器不预打包含 `vscode` 的宿主接口，避免编辑器 API／状态被依赖优化器重复实例化。Lite Editor 通过真实 Monaco 事件提供可见范围、选区变化和标准 revealRange，ANH 控制器使用原滚动协议。

Webview 使用无 allow-same-origin 的隔离 iframe、实例 token 和来源校验。初始页面与动态正文补丁里的本地图片均经过面板身份、localResourceRoots、目录边界和工程生命周期检查，再转成可访问资源；异步读到旧工程后不发布。资源单文件上限 16 MB、单文档／消息资源合计 32 MB。命令链接按 enableCommandUris 处理，扩展资源 provider 可按 authority 区分。CSP 保留；设备状态、阅读预设和消息与工程文件分开。

修复了 Code 原预览的分页补丁选择父块及其子 pre、导致同段正文重复插入的问题；回归测试执行原脚本函数，确认相邻块保留且新段只出现一次。共享控制器补上完整延迟任务释放、旧字体／角色结果丢弃、跟随新文档后的映射清理和 source ownership。Lite 页面在新 HTML／资源准备好后再更换 iframe，避免标题已切换但正文仍显示旧页。原 HTML 同步加入窄屏语音工具栏和设置折行，字体／预设控件不再撑出手机视口。

真实 OPFS 夹具为 `test/browser/preview.html`／`.ts`：原角色 ojson5、两篇正文和原工程 SVG。已验证正文实时修改／真实撤销、分页着色、同一标签跟随第二章、关闭后重新打开、隐藏再显示仍停留第 2 页、跨组移动／合并、资源实际解码及关闭工作区。正文中的 `$&` 正确保留。390×844 手机上设置面板 clientWidth 与 scrollWidth 均为 343，语音栏宽 353 且起点 8；末页图片 naturalWidth 为 260。预览、阅读设置和布局操作后磁盘四个原文件完全不变，最终浏览器验收 warning／error 为零。

Lite 全量 57 文件、541 项测试通过。覆盖新增 Webview 的资源隔离／遍历拒绝、选项副本、动态图片、消息和恢复，预览原控制器的跟随／释放／迟到结果，标准编辑器事件以及保存覆盖确认／工程切换。另有 5 项预览重点回归通过；Lite 类型、全量源码 lint、相关测试／夹具 lint 与 Code 本批 scoped lint 通过。Code 原生编译成功，原分页 smoke 生成 281 个源行块，最长文本 72，长块及偏移问题均为零。最终生产构建和 Worker 执行结果记录在持续移植日志。

本批不是完整 VS Code Webview 运行时：Patchouli 新阅读器、用户脚本处理器、面板图标渲染、find widget、嵌套 CSS URL／srcset 等资源语义仍未移植；系统字体枚举在 Lite 暂只返回编辑器配置与页面已加载字体。纯文本导出当前使用工作区相对路径输入、覆盖确认和标准 workspace.fs，不冒充系统文件选择器。已复用原 TTS 页面与协议，但未完成 Android APK／真机、系统语音播放或原生字体验收。持续目标保持 active，未提交或部署。


最终 SPA 生产构建和生成角色 Worker 检查均成功。ANH 扩展入口 505.20 KB（gzip 150.35 KB）；NFC 范围、扩展查找键、正则及词过滤执行检查通过。构建保留既有 Node 平台适配器 externalize／浏览器支持数据／大 chunk 提示。未提交、未部署，持续移植目标仍为 active。

## 51. 大文件状态栏计数、后台精确校准与缓冲区版本（2026-11-19）

Code 所属 `compat-core/largeWritingCount.ts` 提取原 TimeStats 的大文件阈值、80 次变更／60 秒校准规则、大小估算和初始占位统计。Code 原生 `timeStats.ts` 使用同一策略函数；ANH Lite 的 Code 所属 `lite/writingStats.ts` 使用原配置键、原 `analyzeText` 和 `formatWritingStatus`。Lite Editor 没有新增 ANH 统计规则或工程数据格式。

大文件先显示带 `≈` 的占位，异步建立精确基线；编辑期间按 Code 原 UTF-16 增量启发式更新词计估算，达到配置的次数／时间阈值再校准，保存强制请求当前版本。禁用 `largeFile.approximate` 后每次稳定编辑均请求精确统计。完整 CJK、英文单词、含标点及不含标点统计仍由原计数器提供；估算阶段其他详细字段保留上次完整快照，统一标明待校准，不宣称每个字段实时精确。首次基线、后台变化和配置重新建基线均不触发里程碑；正常编辑只按确认的精确总数判断跨越，写入被新输入打断后保留重试起点。

ANH Lite 平台宿主 `src/anh/writingCount.ts` 使用独立 Web Worker，叶子入口 `@anh/compat-core/text-stats` 只包含原纯计数器。请求携带捕获的未保存全文，不读取旧磁盘正文。Worker 不可用、失败或 30 秒无响应时，用 Code 共享 `analyzeTextCooperatively` 分片精确计数；跨分片的 ASCII 单词只计一次，不切断代理对。每片默认 32768 UTF-16 单元，并在片间让出主线程；支持取消，不以估算结果冒充精确结果。

控制器按文档对象、版本、工程和生命周期检查结果，编辑过程中返回的旧快照被丢弃；IME 稳定后重试当前版本。关闭文档、退休工程或卸载会取消请求与回退计数，清理定时器和 Worker。JSON／SQLite 的 UUID、历史、速度桶与里程碑仍走既有同源持久化，本批没有更改数据库结构。

验证：Lite 全量 **59 文件、550 项测试通过**；Code 共享统计 **8 项通过**；Lite 类型、全量源码 lint、本批测试／脚本 lint、Code TypeScript 编译及本批 scoped lint 通过。覆盖跨分片 Unicode／英文词、未保存缓冲区、取消／失败回退、过期结果、次数／时间校准、强制保存、设置切换、工程退休和被输入打断的里程碑重试。生产构建和生成 Worker 执行结果记录在持续目标日志。

本批验证了宿主协议和生产 Worker，不包含新的浏览器交互或 Android APK／真机验收。历史写作增删计数的 `StableWritingCounter` 仍在去抖后同步精确扫描；本批移出主线程的是状态栏全文校准，不能宣称长文输入所有统计成本都已消除。Patchouli、脚本处理器、完整宿主 API、独立发布包和 Android 真机仍属持续目标。未提交或部署。

最后 SPA 生产构建和生成的计数／角色 Worker 执行检查均 exit 0。计数 Worker 1.03 KiB（gzip 0.50 KiB）；取消逻辑兼容没有 `AbortSignal.throwIfAborted()` 的 WebView，修正后重点回归 21 项、两端类型和相关 lint 再次通过。完整记录与日志见持续移植目标本批记录。

## 52. Code 原版 Patchouli 阅读器与跨页角色定位（2026-11-19）

ANH Lite 开放原命令 `myPreview.openPatchouli` 和原 serializer。直接构建 Code 的 `PatchouliPreviewPage.vue`、`PreviewSettingsPanel.vue` 与 `@anh/patchouli-reader`，不维护另一套阅读器。新增 standalone 入口及构建脚本，生成 compat-core 的 `patchouli-preview` 资源子入口；Lite 按需加载原应用，标准 Webview 资源桥负责脚本、样式、字体和图片。Lite Editor 只补充通用 sessionStorage 与 JSON 消息兼容，不承载 ANH 阅读逻辑。

沿用原分页／滚动、阅读外观、主题预设、角色类型筛选、角色颜色与 hover 字段、原 TTS 控件、正文跟随及滚动协议。状态恢复在 setup 读取，等待正文实际渲染后恢复页码或滚动比例，避免空白初始化覆盖旧位置。新源重置阅读位置并清理旧 hover／高亮和语音；相同 HTML 的换源也请求重新应用位置。共享宿主释放旧源映射、缓存、延迟任务和文档绑定，关闭或卸载后不重新创建面板。新建后 reveal 使用实际列，避免再次 Beside 创建空组。

Code 共享阅读器不再用隐藏标签的零尺寸重新分页；保留最近有效尺寸和阅读位置。隐藏期间收到的新正文保存待渲染状态，再次可见时补渲染，修复标题已换章而正文仍停在旧章的问题。原 PRE 分页去掉重复包装，并记录源行包装器内部的相对切分偏移。高亮只处理同源行的最内层片段，避免父块、子块重复着色后把颜色应用到“长段”“续写”等无关文字；分页续片叠加原块偏移与已消费字符数，跨页角色不再漏着色。两端使用同一修复。

opaque iframe 继续只允许脚本，不增加 allow-same-origin。通用桥提供内存 sessionStorage，解决 Quasar 初始化访问隔离存储时报错；session 数据不进入设备快照。postMessage／setState 先按 JSON 复制 Vue reactive 值，避免 DataCloneError。预设名称与删除改用原 Quasar Dialog，支持空白／重复名称保护和卸载关闭；预设、页码及存储继续使用设备本地 Webview 状态，不修改小说工程。

手机尺寸下语音选择器允许缩小，控件和设置选项可折行，分页与设置按钮避免重叠，补齐页码及关闭按钮的可访问名称。standalone 使用 Quasar 深色控件，与原深色设置面板保持可读对比度；正文主题仍由原阅读设置决定。原 logo、标题图与字体内联保留，阅读器资源为按需加载的大 chunk：生产 `patchouliAssets` 约 2.98 MB、gzip 1.75 MB，主要含原图片／字体；尚未做资源体积优化。

真实 OPFS 浏览器验收覆盖原两篇正文、ojson5 角色库及 SVG：未保存正文实时显示／真实撤销、分页与角色颜色、隐藏保留第 2 页、跨组移动后重建 iframe 恢复第 2 页、隐藏时换章后正确显示第二章、分屏合并、预设新建／重复拒绝／删除确认、关闭再打开和关闭工作区释放。390×844 下设置面板 clientWidth=scrollWidth=338，语音栏 clientWidth=scrollWidth=366；末页 SVG naturalWidth=260、naturalHeight=80。第 2 页和末页的颜色文字与角色 hover 名称一致；四个工程原文件核对未改变。最终浏览器 warning／error 为零。截图位于根目录 `.lite-patchouli-mobile.jpg`、`.lite-patchouli-mobile-image.jpg`。

最终自动检查和日志见[持续目标记录](./anh-core-migration-goal-2026-11-19.md#后续批次code-原版-patchouli-阅读器)。本批未完成用户脚本处理器、全部宿主 API、完整关系增强属性、独立扩展包、系统字体枚举或 Android APK／真机及系统语音验收；空章、相同正文跨源及所有格式组合未做穷举浏览器验收。持续目标保持 active，未提交、未部署。

## 53. 原脚本注册核心、隔离执行与标准输出（2026-11-19）

Code 的 `mcp/scriptExtensions.ts` 将注册表、处理器类型和 `createScriptExtensionApi` 提取到 `compat-core/scriptExtensions.ts`，原生端仍调用同一个核心。脚本类型识别提取到 `scriptMetadata.ts`；原生脚本树与 Lite 共用识别规则。`scripts/portableScriptCommands.ts` 的三个处理器命令由两端直接使用；`scriptDocumentContext.ts` 保留原生选择可见写作文档的优先级、Markdown／纯文本转换和 activeDoc 字段，Node 宿主与 Lite 都调用同一函数。含 vscode 的 ESM 控制器经 `script-tree`／`plain-text` 子入口构建，避免打包第二套编辑器 API。

Lite Editor 提供标准 `window.createOutputChannel`：独立通道、append／appendLine／replace／clear、show 的 preserveFocus、hide／dispose、切换输出命令和底部面板。输出只保存在会话内，单通道保留最后 512K 个 UTF-16 单元，不写入小说工程。普通 OutputChannel 已实现；LogOutputChannel 明确拒绝。通用树视图支持原 manifest 的 inline 行内按钮，普通上下文菜单排除 inline 项，避免同一运行命令重复出现。脚本标题／项目菜单直接由 Code manifest 生成，不另维护 Lite 的脚本菜单定义。

ANH Lite 的 `src/anh/scripts.ts` 只负责工程文件、设置、文档事件、输出和平台生命周期，业务注册走原共享核心。默认读取原 `novel-helper/scripts`，保留 `AndreaNovelHelper.scripts.root`、`scripts.defaultPlainTextProcessor` 和 `andrea.typst.defaultRenderer`，使用标准 workspace 配置 API 写回原 `.vscode/settings.json`，保留 JSONC 注释与无关字段。提供原脚本树、打开／运行／新建／刷新／重新加载、选择默认处理器／渲染器、处理当前正文并在旁边新建标签的命令。缺失处理器遵循 Code 的警告和内置回退。原预览的纯文本导出已接入相同处理器及 before／afterPlainTextExport；documentSaved 和 extensionActivated 也使用原 hook 名称与载荷。

用户脚本在独立 Worker 内的 QuickJS release sync 虚拟机执行。源码和上下文通过 JSON／消息传输，不向 guest 暴露窗口、网络、OPFS、Node 或 MCP 对象。支持 Code 原 ESM 的 activate／register 和 run／default、异步处理器／钩子及脚本根目录内的相对 ESM 导入。32 MiB VM 内存限制、约 1.5 秒执行期限和 5 秒 Worker 兜底（首次初始化 30 秒）；无限循环、内存异常或 Worker 失效会停止运行器并清除处理器，重新加载可恢复。每次调用的输出上限约 256K 个 UTF-16 单元（含消息开销）。源码最多 128 个文件、单文件 1 MiB、总计 4 MiB，目录深度／队列也有限制；每个激活函数最多注册 512 项。单个普通语法／激活失败会记录输出并继续其他脚本。

重载、卸载及工作区切换会结束旧 Worker、清空注册表，过期源码读取、输出和处理结果不会进入新工程。配置事件只在脚本目录值实际变化时重载，切换默认处理器或普通保存不重启 VM。新建脚本拒绝覆盖现有文件，并检查输入、目录创建与写入之间的工程身份。所有者释放后，标准输出通道也被移除。

验证夹具 `test/browser/scripts.html` 在全新的 OPFS 工程里直接读取 Code 仓库的 01–04 原样样例。已验收原 run 读取当前正文／参数、原保存钩子、默认 uppercase 处理器、旁组生成结果、JSONC 注释保留、原文件内容不变、原树菜单／行内运行、新建脚本／同名拒绝和卸载清空。390×844 输出面板 clientWidth／scrollWidth 均为 390，正文输出区域均为 375；没有横向溢出。截图为仓库父目录 `.lite-scripts-mobile.jpg`，已恢复默认视口。初版夹具缺少 active prop 的 Vue 警告已修正。

边界：这是纯上下文脚本的可移植执行环境，并非完整 Node／VS Code 脚本宿主。Node fs/path/os/env、MCP、远程或原生包导入、外部异步操作、完整 TextDocument API、run 内的动态贡献注册、完整 Typst 编译／导出链仍未接入。doc 只提供 JSON 快照及基础 getText；脚本结果必须能 JSON 序列化。当前显式运行会重载保存的源码，VM 模块状态不跨这类运行保留。与 Code 当前加载器一致，`.ts` 扩展名不代表已经提供 TypeScript 转译；需使用可直接解析的 JavaScript。文件夹揭示、脚本改名／删除依赖的完整事务 API尚未在此批提供。Android APK／实体设备尚未验收，浏览器与实际打包 Worker 验证不替代真机结论。


初始化失败回归：Worker／WASM 加载失败会释放运行器并向显式重载调用者报告；内置纯文本导出与空钩子仍可运行，不让脚本平台故障阻断原有导出。新增回归通过，最终脚本专项为 **4 文件、17 项**。

最终全量验证：独立运行 `vitest run --maxWorkers=2 --minWorkers=1`，**64 文件、572 项通过**；脚本专项 **4 文件、17 项通过**。此前在生产构建同时运行默认并发全套时，有5项既有磁盘事务测试触及5秒上限；独立重跑已全部通过，未修改超时阈值或跳过用例。

Lite vue-tsc、全量源码 lint、本批测试／夹具 lint 均通过；Code 原生 TypeScript 检查和本批 scoped lint 通过。日志位于工程父目录 `.scripts-lite-types-final.log`、`.scripts-lite-lint-final.log`、`.scripts-test-lint.log`、`.scripts-last-test-lint.log`、`.scripts-native-types-final.log` 和 `.scripts-native-lint-final.log`。

最终 SPA 生产构建 exit 0；生成的脚本 Worker（43,701 字节）及唯一 release sync QuickJS WASM（503,134 字节）执行原样样例通过，角色／计数 Worker 的实际产物检查也均 exit 0。保留既有 Node 平台适配器 externalize、浏览器支持数据与大 chunk 提示。最终日志 `.scripts-build-final.log`、`.scripts-all-tests-isolated.log`、`.scripts-focused-final.log`；执行产物验证命令为 `test:script-worker-bundle`、`test:role-worker-bundle`、`test:writing-count-worker-bundle`。本批没有提交或部署，持续移植目标保持 active。

## 54. 脚本动态贡献、模块状态与文档读取 API（2026-11-19）

本节更新第53节中的 run 动态注册、重复运行状态和文档读取边界。ANH Lite 的 `run(ctx,args)`、处理器和钩子回调均可注册 hooks／plain text processors／Typst renderers；闭包捕获的旧 ctx 注册接口继续保留原脚本所有权。异步函数返回后，新增注册项先绑定原共享 ScriptExtensionRegistry，再交付结果。普通 run／callback 抛错前产生的注册项按 Code 行为保留，激活失败仍隔离回滚。旧工程或退休运行器的迟到结果不能重新绑定贡献。

运行命令和脚本保存不再无条件重载。每次运行前读取已保存源码，按路径和完整内容比较；未变化时复用同一 VM 与模块状态，配置或普通正文保存不清空计数器。源码、依赖或文件集合变化时重建整个沙箱并清理旧贡献；显式重载也会重置状态。这仍与 Code 逐个 data URL 模块缓存有边界差异：修改一个文件时 Lite 会重建所有脚本，切回旧源码也不会恢复旧 VM 的状态。

文档通过 Code 所属 `scripts/scriptDocumentSnapshot.ts` 序列化并在 guest 内重建。支持 `getText(range)`、`lineAt`、`positionAt`、`offsetAt`、`validatePosition`、`validateRange`、`getWordRangeAtPosition`，包括 CRLF、UTF-16 代理对、空末行、行范围／含换行范围、空白字段及版本／EOL／dirty 等读取信息。URI 提供原字符串和组成字段。位置／范围类直接使用 `compat-core/codePrimitives.ts` 的同一工厂，Lite Editor 和 guest 不再各维护实现；guest 只接收 JSON 数据和编译后的纯函数源码，不接收宿主对象。

两端纯文本结果与 Typst 结果校验／回退规则也移入原共享 scriptExtensions 模块，Code native 已回接。Typst 非字符串结果返回 undefined，供原调用链决定回退。独立 Worker 同时识别执行异常和结果信封中的致命错误；中断、超时和内存故障会终止运行器并清理注册表，普通错误仍允许后续调用。

限制继续明确：文档是只读时间点快照，`save()` 明确拒绝；URI 不是完整 vscode.Uri。单次调用最多512个新贡献、每个运行器最多4096个回调，重载释放。Node／MCP、完整宿主文件修改 API、TypeScript 转译、完整 Typst 编译导出和 Android 真机验证仍待后续。没有新增工程格式或数据库结构。本批验证结果记录在持续移植日志。

最终 Lite 全量 **64文件、580项测试通过**。Lite 与 Code 类型检查、本批 scoped lint 及 Lite 全量源码 lint 均通过。SPA 生产构建成功，最终脚本 Worker／唯一 QuickJS WASM 执行原样样例、模块状态、动态注册及文档读取检查通过；角色／写作计数 Worker 产物检查也均通过。详细日志见持续移植记录。本批未提交或部署，目标保持 active。

## 55. 原版 Typst 模板、共享渲染与可编辑源文档（2026-11-19）

Code 原 `exportService.ts` 的 Liquid／脚本渲染链提取到 Code 所属 `typst/portableRenderService.ts`，原生 CLI 导出回接同一实现。模板发现、路径展开和正文上下文分别归入 `templateDiscovery.ts`、`documentContext.ts`；原生导出、预览和源文档命令复用这些规则。保留原 md2typst／forum／imgpath filters、package include、单文件元数据、外部同名覆盖、renderer 三种模式及 before／after 钩子。原生 CLI 编译继续保留。

ANH Lite 的 `src/anh/typst.ts` 只提供工作区／扩展资源读取、Liquid 平台接口、脚本注册表和生命周期。五套内置模板直接来自 Code 的 `templates/typst`，不维护第二份模板。沿用 `andrea.typst.*` 配置、`novel-helper/templates/typst` 外部目录、`templates/typst` fallback 和 `${workspaceFolder}` 路径。两端 Liquid 固定同一 10.25.7 版本。Lite 的异步读取检查工程身份，扫描代次防止旧结果覆盖；模板单文件及 parse 上限2 MiB、renderLimit 2000ms、memoryLimit16 MiB。

两端注册同一标准命令 `andrea.typst.generateSource`（生成 Typst 源文档）：选择原模板和标题来源，保留原 `&Def`／Obsidian／注释解析，生成可编辑的 untitled Typst 文档，在旁组打开。提示和渲染期间正文改变、工程切换、文档关闭或扩展释放会拒绝发布。命令不隐式写入工程或复制图片资产；没有新增保存导出工作流。原预览也修复了未知 `&Def` 自定义字段丢失。

专项 **2文件、15项测试**验证五套原模板、包／单文件／include、同名覆盖、无效包隔离、三种 renderer、原04脚本及真实 QuickJS 钩子、图片 fallback／复制、正文变更／取消／工程退休。全量 **66文件、595项测试通过**；Lite 与 Code 类型检查、Lite 全量源码 lint 及两端本批 scoped lint 通过。

浏览器真实 OPFS 工程验证原 sample 生成可编辑标签并在旁组显示，磁盘原文件无变、JSONC 注释保留。390×844 页面无整体横向溢出；两组仍受既有最小宽度约束，在工作台内部横向移动。最终验收控制台无新增 warning／error。截图位于根目录 `.lite-typst-source-mobile.jpg`，视口已恢复。

边界：本批完成模板渲染和源文档生成，尚未完成 PDF／PNG／SVG／HTML 编译、完整 Typst memory FS／实时预览、字体及编译资源方案。图片同 basename 碰撞沿用原 Code imgpath 行为，尚未修复。Android APK／真机未验收。生产构建和三种 Worker 产物验证结果见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次原版-typst-模板与共享渲染)。未提交或部署，持续目标保持 active。

## 56. 同源关系属性增强器与查询服务（2026-11-19）

Code 原 `utils/roleRelationshipEnhancer.ts` 和 `relationshipQueryService.ts` 的实现移入 Code 所属 `compat-core`，分别由 `createRoleRelationshipEnhancer(manager)` 和 `createRelationshipQueryService(manager,getRoles)` 注入关系管理器／当前角色来源。原生模块保留原导入路径、类名、函数名和全局管理器，只连接同一共享实现；Lite 每次工程快照使用独立管理器，不共享 native／其他工程的关系状态。查询服务保留原 UUID／名称／类型、源／目标、模糊搜索、统计、关系网络与旧分组属性接口，并修复独立调用名称查询别名时丢失 this 的问题。

Lite 在原角色解析、UUID 合并／继承、显式关系表读取及包含／继承关系生成后运行原批量增强算法。原 `关系-1（朋友）: 和:贝拉 + 共同旅行` 属性直接进入原版角色树和同源 Markdown 说明；保持两端原编号、顺序和方向、metadata UUID 优先及名称映射 fallback。没有新增保存字段、角色格式或数据库结构，打开和显示不写入源文件。

两端同时修复原清理函数按“关系”前缀删除作者字段的问题：WeakMap 仅追踪本运行器生成的属性，刷新前清除旧派生值，覆盖同名作者字段时记录原 descriptor／值并在清理时恢复；后续宿主编辑优先保留。Code 增量加载在 UUID 合并／继承复制旧对象前清理派生属性，避免副本把旧关系变成普通字段。Lite 每次从原文件构造新快照，删除关系表或换工程后没有旧关系残留。

专项 **12项**、Lite 全量 **67文件、603项测试通过**，Code 原生关系与角色加载测试结果见持续日志。覆盖原输出、并行关系顺序、重复名称／UUID、前缀／字面值配置、旧接口、删除／重命名／移除 UUID、作者字段碰撞恢复、宿主编辑、多个工程隔离、查询及有环网络；磁盘原格式集成验证不修改原文件。

浏览器真实 OPFS 工程读取3个角色、5条关系，生成10个关系属性；实际 Code Provider、Lite TreeView 和 Markdown 均显示原格式属性。移除两张测试表后剩3条生成关系／6个属性，恢复后回到5条／10个且原文件逐字节一致。390×844 下树与说明区域宽343px、页面 clientWidth／scrollWidth 均375px（含垂直滚动条），没有整体横向溢出；关闭工程移除树和说明，最终控制台 warning／error 为零。截图根目录 `.lite-relationship-properties-mobile.jpg`，视口已恢复。

本批补齐关系派生属性和纯查询核心，不代表所有 ANH Core／Code API 已移植。完整 Typst 编译、Node/MCP 与可写脚本文档／FS provider、独立 ANH 扩展包和 Android APK／真机等继续留在持续目标中。构建、类型／lint 和产物执行结果见[持续移植记录](./anh-core-migration-goal-2026-11-19.md#后续批次同源关系属性增强与查询服务)。未提交或部署。

## 57. 标准文件系统提供器与同源 Typst 内存文档（2026-11-19）

Lite Editor 新增 `workspace.registerFileSystemProvider`：自定义协议按标准提供器路由 stat／readDirectory／readFile／writeFile／递归建目录／delete／rename／copy，支持跨自定义提供器复制、二进制缓冲区复制隔离、只读选项和卸载后的旧结果拦截。`createFileSystemWatcher` 使用提供器真实 watch，并按 RelativePattern、自定义协议／authority、大小写、glob 和 ignore 标志过滤事件。目前只支持自定义提供器的 RelativePattern；普通工程监听、原生 file 的 delete／rename／copy 和回收站语义仍明确拒绝，避免绕过原文件身份事务。

自定义协议可通过原 `openTextDocument`／`showTextDocument`／`WorkspaceEdit`／`TextDocument.save` 进入共享文档、标签页、分屏、撤销和保存事件链。完整 URI 保留 scheme／authority／query／fragment，无法被当作本地路径；UTF-8 解码失败拒绝打开，保存保留 BOM。干净文档跟随提供器变更，未保存缓冲区保留且保存前比较原字节；请求代次、模型版本、文档身份、提供器实例及工程身份共同拦截旧结果。文件只读权限变化和提供器卸载更新编辑器只读；卸载保留文字，同 scheme 新注册不会静默接管旧缓冲区，需关闭后重新打开。

提供器文档不继承真实工程写入目标，不进入写作统计／文件身份数据库、原工程变更事件或普通恢复列表。Lite Editor 保留显式请求的语言 ID（无 tokenizer 时只有语言身份），`.typ` 识别为 `typst`；不把这项登记描述为 Typst 语法高亮或编译器。

Code 原 `Provider/fileSystem/TypstMemoryProvider.ts` 回接同源 `typst/portableMemoryProvider.ts`，将 Node／memfs／Buffer 改为可移植字节和 Map，ANH Lite 直接注册同一实现。沿用 `andrea-typst`、`/typst/current`、原公开方法和不允许建目录／删除／重命名的策略；提供器支持只写文件。按完整源 URI 分配路径，同名章节使用递增后缀，literal `%` 不再二次解码；Code 自动更新预览使用实际预览 URI，避免更新到另一章。

两端新增标准命令 `andrea.typst.generateMemorySource`（生成 Typst 内存源文档），复用已有同源模板／脚本／标题／正文生命周期，生成可编辑内存源并在旁组显示。原 `generateSource` 的 untitled 行为保留；已有内存源未保存时拒绝重新生成。内存盘内容在卸载／重启后不恢复，临时内存保存不等于导出到工程。

验证和最终产物结果见[持续记录](./anh-core-migration-goal-2026-11-19.md#后续批次标准文件系统提供器与-typst-内存文档)。本批仍未移植 Typst PDF／PNG／SVG／HTML 编译、字体／编译资源、实时编译预览、原生 Node／MCP 宿主或完整脚本文档编辑工作流；Android 使用同一平台无关层，APK／真机尚未验收。未提交或部署，持续目标保持 active。


## 58. 同源 Markdown 选区工具与自动滚动（2026-11-19）

Code 的选区格式算法移入 `typeset/markdownFormatOperations.ts`，完整工具栏注册移入 `typeset/markdownToolbar.ts`；原 `Provider/markdownToolbar.ts` 保留 activate／deactivate 入口并回接同一实现。ANH Lite 扩展入口直接导入同一注册函数，不在 Lite Editor 内复制格式规则。Markdown／plaintext 的非空选区支持粗体、斜体、删除线、行内代码、链接、H1–H4、无序／有序／任务列表、引用和清除格式，沿用原命令 ID、配置键及一次编辑的撤销边界。块编辑用真实行长度，排除选区末尾第0列所在行；修复清除图片时先匹配链接而留下 `!` 的原问题。仍使用 Code 原简单 Markdown 规则，不引入独立语法或改写文件格式。

选区状态栏和 CodeActions 均由标准 Code API 承接。动作 kind 统一为 `refactor.markdown.format` 并正确过滤请求，命令携带原 URI／版本，拒绝旧文档和另一分屏的动作。异步菜单／链接输入捕获编辑器、文档、版本、选区、工程和生命周期，不再临时替换 editor.selection；切换编辑器／工作区或卸载取消输入。同一编辑器重新获得焦点的重复事件不再被当作文档切换，避免 Lite 恢复焦点时把刚确认的菜单自行取消。工具栏开关仍是 `AndreaNovelHelper.markdownToolbarEnabled`，有工作区时保存到原工作区设置，无工作区时使用 Global。

原 `Provider/autoScrollProvider.ts` 去除 NodeJS.Timeout，原生 Code 和 ANH Lite 直接使用同一个类，保留5个命令和 Code 原可见行／折行／比例算法。只对当前活动文本编辑器的内容变化滚动，后台文档不会触发另一标签页；去抖任务绑定原编辑器、文档版本、可见性、工程和代次。删行更新基线并取消旧任务，后续输入正常滚动；切换、禁用、关闭、卸载时退休任务，关闭后台文档不取消当前文档的滚动。手动滚动可在自动模式禁用时执行。普通配置变更取消已有延迟任务，之后的输入使用新值。

自动滚动继续使用 `AndreaNovelHelper.autoScroll.enabled`／`ratio`／`debounceDelay`。设置按键串行写入原 `.vscode/settings.json`，没有一次保存三项而覆盖未编辑设置；排队写入检查工作区代次，离开再返回同路径也不能恢复旧任务。菜单／输入支持取消，配置变化或扩展退休后不写旧选择。统一默认比例1与有效范围0.1–1.0，manifest 最大值同步修正为1，加入100%预设，并严格校验自定义值；默认去抖仍为原 manifest 的0ms。

标准 Monaco 文档层负责实际编辑、撤销和保存；本批不让 Milkdown 伪装成 TextEditor，也不新增富文本工具条。真实 OPFS 浏览器验证双分屏、格式菜单、原文件保存、JSONC 注释保留、自动滚动开关／85%自定义比例和卸载清理。390×844 下根页面 clientWidth／scrollWidth 均390px，工作台分屏保持内部横向移动；截图父目录 `.lite-writing-tools-desktop.jpg`／`.lite-writing-tools-mobile.jpg`，最终夹具控制台 warning／error 为零，视口已恢复。

新增27项共用模块测试和1项真实工程文档集成，覆盖 CRLF、末尾行排除、图片清除、动作过滤／版本、分屏、异步选区／文档变化、重复焦点、取消、原设置键、串行开关、比例、后台文档、去抖与卸载。最终 **69文件、643项测试通过**；两端类型检查、Lite 全量源码 lint、本批测试／夹具和 Code scoped lint、SPA构建及三个 Worker 产物执行检查通过。完整记录见持续目标文档的“同源选区格式与自动滚动”批次。未提交或部署，Android APK／真机仍未验收，持续目标保持 active。

## 59. 同源工程配置诊断、补全与分屏标题标记（2026-11-19）

Code 与 ANH Lite 统一调用 `projectConfig/registerProjectConfigFeatures.ts`，直接使用原 `ProjectConfigLinter`、`ProjectConfigDecorator`、Markdown／JSON5 补全和资源清单验证。关键词、别名、额外字段及原补全模板从 Node 文件提取至 Code 所属 `portableConfigDefinitions.ts`，原生读取模块也回接相同定义。Lite Editor 继续提供通用诊断、Monaco 补全及装饰 API，没有加入第二套工程配置规则。

原 `anhproject.md` 的必需标题、UUID、标签、日期、封面与关键词检查，以及 `project-config.json5` 的字段／类型、发现模式、includes／excludes 和相对路径检查已接通。封面通过标准 `workspace.fs.stat` 检查，缺失文件为错误、权限或不可用资源为警告；HTTP／data 封面不发起网络读取。未知 JSON5 字段继续保留，只给出原规则的警告，验证与补全不会写回配置文件。

共享 `ConfigDocumentDiagnostics` 管理逐文档去抖、版本、文档身份、工作区代次和卸载生命周期。编辑后立即清除旧诊断，迟到的封面检查不能覆盖新内容、重新打开的同 URI 文档或另一工程。标题装饰使用同一验证快照，更新全部可见分屏并在重新验证前清除旧标记。卸载移除诊断、装饰类型、补全和监听器。

真实浏览器发现原 Markdown 标题补全替换范围包含 `##`，候选却只按标题文字过滤，导致候选不可见；现已在 Code 共享提供器补齐 `filterText`。实际输入 `##` 后可见原标题与关键词片段，JSON5 的 includes、发现模式和查找键补全同样可见。

验证：新增 **15项共享模块测试、1项真实工程集成**，全量 **70文件、659项通过**；Code 原生工程资源与共享核心 **16项通过**。两端类型检查、Code 完整编译、Lite 全量源码 lint、本批测试／浏览器夹具 lint、Code 共享模块 scoped lint、SPA生产构建和三个 Worker 实际产物检查均通过。真实 OPFS 验收覆盖双分屏红绿标、修复／撤销／保存、CRLF／JSON5注释／未知字段保留、两种补全和卸载清理；390×844 页面宽度／scrollWidth 均390px，最终控制台 warning／error 为零，视口已恢复。截图位于父目录 `.lite-project-config-desktop.jpg`、`.lite-project-config-mobile.jpg`。

本批没有新增工程格式或数据库结构。完整 Typst 编译与字体资源、Node／MCP 与脚本可写 FS 桥、普通工程 watcher／原生文件身份事务、独立扩展发布、Android APK／真机验收仍需后续完成。未提交或部署，持续目标保持 active。

## 60. 同源自动配对与标准语言配置（2026-11-19）

Code 的语言配对规则和动态配置生命周期移入 `typeset/autoPairConfiguration.ts`，Code 原生入口与 ANH Lite 的扩展入口调用同一控制器。沿用 `andrea.typeset.pairs`、自动配对／中文 IME 设置及 markdown／plaintext 范围，支持原字符串／数组格式、去重、自定义选区包裹与配置更新；工作区切换、禁用和卸载释放原贡献。没有新增工程设置格式。

Lite Editor 补齐标准 `languages.setLanguageConfiguration`、`SyntaxTokenType` 和 `IndentAction`，翻译数字 token 类型、注释、括号、单词正则、缩进／Enter 规则、历史配对定义、选区包裹、折叠和电气注释，复制可变配置数据。独立 Monaco 前端将扩展贡献注册为200优先级，避免延迟加载的100优先级 Markdown 默认配置覆盖扩展；卸载仍恢复原默认规则。前端接入可重放已有贡献，部分重放失败则释放新绑定并保留原后端／绑定。

原生 Code 的 Enigo 加载留在桌面适配器，延迟输入处理归入 `nativeQuoteCompletion.ts`。每次物理按键前校验原编辑器、文档、版本、光标及生命周期，只有确认预期闭合符与光标时才回移；失败可回退文档编辑。设置或工程变更后迟到的 native hook 被释放，不再恢复过期贡献。没有可用 native hook 时保留普通中文引号配对。Web／Android 沿用现有 Monaco／beforeinput／composition 宿主适配，不发送桌面物理按键；本批不宣称验证了 Android 软键盘或真实中文 IME。

真实 OPFS 浏览器验收：开符自动闭合、闭合符跳过不重复、撤销、从【】切换到《》、选区包裹、原文件保存、JSONC 注释保留、另一分屏内容不变，以及卸载后不再使用自定义包裹。390×844 页面宽度／scrollWidth 均390px，视口已恢复，最终控制台 warning／error 为零。截图为父目录 `.lite-language-pairs-desktop.jpg` 和 `.lite-language-pairs-mobile.jpg`。

新增21项测试，覆盖翻译、优先级、注册回滚、动态配置／禁用、native 初始化竞态和假键盘延迟生命周期；Lite 全量 **71文件、680项通过**。两端类型检查、Lite 全量源码 lint、本批测试／浏览器夹具和 Code scoped lint 均通过。生产构建与 Worker 产物结果见持续目标记录。本批未提交或部署，完整 Typst 编译、Node／MCP、脚本可写 FS、普通 watcher／原生文件事务、独立扩展发布和 Android APK／真机仍待后续。

## 61. Code 原样脚本的异步工作区文件读写（2026-11-19）

Code 原运行上下文使用 `ctx.fs`，本批沿用其 Node 异步接口：`ctx.fs.promises.readFile`／`writeFile`／`appendFile`／`readdir`／`stat`／`mkdir`／`access`。API 绑定实际提取至 Code 所属 `scripts/scriptFileSystem.ts`，原生 `runtimeEnhanced.ts` 和 Lite QuickJS guest 调用同一工厂。Code 保留完整 native fs、其他 promises 方法、同步／回调 API、Buffer／Stats 和原生编码／参数；Lite 通过 JSON 传输重建字节数组和文件类型查询。新增 Code 原样例 `05-async-file-edit.js`：读取当前正文路径、追加灵感、写回并重新读取，两端无需更改脚本。

Lite 的异步 RPC 使用已有 release sync QuickJS WASM，不增加 Asyncify 或第二份引擎；同步 guest 调度与真实宿主 I/O Promise 分离。Worker 的文件回复绕过执行队列，避免脚本等待宿主时的互相阻塞。请求按运行器、调用 ID／session、扩展代次和工程身份绑定，重新加载／卸载／超时后旧请求不能继续提交；返回后的未等待 I/O 不会作为下一次调用的任务继续执行。每段 guest CPU 执行仍受限，整个请求沿用主线程超时；不支持的外部无限等待继续报错。

文件操作调用现有 Web／Capacitor／Node 文件系统，写入经过同一个工作区 mutation gate；不使用内存盘代替真实工程。支持 UTF-8、BOM／CRLF 原样保留、二进制 Uint8Array、追加、独占创建、递归建目录、名称／Dirent 列表和平台实际提供的文件状态。读后写比较磁盘原字节，拒绝外部变更；干净的打开文档在成功写入后更新，未保存正文、只读标签或给打开文本写入非 UTF-8 字节均拒绝。Node 路径先检查物理目标，拒绝工程外链接与符号链接别名；Web／Android 的路径必须属于当前工程。离开再返回相同 root／workspaceId 也会永久退休旧脚本宿主，不能恢复其写入资格。

边界：这是一组真实的 Node 形状异步方法，不是完整 Node fs polyfill。Lite 仅支持 UTF-8／二进制、指定写标志、`access(F_OK)` 等已接通选项，其他编码／选项明确报错；二进制读取是 Uint8Array，不提供 Buffer 全部方法。Web／Android 只返回平台已有的修改时间和大小，不伪造 ctime／birthtime。保留2 MiB单文件、8 MiB读取基线、64个基线／待处理宿主请求及目录列表上限。同步 fs、任意外部文件、删除／重命名／复制身份事务、OS／env／MCP及完整 `vscode` 脚本 import 尚未移植；处理器的 `input.doc` 仍是只读快照，`doc.save()` 不因此变成可用。

原生 fs 写盘不是 TextEditor 选区编辑，不承诺一次正文撤销；它不触发编辑器的 documentSaved 钩子。冲突检查和 mutation gate 不等于跨外部进程的文件系统原子比较交换，也不保证中断 I/O 的回滚。Android 使用既有 Capacitor 文件适配，APK／真机、软键盘和原生权限仍需实测。

真实 OPFS／Worker 浏览器验收原样05脚本写回正文、干净文档更新、JSONC 注释保留；人工输入未保存正文后再运行脚本会拒绝覆盖，撤销临时输入后磁盘原结果仍在，普通错误后01脚本继续正常执行。卸载后剩余处理器为0，最终控制台 warning／error 为零。390×844 根宽度／scrollWidth 均390px，视口已恢复。截图为父目录 `.lite-script-fs-desktop.jpg`、`.lite-script-fs-conflict-desktop.jpg` 和 `.lite-script-fs-mobile.jpg`；最终自动化和产物结果见持续目标记录。

最终新增18项测试，全量 **72文件、698项通过**；两端类型、Lite全量源码lint、本批测试／夹具／产物检查和Code scoped lint通过。SPA生产构建与三个Worker实际产物执行检查均通过；生产脚本Worker新增原05样例与native Node返回对象／文件字节结果对比，并验证ENOENT跨RPC传递。完整结果和剩余目标见持续记录。本批未提交或部署，未进行Android APK／真机验收。

## 62. 普通工程监听、原生事件与同源资源刷新（2026-11-20）

`workspace.createFileSystemWatcher` 已接入实际工程，保留原 FileSystemProvider 行为。Lite Editor 承担标准事件、glob、快照和工作区生命周期；Android 物理目录使用系统 FileObserver、Node 使用 fs.watch，Web／SAF／不可用原生后端使用真实文件轮询。原生订阅按工程共享，并保留低频磁盘补漏；初始基线、丢失目录重建、部分扫描失败、切换工程、迟到启动与 dispose 都有明确处理。

Code 原生脚本与 Typst 模板回接同一份 `watchResourceChanges`，ANH Lite 直接引用该模块。脚本／模板的外部修改可自动刷新，Obsidian 原索引监听正文与 ignore 文件；原源码所属的查询核心修复重复失效通知导致空索引的竞态，两端共用。引导层同步跟踪 rootEntry／workspaceId，异步扩展上下文拒绝过期工程。

真实 OPFS 浏览器验证脚本 V1 → V2、模板创建／删除、dirty 正文和磁盘／JSONC 保留、卸载清理；Android 新插件通过真实 SDK／Capacitor 的 javac 编译，尚无完整 APK 或真机结果。实现、边界和证据见 [普通工程文件监听](code-lite-workspace-watchers-2026-11-20.md)，最终检查见持续目标记录。未提交或部署。

本批新增29项，全量 **77文件、727项通过**；两端类型、源码／测试lint、最终SPA生产构建与三个实际Worker检查全部通过。索引并发问题在共享Code源码中修复，Code和Lite共用结果。

## 63. 普通工程文件事务与 Code 身份接续（2026-11-20）

`workspace.fs.delete`／`rename`／`copy` 已实现，资源管理器使用同一入口。Lite Editor 负责实际跨平台文件事务、工程外恢复副本、会话资格和文档／标签页；ANH Lite 在扩展贡献生命周期接入 Code 共享身份规则及原 JSON／SQLite 数据库。重命名保留 UUID／历史，复制建立独立身份，删除同步元数据分片及写作摘要，批注原文件保留。

本批新增17项，全量 **78文件、744项通过**，最终数据库相关3文件36项再次通过。真实 OPFS 双分屏验证未保存保护及目录重命名后继续保存；两端详细行为、异常恢复及平台限制见 [Code 工作区文件事务移植](code-lite-file-operations-2026-11-20.md)，最终检查继续记录在持续目标日志。未提交或部署。


## 64. 有序 WorkspaceEdit、标准文件事件与原 Code 保存流程（2026-11-20）

Code 所属共享 WorkspaceEdit／TextEdit 已支持按添加顺序的文本和创建／重命名／删除操作，Lite Editor 负责真实应用、EOL、队列／会话检查及六个 will/did 文件事件。文件树新建文件、移动／复制／删除接入同一事件链；纯文本批次保留预校验和回退，混合资源批次失败后停止后续。提供器文档重命名保留模型／分屏，并把保存绑定迁移到新 URI。

Code 关系图关联文件的保存工作流抽成原仓库的共享函数，两端共用新建／替换文档／实际保存及成功失败协议。普通权限错误不会再被当成文件缺失，document.save 失败不会回复成功。原 JSON／SQLite 数据库支持创建和覆盖身份事务并经 Code 后端重开验证。

真实 OPFS 双 Monaco 验证有序编辑、未保存正文重命名、事件附加引用更新、CRLF 与一次撤销、原 Code 保存流程和实际落盘，控制台 warning／error 0。行为、测试及尚不支持的 Notebook／Snippet 编辑、整体资源撤销和新建目录事件见 [WorkspaceEdit 移植记录](code-lite-workspace-edit-2026-11-20.md)。本批未提交或部署；Android APK／真机仍待验收，持续目标保持 active。

本批新增31项，全量 **79文件、775项通过**；两端类型与源码／测试 lint通过。最终生产产物检查见持续目标记录。

## 65. Code 原样脚本的资源事务（2026-11-20）

Code 共享脚本 fs 工厂补齐 rename/copyFile/cp/unlink/rm/rmdir，两端复用同一接口；Code仍委托 native fs，Lite将参数接到真实 Lite Editor 工作区事务与 ANH Lite 身份参与者。原 JSON/SQLite 文件格式保持，重命名保留 UUID/历史/未保存分屏，复制新身份，目录合并保留目标身份和无关文件，删除同步数据库。脚本读取基线在实际修改前重查，外部变更或未保存目标被拒绝。

完整回归 **79文件、788项通过**，增加13项；Code两种原后端重开、数据库发布失败恢复均通过。真实 OPFS/Worker/双 Monaco 已验证原样06脚本、BOM/CRLF与二进制、dirty重命名保护与新路径保存，最终控制台warning/error 0。详细接口、限制、证据与后续见 [Code脚本资源事务移植](code-lite-script-file-transactions-2026-11-20.md)。最终类型/lint/生产产物结果记录在持续目标日志。本批未提交或部署，Android APK/真机仍待验收，目标保持active。

## 66. 标准 CodeAction 的文件资源、换行与确认（2026-11-20）

真实 Monaco 灯泡动作已接通同一个有序 WorkspaceEdit 执行器，支持创建/重命名/删除、EOL 和需要确认的注解编辑；普通文本动作继续使用 Monaco 原预览/撤销。选中动作在队列内重查文档和工作区资格，失败不执行后续命令，资源动作防止重复应用。离开再返回同一工程也不能复活旧提供器请求。

完整回归 **79文件、803项通过**，增加15项。JSON/SQLite 原后端重开与实际 OPFS 双分屏灯泡验收通过，包含原 UUID、未保存灵感、一次文本/EOL撤销及新路径实际保存。真实浏览器另暴露 Monaco 0.55.1 补全状态在联合撤销后的两条内部错误，正文和保存检查正确，但不能宣称控制台零错误；该问题仍待修复。详细实现、证据及资源预览/整体撤销等边界见 [CodeAction 资源移植](code-lite-code-action-resources-2026-11-20.md)。最终类型/lint/构建/Worker结果见持续目标记录。未提交或部署，目标继续active。

## 67. Monaco 联合撤销／重做与补全状态修复（2026-11-20）

上一节发现的两条Monaco错误已修复。补全消费者按内容事件已有的批次长度分组转换，再用Monaco原StringEdit.compose合成顺序编辑；不禁用补全、不拆开一次撤销，也不改工程文件。补丁保存到patches并由安装/开发/测试/构建流程自动应用，Monaco版本固定0.55.1。

新增5项，完整回归 **80文件、808项通过**。官方原包独立应用补丁验证通过；真实OPFS/双Monaco验收灯泡文本/EOL撤销→重做→再次撤销、真实内联补全、未保存灵感/文件事务/UUID和新路径保存，最终控制台warning/error为0。详见 [内容批次修复与证据](code-lite-monaco-content-batches-2026-11-20.md)。本批未提交或部署，Android APK/真机和其他移植范围仍待完成，持续目标保持active。

## 68. Explorer 新建目录与 Code 忽略策略（2026-11-20）

新建文件/目录统一使用标准编辑器手势入口，目录支持 willCreate/waitUntil/didCreate、会话保护及恢复事务。ANH Lite 以原 Code 格式维护目录/子文件身份，重命名接续、复制独立；Code 原忽略策略抽为共享 core，原生 Code 与 Lite 同时调用，避免把内部/忽略/参考目录无条件纳入数据库，`.wcignore` 不污染身份口径。

两种原数据库和原生忽略解析器对照、竞争目录与安全恢复、真实 OPFS 双 Monaco 未保存内容/目录整理/新路径保存验收已通过，浏览器 warning/error 为0。最终全量80文件、819项通过，类型/lint/生产构建/三个实际Worker均通过；完整验证结果见持续目标日志，接口范围与 Web 非原子 mkdir 等限制见 [目录手势移植](code-lite-directory-gestures-2026-11-20.md)。未提交或部署，Android APK/真机待验收，持续目标保持 active。

## 69. Code 资源追踪与可卸载保存参与者（2026-11-20）

自动创建文件、复制发现与自动保存共用 Code 原忽略策略及资源扩展列表，补齐 JSON5/OJSON/RJSON 等类型，并按目标路径规则处理未追踪目录。原始资源字节仍完整保存，Git/FT/参考排除不再由 Lite 独立正则决定。通用保存器移除 ANH 数据库/统计事务，ANH Lite 通过随扩展贡献挂载和释放的保存参与者接入；无参与者时普通正文可保存，卸载不会复活旧排队回调，执行中取消会在数据库发布前检查。

最终全量 **80文件、826项通过**，类型/lint/生产构建/三个实际Worker通过。两种原数据库重开和真实 OPFS 双 Monaco 验证资源规则、卸载后独立保存且数据库不变、重新挂载接续原 UUID/摘要及 JSONC 保留；浏览器 warning/error 为0。[详细实现与边界](code-lite-tracking-policy-save-2026-11-20.md)。独立发布包、Android APK/真机等范围仍未完成，没有提交或部署，持续目标继续 active。

## 70. 通用文档事件与可卸载的 ANH 写作记录（2026-11-20）

通用 workspace store 不再直接导入 ANH 写作计数和清理函数，改为发布规范正文变化前/最终关闭事件；ANH Lite 贡献挂载原计数队列适配器，继续使用 Code 原稳定计数器、设置和会话规则。同根重复挂载共享订阅，关闭一个分屏保留模型，最后释放清理计时器；受管理会话保留待提交增量，供 Code 原控制器异步收尾。独立编辑不生成 ANH 队列，重新挂载跳过间隔内容。

最终全量 **81文件、834项通过**，新增8项；类型、lint、生产构建与三个实际 Worker 均通过。真实 OPFS/Monaco/Code 原写作控制器验证首次6、间隔不记、恢复6、累计12、原 UUID/模型/JSONC 和最后队列排空，最终 warning/error 为0。原 manifest 换行/粘贴扣除规则也有实际适配器回归，没有为测试修改 Code 口径。[详细实现与边界](code-lite-writing-activity-bridge-2026-11-20.md)。独立分发、Android APK/真机及其他剩余能力仍在目标中；未提交或部署，目标保持 active。

## 71. 原生片段会话与 Code 原定义补全（2026-11-20）

Lite Editor 提供标准 `TextEditor.insertSnippet` 和显式模板 `editor.action.insertSnippet`，直接使用 Monaco 原 snippetController2，保留占位符、镜像、Tab、转换和一次撤销；命令按所属标签定位分屏，剪贴板等待后重查工程/标签/模型/光标/只读状态。固定 Monaco 补丁提供可释放的模型资源变量入口，按真实规范文档解析文件和工作区变量，重命名保留原模型与撤销历史。官方原包完整重放补丁并逐字节核对通过。

ANH Lite 直接注册 Code 原 `registerDefCompletions`，复用六个中英文 `&Def` 片段。共享提供器修复完整前缀替换和声明上下文，避免污染普通角色/Wiki/赋值内容的补全，Code 与 Lite 使用同一修正。

新增14项，最终全量 **83文件、848项通过**；两端类型、lint、SPA生产构建和三个实际Worker均通过。真实OPFS/双Monaco验收一次撤销、镜像/Tab、未保存重命名、新资源变量、原定义补全和实际保存，原UUID/JSONC保留，warning/error为0。[详细实现与证据](code-lite-snippets-2026-11-20.md)。命名片段库、WorkspaceEdit SnippetTextEdit/NotebookEdit、独立扩展分发及Android APK/真机仍待继续；无提交或部署，目标保持active。

## 72. 通用组锁与 Code 原智能分屏锁（2026-11-20）

Lite Editor 提供每组锁按钮/菜单、标准lock/unlock/toggle/focusGroup命令与默认打开路由；普通打开避开锁定组，明确目标和已有标签仍可使用，正文不变成只读。自动锁按稳定组身份及版本取得可释放凭据，后续手动操作使旧释放失效；工程切换退休旧凭据。手动锁保存于设备原布局，自动锁不变成永久手动锁。

ANH Lite直接运行Code原SmartTabGroupLockManager/StatusBar，原设置、分类和排除规则共用。共享生命周期修复动态启用、后台组、组索引变化、异步卸载/配置变更和真实状态栏更新；Code原生继续用串行内置命令并恢复焦点，Lite宿主直接对目标组操作。

新增11项，完整回归 **84文件、859项通过**；可选构造器构建修正后相关51项再次通过，两端类型及lint通过。真实OPFS/Monaco/Webview验收预览隔离、正文真实输入、卸载重挂、手动锁接管、模型/焦点/dirty保留及原UUID/JSONC实际保存。最终刷新流程无新增warning/error；开发HMR曾捕获两条Monaco取消日志，尚未修复，原始日志保留。最终构建/Worker证据见持续目标记录，[实现及边界](code-lite-smart-group-lock-2026-11-20.md)。未提交/部署，Android APK/真机和其他剩余范围继续保留，目标保持active。

最终SPA生产构建与三个实际Worker均exit0，可选构造器导出警告已消失。最终源码另开干净浏览器标签完整重验通过，warning/error为0，原HMR日志未清空或删除；最终证据记录于上述文档及持续日志。

## 73. 原处理器 TextDocument.save 与排队保存权限（2026-11-20）

保留 Code 的 ctx.activeDoc 摘要语义，补齐原纯文本处理器 input.doc.save()。Code 所属共享模块提供文档快照与保存会话，Lite Editor 将权限绑定到当前 invocation 和真实文档，ANH Lite 使用正常保存参与者更新原 JSON/SQLite 数据。保存后刷新读取状态，过期版本/改名/关闭/旧处理器对象被拒绝；卸载或换工程后尚在 mutation 队列里的保存不会写盘。没有按脚本路径重开目标或以 fs 写入代替文档保存。

新增10项，全量 **85文件、869项通过**；最终 ESM 导入修正后定向65项再次通过，两端类型、lint、SPA构建及三个实际生产Worker通过。Code原样07脚本在 native/QuickJS/生产Worker比较返回与真实字节；实际浏览器JSON/SQLite、手工输入、双分屏、Code UUID/JSONC与卸载排队保护通过，最终warning/error为0。[实现与证据](code-lite-script-document-save-2026-11-20.md)。仍是隔离读取快照与本次保存能力，更多Node/vscode/MCP、独立扩展分发和Android APK/真机未因此完成；本批无提交/部署，长期目标继续active。

## 74. Code 原声明片段与跨设备工程片段（2026-11-20）

生成器从Code原manifest和两个原片段文件提取声明及原文，ANH Lite通过通用扩展资源读取口提供，不另造片段定义。Lite Editor提供声明注册生命周期、标准 `.vscode/*.code-snippets` JSONC读取及watcher刷新、命名/无参数 `editor.action.insertSnippet` 和SnippetString补全。原Monaco会话继续负责占位符、镜像、Tab、变量；命令归属原标签，异步期间重查文档/选择区/工程/来源版本。声明早于激活可用，停用保留，注销释放，旧注册重复释放不删除同ID新来源。

新增17项，最终全量 **86文件、886项通过**；两端类型、lint、SPA生产构建与三个实际Worker均通过。真实OPFS/双Monaco核对原名称片段、工程选择器、更新文件后的自动刷新和真实补全、镜像/Tab/变量及最终保存，原Code UUID/设置/片段JSONC保留，最终warning/error为0。[详细实现与证据](code-lite-named-snippets-2026-11-20.md)。设备全局片段管理、完整fuzzy/tab-completion/文件模板命令及其他长期范围仍待继续；未提交/部署，Android APK/真机未新增验收，目标保持active。

## 75. 原声明快捷键与智能回车命令（2026-11-20）

Code原manifest的keybindings直接生成共享声明，Lite Editor在各Monaco编辑器安装原when/命令enablement，经原解析器支持平台覆盖、Ctrl/Command及双键组合。原Enter和Ctrl+Alt+I调用Code原命令，不再维护另一条Lite物理Enter绑定。扩展声明随注册存在，命令停用时移除动作且不吞键，注销释放；按稳定标签页路由，队列和配置加载后重查工作区世代、原编辑器/模型/路径、贡献及真实动作条件。

移动端beforeinput查询同一原生条件，卸载后不再运行ANH段落/配对/延迟IME改写。实际Windows浏览器发现无换行正文默认LF计划导致CRLF模型光标偏移错误，Code共享规划器增加首段模型EOL偏好，两端传入真实文档/模型EOL，已有换行风格保持。

全量 **87文件、900项通过**；其后CRLF修正新增2项，相关 **4文件71项** 通过，两端类型及lint通过。真实OPFS/双Monaco按键验收原回车/CRLF光标、一次撤销、原快速设置写回、组合键参数及来源标签、停用普通换行/重挂、Code UUID/原模型/JSONC保存，最终warning/error为0。[详细实现与证据](code-lite-keybindings-2026-11-20.md)。用户keybindings.json管理、任意全局面板键位、扫描码/更长组合和Android真机仍待继续；最终生产产物检查追加于详细记录，无提交/部署，长期目标保持active。

最终SPA生产构建及三个实际生产Worker均exit0，原01–07脚本/QuickJS WASM/native结果与真实字节、角色搜索、长文计数保持；证据见详细记录。本批progress，原长期目标继续active。


## 76. Code 原批量导出与隔离 Webview 主题（2026-11-20）

Code 原批量导出面板/章节发现/排序/解析/TXT规则抽为原仓库所属共享控制器，两端直接调用。ANH Lite提供工程内目录选择和受贡献生命周期约束的真实文本事务，支持多选/保留目录/平铺/覆盖确认/进度；重名、源章节覆盖、未保存目标和失效工程/面板/卸载被拒绝。继续读取磁盘源版本、采用原 text 块规则，不另造工程格式；Lite当前仅TXT，编译格式在原界面禁用，Code原生继续委托原Typst编译器。

真实浏览器发现原面板缺少宿主主题变量，Lite Editor通用Webview层补齐实际CSS变量/字体及标准深浅主题类，令牌保护的主题消息原地更新且不泄露给扩展、不丢表单/状态。无脚本页面重建主题；尚非完整Code主题扩展/高对比度引擎。

新增20项，最终全量 **88文件、922项通过**，两端类型及lint通过。真实OPFS的JSON/SQLite工程分别验证原解析结果、实际导出/源字节、未保存灵感随后保存及Code原UUID/JSONC保留；深浅切换保留选择，390px手机无横向溢出，最终控制台warning/error为0。[实现与边界](code-lite-batch-export-2026-11-20.md)。生产构建/Worker最终结果记入持续目标日志。工程内已有输出目录/2000章节/2MiB单文件/64层及第一根目录等边界见详细记录；本批未提交/部署，APK/真机与其他长期范围仍待继续，目标保持active。


全量之后补齐关闭旧面板的错误回调归属检查，相关28项再次通过。最终SPA生产构建与三个实际生产Worker检查均exit0；原01–07/QuickJS WASM/native结果与字节、角色搜索和长文计数保持。详情和日志见上述记录，长期目标继续active。

## 77. Code 原客户端 LLM 与选区翻译（2026-11-20）

原供应商预设、客户端协议、翻译提示词和纠错 JSON 合约移入 Code 所属共享模块，两端直接运行；Code 原 native 导出与姓名生成调用保持，原纠错资源由标准 fs/打包原文提供。ANH Lite 注册原翻译与停止命令，使用 Code 原配置、选择器、状态栏、TextEditor.edit、新标签页和剪贴板，没有在 Lite Editor 内另建 LLM 系统或工程格式。

共同修复 false/0 配置被覆盖、SSE UTF-8/CRLF/多行/末尾无换行、DONE 释放、Gemini 原生 thinking 参数和思考内容混入译文；请求取消贯穿真实 fetch/reader，原生 detector 注册有归属检查。翻译在异步目标/结果选择后校验工程、原文档版本和原选区，原标签变化或写作产生新内容时不会迟到替换，正常编辑可一次撤销；空回复不删除原文。

全量 **90文件、960项通过**；其后原生入口归属检查补4项，相关 **3文件42项通过**。真实OPFS/Monaco与受控loopback SSE在JSON、SQLite分别验证翻译/一次撤销/请求期间继续写作、迟到结果拒绝和实际保存，Code原UUID/JSONC保留，390px无横向溢出，最终warning/error=[]。两端类型/lint通过；生产构建及实际Worker结果详见持续日志与[实现报告](code-lite-client-llm-2026-11-20.md)。

完整错别字扫描、角色抑制/诊断修复/扫描持久化与HTTP纠错服务仍待移植，不把stub当成真实检测。网络仍为平台fetch，浏览器CORS与Android网络策略生效；未声称native HTTP、真实供应商逐项验收或APK/真机完成。原长期目标继续active，本批未提交/部署。

最终SPA生产构建、compat构建与实际script/role/count三个Worker检查均exit0；最终Lite完整源码和本批测试/夹具lint、Code scoped lint及两端完整类型检查通过。最初新增native测试直接静态导入导致浏览器类型图误含Code主扩展，第一次构建失败；已改为测试运行时加载真实入口且由Code自身检查原生图，失败记录保留，未放宽类型设置。详细日志见上述报告，长期目标继续active。

## 78. Code 原完整错别字扫描与缓存接续（2026-11-20）

Code 和 ANH Lite 共用原仓库所属的段落/句子/UTF-16 定位、角色抑制、诊断 metadata、分组并发扫描、HTTP 纠错协议、快速设置和原缓存模型。Code native 入口薄包装继续接原角色缓存/fileTracker；ANH Lite 接原 JSON/SQLite UUID、角色索引与实际文本事务，Lite Editor 只供应通用配置/文件/诊断/装饰/编辑 API。原 `novel-helper/typo/data/<Code UUID>.json` 及 version1.0 格式不变，不新建 Lite 身份。

真实取消和工程/文档版本资格检查贯穿部分与最终发布；网络失败和不兼容响应不回退演示 stub、不写假干净缓存。保留干净段落缓存和强制重扫，晚到 UUID 可接续内存扫描；损坏/未来版本/外部更新缓存原文件保留，分屏重新绘制。手动模式的角色刷新只重算抑制，普通保存的相同配置不再伪造设置变化；原快速设置修复嵌套命令和失效清理回调。

最终全量 **94 文件、1001 项通过**；两端完整类型、Code scoped lint 和 Lite 完整源码/本批测试夹具 lint 通过。真实 OPFS/Monaco 对 JSON/SQLite 分别验收原扫描/真实标记/原 CodeAction 修复/一次撤销/请求中继续写作/取消与真实保存/原 UUID 和 JSONC，保存后不误发请求。390px 无横向溢出，最终导航 warning/error=[]。生产构建与实际 Worker 结果随后记入[详细报告](code-lite-typo-scan-2026-11-20.md)和持续日志。

原段落 hash/快照复用保留，旧纯空白变更调度捷径没有另行保留；过期缓存延迟失效，不做旧全目录后台删除。网络仍为平台 fetch/CORS，不声称 native HTTP、真实供应商逐项验收、VS Code Extension Host 手动运行或 Android APK/真机完成。未提交/部署，原长期目标保持 active。

最终 SPA 生产构建 exit0，随后实际 script/role/count 三个生产 Worker 检查均 exit0，原 01–07 脚本/QuickJS WASM/native 返回与真实字节、文档保存和资源事务、角色搜索与长文计数保持。日志详见第78节实现报告；既有 Node externalize/浏览器数据/大 chunk 提示保留，本批验证完成，目标继续 active。

## 79. Code 原角色查询键生成与通用进度 API（2026-11-20）

Code 和 ANH Lite 共用 Code 所属的原本地算法、可选 LLM 提示词/候选服务、无损文档更新及原批量命令。Code 自身入口已改用共享实现，native 日语字典保留注入；Lite 卡片候选与批量生成使用同一服务。JSON5/OJSON5 保留原嵌套结构/中文字段/UUID/注释/未知数据，Markdown 插入更新保留无关源字节和混合换行，不再整体重新序列化。一次编辑可撤销，重复生成无变化；未闭合 Markdown 围栏拒绝更新。

Lite Editor 增加标准 withProgress/ProgressLocation，提供真实进度通知/取消 token、Window 状态栏与任务结束清理；viewId/SourceControl 暂回退可见通知。ANH 自己维护请求取消注册表，原停止全部请求也停止查询键。文档/标签/工程/卸载失效或继续输入时迟到结果不覆盖原文。

最终全量 **98 文件、1027 项通过**，两端完整类型、Code scoped lint、Lite 完整源码和本批测试/夹具 lint 通过。真实 OPFS/Monaco 在 JSON/SQLite 分别验证原命令、实际 Ctrl+Z、幂等/磁盘保存/原文档和角色 UUID/JSONC；真实本地请求验证进度取消、停止全部、继续输入与保存，原单角色多选可用。390px 无横向溢出，最终 warning/error=[]。详见[实现与边界](code-lite-lookup-keys-2026-11-20.md)。生产构建与 Worker 结果随后追加。

Lite 未打包 native Kuroshiro/Kuromoji 字典；使用原本地转写与可选 LLM。网络仍是平台 fetch，未增加 native HTTP/APK/Android 真机或实际 Code Extension Host 手动验收。原持续目标保持 active，本批无提交/部署。

本批最终 compat/SPA 生产构建及实际 script/role/count 三个生产 Worker 均 exit0，原脚本/QuickJS WASM/native返回与字节、保存及资源事务、角色搜索/计数保持；日志见第79节报告。任务专用9017/9014已停止，用户9000/旧9002未动。原持续目标 active，无提交/部署或新增APK/真机验收。

## 80. Code 原路径索引维护与写作汇总修复（2026-11-20）

Code DataManager 和 ANH Lite 共用原仓库 `trackingMaintenance.ts` 的路径恢复/修复计划、冲突选择、元数据恢复和写作汇总算法，以及 `portableTrackingMaintenance.ts` 的原命令/确认/进度/清理流程。Lite 沿用原 JSON/SQLite 发布，不增加项目格式；恢复旧 Windows 根和小写索引的实际文件名，大小写歧义拒绝发布，缺失分片用原 UUID 恢复。共享 Markdown 标题提取修正 CRLF，Code 自身也受益。

两端维护检查未保存数据库文档；Lite 同时检查 store 和真实 Monaco TextDocument，SQLite 实际写入前再次检查。工作区切换/卸载/等待确认后失效拒绝继续。发现旧原生清理入口会删除元数据和统计，新增只删除映射的方法供维护命令使用，保留显式身份删除旧 API 的语义；原 UUID、写作历史与汇总有原 DataManager 回归。

Lite 最终全量 **101 文件、1049 项通过**；Code 核心/原 DataManager **19 项通过**，两端完整类型、Lite 完整源码和本批测试夹具 lint、Code 相关源码 lint 通过。真实 OPFS/双 Monaco 在 JSON/SQLite 分别运行原命令，验证手机灵感/UUID/历史/汇总/实际保存/JSONC；未保存数据库源码拒绝修复，390px 无横向溢出，最终导航 warning/error=[]。compat/SPA 构建和实际三个生产 Worker 均通过。

详见[实现与边界](code-lite-tracking-maintenance-2026-11-20.md)。原生多步维护不承诺跨操作全局事务，底层 I/O 开始后不承诺取消回滚；没有新增 Android APK/真机/Git 验收或独立扩展发布。原持续目标 active，无提交或部署。

## 81. Android 原生宿主与 Code 数据库往返（2026-11-20）

修复四个本地插件注册晚于 Capacitor bridge 构造、权限方法缺少导出注解的问题；JGit 增加 NIO 库脱糖，canonical 路径检查使用目录边界。Lite Editor 提供通用桥、Git 和文件监听；ANH Lite 的 tracking 宿主使用原 Code schema、SQL、UUID、历史和工程目录。Android Git 是 JVM 上的 JGit，ANH tracking 使用系统 SQLite，物理监听是 FileObserver。

固定 Gradle 8.11.1 / JDK 21 的当前 Capacitor APK 和测试包构建通过。隔离 Android 16 / API 36.1 模拟器 **5 项真实 instrumentation 全部通过**：实际 bridge/权限方法、打包页面挂载及 JS → Java 调用、JGit 提交/推送/克隆/拉取与脏内容保护、系统 SQLite 原 Code DB 接续与并发拒绝/未知数据保留，以及动态目录监听与停止。JSONC/Unicode/CRLF 和 SQLite 二进制经过 Git 保持原字节。

将 Android 修改后的合成 DB 拉回后，Code 原 SQLiteBackend 成功重读原 UUID、桌面本地路径、写作历史、索引和项目/文件汇总；未增加移动端私有格式。新增 Android 构建/测试和二进制拉回核对脚本，保留失败与成功日志。详细证据、APK 和边界见[原生宿主验收](code-lite-android-native-2026-11-20.md)。

固定工具链 Android Lint 最终通过，0 errors / 15 warnings，包含资源/Manifest 和 JGit 依赖提示，未屏蔽检查；原 Code 完整编译、四个宿主脚本 ESLint 通过。专用模拟器在 DB 拉回后已关闭。

本轮为模拟器和本地 remote 验收，未新增物理手机/输入法、公网凭据、SAF Git/worktree 指针或独立扩展分发验证。Gradle connected 设备测试驱动因依赖等待中断，真实结果来自同一固定版本测试 APK 的 Android 标准 runner，不能混称 Gradle connected 已通过。原持续目标 active，无提交或部署。


## 82. Code 完整数据库传输与 ANH Lite 管理命令（2026-11-20）

Code 原 DatabaseMigration 和 Lite 共用 Code 所属 databaseTransfer.ts 的完整逻辑传输、全部记录校验和差异比较。导出新增项目/文件写作汇总，路径同名 UUID 冲突、全部元数据、汇总和索引扩展均参与校验；旧三字段导入调用仍可用。Code SQLite 差量导入保留原行附加列和无关表；JSON 不再递归删除分片目录，保留无关文件、未映射历史和一个 UUID 的多个路径别名，损坏分片拒绝导出。

ANH Lite 通过 Code 所属可移植控制器接入原 switchBackend/migrate/showStatus/healthCheck/compare 五个命令。源/目标和 JSONC 设置在确认后重核对，先复制、重新打开并校验，再发布设置；不同的已存在目标拒绝覆盖，源保留。取消、过期快照、切换/卸载、未保存的设置/数据库和最终设置写入失败有保护。复制默认后端时显式保留当前格式以避免两种数据库并存后的自动识别歧义。逻辑检查不冒充 SQLite integrity_check，优化命令未移植。

最终全量 104 文件/1076 项通过，Code 原写作/DataManager 回归 15 项通过；Code 完整编译、Lite 完整类型和本批 Lite lint 通过，Code scoped lint 零 error、六条既有 curly 风格 warning。真实浏览器 OPFS/SQL.js 已执行 JSON→SQLite→JSON 向导和原比较输出，原 UUID/写作历史/两级汇总/扩展字段/JSONC/中文 CRLF 正文一致。首轮并发超时和角色选择等待失败均保留日志，最终完整复验通过。

详见 docs/code-lite-database-management-2026-11-20.md。Code 原后端切换与运行中 tracker 的生命周期尚未统一；跨格式逻辑传输不转译自定义 SQL schema。多文件及数据库/设置发布不承诺掉电原子性。本批未改 Android Java、没有新 APK/真机向导验收、提交或部署。原目标 active；生产构建结果随后追加。


本批最终 compat/SPA 生产构建成功（.database-production-build.log），实际 script/role/count 三个生产 Worker 检查全部 exit0（.database-script-worker.log、.database-role-worker.log、.database-count-worker.log）。既有 Node externalize/浏览器数据/大 chunk 提示保留。任务专用9017已停止，临时Vite配置移除；原目标仍active，无提交/部署或新Android验收。

## 83. Code 共用 SQLite 物理优化与 Android 原生维护（2026-11-20）

Code 原 SQLiteBackend 与 Lite 共用 Code 所属 sqliteMaintenance.ts，真实执行 integrity_check、全部原追踪数据核对、VACUUM 和 ANALYZE。原 optimize 命令的确认/进度/生命周期控制器两端共用；Lite 数据库管理现在接入六个原命令。原生 Code 用 node:sqlite，Android 用系统 SQLite，Web 用既有 SQL.js；不切换后端、不改 JSONC、不制造新的数据库 schema。

优化保留 UUID/写作历史/两级汇总/扩展字段、未知 SQL 表及附加列；拒绝过期快照、设置变更、工作区退休、未保存缓冲及缺失数据库。Web 还核对发布前原始字节并拒绝活动 journal/WAL。原生 VACUUM 无法放入外层事务，外部程序在多条语句之间写入时最终比较拒绝报成功，不承诺全流程回滚。

真实浏览器 OPFS/SQL.js 优化后，两种原格式完整接续一致。隔离 Android16/API36.1 模拟器 6 项原生 instrumentation 通过，包含实际空闲页回收、ANALYZE、未知 BLOB/列保留和旧快照拒绝；优化后的合成数据库拉回后由 Code 原 SQLiteBackend 重读通过。专用模拟器和9017服务已停止。最终回归/构建记录在完成后追加至[详细报告](code-lite-sqlite-optimization-2026-11-20.md)。

Code 运行中后端切换与 tracker 待写/定时保存/统计时钟的统一生命周期仍未完成；跨格式传输不转译任意自定义 SQL schema。独立扩展分发和其他原目标事项继续保留。本批无提交或部署，原持续目标 active。

本批最终完整回归 **105 文件 / 1087 项通过**，两端完整类型/Code编译和本批 Lite lint 通过，Code scoped lint 零 error、四条既有 curly warning。最终 Capacitor UI/sync、APK/测试包、Android Lint（0 errors / 15 既有 warnings）及 SPA 生产构建全部通过；实际 script/role/count 三个生产 Worker 全部通过。最终 APK 包含后补 TS 逻辑保护，Java 实现经过上述6项原生实测，最终重打包后未重复安装运行。详细产物、SHA256、日志与边界见第83节报告；原目标保持 active，无提交/部署。

## 84. Code 与 ANH Lite 共用数据库命令及活动会话（2026-11-20）

Code 现在也注册原仓库 portableDatabaseCommands 的六个原命令，活动源由原 DataManager 提供。原生切换等待启动/持久化/汇总操作，在临时目标完整导入、校验和重新打开后才发布 JSONC 设置及切换连接；源保留，新的编辑、重命名和同步临时身份持久化在最终选定后端继续运行。保留同一个追踪器和 manager，未增加 Lite 私有数据格式或重新加载窗口。

补齐原 manager 的串行完整操作边界、后台子任务排空、JSON 定时写入暂停和关闭清理。修复索引按 UUID 去重导致别名丢失、元数据主路径被别名覆盖、未知索引字段被重写、JSON 初始化遗留后台写入，以及目录哈希只写内存的问题。路径归一化冲突现在保留原文件并拒绝任意删除历史；持久化失败阻止不完整迁移。

直接编辑 backend 设置时，在相同边界内恢复当前活动类型，再引导正式切换；这一步不强制写数据库。自身切换不再重复弹迁移提示。未保存设置、数据库、工作区/扩展退休和关闭中的 manager 有资格保护。目标发布冲突时，不删除已被其他程序修改的刚发布字节。

最终 Lite 全量 **106 文件 / 1113 项通过**（420.53s），新增原生会话 **26 项通过**，原 Code 核心/原 DataManager **19 项通过**。两端完整类型与本批 lint 通过，Code 零 errors、两条既有 curly warnings；详见[实现、验证和限制](code-lite-live-database-session-2026-11-20.md)。本批没有新 Android Java/APK/真机或 Code Extension Host 手动界面验收，无提交或部署，原持续目标保持 active。当时尚未接通的真实扩展退出入口及上游统计/文件事件队列在后续第85节处理，不把本节 manager 排空单独称作整个进程退出验收。

## 85. 最终写作统计与原生退出保存链（2026-11-20）

Code 实际 extension.activate/deactivate 现在返回可等待的主入口，生产关闭协调器串联最终 timeStats、资源清理、FileTracker 事件排空和 DataManager 保存/关闭。上下文先清理也调用同一个统计关闭任务；create/delete 防抖事件按接受顺序进入原队列，rename 保留原 UUID，重复关闭共用 Promise。关闭文档前已接受的零延迟冲刷也等待完成。

Code 大缓冲区使用与 Lite 相同的 Core 协作分析算法和捕获文本，包含未保存输入；初始基线和校准保护对应文档版本，最终冲刷强制精确计数，不等待下一次近似校准。排队统计保留已接受计数，原会话/字数/里程碑一并保存，异步快照不被后续输入修改。忽略统计在退出时冲刷原日志；最终保存失败继续清理连接并返回错误。Lite 既有可移植控制器新增等待延迟写入/重复停用契约验证。

排队计数按原 UUID 绑定，同路径删除后新建的另一身份不继承旧缓存。原 JSON/SQLite 真实工作区、生产关闭协调器与实际 extension 返回契约均有测试。

最终完整回归 **108 文件 / 1148 项通过**，1313.64s；最终专项 **40 项**、原 Code 核心/DataManager **19 项通过**。Code 完整编译、Lite 完整类型及本批 lint 通过，Code 相关源文件保留58条既有风格 warnings，最终 timeStats 单独 lint 零错误/警告。详见[实现与验证](code-lite-writing-shutdown-2026-11-20.md)。本批没有 Android Java/APK、真机、生产构建或 Code Extension Host 手动界面验收；正常停用的可等待保存不代表系统强杀时仍能执行异步任务。原格式不变，无提交或部署，持续目标 active。


## 86. 标准 TreeView 拖放与 Code 业务复用（2026-11-20）

Lite Editor 接入 DataTransfer/DataTransferItem 和 TreeDragAndDropController，支持异步、多选、原对象身份、声明 MIME 筛选、一次消费及刷新/隐藏/关闭取消。扩展 payload 留在宿主内存中；外部文件只在 drop 处理有效期内读取，不伪造本机 URI。桌面拖动与触屏的选取/放置按钮调用同一扩展控制器。

Code 字数树原 inline 移动/排序流程抽为 Code 所属 portableTreeDragAndDrop，原生入口也改用它；修正目录防递归判断、根边界及失败项目排序，通过 WorkspaceEdit 调用文件宿主。ANH Lite 的原 portableScriptTree 已使用该控制器，支持目录目标和实际脚本根目标。继续使用 Code 原 MIME、提示及 WordCountOrderManager v3 文件格式。

完整字数树计数 Provider、Lite 原 FileExplorer 的持久手动排序以及包管理器/WebDAV 的其余平台依赖仍待移植。实现、最终验证与限制见[本批报告](code-lite-tree-drag-and-drop-2026-11-20.md)。没有提交或部署，持续目标 active。


本批最终专项 **3文件37项通过**（含原目录UUID/索引/手动标记保持），相关其余8文件137项回归通过；首轮夹具漏常量失败已修复，最终合计覆盖174个不同用例，未重新运行前批全量。Code完整编译、Lite完整vue-tsc、共享Core/preview构建、本批Lite源码及测试lint和SPA生产构建均通过。Code相关源码lint零errors，保留58条既有风格warnings。日志、分阶段结果及边界均收于本批详细报告。

## 87. 共享排序核心与工作区持久排序（2026-11-20）

Code 原 sorter 整体移入 Code 所属 chapterSorter，原路径 re-export；原生 WordCountProvider 和 ANH Lite 共用手动比较规则。原 WordCountOrderManager 改用同一共享 v1/v2/v3 模型，保留原 API、文件/目录 UUID 及排序文件，新增防外部覆盖和退出 flush。

Lite Editor 提供通用 explorerOrder 贡献接口；ANH Lite 注册章节/手动排序、拖放持久化、恢复自动排序菜单和按工作区隔离的生命周期。文件操作中的排序更新协调原 JSON/SQLite 追踪事务，失败时受保护地补偿排序和物理文件。原绝对路径字段通过共享 workspaceRoot 元数据或旧追踪线索重绑定，未知字段保留；旧根不明确时报错保留原文件。

完整 WordCountProvider、全部原排序上下文命令及其余平台依赖继续待移植。实现、验证和限制见[本批报告](code-lite-workspace-order-2026-11-20.md)。持续目标 active。

本批最终专项 **4 文件 / 70 项全部通过**（105.16s），包含原文件事务、原拖放控制器、真实排序管理器及 JSON/SQLite Explorer 宿主。Code 完整编译、Lite 完整 vue-tsc、共享 Core 构建、本批 Lite 源码/测试 lint 和 SPA 生产构建通过；Code scoped lint 零 errors，58 条既有风格 warnings。首次夹具失败及最终复验日志详见本批报告，没有重新运行前批 108 文件全量；无新 Android APK/真机或 Code Extension Host 手动验收，无提交或部署。

## 88. 共用 Code 写作树与精算缓存接续（2026-11-20）

原 Code WordCountProvider 的树节点、渲染、目录聚合和文件缓存决策抽为 Code 所属 portableWordCountTree，两端实际共用。ANH Lite 接入异步 portable 控制器、平台 FS 和 Worker，使用原 wordCountExplorer、原配置、UUID、展开状态和拖放 MIME；支持新建、子树/全局重算和完整目录排序。贡献生成器保留原全部视图菜单及名称，菜单宿主按原 when 条件和真实已注册命令筛选。

原 BOM/UTF16启发/UTF8/GB18030 探测和角色叙述字段提取也共用源码。Lite 正文哈希变化使旧字数缓存失效，精算回写使用原 JSON/SQLite 事务，在 hash/mtime/size 一致且源字节再验通过时只更新同一身份的统计，保留写作历史与扩展字段；数据库脏文档、只读和退休会话阻止写入。

专项123项与补齐菜单后的66项通过，去重覆盖10文件169用例。最终生产与类型验证记录见[本批报告](code-lite-writing-tree-2026-11-20.md)。完整 native 启动扫描/快照/队列、Lite GitGuard 持久缓存重用及其余原上下文命令仍待继续；本批 portable 控制器重新精算，不伪造 GitGuard。原目标保持 active。

最终两端完整类型、本批lint（零错误/警告）、SPA生产构建及真实count/role/script三个产物Worker门禁全部通过。没有留下预览或构建/测试后台进程；没有新APK/真机或Code Extension Host手动验收，没有提交或部署。

## 89. 共用七个原字数树排序命令（2026-11-20）

Code 原七个排序命令移入 Code 所属 portableWordCountOrderCommands，原生入口和 ANH Lite 实际共用同一源码及原命令 ID。普通启用沿用配置步长，批量沿用固定10；两端都以原章节排序器枚举全体子项，包含隐藏项，在事务中再次核对目录集合。排序文档仍是原 v3，保留 UUID、路径键、未知字段及跨设备根重绑定。

原生 manager 先修改候选模型、落盘成功后接纳活动状态；Lite 的原 Explorer 与原命令共用 ANH 工作区排序事务。两端拒绝脏排序文档、过期目录清单、退休工作区和迟到输入。共享模型按记录的 Windows/UNC 根路径拼写保存，避免 Monaco 小写盘符导致无操作重写，POSIX 边界保持严格。

专项7文件147项通过，最终测试代码修正后2文件14项再次通过；共享 Core/preview、两端完整类型和本批 Lite lint 通过。Code scoped lint 零errors，保留58条既有风格warnings。生产验证及明确边界见[本批报告](code-lite-wordcount-order-commands-2026-11-20.md)。完整启动快照/扫描队列、Lite GitGuard持久缓存重用及其他上下文命令继续待办，原持续目标保持active。

最终SPA生产构建及实际count/role/script三个产物Worker门禁全部通过。未启动开发服务器，重型检查逐项运行，构建进程降为BelowNormal；收尾核实项目开发/构建/测试进程为0，可用内存约11.4GB。没有新增APK/真机或Code Extension Host手动验收，没有提交或部署。

## 90. 共用原字数树打开/重命名/删除菜单（2026-11-20）

Code 与 ANH Lite 实际共用 Code 所属 portableWordCountFileCommands，沿用原命令ID、提示、确认和标准WorkspaceEdit。原生另提供真实revealInOS；Lite本批没有注册无实际宿主的系统资源管理器显示命令。拒绝根目录、根外/父目录路径、非法名称、覆盖和涉及数据库/排序/后端设置的修改。

Lite 走既有标准 will/did 文件事件、工作区门及 ANH 身份/排序参与者，目录和子项 UUID、目录排序标识和未保存正文在重命名后接续；删除拒绝目标及子项脏文档。新回归修正通用标签页操作将 Windows 盘符严格比较导致漏检的问题，Windows/UNC 比较折叠、POSIX保持严格。排队期间退休扩展也不能继续写入。

Code 原生改用标准资源编辑，使原 FileTracker 获得重命名事件；原 manager 提前准备排序候选、文件成功后提交，拒绝覆盖外部或其他活动排序修改。资源和排序仍是两次发布：若前者完成而后者冲突，明确报告部分完成并保留外部排序，详见[本批报告](code-lite-wordcount-file-menus-2026-11-20.md)，不声称全局事务。

最终专项8文件172项通过，两端完整类型、共享preview构建和本批lint通过；新增Code模块零警告，包含原activate的lint有58条既有warnings、0 errors。原剪贴板、相邻新建、完整启动快照/扫描队列、Lite GitGuard和独立扩展分发继续待办，持续目标active。

最终SPA生产构建与真实count/role/script三个产物Worker检查全部通过。未启动开发服务，重型检查逐项且使用BelowNormal优先级，最后项目开发/构建/测试进程为0，可用内存约11.9GB。本批无新APK/真机或Code Extension Host手动界面验收，无提交或部署。

## 91. 共用原字数树复制/剪切/粘贴（2026-11-20）

Code 原剪贴板入口和 ANH Lite 现实际共用 Code 所属 `portableWordCountClipboard`，保留原三个命令ID与 `_copyN` 重名规则。两端开启标准多选，同一手势捕获选择，去重父子项，命令串行；复制读取已保存字节并生成新身份，剪切接续原UUID、目录排序和未保存正文。失败剪切项保留供重试，已完成项不会再次移动。

Code 所属追加排序规则使用原配置步长，枚举完整兄弟集合（包含隐藏项）。Lite Editor 只透传通用贡献数据，ANH Lite 在原文件/追踪库/排序补偿事务中解释剪贴板贡献；排序发布失败撤回副本和新身份，两种数据库均覆盖。排队期间卸载扩展也不会写入。回归实际发现并修正共享树渲染器在字数计算占位时漏显示剪刀的缺陷。

Code 原生复制使用真实workspace.fs.copy，剪切使用WorkspaceEdit；原排序候选在物理资源成功后发布。两步发布发生冲突时保留外部排序和物理结果，明确提示部分完成，剪贴板消费已经移动的项。测试模拟了原生资源传输和tracker事件，没有声称真实Extension Host或多程序全局原子事务。

最终相关回归9文件202项通过，两端完整类型与本批lint通过；新增Code模块无警告，原activate保留58条既有风格warnings。细节和验证证据见[本批报告](code-lite-wordcount-clipboard-2026-11-20.md)。相邻新建、完整启动/扫描队列、Lite GitGuard和独立分发仍未完成，持续目标保持active。

最终SPA生产构建及实际count/role/script三个产物Worker门禁全部通过。未启动开发服务，重型检查串行、BelowNormal，测试单worker；收尾项目开发/构建/测试/验证进程为0，可用内存约12.34GB。未新增APK/真机或Code Extension Host手动验收，无提交或部署。

## 92. 共用六个原字数树普通/相邻新建命令（2026-11-20）

Code 与 ANH Lite 共用 Code 所属 `portableWordCountCreate` 的六个原命令、格式/名称输入、目标校验和打开文档流程。Code 原内联处理器与Lite原普通新建实现已移除；Code所属 `wordCountCreate` 核心枚举完整兄弟集合并用原手动比较器、配置步长和分配算法赋索引。保留文件夹优先分组及自动排序模式，不引入Lite工程格式。

相邻边界未索引时按当前完整顺序补齐；默认自动重排处理过密整数索引；关闭自动重排时可写原格式支持的分数索引，无法插入时明确报错。两端都包含隐藏文件/目录，避免原可见树清单漏项。

Lite通过标准will/did文件事件、工作区门和ANH身份/排序事务执行。新文件创建后绑定新UUID，被忽略的新目录依旧有原目录排序身份；排序失败撤回文件/目录和新身份，排队退休拒写。Code原生使用WorkspaceEdit创建文件、排他mkdir创建目录，等待原tracker后在候选提交前绑定实际身份，移除500/1500ms迁移定时器。原生多步发布冲突保留物理结果及外部排序，明确报告文件已创建。

相关9文件217项通过，分数索引和补偿原因补强后2文件80项再通过；共享Core/preview、两端完整类型及本批lint通过。原activate保留58条既有风格warnings，其余本批Code/Lite模块无警告。具体边界与最终门禁见[本批报告](code-lite-wordcount-create-2026-11-20.md)。完整启动/扫描队列、实际资源重扫控制器、Lite GitGuard和独立分发仍待继续，完整目标active。

最终SPA生产构建及真实count/role/script三个产物Worker门禁全部通过。未启动开发服务，重型检查串行、BelowNormal优先级、测试单worker；收尾项目开发/构建/测试/验证进程为0，可用内存约11.96GB。无新增APK/真机或Code Extension Host手动验收，无提交或部署。

## 93. 共用实际资源重扫与角色库缓存（2026-11-20）

Code 所属 `wordCountResources` 共用一个遍历核心，原生同步标记、原生异步重扫及 portable 写作树执行同一扩展/目录/符号链接规则。原重扫命令提取到 `portableWordCountRescan`，两端均保留原ID、选定目录/文件回退根目录和扫描→刷新→角色重载→提示顺序。Lite原仅刷新树的同名占位处理器已移除，手动重扫绕过旧目录列表，失败不报告零命中成功。

ANH Lite 角色树/导航和高亮共用一次真实库加载、代次和两秒缓存；强制重扫及原“刷新角色”命令立即读盘，配置/文件/旧DOM事件统一失效。解析问题逐项输出并警告数量，旧工作区/旧代次结果不能覆盖当前缓存或迟到提示。Lite Editor只提供通用链接元数据，ANH资源/角色规则仍由ANH及Code共享源码承担，保留原工程与JSON/SQLite结构。

15文件370项回归通过；补强温缓存手动刷新后，受影响4文件260项再通过，去重覆盖371个用例。两端完整类型、Core/preview、本批lint、SPA生产构建和实际count/role/script产物门禁均通过；原activate保留58条既有风格warnings。全程无dev服务、重型检查串行且BelowNormal、Vitest单worker；收尾项目检查进程0，可用内存约15.84GB。

原生Code的 `loadRoles(true)` 仍是原void入口，本批仅保持触发加载/刷新行为，不声称等待全部原生角色就绪。完整原生启动快照/扫描队列、Lite GitGuard持久缓存、其他平台API和独立分发继续待办。无新APK/真机、真实Extension Host界面验收、提交或部署；持续目标active。详见[本批报告](code-lite-resource-rescan-2026-11-20.md)。


## 94. Code 所属 GitGuard 与已验证字数缓存接续（2026-11-20）

Code 原 Git 基线与缓存采用判定抽为 `compat-core/wordCountCache`，原生 Provider / AsyncWordCounter 与 ANH Lite 写作树共用；纠正原“需要重算”反被当成缓存许可的问题。Android 使用现有原生 JGit，浏览器以现有 JavaScript Git 查询实际目录，Node 调用原生 Git CLI；无仓库或状态不明时真实重算。

原 Code FileMetadata 增加可选源 hash / 扩展绑定字段，在原 JSON 分片和 SQLite metadata JSON 中读写，没有另造 Lite 数据库。采用旧字数前验证完整统计值、metadata 绑定、Git、真实源 SHA256 与最终 stat，并防异步期间修改和退休会话。旧缓存重算一次后升级；内容更新立即清除旧字数，写回拒绝过期源 hash，保留 UUID / 写作历史 / 未知字段。强制当前文件 / 子树 / 全部重算贯通到聚合与原生 Worker，不能被下一层持久缓存截住。

Code 原生计数 Worker 与回退使用同一编码 / 角色计数核心，并验证计算前后源字节；启动快照、批量预取和抽样路径也使用验证器。实际 Worker 测试发现并修复主动关闭后自动重启及 error / exit 双重重启定时器，异常任务回退计数，下个新请求才按需重建。缓存 Worker 启动失败或关闭会结束 ready 等待，避免永久挂起。

相关 13 文件 255 项已通过，随后新增实际缓存 / 计数 Worker 启动失败用例并进行收尾验证；最终结果见[本批报告](code-lite-git-wordcount-cache-2026-11-20.md)。完整原生启动 / 扫描队列、其他平台 API 与独立扩展分发仍待继续；无新增 APK / 真机、真实 Extension Host 界面验收、提交或部署，持续目标 active。


第94节最终补强专项3文件44项通过，连同13文件255项回归去重覆盖256用例；Code完整编译、Lite完整vue-tsc、两端本批lint零错误/警告，共享Core/preview、SPA生产构建与真实count/role/script-WASM三个产物门禁全部通过。全程无dev服务，重型检查串行BelowNormal、Vitest单worker，最后项目检查进程0。细节与分阶段日志见第94节报告；完整原生启动/扫描队列、其他平台API和独立扩展分发继续，原持续目标active。

## 95. 共用 Code 字数任务队列与原生精算写回（2026-11-20）

Code 新增所属共享 `WordCountTaskQueue`，原生和 Portable 字数 Provider 均实际接入。普通计数队列最多四个在途任务，同一路径去重；强制请求可升级排队任务，运行中的普通计数后只串行追加一次强制计数。任务退休立即拒绝消费者并阻止迟到结果，但实际 I/O 完成前继续占用槽位，避免取消后无限增开工作。

Code 原 `runLargeProcessing` 重复实现已移除，串行大文件精算改走同一文件计数、源字节校验和原 FileTrackingDataManager 写回流程。JSON 分片 / SQLite metadata 中保存原字数、hash / 扩展绑定，保留 UUID 和写作历史；失败保留待精算估值，后续重试成功移除待精算标记。ANH Lite 的刷新代次使用同一队列，取消传到实际宿主计数信号，平台 Worker 和数据库事务仍归宿主。

原生 Provider 管理保存 / 工作区监听、树事件和延时任务，停用时清理并禁止迟到回调安排新目录工作；计数器注册到实际扩展 subscriptions，旧上下文释放不会关闭新会话。工作区切换、文件改名 / 删除 / 更新和强制重算会退休相关队列任务。

相关回归8文件210项通过，补强后专项3文件35项通过，去重213项。Code完整编译、Lite完整vue-tsc、共享Core/preview及两端本批lint通过，零错误/警告。原生专项实际运行Code Provider计数路径、原管理器和两种后端，但替代编辑器/Git/后台计数传输并隔离完整首次扫描与目录聚合；真实编译Worker另测。完整原生启动扫描/快照/目录队列、其他平台API和独立分发继续，完整目标active。详细范围及分阶段证据见[本批报告](code-lite-wordcount-task-queue-2026-11-20.md)。

第95节SPA生产构建及真实count/role/script-WASM三个产物验证通过。没有启动开发服务，检查串行且BelowNormal、Vitest单worker，无新增Android/Extension Host实际界面验收、提交或部署。

第95节收尾项目开发/构建/测试/验证任务0个，可用内存约12.74GB，进程证据见本批报告。

## 96. 共用目录重算事件链与强制后代计数（2026-11-20）

Code 原生旧目录数组队列、循环与重复单层聚合实现已移除；两端共用 Code 所属 `WordCountDirectoryQueue` 和 `readWordCountDirectoryAggregate`。同路径合并，读取中再次变化退休旧版本，真实 I/O 完成前不释放串行槽位；成功后逐级更新祖先，批末统一通知树刷新。Lite 精算后更新受影响目录及祖先，不再清空全部目录重做一次递归聚合；初始扫描仍走原共享递归函数。

修正原生字符串前缀边界误收邻接工作区的问题，沿用 Windows / UNC / POSIX 路径大小写规则。目录读取失败保留旧缓存，取消 / 切换工作区 / 停用后的结果不发布、不派发后续计数。大批已缓存目录定期让出事件循环。目录强制标记清除前捕获每个文件的 force，排队精算仍强制绕过旧缓存，并写回原 JSON / SQLite metadata，保留 UUID / 历史。

相关4文件142项通过：目录专项15、原生两种后端24、共享文件队列13、Lite真实工程90。原生恢复真实目录队列并用真实文件 / 原管理器 / 原后端验证，但完整首次扫描与UI dirty调度仍隔离，编辑器/Git/计数传输仍替代；无Android或Extension Host实际界面验收。首次扫描/快照控制器、其他平台API、独立分发和完整跨平台验收继续，完整目标active。[范围与证据](code-lite-wordcount-directory-queue-2026-11-20.md)。

第96节最终Code完整编译、Lite完整vue-tsc、共享Core/preview、本批两端lint零错误/警告、SPA生产构建及三个真实count/role/script-WASM产物验证全部通过。两仓本批diff --check及新增文件空白检查通过；全程无dev服务、顺序BelowNormal、Vitest单worker，收尾项目检查进程0，可用内存约13.54GB。无提交、部署或新增APK/真机验收，完整目标继续active。

## 97. 原版启动快照读写与验证恢复（2026-11-20）

Code 所属共享 `wordCountSnapshot` 已接入两端，使用原 `novel-helper/.anh-fsdb/snapshots/wordcount-files.json` 路径，支持旧路径列表和原v1记录。相对路径边界、序列化、去重和退休验证由同一源码维护；快照统计只作提示，真正恢复仍验证原metadata、Git、SHA256与最终stat，伪造快照字数不进入内存。

Code 原生移除快照解析/恢复的重复内联实现，修正Windows根大小写误判，增加缓存代次防离开后返回的旧验证。退出时序列化实际计数缓存而非渲染TreeItem，以临时文件替换写入，未保存快照保留。Lite在首次聚合前预热，完成后写同一v1快照，沿用原enabled/deleteOnDisable设置；工作区写入锁、事务、取消及未保存/只读保护由原宿主承担。

相关4文件194项通过：Lite真实工程102、Code原生两种后端32、共享快照26、持久字数校验34。Code完整编译、Lite完整类型、共享Core/preview和两端本批lint通过，零错误/警告。原生专项隔离完整首次扫描与UI调度，Lite接续顺序专项隔离树的独立资源扫描，不据此称真实Android/Extension Host验收。完整启动文件发现/预取/进度编排、其他平台API和独立分发继续，完整目标active。[范围与证据](code-lite-wordcount-snapshot-2026-11-20.md)。

第97节最终SPA生产构建及真实count/role/script-WASM三个产物验证通过；两仓本批diff --check和四个新增文件空白/换行检查通过。无dev服务，重型检查顺序BelowNormal、Vitest单worker，收尾项目开发/检查进程0，可用内存约12.83GB。无提交、部署、新APK或真机验收，完整目标继续active。

## 98. 共用启动文件发现与有界缓存预取（2026-11-20）

原生 Code / ANH Lite 实际调用 Code 所属 `wordCountStartup`。原生移除启动时独立 glob / 忽略转换和无上限 stat Promise，使用正常字数树忽略策略；原数据库分批64候选、单次预取最多4个源/Git校验。Lite首次预取由递归分支并发改成整树最多4个，扫描后仅恢复真实发现内的原快照候选，拒绝链接和忽略文件。JSON分片、SQLite metadata、UUID、历史和原快照格式继续接续。

初始目录使用共享队列，子先父后、含空目录，父项已排队时保留其位置，避免重复聚合祖先。工作区离开再返回仍拒绝旧扫描 / 预取发布；纯缓存和空工程也结束启动。Lite目录读取失败保留旧统计，根读取失败不覆盖快照。测试配置默认单worker，重型验证保持顺序与BelowNormal，无dev服务。

验证、实际集成范围和收尾门禁见[第98节报告](code-lite-wordcount-startup-2026-11-20.md)。整个原生后台编排、多个原生后台预取调用的全局槽位合并、其他平台API、独立分发与实际跨平台验收仍未完成；完整持续目标保持active。无提交、部署或新增APK / 真机验收。

第98节最终6文件242项回归通过，默认单worker；两端完整类型、最终共享Core / preview及本批lint通过。SPA生产构建和实际count / role / script-WASM三个产物验证通过。最终项目后台开发 / 测试 / 构建 / 验证进程0个，可用内存约13.15GB（`.startup-process-final.log`）。无dev服务、无并行重型检查，无提交 / 部署 / 新APK或新增真机验收，完整持续目标继续active。

## 99. 共用持久化缓存验证池与原生后台调度（2026-11-20）

两端快照、预取与普通计数的持久化查询实际进入Code的 `WordCountVerifiedCacheQueue`，每个Provider共享4个真实来源验证槽位，同路径合并，重置 / 离开返回后保留退休I/O实际占用；过期预先stat不能使用队列内新观察的结果。Code `prepareWordCountStartup` 统一扫描后钩子和缓存候选规则，Lite移除内联重复实现。

原生可见树后台改为并发1的有键队列，删除先启动所有Promise再分批等待的递归聚合实现。共用扫描准备、文件计数和目录事件队列；先展开子目录时提升到强制标记的祖先，避免漏算兄弟文件。文件激活校验走同一稳定计数与原metadata写回，保留类型/忽略/已有基线限制。TreeItem原渲染适配保留并补缓存代次检查，新增真实原生调用回归。原JSON分片 / SQLite、UUID、写作历史和原快照格式继续接续。

实际源码、验证和限制见[第99节报告](code-lite-wordcount-backend-2026-11-20.md)。原生启动进度、Portable跨代文件计数队列、重叠目录范围进一步合并、其他平台API、独立分发和实际跨平台验收继续，完整持续目标active。无提交 / 部署 / 新APK或本批真实Android / Extension Host界面验收。

第99节最终8文件280项回归通过，两端完整类型 / 共享Core / preview / 本批lint通过；Code完整编译产物已更新，SPA生产构建和实际count / role / script-WASM三个产物验证通过。收尾项目构建 / 测试 / 开发 / 验证Node任务0，可用内存约13.39GB（`.backend-process-final.log`）。无dev服务、顺序BelowNormal、默认单worker；无提交 / 部署 / APK或新增实际平台界面验收，完整目标继续active。

## 100. Lite 共用 Code 跨刷新文件计数生命周期（2026-11-20）

Portable Provider 不再每代新建四槽文件任务队列，而是重置同一个 Code `WordCountTaskQueue`；退休请求立即拒绝，但真实读取仍占原槽位直到结束。新任务捕获本代会话，旧计算清理不能清除新会话或销毁共用队列。大文件估算后的精算通过实际执行 Promise 跨代串行，退休等候项检查取消后不读源；精算失败保留估值并能在下轮刷新重试。

JSON / SQLite 真工程分别连续三轮强制刷新，旧运输故意忽略取消，实际计数峰值仍为4；中间代不开始计数，只有最终代写数据库 / 快照，原身份映射保留。大文件三代精算实际峰值为1，旧结果不发布。此上限为单个 Provider 的文件计数池，未宣称所有缓存验证 / Git / 数据库等 I/O 共用一个总上限，根强制路径仍沿用原普通计数规则。

最终四文件150项、共享preview、Code完整编译、Lite完整类型及本批lint通过；无dev服务，检查顺序BelowNormal、默认单worker，收尾项目Node / esbuild任务0，可用内存约13.16GB。本轮未重跑SPA或未改动Worker产物验证，无提交 / 部署 / 新APK / 实际平台界面验收。详细证据及剩余范围见[第100节报告](code-lite-wordcount-refresh-lifecycle-2026-11-20.md)。原生启动进度、其余平台API、独立Lite Editor / ANH Lite分发和实际跨平台验收继续，完整持续目标保持active。

## 101. 两端共用启动编排、计数批次和进度（2026-11-20）

Code原生移除独立启动批次 / 状态编排，实际调用与Portable相同的 `prepareWordCountStartup`、`countWordCountStartupRequests` 和 `createWordCountStartupProgress`。宿主提供原快照验证、原数据库预取和原生stat策略；Lite进度提前覆盖真实扫描，退休会话不会再发完成提示，空工程 / 纯缓存也正常结束。四槽批次继续排入持久计数池，动态后续请求不丢失，3000文件进度累计不超过100%。

原生过期内存检查原来将true传给skipMarkDirty而非force，现修正为真正强制重算；真实JSON / SQLite验证正文统计写回和UUID保留，显式跳过启动stat的设置行为保留。两端仍有内存候选检查、原生后台精算与Lite等待精算等策略差异，未据此宣称整个启动控制器或全部缓存语义已经相同。

六文件237项回归通过，参数修正后最新原生 / 启动模块85项通过；共享Core / preview、Code完整编译、Lite完整类型和本批lint通过。实际源码 / 产物与证据见[第101节报告](code-lite-wordcount-startup-flow-2026-11-20.md)。无dev服务、串行BelowNormal、默认单worker，收尾项目Node / esbuild任务0，可用内存约13.56GB。未重跑完整SPA / 未改动Worker验证，无提交 / 部署 / APK或新增实际平台界面验收。更多缓存策略统一、其他平台API、独立Lite Editor / ANH Lite分发与实际跨平台验收继续，完整持续目标active。

## 102. 两端共用启动内存缓存策略与可调并发（2026-11-20）

Code原生和Portable现在实际共用 `readWordCountStartupCacheSettings` / `checkWordCountStartupMemoryCache`。原skip选项默认false，并行选项默认true，与Code配置声明一致；移除原生重复判断和不一致回退值，Lite接入同一设置及判断。共享准备将持久化来源预取与内存stat检查分为独立阶段，显式串行内存检查仍保留四路预取。

两端持久内存stat队列跨刷新保留真实I/O槽位；原任务队列可调整并发，下调不释放未结束的旧占用，上调能处理已排队项。过期缓存强制重算由原宿主和计数流程接续，原追踪器更新身份后JSON / SQLite写回保留UUID；skip只保留旧内存显示，不恢复已失效的旧持久字数，未放宽来源校验。mtime / size相同的内存仍遵循Code原规则，持久化来源另有SHA / Git检查。

六文件251项、共享Core / preview、Code完整编译、Lite完整类型及本批lint通过，源码与验证边界见[第102节报告](code-lite-wordcount-memory-policy-2026-11-20.md)。无dev服务、检查串行BelowNormal、默认单worker，收尾项目Node / esbuild任务0，可用内存约13.65GB。未重跑完整SPA / 未改动Worker验证，无提交 / 部署 / 新APK或新增实际平台界面验收。精算等待和重叠后台范围等调度差异、其他平台API、独立分发与实际跨平台验收继续，完整持续目标active。

## 103. 两端共用精算控制器并等待实际执行结束（2026-11-20）

Code 原生与 ANH Lite 复用的 Portable Provider 实际接入 Code 所属 `WordCountExactQueue`。原生删除独立精算方法，Portable 删除私有 Promise 链；估算转精算的合并、串行、失败保留与重试、完成回调由同一源码维护。文件队列新增按需分配的 `enqueueUntilSettled`：消费者退休仍立即拒绝，但上层调度等旧计数回调实际结束才释放精算槽位，避免普通四槽池有空位时跨代精算叠加。同键待执行强制项取消无需等待旧运行项。

两端保留原来源验证和 JSON / SQLite metadata、UUID / 历史写回，退休结果不发布。原生继续后台精算和祖先更新，Portable 继续等待本轮精算后完成最终保存 / 快照；尚未把两端完整 Provider 的界面时序统一。串行保证只针对估算转精算控制器及底层回调，不代表所有强制大文件或所有 I/O 的全局限制。

当前源码七文件258项回归通过，涵盖共享队列、真实 Code Provider 和两种原数据库；本次恢复后 Code 完整编译、Lite 完整类型及本批两端 lint 通过，零错误 / 警告，实际原生 / Portable 编译产物已核对。源码、验证边界和收尾证据见[第103节报告](code-lite-wordcount-exact-queue-2026-11-20.md)。两仓本批空白检查通过，收尾项目 Node / esbuild 任务0，可用内存约12.33GB。无 dev 服务，检查串行 BelowNormal；未重跑完整 SPA / 未改动 Worker 产物，无提交、部署、新 APK 或新增实际平台界面验收。重叠后台范围、其余平台 API、独立 Lite Editor / ANH Lite 分发及实际跨平台验收继续，完整持续目标 active。

## 104. 共用 Code 功能引导、完整内置文档和外链宿主（2026-11-21）

Code 原 `guidePage` / `docViewerPage` 改为调用同一 Code 所属 `portableGuidePages`，Lite 通过标准命令与 Webview / 序列化 API 注册。原 HTML、脚本、文档和图片直接打包复用，原目录漏列的 13 篇补齐，现共用全部84篇。释放仍写 `novel-helper/docs/` 和原图片子路径，确认前捕获工作区，读写之间拒绝退休与未保存覆盖，失败说明已写入数量；逐文件发布不等于整批原子事务。

Lite Editor 补标准 `env.openExternal`：Web 浏览器标签页，Android 本地插件调用系统 ACTION_VIEW；暂支持 HTTP / HTTPS / mailto / tel，其他协议返回 false。原生 Git 继续使用既有 JGit。通用 Webview 桥现在能处理内联 JSON 中的完整图片 URI，沿用原资源权限和字节预算，并把外链点击送交宿主。设置注册表支持原 `@ext:` 查询，按真实贡献所有者筛选，移除 / 替换后的相同 schema 也能刷新过滤结果。

相关五文件46项通过，实际Vite输出的84篇文档 / 42个原图片文件 / 18个图标逐字节核对通过；Code完整编译、共享preview、Lite完整类型和两端本批lint通过。Android新增插件使用真实SDK / Capacitor类库编译通过，尚未等同于新APK / 实际系统跳转验收。详细源码、失败修正与最终门禁见[第104节报告](code-lite-guide-pages-2026-11-21.md)。本批是功能引导和文档移植，不把Hello / 初始化向导的说明文章视为完整首页和向导控制器移植完成。其余平台API、独立分发和实际跨平台验收继续，完整目标active；无dev服务、检查串行BelowNormal，无提交 / 部署 / 新APK。

最终源码五文件46项和Vite资源验证复验通过，两仓本批diff --check及新增文件空白检查通过。收尾项目Node / esbuild任务0，七个Codex工具Node合计约37MB，可用内存约11.48GB；未留下本批检查进程。


## 105. Code / Lite 共用工作区初始化文件计划（2026-11-21）

原 Code 图形向导与 Lite 初始化服务实际调用同一 Code 所属 projectInitialization 模块：参数、默认路径、Markdown / JSON5 生成、原示例模板、忽略规则和补全计划由共享源维护。已有工程元数据 / 资源逐字节保留，伴随角色 Markdown 服从已有资源配置；修复单引号路径、查找键反斜杠、重复初始化空行及相同路径样例覆盖元数据的问题。新写入目标校验跨平台相对路径。

Lite 接入捕获工作区的 ANH 文件批次和现有写入事务，完整读取基线及脏文档参与检查；切换工作区的旧初始化不能更新新工程状态。Code 使用真实原生文件适配器、普通失败恢复、面板 / 工作区有效性检查；原向导 Git 改为无 shell 的参数调用，local 身份不再静默变 global。文件恢复不是 Git / 设置的整体事务，也不是断电原子保证。

相关5文件72项通过，包含真实Lite项目Store、原Code图形向导控制器、原生临时磁盘、便签 / 大纲，以及JSON / SQLite工程五种角色格式的标签创建回归。两端类型 / 编译与本批lint记录及明确范围见[第105节报告](code-lite-project-initialization-2026-11-21.md)。Lite仍使用已有初始化UI，完整Hello、原图形向导Webview / Git身份宿主和工程Markdown解析器尚未合并；不能据此声明完整工作区兼容或全部移植完成。无dev服务、检查串行BelowNormal / 单worker，无提交 / 部署 / 新APK，完整持续目标active。

## 106. 共用原版图形初始化向导与跨平台 Git 身份（2026-11-21）

Code / Lite 实际调用 Code 所属原图形向导控制器、原 HTML / JS、原标准命令、消息协议与视图恢复。Lite 欢迎页删除独立表单，改为执行原命令；宿主提供捕获工作区的文件批次、注释设置写入与刷新。重复执行、关闭 / 切换工作区、退休状态发布和脏配置得到保护，原工程配置 / UUID / 未知字段继续保留。

Android 身份读写 / 初始化 / 提交使用真实 JGit；Web 使用真实授权目录的 isomorphic-git；Code / Node 使用原生 CLI。global 选项分别标明设备应用范围和当前浏览器范围，local 写原 `.git/config`，后续普通提交沿用配置作者。初始提交要求有效身份、有仓库和实际变更。Web 状态 / 自动暂存改读真实未合并索引，Android / Code 同样在暂存前拦截冲突，避免误把冲突标记为已解决。

相关10文件67项测试通过，包含实际原页面表单消息、真实 Lite Webview 宿主初始化 / 原生提交、Web 真实合并冲突与原生 CLI 冲突的索引 / 正文 / refs 保留。共享Core / preview、两端完整类型及本批lint、真实原资源 Vite 打包验证和 Android 插件真实类库编译完成；详见[第106节报告](code-lite-project-wizard-2026-11-21.md)。小型Vite构建额外发现并修复原生适配器阻断Web打包的named import，不能将休眠的Node分支打包视为浏览器可运行CLI。

本批无dev服务、串行BelowNormal / 单worker，无完整SPA / APK构建、提交或部署。Git / 文件 / 设置是独立阶段，不是总事务。完整Hello首页、工程Markdown解析进一步共用、其余平台API、独立Lite Editor / ANH Lite分发与实际跨平台验收继续；完整目标保持active。

第106节最终源码复验、两端全量类型 / 编译、两端本批lint零错误 / 警告、共享产物、原资源Vite验证及本批diff检查通过。`.wizard-process-final.log` 确认项目Node / esbuild任务0个，七个工具Node驻留共35.4MB，可用内存约12.05GB。失败测试临时目录的删除被自动规则拦截并保留，详情见报告；未影响工程文件或最终测试结果。


## 107. 共用原版 Hello 首页与创建后的工作区接续（2026-11-21）

Code / Lite 实际调用同一 Code 所属 Hello 控制器，直接打包原 HTML / JS / 推荐列表和图标；原首次设置、启动开关、命令、最近工作区与视图恢复保留。Lite Editor 负责目录能力、平台授权、未保存保护及宿主打开，ANH Lite 负责连接项目状态和既有 Git 后端。创建标记跨扩展上下文持久化，自动打开原图形向导；打开失败清除对应标记。工程仍使用原文件结构。

首页状态刷新串行合并，30个连续请求只产生当前和最终两轮查询，关闭丢弃排队任务。真实Lite宿主的创建后接续、原脚本执行及完整工作区等7文件209项通过；测试采用真实Monaco URI，修正Windows路径断言。最终原页面和目录14项、本批两端lint零错误/警告、Code编译、Lite全量类型与实际Vite原资源字节核对通过。详见[第107节报告](code-lite-hello-page-2026-11-21.md)。

没有启动dev服务，重型检查串行BelowNormal、单worker、类型/lint堆上限2GB，无提交/部署/新APK。尚需继续工程Markdown解析共享、其余平台API、独立分发及实际Android/Code Extension Host跨平台验收；完整目标保持active。


## 108. 共用工程 Markdown 元数据及有效关键词读取（2026-11-21）

Code 原 ProjectConfigManager 与项目关键词服务、Lite项目状态和资源发现均改用 Code 所属共享解析模块，字段定义 / 别名 / 关键词正规化也实际共用。Lite删除独立章节表和日期回退。按Code原规则处理最后非空元数据别名、标签注释 / 标点、CRLF和无效时间；有效资源关键词维持Code原标准章节优先及空章节覆盖，避免展示相同但实际加载不同。读取保留原UUID和源文件字节，不创建Lite专用工程格式。

8文件77项通过；从Git HEAD取出旧Code独立实现，512组元数据、162组有效关键词对照全部一致。共享Core/preview、Code全量编译、Lite全量类型、本批两端lint及独立浏览器ESM产物实际执行通过。详见[第108节报告](code-lite-project-markdown-2026-11-21.md)。检查串行BelowNormal、单worker、类型/lint堆上限2GB，无dev服务、提交/部署/新APK。JSON5运行时解析及默认索引键进一步共用、其余平台API、独立分发和实际跨平台验收继续，完整目标active。

## 109. 共用项目 JSON5 运行时及默认角色查找键（2026-11-21）

Code原生JSON5加载器、关键词读取和Lite解析 / 实际资源发现调用同一Code所属共享实现。路径、查找键别名、Unicode去重、发现优先级、includes / excludes和关键词规则统一；未知字段保留，读取不写原文。修复当前工程扩展查找键错误依赖上一个工作区全局前缀的冷启动问题。Lite渲染器补回已知发现字段并保留字符串反斜杠；不据此宣称通用无损编辑或原项目设置UI已移植。

11文件112项、648组有明确当前前缀条件的旧Code独立对照、最终18项、共享CJS / ESM、两端全量编译 / 类型、本批lint和实际浏览器独立ESM执行通过。详情和宿主无效文件策略边界见[第109节报告](code-lite-project-json5-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、提交 / 部署 / 新APK。原项目设置页、其余平台API、独立分发和实际跨平台验收继续，完整目标active。

## 110. 共用原版项目设置与保留自定义内容的保存流程（2026-11-21）

Code原项目设置拆为同一Code所属HTML / 脚本、消息控制器和文件模型，原生与Lite实际调用。原命令 `andrea.openProjectSettings`、视图类型及两份工程文件路径保留；Lite通过已有标准Webview / 文档API和工作区文件事务接入，不建独立设置格式。重复执行命令只显示现有表单，支持原视图恢复。

保存捕获原文件基线，拒绝脏缓冲区 / 外部修改 / 退休会话和损坏JSON5。沿用Code CST更新器保留未知JSON5字段 / 注释和未变语法，Markdown保留未知 / 未编辑章节；原UUID和创建时间接续，缺失身份首次保存后稳定。原生普通失败恢复与Lite事务均验证全部输入，不等于断电原子写入或跨宿主全局锁。

相关8文件256项、最终原页面18项、共享CJS / ESM、Code全量编译 / Lite全量类型、两端本批lint和独立浏览器产物执行通过。真实Lite页面保存后由Code原生管理器读取同一工程，原文 / 身份及真实脏缓冲区保护得到验证。详见[第110节报告](code-lite-project-settings-2026-11-21.md)。无dev服务、检查串行BelowNormal / 单worker / 2GB堆，无提交 / 部署 / 完整SPA或新APK；其余平台API、独立分发和实际跨平台验收继续，完整目标active。

## 111. ANH Lite 自身入口及可清理的扩展生命周期（2026-11-21）

ANH 功能适配、宿主命令、菜单与编辑器注册从 Quasar 启动文件移入 ANH Lite 普通 activate / deactivate 入口，继续调用 Code 原 portable 业务源码。Code 生成的原清单 / 配置 / 片段保留；Lite Editor 提供通用的工作区串行重载与扩展资源回收，不建立新的工程格式。这里只落实捆绑扩展的边界，并未完成独立扩展包分发。

失败激活也等待异步模块停用，然后逆序释放原宿主资源；命令或第二个时间线编辑器注册冲突时回收先前注册，外部已有资源保留。原 Code 导航停用失败也继续收尾写作统计。连续工作区切换合并，离开又返回同一根也退休旧 Hello 启动，卸载禁止重新激活。

最终3文件191项通过，覆盖完整真实工作区、两次完整入口加载 / 卸载、局部失败恢复、异步清理顺序及切换期间退休；Code全量编译、Lite全量类型和两端本批lint通过。详见[第111节报告](code-lite-extension-entry-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署；其他平台API、独立分发和实际跨平台验收继续，完整目标active。

## 112. 共用跟随 / 固定大纲和标准分屏命令（2026-11-21）

Code 原生与 ANH Lite 实际共用 Code 所属大纲 FileSystemProvider 和命令控制器，保留原双大纲、选择 / 重定向 / 刷新命令、别名家族、`?rel=` 地址、模板和物理目录。Lite 仅接入既有文件事务，便签树也改用有效 Code 配置；真实原生控制器创建自定义路径大纲后由 Lite 编辑同一文件。

脏别名固定旧目标，保存拒绝外部变化 / 其他脏缓冲区 / 过期目标和退休工作区；目标刷新与保存串行，旧文档确认新内容后才允许写新目标。修复提供器保存嵌套工作区锁死锁、通用监听器固定 glob 前缀漏扫描，以及旧查询地址被识别为目录；真实物理变化可刷新清洁固定大纲，并保留未保存文字。

Lite Editor 补齐内置 `vscode.open` 和显式第一至第九列的建组语义，分屏 / 空间焦点 / 合并命令移入通用服务；共享 Code 双大纲命令直接调用标准接口。最终10文件258项、Code全量编译、Lite全量类型、本批两端lint、实际浏览器ESM执行和空白检查通过，详情见[第112节报告](code-lite-following-outlines-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、提交 / 部署或新APK。

Code 跟随命令与资源树的非Markdown历史命名差异仍保留；修改大纲根需重载，Lite 不接受授权工作区之外的根。原生普通冲突检查不等于断电原子写入或跨宿主锁；实际Android / Extension Host界面验收、独立分发及其他平台API继续，完整目标active。

## 113. 共用原便签 / 大纲四树与每日计划命名（2026-11-21）

Code 原生和 ANH Lite 实际使用同一 Code 所属 `NotesItem` / `NotesTreeProvider`，原独立树类和 Lite 手写递归侧栏移除。保留四个视图 ID、菜单上下文、条目命令、目录 / 中文排序、跟随源与忽略规则；按层读取和稳定身份进入通用 TreeView。每日计划沿用文件名 → date 文本 → 本地 mtime 日期优先级、月份分组和原关闭分组选项。

两端共用便签重命名、删除和计划命名流程；Lite 通过既有文件事务接通原菜单的新建 / 源文档 / 定位操作，手机便签看板保留原存储。修复 Windows 盘符大小写导致重命名后脏文档漏判；弹窗期间外部修改和同根往返会话退休均拒绝写入。Lite 创建原计划与 `layout.json` 当前选中项纳入普通失败恢复事务，保留重名文件 / 目录、未知布局字段及损坏原文。

最终8文件271项、Code全量编译、Lite全量类型、本批两端lint、实际浏览器ESM执行及空白检查通过，详见[第113节报告](code-lite-notes-trees-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署。Lite跟随大纲元数据tooltip、尚未统一的原生操作适配、实际Android / Extension Host界面和独立分发继续，完整目标active。

## 114. 共用跟随大纲元数据提示（2026-11-21）

Code 原生 / ANH Lite 复用同一 Code 所属提示生成函数；原生独立格式化实现移除，Lite 通过已有数据库层读取原 JSON / SQLite 的 UUID、字数、大小和更新时间。保留原单位选择、零值回退、万 / k / 千小数、中文时间、字段顺序和 Markdown 转义。物理大纲缺失时不采用残留大纲元数据，损坏数据库明确显示读取错误；只读操作不创建数据库或改写工程。

共享 TreeDataProvider 的异步 getTreeItem 进入 Lite Editor 已有通用 TreeView / Markdown 提示。每次刷新共用一个只读快照，配置 / 文件 / Git 同步刷新后失效，工作区退休与刷新前的异步结果不回写。大纲根使用 Code 的空值默认、反斜杠和前导斜杠规则。

相关9文件297项、两端全量类型 / 编译、本批两端lint和实际浏览器ESM执行通过，覆盖原Code两种后端播种、实际TreeView显示和工程字节保真，详见[第114节报告](code-lite-outline-metadata-2026-11-21.md)。所有检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署；其他原生操作适配、平台API、Android / Extension Host界面及独立分发继续，完整目标active。

## 115. 共用跟随大纲创建 / 打开 / 定位控制器（2026-11-21）

Code 原生便签树与 ANH Lite 使用同一 Code 所属跟随大纲操作源码，原生独立目标推断、新章节 / 目录和定位实现移除。Lite 使用原直接虚拟大纲地址，新建后只打开大纲；原模板、非 Markdown 历史命名、资源菜单创建确认及 package / writing 定位优先顺序保留。平台适配器负责物理创建 / 事务和已有提供器跟随，旧独立物理大纲创建桥移除。

确认期间源删除、同根往返、设置变化或扩展卸载不继续写入旧目标；已有正文 / 大纲保留。Lite Editor 通用 TreeView 按稳定 ID 定位重新生成的元素与未展开父链，事件仍返回实际加载元素；异步 getTreeItem 期间刷新则丢弃旧定位。

最终9文件308项、两端全量类型 / 编译、本批两端lint和实际浏览器ESM执行通过，包含实际Code原生适配器与Lite在真实工程中使用同一提供器验证原模板，详见[第115节报告](code-lite-tracked-outline-actions-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署。正文和大纲是相继的创建操作；通用资源管理器兜底API、更多平台适配、真机 / Extension Host界面及独立分发继续，完整目标active。

## 116. 标准 revealInExplorer 与文件树宿主（2026-11-21）

Lite Editor 实现原标准命令的查询、执行及重复注册保护，Code 共用大纲定位控制器可直接回退到通用文件树。现有汉堡侧栏按程序请求展开，文件树展开祖先、选中 / 聚焦 / 滚动目标；定位不打开或修改正文。未加载新文件先刷新树，缺项 / 虚拟 / 越界资源与不可用的视图明确失败。

捕获实际工作区根、身份及视图注册归属，异步目录读取 / 树刷新 / DOM 更新中的旧请求因同根往返、卸载或较新请求永久失效。Windows / UNC 按大小写无关匹配后采用实际名称，Android / 浏览器路径保留大小写；字面百分号文件名不二次解码。单根 / 工程文件及原数据库格式不变。

最终相关6文件302项回归、Lite全量类型及本批lint通过，含真实临时工程、实际Code共用定位流程和Naive UI树DOM执行，详见[第116节报告](code-lite-explorer-reveal-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署。真机 / 真实浏览器几何滚动、其他平台API及独立分发继续，完整目标active。

## 117. 共用原打开方式命令与标准编辑器选择（2026-11-21）

Code原`AndreaNovelHelper.openWith`直接进入portable ANH入口，原生注册继续复用同一文件；删除Node路径依赖，使用标准活动TabGroups解析自定义标签。Lite Editor实现`explorer.openWith`，按实际注册表和显式模式列出兼容编辑器，通过原通用文档 / 分组流程打开。文件树右键 / 长按和命令面板使用标准入口，无新增ANH私有打开协议。

选择期间固定原编辑器组和标签，支持超过9组，切换其他分屏不改变提交目标；保留未保存缓冲和其他标签模式。取消不创建标签，根往返、身份变化、关闭组 / 原标签及所选provider卸载拒绝旧操作。预读文档不会显示为已打开编辑器；图片 / PDF查看器按真实FsEntry准备媒体URL，退休后不发布。原生回退在取消时停止，真实文件错误不弹替代菜单。

6文件318项回归及最终13项专项、两端全量类型 / 编译、本批lint和原Code模块浏览器ESM实际执行通过，详见[第117节报告](code-lite-open-with-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，收尾项目Node / esbuild为0；无dev服务、完整SPA / APK构建、提交或部署。原文件 / 数据库格式不变，系统外部打开、真机 / 真实图形组件验收、其余API及独立分发仍按平台边界继续，完整目标active。

## 118. 共用原文件定位命令与角色源查询（2026-11-21）

Code原`andrea.openFileAt`移除原生Hover / 主扩展依赖，直接进入portable ANH入口；原生适配器和Lite导航服务分别供给现有角色命中，实际共用命令及原定义定位器。修复位置参数解析，保留旧数组 / 对象 / JSON格式、零起点、缺省行列和源文件首行回退。精确位置读取当前TextDocument，包含未保存内容；JSON5、Markdown、TXT、CSV、TOML与旧OJSON5对象映射可打开原文件。

显式无效参数不跳转其他角色；源文档 / 光标变化、工作区切换、卸载或新请求退休旧定位。范围按实际文档夹取，取消后不继续修改选择与滚动。命令不改写工程、角色库或原JSON / SQLite格式，无新增ANH私有文件打开API。

相关5文件363项回归、补齐回退后最终42项专项、原生7项、两端全量类型 / 编译与浏览器ESM实际执行通过；本批源码lint零警告，`activate.ts`的58条既有警告经本批接线还原对照确认不变。详见[第118节报告](code-lite-role-source-command-2026-11-21.md)。检查仍串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署；对象映射精确字段定位、真机 / Extension Host界面、其他平台API与独立分发继续，完整目标active。

## 119. 共用角色树源文件打开与同步工作区事件（2026-11-21）

Code原生全部角色树、文章角色树和Lite使用同一Code角色源命令实现，移除三处独立打开 / 字符串搜索流程。Lite实际遵循原默认启用的JSON5角色管理器偏好；图形失败回退文本，树预览、原大文件前8KiB搜索范围、旧显式源文件命令和参数格式保留。现从当前TextDocument调用原定义定位器，保留脏文字与原源文件字节；旧`andrea.openRoleSource`也进入portable入口。

实际工程测试发现标准工作区事件漏掉同tick目录往返及身份切换，Lite Editor改为同步报告根 / 身份变化。通用`vscode.openWith`在动态导入前、读取后及返回前验证已捕获作用域，`showTextDocument`在开标签前与等待视图时检查；文本、图形和直接标准API的旧请求均被拒绝。没有新增ANH私有打开协议或工程格式。

最终相关7文件410项、原生4文件16项、两端全量类型 / 编译、共享Core构建、本批两端源码lint和浏览器ESM实际执行通过，详见[第119节报告](code-lite-role-tree-source-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署。对象映射精确位置、复杂格式定位增强、实际Android / Extension Host界面、其他平台API与独立分发继续，完整目标active。

## 120. 复杂角色库声明定位与原 JSON5 字面量兼容（2026-11-21）

Code 原生与 ANH Lite 继续使用 Code 所属同一定位入口；对象映射键、根 / 嵌套容器和原全部子角色键现在按真实角色加载规则定位，不再误选元数据 `name` / 别名。复用已有 JSON5 语法树，并由只读源位置适配层使用原 `json5` 校验 / 解码字面量，补齐依赖缺失的转义标识符、保留字属性、单引号内双引号、特殊转义及 `.5` / `1.` 支持，映射回原 UTF-16 位置。

CSV / TSV 定位复用原表格扫描器及表头规则，支持中文名称列、任意列序、重复名称列、无表头首列和带引号多行文字；不把描述 / 别名列当定义。实际临时工程验证原角色导航和两种源命令使用脏文档位置，百分号路径、未知字段、磁盘原库 / 项目配置保持不变。读取 / 发现政策和两种数据库格式未改动；不完整 JSON 和被截断的大文件片段不猜结构，树仍打开且保留选择，显式源命令沿用首行回退。

最终 Lite 五文件366项、原生三文件70项、两端全量类型 / 编译、共享Core构建、源码lint及浏览器模块打包执行通过，详见[第120节报告](code-lite-role-definition-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署。实际跨平台界面验收、其他API与独立分发继续，完整目标active。

## 121. 原 JSON5 字面量无损编辑与两端实际保存（2026-11-21）

修复原库能由 `json5` 加载、图形保存却因已有具体语法树依赖的合法语法缺口失败的问题。Code 所属适配器优先保留原解析路径；必要时复用临时字面量规范化及公开节点构造器，恢复原 token 后交给原修改算法。Code / Lite 角色卡、关系图、时间线和项目设置共用该入口，没有第二套 Lite 工程格式或依赖补丁。

转义字段名、单引号内双引号、特殊转义和数字写法均可编辑；未知字段、原注释、BOM / CRLF及未变更字面量保持。真实 JSON / SQLite 工程与 JSON5 / OJSON5 组合验证角色会话的脏缓冲、撤销、过期拒绝及保存，关系图 / 时间线和项目设置覆盖实际消息工作流。

Code 三文件87项、Lite六文件最终唯一326项、两端完整编译 / 类型、共享Core构建及本批lint通过；实际Code模型单个浏览器ESM打包执行通过，详见[第121节报告](code-lite-json5-editing-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署。实际跨平台界面、其他平台API与独立扩展分发继续，完整目标active。

## 122. 复杂角色源身份与 UUID 写回一致性（2026-11-21）

Code 原加载器与两端共用 UUID 写回现在使用同一根容器选择及映射投影。原根对象映射的字符串 / 数字 / 布尔 / null / 数组值按键定位角色，嵌套空 / 非字符串名称沿用原全部11种子容器回退；普通字符串值、被覆盖的名称和原容器之外的元数据不再被误匹配。原对象只变更UUID，目标标量 / 数组必要时具体化为原格式对象，其他节点保留原字面量与注释；重复声明和矛盾UUID请求拒绝。

Lite真实工程通过原添加角色追踪命令写回、重载并验证同一身份，保留原事务、脏缓冲保护、追踪文件及两种数据库协议；没有新Lite角色格式。Code三文件103项、Lite六文件302项通过，详见[第122节报告](code-lite-role-uuid-sources-2026-11-21.md)。检查仍串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署。其他角色图形编辑、平台API、独立分发与实际跨平台界面验收继续，完整目标active。

最终两端全量类型 / 编译、共享Core构建、本批两端lint及实际Code模型浏览器ESM执行通过。收尾项目Node / esbuild为0，工具Node驻留约51.5MB，可用物理内存约11.6GB；未启动后台开发服务。

## 123. 角色卡视图与原源库名称接续（2026-11-21）

Code原生 / Lite共用的角色卡会话直接使用原读取器同一根源选择和映射投影。根映射字符串按键命名，嵌套空白名称按原11种子容器回退，无效根显式名称不再产生额外角色卡；给原字符串角色补描述不再把字符串值误写为另一个角色名。真实原始节点继续负责保存，未知字段、注释和字面量不从展示投影重建。

原数字 / 布尔 / null / 数组映射保留既有图形编辑保护，重复值删除后其他卡片ID稳定；原字段别名 / 样式编辑语义保留。原生四文件60项、Lite六文件305项通过，包括原生保存协议、实际Lite缓冲 / 撤销 / 显式保存及重载，详见[第123节报告](code-lite-role-card-sources-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署；其余角色功能、其他平台API、独立分发和实际跨平台界面验收继续，完整目标active。

最终两端全量类型 / 编译、共享Core构建、本批lint和实际Code模型浏览器ESM执行通过；收尾项目Node / esbuild为0，工具Node驻留约51.5MB，可用物理内存约11.53GB。

## 124. Code 全局角色面板、原始数据编辑与平台宿主（2026-11-21）

Lite 注册原 `andrea.openGlobalRolePanel` 命令和 `andrea.globalRolePanel` serializer，直接挂载 Code 原 Vue 页面；Code 原生也转为使用同一 portable 控制器。搜索 / 筛选 / 收藏 / 分页 / 详情 / Markdown / 图片 / 源文件及 Raw 编辑使用既有角色库及原工程源文件，可序列化自定义字段保留，未产生 Lite 专属角色或数据库格式。原页面单独构建为共享包资源，现有扩展资源提供器按权限交付 JS/CSS。

Raw 保存采用加载原文、请求编号和宿主原有事务，阻止脏缓冲、外部修改、任意路径、已移除角色源、未完成加载、并行保存、关闭 / 卸载与工作区离开后返回的旧写入；保存期间的文件事件在写入后比较实际内容，删除后重建不会替换已加载草稿。原页面修复完整快照的字段删除、无UUID选中、过滤清空 / 偏好保存和监听清理，加入同页图片预览及手机宽度布局。

专项26项通过：共享协议 / 实际单页构建产物19项、原生真实文件适配5项、真实Lite工程2项；专项命令另有273个原工作区用例未运行，未称作完整回归。真实Lite工程验证原 `.ojson5`、本地SVG、实际JS/CSS资源路由、原文保存后由Code解析及脏缓冲 / 过期排队写入保护。详见[第124节报告](code-lite-global-role-panel-2026-11-21.md)。未修改或另建两种数据库，没有Android真机、原生Extension Host UI或完整浏览器布局验收结论；其他平台API、独立分发和完整移植目标继续active。

最终Code全量编译、Lite全量类型、原页面定向类型、共享控制器ESM / 单页构建及本批Code / 页面 / Lite lint通过。检查全部串行BelowNormal / 单worker / 2GB堆，无dev服务或完整SPA / APK构建。09:01收尾项目Node / esbuild为0，工具Node7个约51.7MB，系统可用内存11.28GB。


## 125. Code 增强编辑器设置、原页面与标准配置持久化（2026-11-21）

Lite 注册原 `andrea.openEditorSettingsEnhanced` 命令和 `editorSettingsEnhanced` serializer，直接使用 Code 原 Vue 页面；原生标签页 / 编辑器设置侧栏与 Lite 共用原 schema / 快速键表 / 分组 / 消息提供器。上下文读取真实 manifest，类别名表共用，命令标题来自 Code 原清单。工作区继承全局设置并保留 false / 0 / null，仍通过标准配置API保存到 `.vscode/settings.json` 或设备用户设置。

设置写入串行并固定作用域，批次先校验已知配置的类型 / 枚举 / 范围；Lite 写入队列和事务提交重新检查会话，保护脏的 settings.json，刷新干净缓冲。原页面使用标准iframe桥、先监听再请求、成功后更新比较基线、保留保存中后续输入、忽略过期作用域 / 保存回执并清理监听。手机类别栏可折叠，桌面保持可见。详见[第125批报告](code-lite-editor-settings-2026-11-21.md)。

专项18项及配置 / 注册表回归19项通过，专项另有275个原工作区用例未运行。原页面定向构建、类型检查、Code全量编译 / 共享构建、Lite全量类型和本批lint采用串行BelowNormal / 单worker / 2GB堆。完整图形快速设置 / 向导、其他平台API、独立分发与实际跨平台界面验收继续；未据此宣称两种数据库新增验证，完整目标active。

09:32收尾项目Node / esbuild为0，Codex工具Node约51.6MB，可用物理内存10.93GB；本批验证已结束。

## 126. 原图形快速设置、全部设置和首次设置向导（2026-11-21）

ANH Lite 直接使用 Code 原快速 / 全部设置 Vue 页面、复杂数组编辑与各类预览，以及原场景 / 模块 / 检查 / 暂存 / 保存向导。Code 原生与 Lite 共用设置页控制器、原命令和 serializer、首次 / 版本提示键、128项快速键表及真实清单 schema；新增全部设置命令也由 Code 原清单交付。Lite Editor 提供标准主题命令，ANH 字体管理使用原命令；Lite 语言按钮说明当前仅支持简体中文。

工作区设置继续使用 Code `.vscode/settings.json`，全局设置保留在设备用户配置；嵌套值、继承、JSONC 注释 / 未知数据 / 语言覆盖保留。标准 iframe 桥、请求 / 作用域关联、失败草稿、纯暂存放弃、模型请求取消、侧栏重建退休和真实队列的脏缓冲 / 工作区保护接通。多键逐项保存，不承诺原子提交。手机宽度下原页面按钮和向导操作区可换行。

最终相关5文件60项通过，另269个工作区用例未运行；两端完整编译 / 类型、共享Core / preview构建、原页面定向构建 / 类型和本批两端lint通过。详见[第126节报告](code-lite-quick-settings-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK构建、提交或部署；本批未新增两种数据库验收，Android / Extension Host实际界面、其余平台API及独立分发继续，完整目标active。

10:06收尾项目Node / esbuild为0，工具Node驻留54.9 MB，可用内存10.92 GB；本批检查已结束。


## 127. 原版创作工作台、13种独立组件与两种数据库投影（2026-11-21）

ANH Lite 普通入口直接使用 Code 原主工作台 / 独立组件页面；两端共用命令、14个 serializer、单例、文件模型、计划 / 年计划迁移及实时数据投影。原任务列表、甘特图、象限、计划、计时器与更新记录复用原组件。仍使用原 layout.json、tasks.json5、plan/*.md 与 year-plan/*.json，保留 JSON5 注释 / 字面量 / 扩展数据及未知布局字段；只写本次修改的字段。

保存回执关联、草稿保护、失败重试、计划创建排队、外部源 / 脏文档保护和工作区退休接通；两端在创建目录后再次检查再写文件。手机宽度纵向显示，不重写桌面窗口坐标。JSON / SQLite 快照进入同一原版投影，跨日使用共用统计函数在内存重建，实际测试比较整个数据库目录字节不变。

相关6文件49项通过，包括真实 Lite 数据库 / Webview / Monaco、原生真实磁盘、实际构建页面及扩展卸载 / 重载；另274个工作区用例未运行。两端完整类型 / 编译、共享Core / preview、原页面定向构建 / 类型和本批lint通过。详见[第127节报告](code-lite-writing-dashboard-2026-11-21.md)。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署；其余API、旧辅助读写路径统一、独立分发和跨平台实机验收继续，完整目标active。

12:58收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留54.9 MB，可用物理内存10.23 GB；本批检查已结束。

## 128. 日计划树与统计辅助入口统一原工作台（2026-11-21）

ANH 的原工作台页面和侧栏日计划创建共用同一平台宿主及 Code 原文件模型。删除统计入口里独立的任务 / 日计划 / 年计划表单和状态库，按钮直接调用 Code 原组件命令；通用服务只重新导出纯格式函数。查看统计不再依赖任务 / 布局先加载成功。

真实工作区验证旧计划迁移、原模型重载、未知布局 / 桌面窗口字段、脏缓冲保护、干净文档刷新、普通写入故障回滚和工作区退休。相关4文件64项通过，另250个工作区用例未运行；Lite完整类型、本批lint和相关空白检查通过。详见[第128批报告](code-lite-dashboard-unification-2026-11-21.md)。两种数据库宿主逻辑原样提取，无新增格式；本批未重复原生编译或页面构建，亦未增加实机界面验收。检查继续串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署；原完整统计界面、其余API、独立分发及实机接续继续，完整目标active。

## 129. 原写作统计页、共用投影与实时会话（2026-11-21）

原 `AndreaNovelHelper.openTimeStats` / `timeStatsDashboard` 恢复协议在两端实际使用同一控制器和数据投影，Lite 直接交付 Code 原 HTML / JS / 图表库。小时 / 15分钟、7天 / 月度 / 年度、原组件排序 / 隐藏 / 颜色偏好沿用原页面，偏好兼容旧 localStorage 并通过标准 Webview 状态保存。会话时钟来自现有 portable 控制器；旧日期汇总只在内存重建。补齐慢请求合并、回执关联、后台停止轮询、失败重试、卸载和工作区退休；修复原生汇总读取期间已结束会话被重复叠加的竞态。

相关5文件74项通过，覆盖真实原生 / Lite JSON与SQLite、整个数据库目录字节不变、实际脚本资源、原页面脚本、会话和扩展生命周期；另277个工作区用例未运行。两端完整编译 / 类型、共享Core / preview、本批lint及语法 / 空白检查通过。详见[第129批报告](code-lite-time-stats-2026-11-21.md)。脚本测试的Chart替身不代表真实Canvas验收，CSV移植、其余API、独立分发和实机接续继续；检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署，完整目标active。

## 130. 原写作统计 CSV 导出与两种数据库（2026-11-21）

Code 原生和 Lite 共用 Code 所属的原 CSV 命令、选择流程、七列序列化和冲突后缀规则；保持原导出目录，修正 Windows 路径 / 引号转义。原生通过现有异步元数据接口和 `wx` 创建文件，Lite 使用原数据库快照、工作区队列及文件事务。源文件在弹窗前捕获；取消、重复提示、脏输出、工作区往返、卸载、读写失败和并发创建得到保护。CSV 导出已落库统计，实时会话叠加仅用于统计页。

相关6文件95项通过，另277项工作区用例未运行；验证真实原生 / Lite JSON与SQLite、整个Lite数据库目录字节不变、实际QuickPick、目录 / 文件 / 未保存缓冲冲突、部分写入恢复与外来内容保留。详见[第130批报告](code-lite-time-stats-export-2026-11-21.md)。Lite文件事务依旧采用乐观检查，不宣称与原生独占创建相同的跨进程原子能力。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署；其余API、独立分发和跨设备实机验收继续，完整目标active。

本批共享Core主模块 / preview构建、两端完整类型、本批两端lint和相关空白检查通过。14:08收尾项目 / 非Codex Node及esbuild为0，工具Node驻留51.4 MB，可用内存11.59 GB；全部检查进程已退出。

## 131. 原角色关系图谱的共用控制器与标准标签页（2026-11-21）

原生Code与Lite实际共用Code所属的图谱命令 / serializer / 面板生命周期及消息控制器。Lite正式入口改用原视图类型的标准Webview标签页，移除独立弹窗贡献；再次执行原命令刷新并保持用户选择的分屏。继续使用Code原Vue图谱、数据提供器、复杂角色 / 关系解析及源文档API；前后端图谱类型统一且保留原导出位置。

慢读取合并、请求关联、源文件白名单、刷新 / 退休 / 关闭保护、失败清理和标准Webview偏好接通。相关6文件55项通过，工作区另286项未运行；包含实际原生适配器、实际构建页面、真实Lite原角色库 / 关系画布、分屏接续和源文件字节不变。共享Core / preview、原页面定向构建 / 类型、两端完整类型及本批三处lint通过。详见[第131批报告](code-lite-role-graph-tab-2026-11-21.md)。本批不改变两种数据库；真实WebGL、Android触控 / Extension Host界面、其余API与独立分发继续，完整目标active。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

本批相关空白检查通过；14:37收尾项目 / 非Codex Node及esbuild为0，工具Node驻留47.6 MB，可用内存11.38 GB，全部检查进程已退出。

## 132. 原角色引用气泡图的数据层与公共命令（2026-11-21）

Code原生和ANH Lite实际共用Code所属数据提供器和五个原公共命令。角色键 / 原元数据 / 中文标题 / JSON字段、章节顺序与引用总数语义保留，完整数据集只遍历一次实际字数树；原生移除私有字段读取，前后端直接共用原类型。Lite读取现有角色导航服务的原索引，接续JSON / SQLite与未保存正文，不新增格式；只取时间线跳过角色索引扫描。工作区往返 / 卸载拒绝旧结果，补齐导出、监听与注册失败清理。

相关3文件38项通过，工作区另281项未运行；包含真实两种数据库引用与原生数据适配器、原JSON文档导出及实际扩展生命周期。Core / preview、两端完整类型、原气泡图定向类型及本批Lite / schema lint通过；Code新模块lint无警告，范围内旧activate.ts保留58个样式警告、0错误。详见[第132批报告](code-lite-circle-packing-data-2026-11-21.md)。Lite的原气泡图页面入口 / 消息生命周期及图形偏好仍待移植，不宣称完成界面或新增实机验收；完整目标active。检查继续串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

15:04收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留47.5 MB，可用物理内存11.65 GB；全部检查进程已退出。相关跟踪及新增文件空白检查通过，证据见父目录 `.circle-packing-process-final.log`。

## 133. 原角色引用热力图页面与标准标签页（2026-11-21）

Lite正式接入Code原CirclePackingPage、原D3气泡 / ECharts章节趋势和设置组件；两端共用原打开命令 / roleHeatmap恢复类型、标准面板生命周期及消息控制器，保留用户分屏。补齐原页面快速响应监听、编号 / 合并 / 失败重试 / 卸载、原偏好的标准Webview状态及旧localStorage兼容、原Save As真实回执；删除原生示例数据和任意命令中转。公共命令仍保持原未命名JSON文档导出，角色库和数据库格式不变。

5文件54项通过，工作区另281项未运行；实际构建原页面生成SVG气泡，真实JSON / SQLite工程验证标准标签页、原资源字节、分屏、原引用及保存输入框导出的JSON，源角色库 / 跟踪数据库文件字节不变。共享Core / preview、页面定向构建 / 类型、两端完整类型和三处本批lint通过。详见[第133批报告](code-lite-heatmap-page-2026-11-21.md)。实际页面测试关闭Canvas趋势，未新增浏览器几何 / Android真机或Extension Host手动验收；其余API、独立分发及实机接续继续，完整目标active。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

15:27收尾项目 / 其他非Codex Node或esbuild为0，工具Node驻留46.7 MB，可用物理内存9.96 GB；全部检查进程已退出。相关跟踪与新增文件空白检查通过，进程证据见父目录 `.heatmap-process-final.log`。


## 134. 原当前文章角色双视图与共享绑定（2026-11-21）

Lite接入Code原docRolesExplorerView，与现有侧栏共用原文章角色模型、Provider和Code所属标准TreeView绑定；Code原生Explorer移除约496行重复实现。原两个展开状态键、独立ID、特殊分组、平铺旧角色状态 / 颜色设置、复杂嵌套字段和定义打开命令得到保留，两个视图读取同一有效正文与模型快照。富文本 / 分屏 / 批注源接续、旧文档事件、工作区退休与绑定注册失败清理接通，原刷新按钮支持新增视图。

3文件35项通过，另285项工作区用例未运行；实际原生适配器和Lite工作区宿主、共享模型读取次数、状态恢复、源角色库字节不变及完整扩展生命周期得到验证。Code / Lite完整类型、共享preview ESM构建和本批两端lint通过。详见[第134批报告](code-lite-document-roles-views-2026-11-21.md)。本批不改变数据库，没有新增浏览器界面 / Android真机 / Extension Host手工验收；其余API、独立分发及实机接续继续，完整目标active。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

## 135. 原姓名生成命令与完整角色向导（2026-11-21）

Lite通过共享Core标准包入口接入五个原姓名生成命令；原生Code / Lite共用原界面、选择、翻译、详情 / 统计、随机与分步角色工作流程。四种生成顺序、混合文化、自定义姓名、翻译与罗马字、原SHA姓名身份及查找键保留。角色文件与资源声明复用原格式修改器 / 原事务；快照冲突、脏缓冲、取消、工作区退休和卸载得到保护。修复角色生成重复调用、不含姓氏输出、确认映射姓名后保存 / 插入不一致，以及可选步骤取消继续创建的问题。

相关3文件75项、原生12项通过，另272项工作区用例未运行；真实JSON / SQLite两种跟踪数据库 × 五种角色格式，原库和数据库字节不变，写入中途失败 / 退休恢复、标准输入及扩展启停得到验证。共享Core主模块 / preview、Code完整编译与两端完整类型、本批两端lint、实际共享包独立浏览器ESM执行通过。详见[第135批报告](code-lite-name-generator-2026-11-21.md)。未新增Android真机、Extension Host、真实浏览器交互或外部LLM服务验收；其他API、独立分发和实机接续继续，完整目标active。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

16:29:39收尾项目 / 非Codex Node与esbuild为0，工具Node约48 MB，可用内存约11.8 GB；检查会话全部结束，相关空白与验证脚本语法检查通过。

## 136. 原选区创建角色、词汇及敏感词（2026-11-21）

Lite接入原 `addRoleFromSelection`、`addVocabulary`、`addSensitiveWord`，Code原生和Lite共用原三个流程工厂及Code所属标准包控制器。姓名向导与三类选区创建共用原文件选择器和平台事务；保留原SHA身份、角色类型、提示、敏感词默认红色及五种库格式，词汇 / 敏感词按原清单分别声明为 `vocabulary` / `sensitive`，不误写为角色库。源编辑器 / 选区 / 文档版本、可选步骤取消、脏缓冲、清单冲突、工作区退休和部分写入恢复得到保护，不改源正文。

相关3文件148项、原生13项通过，另272项工作区用例未运行；实际JSON / SQLite × 三类库 × 五格式共30组接续，原库 / 数据库字节不变，原解析器读回及扩展启停通过。Core主模块 / preview、Code完整编译、Lite完整类型、本批两端定向lint与两个共享包入口的浏览器ESM执行通过。详见[第136批报告](code-lite-selection-libraries-2026-11-21.md)。未新增Android真机、Extension Host、真实浏览器界面或跨设备Git往返验收；其余API、独立分发及实机接续继续，完整目标active。检查串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

16:57:41收尾项目 / 非Codex Node与esbuild为0，工具Node驻留48.2 MB，可用内存11.2 GB；全部检查结束，相关空白及验证脚本语法检查通过，证据见父目录 `.selection-create-process-final.log`。

## 137. 原关系表六命令、共用图谱与标准文件选择（2026-11-21）

Code原生与Lite共用原关系表查看、解析、查询、清空、导入和导出入口；标准包 / 原清单贡献接通，原生命令改为薄适配器。保留原稳定ID、JSON元组导出、UUID及未知元数据，导入完整校验后再替换运行时表，避免损坏文件清空已有关系。实际缓冲解析支持原画布 / 列表格式及未保存内容；Lite图谱与命令共用工作区关系表，库失效重建、并发初始化、退休与清理接通。导出复用原文本事务与标准相对路径，保护脏缓冲和异常恢复。

Lite Editor补齐当前授权工作区内的标准文件选择，支持扩展名过滤、目录浏览、默认目录、多选、取消及根往返退休；命令直接使用原showOpenDialog。5文件60项相关回归、原生10项与末次图谱 / 导出12项复查通过（12项包含在60项内），另346项工作区用例未运行。实际JSON / SQLite原工程的六命令往返、同一图谱和数据库目录字节不变得到验证；Core / preview、两端完整编译 / 类型、本批lint和独立浏览器ESM执行通过。详见[第137批报告](code-lite-relationship-commands-2026-11-21.md)。工作区外文件能力、混合选择、多根、Android / Extension Host / 真浏览器界面、跨设备Git验收及独立分发继续；完整目标active。检查继续串行BelowNormal / 单worker / 2GB堆，无dev服务、完整SPA / APK、提交或部署。

17:34:09收尾项目 / 非Codex Node与esbuild为0，工具Node驻留48.1 MB，可用内存9.53 GB；全部检查会话结束，进程证据见父目录 `.relationship-commands-process-final.log`。

## 138. 原全工程批注总览与共用会话（2026-11-21）

原批注总览HTML / JS、扁平模型及 `commentsManager.*` 协议进入Code所属共用源码和公开包，原Code侧栏及Lite标准面板共用同一会话。新增两端原清单命令 `AndreaNovelHelper.openCommentsManager`（批注总览），搜索、标签 / 状态筛选、分组 / 扁平、折叠、标签编辑、解决 / 重开与原文跳转接通。Lite直接读取原批注目录，兼容JSON / SQLite身份数据库，使用Code原路径恢复规则支持Windows旧路径、Android和无绝对路径的Web根，拒绝歧义定位；保存保留原消息快照、未知字段、聚合Markdown、独立内容、索引和数据库，并保护脏元数据和旧版本。

串行会话合并刷新、追赶读取期间的变化，退休 / 关闭后不写入、不发布迟到结果；复用现有文本事务及原生乐观恢复，非跨进程排他或断电原子事务。相关5文件55项、Code原生13项通过，另362项工作区用例未运行；Core / preview、Code完整编译、Lite完整类型、本批两端lint、原页面真实脚本与零Node导入的公开浏览器ESM验证完成。详见[第138批报告](code-lite-comments-manager-2026-11-21.md)。通用WebviewView侧栏API、Android真机 / 实际浏览器 / 真实Extension Host、跨设备Git和独立分发继续；完整目标active。本批检查串行BelowNormal / 2GB堆 / 单worker，无开发服务器、完整SPA / APK、提交或部署。

18:09:10收尾项目 / 非Codex Node与esbuild为0，7个工具Node驻留49.8 MB，可用物理内存10.76 GB；所有本批检查会话结束，证据见父目录 `.comments-manager-process-final.log`。

## 139. 标准 WebviewView 侧栏与原批注提供器（2026-11-21）

Lite Editor接入标准 `window.registerWebviewViewProvider`，支持按需解析、取消令牌、原state context、显示 / 隐藏、标题 / 描述 / badge、show / focus命令、解析错误显式重试和生命周期回收。侧栏与标签页共用原隔离iframe、消息 / 资源 / CSP / 主题底层；普通隐藏释放文档，需要retain的文档持续存在，不制造隐藏编辑器标签页。工作区 / 原viewId区分设备本地状态，过期解析、资源和iframe消息受保护。

通用选择器统一树与Webview，使用原贡献名称 / when / view-title菜单和实际command，原树定位可切回；原Code批注侧栏提供器抽入标准公开包后两端直接共用。真实JSON / SQLite原工程的侧栏读写与标签页联动、数据库字节不变、异常注册回收得到验证。相关3文件37项和实际生产Vue / iframe组件3项合计40项通过，另364项用例未运行；preview、Code完整编译、Lite完整类型、本批lint和公开包浏览器ESM验证通过，零Node导入。详见[第139批报告](code-lite-webview-views-2026-11-21.md)。通用activity-bar容器布局、viewsWelcome、完整Extension Host激活协议、其他API、独立分发及实际跨设备验收继续，完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

18:36:24收尾项目 / 非Codex Node与esbuild为0，7个工具Node驻留50.2 MB，可用物理内存10.04 GB；所有检查与主动中止的测试进程均已退出，相关空白 / 新脚本语法检查通过，证据见父目录 `.webview-view-process-final.log`。

## 140. 跨设备正文身份与原批注接续（2026-11-21）

Code所属共享身份规则接入Lite正文批注、回收站、恢复、锚点重关联和保存：旧绝对路径匹配原UUID，保留写作统计 / 会话 / 里程碑 / 未知元数据，读取不修改数据库。唯一旧映射在保存时转为实际相对路径，多别名原索引行及独立未知字段保留；多UUID争用文件、一个UUID占用不同文件、元数据缺失及大小写误占用拒绝。正文批注宿主通过标准工作区URI校验和转换支持无原生路径的Web根。

真实JSON / SQLite原后端播种及Code读回、原批注全流程、写作历史、缓存失效 / 重算、模拟Web宿主和路径错误传播得到验证。五文件去重67项通过、497项用例未运行；Core主模块、Code完整编译、Lite完整类型、本批两端lint通过，详见[第140批报告](code-lite-document-identity-2026-11-21.md)。保存前直接重命名 / 移动 / 复制 / 删除的旧原始路径尚需统一接入；真实Android / 浏览器 / Extension Host、跨设备Git、其余API与独立分发继续，完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。最终进程证据见父目录 `.identity-handoff-process-final.log`。

## 141. 旧工程首次保存前的文件操作接续（2026-11-21）

Code所属共享规划器在创建原排序模型前准备操作源 / 目标的相对身份映射，支持旧绝对路径目录和文件，不需要先保存正文。ANH文件参与器继续调用原身份 / 排序规则，移动保留UUID / 批注 / 写作历史，复制建立独立身份并保留显式追踪资源类型，删除和覆盖处理原目标身份；旧移动服务入口同步接通。多别名未知索引字段互补合并，矛盾字段、多身份冲突、缺片及过期 / I/O错误拒绝；发布失败恢复原映射、排序文件字节和物理文件。

真实原Code两种数据库及原生排序管理器读回、排序v1 / v2 / v3、标准WorkspaceEdit与未保存分屏正文 / 模型 / 标签页得到验证。五文件去重111项通过、374项未运行；Core主模块、Code完整编译、Lite完整类型、本批两端lint和共享规则独立浏览器ESM执行通过，零Node依赖，详见[第141批报告](code-lite-file-identity-operations-2026-11-21.md)。真实Android / 浏览器授权 / Extension Host、跨设备Git、孤立身份处理、其余API、activity-bar / viewsWelcome和独立分发继续，完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署；最终进程证据见父目录 `.identity-fileops-process-final.log`。

## 142. 原版 activity-bar 侧栏容器与跨容器视图（2026-11-21）

Code原清单7个侧栏容器进入原贡献生成器，保留NLS中文名、顺序、原ID、codicon / 扩展资源图标及when。Lite通用宿主根据实际已注册提供器显示容器；原Explorer贡献位于文件树下方，便签 / 大纲保留原容器及看板入口。单一组件持有全部Webview，按容器保存所选视图、保持retain iframe身份、普通隐藏恢复原state；焦点请求可先于父容器更新，新请求淘汰旧等待，移除后回退。手机原展开事件、汉堡折叠、活动按钮折叠与宽度调整保留。

原容器规则 / 原菜单回归5项和生产Vue侧栏 / iframe组件7项，四文件去重12项通过、43项未运行；共享Core主模块、Code完整编译、Lite完整类型、本批两端lint及生成器语法检查通过。详见[第142批报告](code-lite-view-containers-2026-11-21.md)。原Code清单暂无viewsWelcome，通用欢迎API仍待接入；容器级标准命令、其他位置 / 多视图可拖动布局、其余API、独立分发和实际跨设备Git接续继续，完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

19:43:59收尾项目 / 其他非工具Node及esbuild为0，7个工具Node驻留共49.7MB，可用物理内存7.05GB；全部检查会话已结束，见父目录 `.view-containers-process-final.log`。

## 143. 标准容器命令、真实聚焦与 viewsWelcome（2026-11-21）

标准workbench.view.extension容器命令进入原command注册表，贡献加载后同步可用、移除注销，执行重查真实提供器与when；命令revision重入受控，部分注册失败回收新增项、保留外部命令。侧栏打开后聚焦当前树 / iframe，便签沿用当前选择和看板入口，保留移动端展开与单一Webview宿主；树定位请求先于父容器更新时等待匹配视图，并检查旧请求是否仍有效，空树可真实聚焦。

Code所属清单形状与原生成器增加viewsWelcome，通用Lite树宿主支持原Markdown、单行链接按钮、default回退、group顺序及view / config / setContext条件；读取原enablement、使用同一command注册表和URI参数，命令trust仅来自实际解析链接，代码块 / 缩进代码不成为按钮。引导在加载 / 错误 / 有数据 / 提供器消息时隐藏，动态标题与消息订阅真实revision；原贡献名用于树标题回退。原ANH清单目前为空，不虚构业务欢迎内容。

七文件去重38项通过、43项未运行，包括真实command注册表与生产Vue侧栏 / 树 / 欢迎组件 / iframe；Core主模块、Code完整编译、Lite完整类型、本批两端lint和生成器语法 / 三文件确定性检查通过，详见[第143批报告](code-lite-view-welcome-2026-11-21.md)。未修改工程 / 数据库格式，本批没有新增JSON / SQLite专项；完整多视图布局、其他位置 / API / 激活协议、独立分发和实际跨设备Git接续继续，完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

20:10:50收尾项目 / 其他非工具Node及esbuild为0，7个工具Node驻留共47.3MB，可用物理内存7.01GB；全部检查会话结束，20个相关文件尾随空白检查通过，见父目录 `.view-welcome-process-final.log`。

## 144. 原版设置侧栏与同源生命周期（2026-11-21）

Code原设置侧栏提供器抽入公开包 `@anh/compat-core/settings-view`，原生包装与Lite共用原消息 / schema / 模型发现 / 生命周期；移除Lite把原focus命令替换为打开完整标签页的行为。原 `andrea.settingsView` 接入真实侧栏与标准容器命令，使用原全部设置页面，隐藏保留会话；取消 / 替换 / 卸载 / 注册失败和HTML生成中退休正确回收。已有完整 / 快速设置继续与侧栏共用平台宿主，原工作区JSONC及设备全局配置接续，不新增格式。

真实Lite宿主验证CRLF / 注释 / 未知键 / 语言覆盖 / 嵌套值、干净文档刷新与脏草稿保护、全局写入不改工程文件、隐藏保持视图身份及离开再返回同一工程时旧排队写入失效。三文件去重39项通过、374项未运行；preview、Code完整编译、Lite完整类型、本批两端lint和原公开包单一浏览器ESM执行通过，零Node导入，详见[第144批报告](code-lite-settings-sidebar-2026-11-21.md)。没有新增数据库专项或真实浏览器 / Android真机验收；完整多视图布局、其他API / 原模块 / 激活协议、独立分发与实际跨设备Git接续继续，完整目标active。验证串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

20:27:09收尾项目 / 其他非工具Node及esbuild为0，7个工具Node驻留共47.9MB，可用物理内存8.12GB；全部检查会话结束，相关九文件空白与新脚本语法检查通过，见父目录 `.settings-view-process-final.log`。

## 145. 原批注三格式导出与同源命令（2026-11-21）

Code原树内Markdown / JSON / 纯文本报告生成与三个导出命令抽入原公开包 `@anh/compat-core/comments-export`，Lite接入同一命令 / 选择器 / 文件名 / 报告 / 后续操作。修复原生成器未读取现行status / anchor的问题，兼容旧字段；JSON保持原外层结构，并保留完整现行记录、多锚点、原UUID、实际Markdown消息与未知元数据。Lite导出与总览共用原索引 / 身份恢复扫描，原生从实际索引导出、不等待树Worker扫描或跟随过滤。

两端保护脏源 / 脏目标、大小写别名、正文源 / 批注存储 / 跟踪数据库，沿用已有目标版本校验与文本事务。原注册器单次执行、注册失败回收、取消 / 卸载 / 工程往返及真实排队写入退休得到验证。四文件去重46项通过、373项未运行，包含真实JSON / SQLite工程三种报告、原源文件及数据库字节不变、原生磁盘事务和无原生路径Web根读取；preview、Code完整编译、Lite完整类型、本批两端lint及零Node导入的公开浏览器ESM执行通过，详见[第145批报告](code-lite-comments-export-2026-11-21.md)。真实Android / Extension Host / 跨设备Git、完整批注树、其他原模块 / API / 激活协议及独立分发继续，完整目标active。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

20:50:13收尾项目 / 其他非工具Node及esbuild为0，7个工具Node驻留共51MB，可用物理内存8.31GB；全部检查会话结束，本批相关空白与新脚本语法检查通过，见父目录 `.comments-export-process-final.log`。

## 146. 同源完整批注树与整篇迁移（2026-11-21）

Code原生与ANH Lite通过公开入口 `@anh/compat-core/comments-tree` 共用原批注树与七个命令，保留原容器 / 视图 / 上下文、统计 → 文件 → 线程 → 消息层级和进度。修正正文 / 作者搜索与混合状态过滤；按实际节点和canonical记录授权导航 / 状态更新，拒绝伪造、篡改、旧节点 / 旧版本；读取合并、变化重读、工程切换和卸载清理接通。原生不再运行旧树专用扫描Worker，第145批三导出命令继续保留。

Code所属公开 `@anh/compat-core/comments-transfer` 统一规划整篇批注迁移，沿用原v2索引 / 元数据 / 聚合Markdown；保留UUID、多锚点、原消息快照 / 未知字段、CRLF / 源自定义段落和目标既有字节，目标索引保序追加。两端使用原事务与源版本检查，保护脏批注源、拒绝身份碰撞 / 缺失记录并在普通失败或退休时回滚；Lite同步干净的已打开源缓冲区。JSON / SQLite目标身份通过原追踪层接续，无另造工程格式。新身份创建与后续迁移不是断电原子事务，原锚点不自动猜测新目标位置。

四文件去重78项通过、372项未运行，包含共享树、两种原数据库真实工程与生产命令 / 队列、原生磁盘事务、源缓冲保护和工程往返退休；preview、Code完整编译、Lite完整类型、两端定向lint和公开模块浏览器ESM执行通过，零外部 / 动态 / Node导入，详见[第146批报告](code-lite-comments-tree-2026-11-21.md)。实际Android / Code Extension Host / 跨设备Git验收、其余原模块 / API / 完整布局 / 激活协议和独立分发继续，完整目标active。所有检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

21:22:19收尾项目 / 其他非工具Node及esbuild为0，7个工具Node驻留共52.3MB，可用物理内存8.1GB；全部检查会话结束，本批相关Git差异和新增文件空白检查通过，见父目录 `.comments-tree-process-final.log`。

## 147. 原包管理器资源创建流程同源移植（2026-11-21）

Code原生包管理器与ANH Lite共用公开入口 `@anh/compat-core/resource-creation` 的七个原命令：角色库、敏感词库、词汇库、结构化角色、关系、时间线及正则配置。保留原JSON5 / TXT / Markdown / CSV / TOML库格式、模板、自动关键词设置、旧命名和同名后缀；结构化模板直接提取自Code，原示例及UUID v7布局不变。正则格式选择取消不再创建文件。默认定位已有novel-helper或工程根，也接受原节点 / URI及Code授权的外部资源根。

Lite通过原文件创建手势、身份 / 排序参与器和事务队列发布，重读同一角色库并打开真实文件；Code平台适配检查脏目标 / 符号链接，独占创建，完整写入后的退休清理自己的新文件。非法文件名 / 路径 / 数据库目标拒绝；原文件不覆盖。注册器忽略进行中重复调用，工作区事件退休旧操作，后续调用可用；部分注册失败回收新增命令和监听。标准workspace.asRelativePath第二参数补齐，保留真实文件名中的%2F / #。

26项回归通过、382项未运行，涵盖共享命令、真实Code原生磁盘、两种原数据库工程各19个资源、实际生产队列 / 工程往返、完整扩展生命周期及冲突重试。公开入口构建、Code完整编译、Lite完整类型、两端本批lint和最终公开模块浏览器ESM执行通过，零外部 / 动态 / Node导入。详见[第147批报告](code-lite-resource-creation-2026-11-21.md)。完整包管理器树 / 其他管理操作、实际Android / Extension Host / 跨设备Git、其余原模块 / API / 完整布局 / 激活协议与独立分发继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

21:54:04收尾项目 / 其他非工具Node及esbuild为0，7个工具Node驻留共52.6MB，可用物理内存7.47GB；所有检查会话已结束，相关差异 / 新增文件空白检查通过（原关系模板字面量的既有行尾空白保留），见父目录 `.resource-creation-process-final.log`。

## 148. 同源包管理器树、导航与标准 TreeView 聚焦（2026-11-21）

Code原生包管理器与ANH Lite共用 `@anh/compat-core/package-tree`，原常用入口 / 配置文件 / 外部与书籍资源目录 / 文件内角色详情进入同一个提供器。十四入口的标题、图标、上下文和命令与提取前Code一致；Lite按实际已注册命令显示可用入口。原过滤 / 图标 / 展开键、未知嵌套角色字段、缺失配置提示和原菜单上下文保留，七个资源创建命令接入实际文件节点与原文件事务。原生外部扫描保留，Lite复用已有资源发现快照，无新工程格式；数据库始终隐藏，符号链接 / 缺失 / 权限错误 / 过期读取受控。

同源四导航命令接通原角色编辑器偏好 / 默认回退、项目配置打开和路径定位。Lite Editor为全部TreeView注册标准viewId.focus，空 / 加载中树也可请求侧栏与聚焦；销毁、命令冲突和构造失败回收。移除字数树重复导航命令，修补部分命令注册失败时的后台 / 监听清理顺序，完整扩展冲突和重试得到验证。

七文件去重194项通过、386项未运行：42项本批共享树 / 导航 / TreeView / 完整扩展及真实工程回归，另152项角色库 / 资源发现 / 高亮生命周期 / 字数树回归。两种原数据库实际工程的读取字节不变、原菜单创建 / 角色详情 / 定位、未知字段与原历史保留，以及真实工程往返退休通过。公开入口构建、Code完整编译、Lite完整类型、两端本批lint及公开模块浏览器ESM执行通过，零外部 / 动态 / Node导入。详见[第148批报告](code-lite-package-tree-2026-11-21.md)。其余包管理操作 / 原模块 / API / 完整布局 / 激活协议、独立分发与真实Android / Extension Host / 跨设备Git验收继续，完整目标active；检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。

22:34:29收尾项目 / 其他非工具Node及esbuild为0，7个工具Node驻留共53.1MB，可用物理内存6.74GB；所有检查会话结束，最终验证脚本lint和相关差异 / 新文件空白检查通过，见父目录 `.package-tree-process-final.log`。

## 149. 同源包管理器剪贴板、拖放与文件事务（2026-11-21）

Code 原包管理器复制 / 剪切 / 粘贴与拖放进入公开入口 `@anh/compat-core/package-clipboard`，原生和 ANH Lite 共用原三个命令、选择优先级、MIME、copy / move / ask 提示与设置。保留 `名称 (1).扩展名`、点文件 / 带点目录命名和文件目标回到 helper 根的原规则，不套用写作树的粘贴排序元数据。

Code 使用标准文件服务及 WorkspaceEdit 发布；Lite 使用已有通用手势、身份 / 排序参与器、文件事件和恢复事务，复用 JSON / SQLite 原工程。移动保留 UUID、历史、批注关联、排序与未保存标签，复制按保存字节创建新身份。补齐目录去重、路径 / 符号链接检查、部分剪切失败重试、刷新失败后成功剪切消耗、工程往返退休、拖放读取错误处理和部分命令注册清理；完整扩展冲突后可重试。

五文件去重 182 项通过，392 项未运行，包括真实两种数据库、原命令 / 实际标准 TreeView drop / 完整扩展生命周期和原写作树 / GitGuard 回归。公开包构建、Code 完整编译、Lite 完整类型、本批两端 lint 及公开包浏览器 ESM 执行通过，零 Node / 外部 / 动态导入。详见[第149批报告](code-lite-package-clipboard-2026-11-21.md)。检查串行 BelowNormal / 2GB 堆 / 单 worker，无 dev 服务、完整 SPA / APK、提交或部署；原包管理器其他管理功能、其他模块 / API / 完整布局 / 激活协议、独立分发和真实 Android / Extension Host / 跨设备 Git 接续继续，完整目标 active。

最终视图 const 接线后完整类型及实际工程 / 完整扩展生命周期 23 项再次通过（含于上述182项）。23:04:36收尾非工具Node / esbuild为0，10个工具Node合计190.8MB，可用物理内存5.41GB；所有本批检查会话结束，见父目录 `.package-clipboard-process-final.log`。

## 150. 同源包管理器重命名、删除和子包创建（2026-11-21）

Code 原三条管理命令进入 `@anh/compat-core/package-management`，原生和 ANH Lite 共用目录 / 普通格式提示、五种关键词载体的角色 / 敏感词 / 词汇类型选择、自定义项目关键词及自动 / legacy 命名；Markdown 保留原清理与默认名，修复取消后仍改名和大写扩展名重复的问题。

Code 使用标准 WorkspaceEdit 和原生独占 mkdir，Lite 接入通用文件手势及原 JSON / SQLite 身份 / 排序 / 恢复事务。嵌套文件和目录改名保留 UUID、历史、未知字段、目录 UUID、手动排序和脏标签；脏删除受保护，干净删除回收身份 / 排序，不自动改写原批注索引。剪贴板 / 管理共用文件范围与符号链接检查，资源创建复用原跨平台名称验证；工程往返、实际写入队列、部分注册冲突及完整扩展激活重试均接通。

修复写入已提交后，延迟文件通知打断角色库刷新而误报失败的竞态：写入后刷新至多重读三代，仅接受当前代；保留原严格 reload、工程资格、读取错误和持续变化失败。包管理器 / 资源创建共用此路径。

六文件去重111项通过、382项未运行，包含实际两种原数据库、原生临时目录、完整扩展 / 原树 / 原资源创建 / 角色库专项；最终公开包重建后三文件52项再次通过，含于上述111项。公开包构建、Code完整编译、Lite完整类型、两端本批lint和管理 / 剪贴板公开模块浏览器ESM执行通过，零Node / 外部 / 动态导入。详见[第150批报告](code-lite-package-management-2026-11-21.md)。检查串行BelowNormal / 2GB堆 / 单worker，无dev服务、完整SPA / APK、提交或部署。引用维护、外部资源管理、其他原模块 / API / 完整布局 / 激活协议、独立分发与真实Android / Extension Host / 跨设备Git接续继续，完整目标active。

23:32:20收尾非工具Node / esbuild为0，8个工具Node合计84MB，可用物理内存6.83GB；所有本批检查会话结束，本批差异 / 新增文件空白检查通过，见父目录 `.package-management-process-final.log`。

## 151. 同源包管理器引用维护与外部资源管理（2026-11-24）

Code 原包管理器引用维护及外部资源管理四条命令（`showReferenceMaintenance`、`showExternalResourceManage`、`package.rescanExternalFolders`、`package.showExternalScanReport`）抽入公开入口 `@anh/compat-core/package-maintenance`，共享报告类型与 Markdown 渲染移入 `externalResourceReport.ts`，无损 `project-config.json5.includes` 更新移入 `projectJson5.ts`。原生 Code（`packageManagerView.ts`、`projectJson5Config.ts`、`utils.ts`）移除约 360 行重复实现并补齐脏 `project-config.json5` 保护，两端共用原菜单、统计、五种资源种类、报告模板及重扫流程。

Lite 在 `roleResourceDiscovery.ts` 与 `roleCompatibility.ts` 中由实际扫描直接产出完整 `externalScanReport`（覆盖 `explicit` / `marker` / `all` 三模式）和 `GlobalRelationshipManager.getStatistics()`，不编造指标；Lite Editor 标准 `showOpenDialog` 补齐 `canSelectFiles: true, canSelectFolders: true` 下的工作区内文件/目录双选；`packageTree.ts` 接入共享控制器、现有 `createAnhProjectTextFile` 乐观并发事务（保留 BOM / CRLF / 注释 / 未知字段，保护脏缓冲与损坏 JSON5，工作区往返退休排队写入）及 `refreshAnhRoleLibraryAfterFileGesture`，包管理器树常用功能自动亮起对应两项入口。

Lite 八文件去重 122 项通过（7 单元/发现/高亮文件 84 项 + 真实 JSON / SQLite 工程与扩展生命周期 38 项，另 `codeWorkspace.test.ts` 378 项未运行；`resourceCreation.test.ts` 14 项通过、1 项系统 symlink 用例受沙箱 `EPERM` 限制未计入），Code 原生 `test:project-resource-manifest` 5 项通过。共享主包 / preview、Code 完整编译、Lite 完整 `vue-tsc`、两端定向 ESLint（零警告）及 `@anh/compat-core/package-maintenance` / `package-management` 浏览器 ESM 执行通过，零 Node / 外部 / 动态导入。详见[第151批报告](code-lite-package-maintenance-2026-11-24.md)。检查严格串行 BelowNormal / 2GB 堆 / 单 worker，无 dev 服务、完整 SPA / APK、提交或推送；其余原模块 / API / 完整布局 / 激活协议、独立分发与真实 Android / Extension Host / 跨设备 Git 验收继续，完整目标 active。

18:30:21 收尾活动 Node / esbuild 进程为 0，本批两仓触及文件 `git diff --check` 通过，证据见父目录 `.package-maintenance-process-final.log`。
