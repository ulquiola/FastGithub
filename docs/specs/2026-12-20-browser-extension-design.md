# FastGithub 浏览器扩展设计（Chrome/Edge）

- 日期：2026-12-20
- 状态：设计待复核
- 扩展版本：0.1.0（独立于 App 版本）
- 交付形态：仓库内未打包目录，开发者模式加载

## 1. 背景与目标

FastGithub 目前有三种使用方式：显式代理 `127.0.0.1:38457`、Windows 透明拦截、macOS 系统代理。系统代理会影响整机所有应用，并可能与 VPN、其他代理工具冲突。浏览器扩展只接管 Chrome/Edge 自己的代理设置，复用现有 PAC：命中域名走 FastGithub，其余直连。

目标：

- G1：在 Chrome/Edge 弹窗中一键启用/关闭“仅此浏览器”的 FastGithub 代理。
- G2：复用现有 PAC（`http://127.0.0.1:<proxyPort>/`），不改 Go 服务端。
- G3：应用离线时自动清空代理，避免浏览器断网。
- G4：显示应用版本、代理端口、证书状态；证书未安装时给出警告和 Web UI 链接。
- G5：以未打包目录交付，开发者模式加载，不依赖商店账号。

非目标：

- Safari、Firefox。
- 安装 CA、开关系统代理、控制透明拦截。
- 应用商店上架、自动更新。
- native messaging、进程管理。
- 修改 PAC 规则或域名配置（仍由 App 的 `conf.d` 决定）。

## 2. 现有可复用能力

| 能力 | 位置 | 扩展用途 |
|---|---|---|
| PAC | `GET http://127.0.0.1:<proxyPort>/`（`internal/mitm/pac.go`） | `chrome.proxy` 的 `pacScript.url` |
| 状态 | `GET http://127.0.0.1:<uiPort>/api/status` | 版本、proxyPort、uiPort；无需令牌 |
| 证书状态 | `GET http://127.0.0.1:<uiPort>/api/cert/status` | installed、scope；无需令牌 |
| Web UI | `http://127.0.0.1:<uiPort>/` | “打开 Web 界面”按钮 |

约束：

- UI 和代理都只监听回环；扩展的 `host_permissions` 仅 `http://127.0.0.1/*`。
- 修改类接口需要 `X-FastGithub-Token`；扩展不调用它们。
- PAC 返回 `PROXY host:port`（命中）或 `DIRECT`（未命中）；扩展不修改 PAC 内容。

## 3. 方案

采用 `chrome.proxy` 的 `pac_script` 模式：

- 开启：`chrome.proxy.settings.set`，value 为 `pac_script`，PAC URL 为 `http://127.0.0.1:<proxyPort>/?v=<时间戳>`，scope 为 `regular`。
- 关闭：`chrome.proxy.settings.clear`，scope 为 `regular`。
- `v=<时间戳>` 用于避免 Chrome 缓存旧 PAC（域名规则更新后重新拉取）。
- 代理端口从 `/api/status` 的 `proxyPort` 读取；UI 端口由 options 配置，默认 `38470`。

备选方案（不采用）：

- 固定代理 `fixed_servers`：所有流量都走 FastGithub，未命中域名只是盲隧道，隐私和性能更差。
- native messaging：能做系统代理/证书，但需要 host manifest、跨平台安装和令牌配对，超出范围。

## 4. 组件与文件

```text
browser-extension/
  manifest.json
  background.js
  popup.html
  popup.js
  popup.css
  options.html
  options.js
  icons/icon16.png ... icon128.png
  README.md
```

- `manifest.json`：MV3；权限 `proxy`、`storage`、`alarms`；`host_permissions` 为 `http://127.0.0.1/*`；`action.default_popup`；`options_ui`；图标。
- `background.js`：状态机、PAC 应用/清理、30 秒 alarm、消息处理。
- `popup`：开关、状态、证书警告、打开 Web UI/设置。
- `options`：UI 端口、测试连接；显示发现的版本和 proxyPort。
- `README.md`：Chrome/Edge 加载步骤、CA 前提、验收清单、限制。

图标由 `assets/AppIcon.png` 用 `sips` 生成 16/32/48/128；提交 PNG，不需要构建步骤。

## 5. 状态机

存储（`chrome.storage.local`）：

- `enabled`：用户希望启用，默认 `false`。
- `uiPort`：默认 `38470`。

派生状态：

- `online`：`/api/status` 2 秒内返回 200。
- `certInstalled`：`/api/cert/status` 的 `installed`；未知时不显示警告。
- `conflict`：`chrome.proxy.settings.get().levelOfControl` 为 `controlled_by_other_extensions` 或 `not_controllable`。

