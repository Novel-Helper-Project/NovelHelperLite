# Code 脚本资源事务移植（2026-11-20）

本批继续 ANH Core → ANH Lite 的持续目标，状态为 progress。没有提交或部署。

## 源码归属与接口

Code 所属 `src/scripts/scriptFileSystem.ts` 的共享工厂补齐 `ctx.fs.promises.rename`、`copyFile`、`cp`、`unlink`、`rm`、`rmdir`，与原7个异步方法共13个。Code 原生运行器已有 Reflect.apply 委托，继续使用 native fs；不覆盖原生完整 constants、Buffer、Stats、编码和其他方法。Lite 的 JSON 传输提供明确的 F_OK / COPYFILE 常量和 Uint8Array。

Code 原仓库新增原样示例 `novel-helper/scripts/ui-type-tests/06-file-transactions.js`。同一份源码在 native Node、真实 QuickJS、生产压缩 Worker/WASM 和浏览器 OPFS 中运行，不复制一份 Lite 私有脚本。示例要求新的 args.directory，不清理已有用户目录。

Lite `src/anh/scriptFileMutations.ts` 只是 Node 形状参数、选项和读取基线的宿主适配；物理操作复用 Lite Editor 的 `performCodeWorkspaceFileOperation` / `performWorkspaceFileOperation`，ANH Lite 身份参与者维护原 Code JSON / SQLite 数据。继续使用相同工作区与数据库格式。Android 走现有 Capacitor 文件适配，不引入内存虚拟盘作为工程。

## 行为

- rename 保留 Code UUID、写作历史、未知字段、分屏标签和模型；允许未保存源正文重命名并继续在新路径保存。覆盖或删除未保存目标返回 EBUSY，只读目标返回 EACCES。
- copyFile 处理独占复制与二进制字节，自复制保留 Node 行为。FICLONE 作为可退回普通复制的提示；FORCE 或未知 flags 明确 ENOSYS，避免位运算截断接受超大未知 flags。
- cp 支持 recursive / force / errorOnExist，补建缺失目标父目录；已有目录合并、保留无关文件和目录身份。不存在的目标子树一次交给真实事务，复制原有追踪目录获得独立身份；覆盖文件移除旧目标身份。复制前检查完整源树、类型与链接，限制4096项/32层。
- unlink 仅删除文件，rmdir 仅删除空目录，rm 支持 recursive / force。显式不支持的选项报错，不静默忽略。
- Node 风格 fs 操作不冒充编辑器手势，因此不触发 workspace will/did 文件操作事件。每个普通物理事务仍有原数据库与字节恢复保护。
- 持有工作区 mutation gate，并传递显式 token。保留脚本控制器/请求 session 的有效期和队列。读取基线按路径和子树核对；重命名迁移基线、覆盖更新基线、删除失效原路径；大小写重命名后新路径可继续写入。
- 临时事务参与者在恢复副本建立后、实际写盘前再次校验脚本读取基线。脚本读取后、请求提交前已发生外部修改时拒绝操作，保留新外部字节；复制来源用于更新目标基线的字节也重查。参与者 finally 释放。

## 验证

完整回归 **79个文件、788项通过**，比上一批新增13项。定向脚本文件系统测试25项通过：原样06 native/QuickJS 返回对象与真实字节、cp 合并/父目录/ancestor merge、flags/选项、读取冲突/恢复阶段冲突、dirty/readonly、失败回滚、取消队列、大小写和链接限制。

新增数据库用例使用真正的 Code JSONShardedBackend 与 SQLiteBackend 建种子并重开：保留 rename 身份、历史和摘要，副本新 UUID/独立历史、复制追踪目录身份、合并目标目录身份不变、删除分片/摘要、JSONC/批注/未知字段保持；注入 JSON index 或 SQLite tracking.db 发布失败后原树与原数据库恢复，再次成功重命名可用。测试使用真实磁盘与实际文件事务，不以内存盘替代。

真实浏览器 `test/browser/scriptMutations.html` 建立唯一一次性 OPFS Code 工程与两块真实 Monaco。原样06经过真实脚本控制器/Worker运行，检查返回对象、实际 BOM/CRLF 和二进制字节。实际键盘输入未保存灵感后，脚本重命名保持同一模型、两个标签页、dirty=true 和 UUID；删除未保存正文被拒绝；保存到新路径后复制取得新身份，删除副本同步数据库，JSONC注释保留。最终控制台 warning/error 0；截图父目录 `.script-mutations-browser-final.jpg`。

初始浏览器断言曾用通用 readProjectText 比较带 BOM 字符串，Blob.text 会去除 UTF-8 BOM；断言改为实际 Uint8Array 与 TextEncoder 字节比较，通过。没有修改产品的 BOM 处理去迎合断言。数据库原后端需 Node 测试环境，脚本宿主的浏览器变更通知使用 EventTarget；浏览器实际通知另经 OPFS 验收。

最终 Lite vue-tsc、全量源码lint及本批测试/浏览器夹具/Worker检查脚本lint均exit0；Code完整TypeScript与共享脚本源码scoped lint均exit0。日志父目录 `.script-mutations-types-complete.log`、`.script-mutations-full-lint.log`、`.script-mutations-tools-lint.log`、`.script-mutations-code-types.log`、`.script-mutations-code-lint.log`。

最终 SPA 生产构建exit0（`.script-mutations-build.log`），保留已有Node适配分支externalize、浏览器支持数据与大chunk提示。三个实际生产产物验证全部exit0：压缩脚本Worker与唯一release sync QuickJS WASM实际执行原01–06示例，新增六种资源RPC，并与native Node逐项比较返回对象和磁盘字节；角色搜索Worker与写作计数Worker继续通过。日志 `.script-mutations-script-worker.log`、`.script-mutations-role-worker.log`、`.script-mutations-count-worker.log`。

## 范围与后续

本批仍不是完整 Node fs / Node / vscode polyfill。同步fs、回调API、symlink、外部任意文件、cp过滤函数/保留时间/链接选项、完整 Buffer 与其他编码、OS/env/MCP 和任意 vscode 脚本 import 均不因此可用。既有2MiB单文件、8MiB/64条读取基线限制保留。

cp合并和自动补建父目录不是整个调用的原子事务：稍后失败可保留已完成的叶子和父目录，与 native cp 的非原子行为一致；单个文件/子树仍走普通异常恢复。没有承诺断电恢复、跨外部进程CAS、操作系统级链接竞态原子保护或整个资源序列一次撤销。

Android APK/真机未验证；继续由现有物理目录/SAF能力决定可用后端。后续仍包括完整 Typst 编译字体、更多 Node/vscode/MCP接口、Notebook/Snippet WorkspaceEdit、资源全局撤销、新建目录手势事件、独立 ANH Lite 扩展分发。
