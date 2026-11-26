# Android 原生宿主与 Code 工作区接续

本批补齐此前 Web 验收覆盖不到的 Android 宿主路径。Lite Editor 提供通用插件桥、Git 和物理文件监听；ANH Lite 的 tracking 适配器通过系统 SQLite 继续使用 Code 所属共享核心与原工作区文件，不增加移动端工程格式。`NativeTracking` 的 Code 路径约束属于 ANH 数据宿主，不宣称它是通用 Code SQLite API。

## 实现

- 本地四个插件必须在 `BridgeActivity.super.onCreate` 构造桥之前注册。原先在之后注册，会导致 JS 端找不到实际插件。
- `AllFilesPermission.check/request` 增加 `@PluginMethod`，否则不会导出给 JavaScript。
- Android Git 使用 Android JVM 上的 JGit，不经过 Web Git/WASM，也不依赖设备安装 `git` 可执行文件。外部存储根检查使用 canonical 路径和目录边界。
- 开启 `desugar_jdk_libs_nio`，为 minSdk 23 下 JGit 使用的新 Java/NIO 库 API 提供支持。启用脱糖不等于已逐版本真机验证。
- Android tracking 仍然在原 `novel-helper/.anh-fsdb/tracking.db` 上使用系统 SQLite；物理目录监听仍使用 FileObserver。
- Gradle 保持 8.11.1，改用不附带文档/源码的 bin 分发，固定官方 SHA256，并将下载超时从 10 秒提高到 60 秒。

## 可重复运行

需要 Node 22.5+、相邻 Code 源码仓库、JDK 21、Android SDK。SDK 路径通过 `ANDROID_HOME` 或本地未跟踪的 `local.properties` 指定；仓库脚本不写入本机 SDK/JDK 路径。

```sh
npm run build:android
npm run test:android
```

两条命令都先构建共享核心，再构建 Capacitor 专用前端并同步资产/插件，随后运行 Gradle，不打开 Android Studio。测试命令额外编译原 Code 后端。已有当前前端产物时，可在设置正确 `JAVA_HOME` 后直接运行 `node scripts/run-android-gradle.mjs :app:connectedDebugAndroidTest`。

有多台设备时设置 `ANDROID_SERIAL` 选择目标。测试不申请“所有文件访问”，不打开权限设置，不连接 Git 服务器；仅在应用自己的外部目录下创建随机命名的合成工程，结束后删除。测试不操作用户工程。

## 原生回归覆盖

`NativeWorkspaceTest` 替换了原先包名断言错误的模板测试：

1. 启动真实 MainActivity，检查四个插件和权限接口的实际导出。
2. 等待打包前端挂载，通过真实 JavaScript → Capacitor → Java 异步桥检查权限与原生插件可用性。
3. 用真实 JGit 完成初始化、本地 bare remote、提交、推送、克隆和拉取；核对中文/补充平面字符/emoji/CRLF、JSONC 原字节和 Code SQLite 二进制原字节。脏工作区拉取拒绝后，文件和 HEAD 必须保持。
4. 用 Code 所属 schema、SQL 变更算法和原桌面 SQLiteBackend 生成数据库。Android 验证新建和读取，再继续实际 Code 创建的 DB，改名后保留原 UUID、历史与汇总，拒绝旧快照覆盖，并保留未知表和未知列；执行 checkpoint 后导出合成数据库供 Code 原后端重读。
5. 真实 FileObserver 检查既有子目录和动态新增子目录，停止订阅后不再通知。

SQLite 夹具位于 Android `app/build/generated/anhNativeTestAssets`，由 Gradle 测试构建从当前共享核心生成，不提交手抄 schema 或二进制夹具。

## 桌面重读 Android 产物

测试将合成 DB 导出到应用内部 `files/android-code-roundtrip.db`。使用下面的二进制安全脚本拉回并自动执行原 Code 后端核对。目标必须是一个尚不存在的新目录，不覆盖用户工程；`ANH_ADB` 可指定 adb 可执行文件路径。

```sh
node scripts/pull-android-tracking-roundtrip.mjs <测试设备序列号> <新建的专用临时工程目录>
```

