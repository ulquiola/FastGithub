# FastGithub 浏览器扩展（Chrome/Edge）

只在 Chrome/Edge 里启用 FastGithub，不改系统代理。扩展用现有 PAC：
命中 FastGithub 域名规则的请求走 `127.0.0.1:38457`，其余直连。

## 获取

- 源码仓库：使用 `browser-extension/` 目录。
- Release：下载 `fastgithub-browser-extension-*.zip`，解压后选择其中的目录。
- macOS App：`FastGithub.app/Contents/Resources/browser-extension`（右键“显示包内容”）。

## 前提

- FastGithub 应用正在运行（默认代理端口 38457，Web UI 端口 38470）。
- HTTPS 站点需要先安装 FastGithub 的 CA（应用菜单或 Web UI）。
- Chrome/Edge 桌面版（Chromium MV3）；不支持 Safari/Firefox。
- 不要同时开启应用菜单栏的“系统代理”，避免两层代理叠加。本扩展只控制浏览器，关闭扩展只会恢复浏览器原有代理设置（通常是直连），不会改动系统代理。

## 安装（未打包）

### Edge

1. 打开 `edge://extensions`，开启“开发人员模式”。
2. 点“加载解压缩的扩展”，选择本目录 `browser-extension/`。
3. 固定 FastGithub 图标到工具栏。

### Chrome

1. 打开 `chrome://extensions`，开启“开发者模式”。
2. 点“加载已解压的扩展程序”，选择本目录 `browser-extension/`。

## 使用

- 点工具栏图标 → 打开“仅此浏览器”开关。
- 弹窗显示应用版本、代理端口和证书状态。
- 关闭开关后，浏览器恢复原有代理设置（通常是直连）。
- “打开 Web 界面”进入 `http://127.0.0.1:38470/`；“设置”修改 Web UI 端口。

## 行为

- 扩展每 30 秒检查一次 FastGithub（Chrome 可能把 alarm 下限钳到 60 秒）。
- 应用退出后自动清空浏览器代理，浏览器恢复原有代理设置（通常是直连），badge 变 `!`。
- 应用恢复后，下一次检查自动重新设置 PAC，badge 回 `ON`。
- 其他扩展接管代理时，本扩展不覆盖，badge 显示 `!`。
- 证书未安装时弹窗显示警告，但不会自动安装。

## 限制

- 只影响当前浏览器；不改系统代理，其他应用不受影响。系统代理若已由应用菜单栏开启，关闭扩展后浏览器仍会走它；应用退出后该代理不可用，普通网站可能无法访问。
- 不处理 Safari/Firefox；Firefox 需要单独信任 CA。
- 隐身窗口是否生效取决于扩展的隐身模式设置，本次未单独处理。
- 本机端口冒充（其他进程占用 38470/38457）属于本地信任边界，扩展不额外防护。

## 权限

- `proxy`：设置浏览器 PAC。
- `storage`：保存开关和 UI 端口。
- `alarms`：30 秒健康检查。
- `host_permissions`：仅 `http://127.0.0.1/*`。
- 不申请 `tabs`、`webRequest`，不注入 content script，不读取页面内容。

## 手动验收

1. 先在 FastGithub 菜单栏关闭“系统代理”（避免两层代理叠加）。
2. Edge 加载扩展，无 manifest 错误。
3. 开启开关，控制台执行 `chrome.proxy.settings.get({incognito:false}, console.log)`，应为 `pac_script`。
4. 访问 `https://github.com`，FastGithub 日志有记录；访问 `https://example.com` 不经过 FastGithub。
5. 关闭开关，浏览器恢复原有代理设置（通常是直连）。
6. 退出 FastGithub，等待 30~60 秒，badge 变 `!`，普通网站仍可访问；启动 FastGithub 后 badge 回 `ON`。
7. 证书未安装时弹窗有警告；安装后警告消失。
8. 设置页改错端口有提示，改回 38470 能连上。
