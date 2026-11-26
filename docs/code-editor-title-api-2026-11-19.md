# Code 标题栏贡献点（2026-11-19）

Lite 标签页右上角采用 VS Code 的声明式扩展点：`contributes.commands`、`contributes.menus["editor/title"]` 和 `contributes.submenus`。处理函数仍通过 `import { commands } from 'vscode'` 注册。VS Code 本身没有 `window.addEditorTitleButton` 这样的公共方法，Lite 也不创建该名称的替代 API。

Code 的 package.json 与中文 NLS 经同一个共享核心生成步骤导出 `CODE_EDITOR_CONTRIBUTIONS`。Lite 加载原来的 editor/title 声明，目前已有处理函数的命令会显示，例如 Code 的批注按钮；其他命令随移植和注册后启用。现有 Lite 保存、剪贴板和编辑模式动作经适配器接入同一机制，排版改用声明式子菜单。

## 新模块的声明与处理函数

沿用 Code 扩展 manifest 的字段：

```json
{
  "contributes": {
    "commands": [{
      "command": "example.inspect",
      "title": "检查当前文档",
      "icon": "$(inspect)",
      "enablement": "!editorReadonly"
    }],
    "menus": { "editor/title": [{
      "command": "example.inspect",
      "when": "editorLangId == markdown && resourceScheme == file",
      "group": "navigation@20"
    }] }
  }
}
```

```ts
import { commands, window } from 'vscode';

context.subscriptions.push(commands.registerCommand('example.inspect', (uri) => {
  // Title commands receive the clicked tab's resource URI.
  // activeTextEditor is scoped to that tab during the command, including async work.
  const editor = window.activeTextEditor;
  // ...portable command logic...
}));
```

Lite 的宿主适配器调用 `registerEditorContributions(manifest.contributes)` 装载声明；它返回可释放的 Disposable。这是 Lite 的 manifest 加载入口，不伪称 VS Code 公共运行时方法。Code 端继续由扩展宿主装载同一声明。

## 支持范围

- `navigation@序号` 在右上角直接显示，其他组进入更多菜单，按组排序并显示分隔线；子菜单可递归嵌套，循环引用会被忽略。
- 支持 `title`、`shortTitle`、`category`、`enablement`、菜单 `when`、`alt` 和主题图标 `$(name)`；按住 Alt 显示替代命令。
- 支持浅色/深色图标路径，路径须由加载模块的 `resolveIcon` 适配器解析为打包资源 URL。Code 的批注 SVG 直接复用原资源。
- `commands.executeCommand('setContext', key, value)` 更新上下文；传 undefined 删除该键。
- 条件支持布尔值、否定、括号、与/或、相等/不等、数字比较、正则匹配、`in` 与 `not in`。正则支持 i/m/s/u 标志。无效表达式返回 false，不执行源码。
- 资源、语言、只读、选区、多选区、焦点、脏状态来自对应标签页；`config.*` 使用同一 Code 设置层并响应变化。
- 点击命令绑定到该标签页，而非随后获得焦点的组；图片/富文本等没有 Monaco 实例的标签页不会借用其他组的 activeTextEditor。
- 命令尚未注册时隐藏；已注册但 enablement 不满足时显示为禁用。释放声明或命令会刷新界面。

这不包含完整 VS Code 扩展宿主、任意扩展安装或其他菜单位置的通用 UI；只装载已移植模块的声明和处理函数。

## 验证

测试直接读取 Code 的标题栏声明，验证中文标题、资源条件、对应标签页命令作用域、无文本视图时的作用域隔离，并覆盖分组、子菜单、替代命令、setContext、禁用和释放。条件解析覆盖正常和错误表达式。浏览器与 Android 触屏交互仍需设备验收。