也可对已经正确拉回的合成工程运行 `node scripts/verify-android-tracking-roundtrip.mjs <专用临时工程>`。核对先使用共享模型验证完整快照和未知表/列，再由原 Code SQLiteBackend 打开，检查本地路径恢复、原 UUID、写作历史、索引和项目/文件汇总。

## 验证记录

本机隔离的 Android 16 / API 36.1 x86_64 模拟器，应用 target/compile SDK 35，JDK 21.0.8。没有修改用户 AVD 或连接真实 Git 服务器。

- Capacitor 专用生产 UI 构建和插件同步通过，日志 `.android-native-capacitor-ui.log`。
- 最初为绕过 wrapper 下载使用缓存 Gradle 8.14.4 完成 APK 与测试 APK 构建；随后固定的 Gradle **8.11.1** 也完成两包构建，`BUILD SUCCESSFUL`，见 `.android-native-exact-assemble.log`，wrapper 版本见 `.android-native-exact-wrapper.log`。
- 将固定版本产出的 APK/测试包安装到专用模拟器，用标准 `am instrument -w` 运行：**OK (5 tests)**，79.534 秒，见 `.android-native-install.log` 与 `.android-native-instrumentation.log`。Gradle `connectedDebugAndroidTest` 因设备测试驱动额外依赖下载等待而中断，未记为成功；上述真实 instrumentation 才是本轮运行证据。
- 二进制拉回原生修改的 DB，Code 原 SQLiteBackend 重读通过，见 `.android-native-code-roundtrip.log`；合成工程保留在任务根 `.android-validation/code-roundtrip`。
- 原 Code 完整编译和四个宿主验收脚本 ESLint 通过，见 `.android-native-code-compile.log` 与 `.android-native-final-scripts-lint.log`。本批没有修改共享 TS 业务逻辑，没有把上批 1049 项 Web 结果重复计作新增 Android 验证。
- 固定 Gradle 8.11.1 的 `:app:lintDebug` 最终通过，**0 errors / 15 warnings**，见 `.android-native-lint-online.log` 和 Android `app/build/reports/lint-results-debug.{html,xml,txt}`。初次离线缺少 Capacitor 自身测试的 coroutines 依赖，补齐后完整扫描通过；保留图标/Manifest/未用资源提示及来自 JGit jar 的两条 `TrustAllX509TrustManager` 提示，没有屏蔽检查，本批仍不宣称已验收公网 TLS/凭据。
- 打包页面已真实挂载并通过 JS 异步桥调用权限检查；应用日志保留在 `.android-native-app-runtime.log`。模拟器 MESA/ashmem、慢 Surface 同步和 ActivityScenario 关闭 WebView 时的 renderer 回收日志保留，不宣称 Android 系统日志完全无 warning/error。

当前 debug APK 为 `src-capacitor/android/app/build/outputs/apk/debug/app-debug.apk`，20,639,164 字节，SHA256 `0575f9e6807680abb49a04b61a9e6fe6956921da7031b11225e4ea32033aff03`。这是可本地审阅/安装的调试包，不是发布构建。

专用模拟器 `emulator-5580` 在测试和 DB 拉回之后已正常关闭，见 `.android-native-emulator-shutdown.log`。合成数据库和构建日志保留便于复核；没有提交或部署，原移植目标保持 active。

初次官方 all 分发下载超时、离线缺少 Kotlin 编译器、PowerShell 未引号包裹 `-D` 参数的失败日志均保留；后续修复工具链调用并重新构建。临时镜像下载的 Gradle 严格比对官方 SHA256，Kotlin 编译器比对 Maven 官方 SHA1；仓库仍使用官方分发和 Maven 地址，没有提交本机镜像初始化脚本或绝对 SDK/JDK 路径。

## 边界

本地 Git remote 测试不覆盖公网 HTTPS 供应商凭据、证书与网络策略，也不覆盖 SAF/content URI 或 `.git` worktree 指针。原生 Git 当前操作有真实路径的外部存储工程。SQLite 并发保护按原行快照执行，不承诺跨文件全局事务。

模拟器验收不等于所有 Android 版本、真实手机输入法、存储厂商实现和长时间后台运行均已验证。独立扩展分发、更多 Node/vscode/MCP、完整 Typst 编译字体等持续目标范围保持，未在本批宣称完成。
