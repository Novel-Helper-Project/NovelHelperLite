# Andrea Novel Helper Code -> Lite 兼容规范

状态：实施中；阶段 A/B/C 已落地，阶段 D 已完成 Web 真实工作区适配和 Android JGit 编译接入，阶段 E/F 的兼容读取与高亮核心已落地  
Code 规范版本：`andrea-novel-helper` 0.5.8，提交 `c1814f4`  
Lite 基线提交：`5030e92`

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
| 工程解析 | Code TypeScript 实现 | 共享兼容核心 | 同一共享兼容核心 |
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

当前 Lite 已将匹配算法拆到 `src/services/roleHighlightCore.ts`，实现 Aho-Corasick、NFC 原始偏移映射、Code 的中文 `Intl.Segmenter` 短词过滤、正则候选、优先级裁决以及前景/背景独立分层；`src/services/roleHighlight.ts` 只负责 Monaco decoration 适配。角色源文件自身会跳过角色高亮。尚需继续用 Code 生成的完整黄金 fixture 做逐字符回归，尤其是未绑定标签、颜色标签和敏感词诊断。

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
- [x] lookup key、继承/派生/组合、UUID 合并、优先级、样式和未知字段兼容解析。
- [x] `.rjson/.rjson5` 关系资源、`.tjson5` 时间线资源与角色资源分类隔离。
- [ ] 继续扩充由 Code parser 生成的黄金 fixture corpus。
- [ ] 复杂结构和注释的 lossless 写回；完成前 Lite 不提供整库覆盖保存。

### 阶段 F：新版高亮

- [x] Aho-Corasick、正则、NFC、分词过滤。
- [x] 前景/背景双层 resolver 和 Monaco decoration 适配。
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
