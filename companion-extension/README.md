# ANH Lite Git Companion (Manifest V3)

本地免代理 Git Smart HTTP 伴随扩展，用于让浏览器版 **Andrea Novel Helper Lite** 直接与 GitHub、GitLab、Gitee、Codeberg 以及自建 Gitea / Forgejo / GitLab 执行完整的 `clone / fetch / pull / push`。

## 为什么需要它？
- 浏览器网页直连 Git Smart HTTP 接口会受 CORS 限制；
- 使用本扩展后，HTTP 请求直接由你本机浏览器的扩展后台发出，**私有仓库 Access Token 不会经过任何第三方中转服务器**，并且保持本地 `.git/` 对象与历史完整一致。

## 安装方法（Chrome / Edge）
1. 打开扩展管理页：Edge 访问 `edge://extensions/`，Chrome 访问 `chrome://extensions/`；
2. 开启右上角 **开发者模式**；
3. 点击 **加载解压缩的扩展**，选择本目录 `NovelHelperLite/companion-extension`；
4. 刷新 ANH Lite 页面，在源代码管理面板的「远程与同步设置」中即可看到 **浏览器伴随扩展已连接**。

## 授权自建 Git 服务器
默认已包含 `github.com`、`gitlab.com`、`gitee.com`、`codeberg.org` 权限；如果你使用自建 Gitea / Forgejo / GitLab，点击浏览器右上角的扩展图标，输入服务器地址（例如 `https://git.example.com`）点 **授权该 Git 域名** 即可。
