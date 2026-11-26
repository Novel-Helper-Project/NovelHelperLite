# Code / Lite 共用启动内存缓存策略（2026-11-20）

## 实际变更

两端现在实际调用 Code 所属的 `readWordCountStartupCacheSettings` 和 `checkWordCountStartupMemoryCache`，不再各写一套内存缓存检查。Lite 仍直接导入 Code 的 Portable Provider；通用 Lite Editor 层没有新增 ANH 文件格式。

设置读取遵循原完整键名和 Code 配置声明：`skipStartupStatCheck` 默认 false，`parallelStatCheck` 默认 true。旧原生启动代码的 parallel 回退值为 false，现与声明一致；测试直接读取 Code package.json 校验默认值。

共享准备流程现在分两步：先做最多四路的原持久化来源验证 / 预取，再按设置检查内存候选（显式关闭并行时一路，开启时最多四路）。串行内存检查不会把整个持久化预取降为串行。原快照 / 数据库数字仍不能跳过来源证明，skip 选项只省略当前已验证内存的额外 stat 检查。

两端各持有一个持久的内存 stat 队列，复用原 `WordCountTaskQueue`。刷新 / 工作区退休会拒绝旧消费者，但保留实际还在执行的 I/O 槽位；停用才销毁。队列新增 `setConcurrency`，降低限制不会提前释放旧占用，提高限制能处理已有排队任务。原生按原生命周期重置 / 选择性失效，Lite跨刷新复用相同实例。

时间或大小变化时，两端使用同一判断要求强制重算。原生送入原后台计数池；Lite将 force 请求交给同一共享计数编排，然后由原适配器写回。未索引文件、metadata和写作历史仍由原追踪器负责，计数流程不会为了写回旧字数而伪造来源身份。

## 实际验证场景

- JSON / SQLite分别验证 skip 两种设置：真实Git基线与原数据库预热后修改文件，由原追踪器更新字节身份并清除旧持久字数。关闭skip会得到新正文统计并写回同一UUID；开启skip保留旧内存显示，但不把已清除的旧字数重新写回。
- 两种数据库分别验证显式并行 / 串行：旧stat读取故意忽略取消并延迟返回，下一轮刷新等待原物理槽位，实际峰值分别保持4 / 1；退休流程不计数、不持久化、不覆盖快照，仅最终轮发布。
- 共享准备控制器验证持久化预取4路与内存检查1路独立执行。
- 原任务队列验证从4降到1时保留退休I/O，随后升到4可处理已排队任务。
- 内存校验在来源读取后失去会话时，不再执行过期重算回调。Code真实原生manager / JSON / SQLite、既有工程操作和队列回归一并验证。

初期新增测试误把原fixture故意写入的假持久字数当作真实内存基线；改用既有真实Git / 原追踪器预热后通过。没有为测试放宽原metadata / 字节身份的写回条件。

## 回归证据

`.memory-policy-regression.log`：六文件 **251项全部通过**，61.85秒，默认单worker。写作树125、原生62、启动模块28、文件队列14、缓存验证6、目录队列16。共享Core / preview构建已通过；最终类型、lint与进程证据见下方。

## 继续范围

本批补齐第101节的启动内存stat设置 / 判断差异。两端仍有原生后台精算与Portable等待精算、重叠后台目录范围合并等调度差别；不声称所有Git / 数据库 / 浏览等I/O共享一个总并发上限。内存有效性沿用Code的mtime / size规则，完整持久化来源验证另走原SHA和Git检查。

其他平台API、Lite Editor / ANH Lite独立分发以及实际Web / Android / Extension Host操作验收继续，完整持续目标保持active。本轮检查串行、BelowNormal，未启动开发服务器，未重跑完整SPA / 未改动Worker验证，无提交 / 部署 / 新APK。

## 最终门禁与收尾

- `.memory-policy-core.log` / `.memory-policy-preview.log`：共享Core及Lite实际导入的ESM产物构建通过。
- `.memory-policy-code-compile.log`：Code完整编译和实际out更新通过；原生 / Portable产物已确认调用同一内存检查函数及持久队列并发设置。
- `.memory-policy-lite-types.log`：Lite完整vue-tsc（含测试和直接导入的Code源码）通过。
- `.memory-policy-code-lint.log` / `.memory-policy-lite-lint.log`：四份Code源码、四份Lite测试的本批lint零错误 / 零警告。
- 两仓本批diff --check通过；八份新增 / 变更文件尾空白检查通过，原生历史文件只检查diff，不清理无关旧空白。
- `.memory-policy-process-final.log`：项目开发 / 构建 / 测试Node及esbuild任务0个，保留7个Codex工具Node、工作集合计约38MB，系统可用内存约13.65GB。

没有新增SPA产物 / Worker门禁 / APK或实际平台界面验收，不将编译和集成测试视为完整跨平台验收；完整持续目标继续active。