刷新时机：弹窗打开、`onInstalled`、`onStartup`、`alarms`（30 秒）、用户切换、options 保存。

规则：

1. `enabled && online && !conflict`：设置 PAC，badge 显示绿色 `ON`。
2. `enabled && !online`：清空本扩展的代理设置，badge 显示橙色 `!`；popup 说明“等待 FastGithub 启动”。
3. `enabled && conflict`：不调用 set/clear，badge 显示橙色 `!`；popup 提示“代理设置被其他扩展接管”。
4. `!enabled`：清空代理，badge 显示灰色 `OFF`；popup 显示“浏览器直连”。

用户切换：

- 开：写入 `enabled=true`，立即刷新；若应用离线，保留 `enabled=true`（等应用启动后自动生效），但代理先清空。
- 关：写入 `enabled=false`，立即清空代理。

离线与恢复：

- 应用退出后，最多 30 秒（Chrome 可能把 alarm 下限钳到 60 秒）清空代理；浏览器恢复直连。
- 应用启动后，下一次 alarm 自动重新设置 PAC。

隐身窗口：`scope` 使用 `regular`，MVP 不额外处理隐身模式；是否继承取决于扩展的隐身模式设置。

## 6. 弹窗与交互

- 标题：FastGithub。
- 开关：为此浏览器启用。
- 状态行：
  - ON：`已启用 · v0.6.3 · 127.0.0.1:38457`
  - 等待：`已启用，等待 FastGithub 启动（当前直连）`
  - OFF：`未启用 · 浏览器直连`
  - 冲突：`代理设置被其他扩展接管`
- 证书警告（仅当在线且 `installed=false`）：`CA 未安装，HTTPS 站点会报证书错误`，附“打开 Web 界面”。
- 按钮：`打开 Web 界面`、`设置`。
- 不显示令牌，不提供安装证书按钮。

## 7. 错误处理

| 情况 | 行为 |
|---|---|
| `/api/status` 超时或非 200 | 视为离线；清空代理；badge `!` |
| `/api/cert/status` 失败 | 证书状态未知，不显示误导性警告 |
| `chrome.proxy.settings.set` 抛错 | badge `!`，popup 显示错误文本；不写 `enabled=false` |
| `levelOfControl` 冲突 | 不覆盖，badge `!`，提示用户先关闭其他代理扩展 |
| PAC URL 无法拉取 | Chrome 会走直连或报错；下一次 alarm 重新设置 |
| UI 端口写错 | 连接失败，popup 提示检查设置 |

## 8. 安全与隐私

- 扩展只访问 `http://127.0.0.1/*`，不发外部请求。
- 不读取页面内容，不注入 content script，不申请 `tabs` 或 `webRequest`。
- 不使用 UI token；只调用只读接口；不修改 App 状态。
- PAC 和代理都在本机；本机恶意进程冒充 `38470`/`38457` 属于本地信任边界，设计不额外防护。
- 证书仍由 App 安装；扩展只显示状态，避免扩展获得证书写入能力。

## 9. 验收

1. Chrome `chrome://extensions` 与 Edge `edge://extensions` 开发者模式加载 `browser-extension/`，无 manifest 错误。
2. 开启：`chrome.proxy.settings.get` 显示 `pac_script`；访问 `https://github.com` 在 FastGithub 日志出现记录；访问未命中域名（如本地 HTTP 服务）不经过代理。
3. 关闭：`chrome.proxy.settings.get` 不是 PAC；浏览器直连。
4. 退出 App：30 秒内 badge 变 `!`，PAC 被清空，浏览器仍能访问普通网站；重新启动 App 后 30 秒内 badge 回 `ON`。
5. 证书未安装：popup 显示警告；安装后（App 菜单或 Web UI）警告消失。
6. 修改 UI 端口：options 保存后能重新连接；错误端口有明确提示。
7. 另一代理扩展接管时：不覆盖，提示冲突。

## 10. 交付与文档

- 目录：`browser-extension/`，未打包，无构建步骤。
- README 写明 Chrome/Edge 加载步骤、CA 前提、限制（仅 Chromium、Safari/Firefox 不支持、建议不要同时开系统代理）。
- 主 README 增加一小节“浏览器扩展（Chrome/Edge）”，链接到 `browser-extension/README.md`。
- 不新增 Go 依赖，不改现有测试；扩展本身无 npm 依赖。

## 11. 后续（不在本次范围）

- Firefox 适配：独立 manifest/API，CA 需单独信任。
- 商店上架与自动更新。
- native messaging：从弹窗安装 CA 或开关系统代理。
- PAC 规则可视化或按站点开关。
