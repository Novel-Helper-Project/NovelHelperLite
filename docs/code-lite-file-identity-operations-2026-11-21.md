# 旧工程首次保存前的文件操作接续（第141批）

## 实际缺口与修复

原始 Windows 绝对路径工程刚在 Lite 打开、正文还没有保存时，重命名 / 移动 / 复制 / 删除仍可能绕过原身份。旧版排序文档也会因尚未获得相对路径而无法推断旧根，提前阻止文件操作。JSON / SQLite 各两项初始回归复现了失败，见父目录 `.identity-fileops-before.log`。

Code 所属共享模块 `trackingDocumentIdentity.ts` 新增 `planTrackingIdentityPathAdoption`。它在一次只读扫描中解析原索引键和元数据路径，只为操作源 / 目标范围准备实际大小写的相对映射；目录与文件均支持，无法由现存路径恢复的孤立条目保留原样。解析与目录结果仅在本次调用缓存。多 UUID 争用同一文件、同 UUID 指向不同现存路径、缺失元数据或退休 / I/O 错误均拒绝发布。

多个旧路径别名的未知索引字段按值合并，互补字段保留、对象字段顺序不同但值相同可以合并；同一未知字段存在矛盾值则要求显式修复，不静默丢弃其中一行。原 JSON 索引的 entries / files 形式和字符串占位项保留；没有新增工程格式。

ANH 文件操作参与器在读取排序模型前执行准备，继续使用 Code 原 `renameTrackedPaths`、`deleteTrackedPaths`、新建身份及排序规则。准备阶段保留原元数据路径，供旧排序推断旧根；实际移动再按原规则更新元数据和文件统计摘要。复制创建独立 UUID / 历史，显式追踪的二进制资源不会因普通扩展名忽略规则而丢掉副本身份。覆盖目标先关联原身份，再执行原替换规则。旧 `moveTrackedEntry` 入口也接入身份准备。

身份准备、原排序事务、数据库发布和现有物理文件恢复机制共同运行。发布失败时，原始路径映射、排序文件字节、正文和二进制文件一起恢复；仍属于既有乐观校验和普通错误补偿，不是断电原子事务或跨进程排他保证。平台文件系统和标准 WorkspaceEdit / 标签页机制继续由 Lite Editor 提供，ANH 策略没有进入通用文件操作实现。

## 验证

- 最终四文件 **107 项通过**：`.identity-fileops-regression-final.log`。包括两种原 Code 数据库播种与原后端读回、排序 v1 / v2 / v3、目录及文件 UUID、原批注和写作历史、显式追踪二进制复制、删除、目标覆盖、多别名字段、发布失败恢复，以及原文件事务 / 排序 / 身份回归。
- 实际 Lite 工作区、标准 WorkspaceEdit、资源事件、未保存正文与任意分屏模型 / 标签页保留、迁移后保存及 Code 读回，四种原根 / 旧根 × JSON / SQLite 组合 **4 项通过，374 项用例未运行**：`.identity-fileops-workspace.log`。本批五文件去重合计 **111 项通过**。
- 真实原生 Code `WordCountOrderManager` 读回 Lite 首次保存前移动后的手动排序，JSON / SQLite 均通过；这两项已计入前述 107 项，不重复计数。
- 模拟无原生路径 Web 根、Android 路径、Windows 和 UNC 根的目录 / 文件准备，以及源快照不变、冲突、缺片和错误传播，由上述路径测试覆盖。
- 共享 Core 主模块、Code 完整编译、Lite 完整类型、本批两端定向 lint 通过：`.identity-fileops-core.log`、`.identity-fileops-code-compile.log`、`.identity-fileops-lite-types.log`、`.identity-fileops-code-lint.log`、`.identity-fileops-lite-lint.log`。
- `scripts/verify-tracking-identity-core.mjs` 将实际 Code 源码规则打包为独立浏览器 ESM，并执行原 UUID、索引字段保留、只读规划与冲突拒绝；无外部或 Node 导入，见 `.identity-fileops-browser.log`。这不是浏览器文件授权或真机界面验收。

检查串行、BelowNormal、Node 2 GB 堆上限、Vitest 单 worker；最终进程证据见 `.identity-fileops-process-final.log`。没有开发服务器、完整 SPA / APK 构建、提交或部署。原仓库已有大量未提交文件，本批未整理或替换其他工作。

## 持续目标

实际 Android / 浏览器文件授权 / Extension Host 界面、跨设备 Git 往返、无法自动恢复的孤立身份、其他平台 API、activity-bar / viewsWelcome、完整激活协议与 Lite Editor / ANH Lite 独立分发仍需继续验证和实现。完整移植目标保持 active。
