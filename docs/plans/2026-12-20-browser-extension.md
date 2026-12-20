# FastGithub 浏览器扩展（Chrome/Edge）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Chrome/Edge 中用未打包 MV3 扩展一键启用“仅此浏览器”的 FastGithub PAC 代理，不改系统代理；应用离线时自动清空代理。

**Architecture:** `state.js` 只放纯状态判断，`controller.js` 用注入的 `chrome`/`fetchJSON` 执行状态机，`background.js` 只做 Chrome API 接线。`popup` 显示开关、状态和证书警告；`options` 配置 Web UI 端口。服务端复用现有 PAC 和只读 API，不改 Go 代码。

**Tech Stack:** Chrome/Edge MV3、原生 HTML/CSS/ES modules、Node 26 内置 `node:test`（仅测试，无 npm 依赖）、macOS `sips` 生成图标。

**Spec:** `docs/specs/2026-12-20-browser-extension-design.md`

## Global Constraints

- 仅 Chrome/Edge（Chromium MV3）；不支持 Safari/Firefox。
- 扩展只访问 `http://127.0.0.1/*`；不申请 `tabs`、`webRequest`，不注入 content script。
- 不修改 Go 代码，不改现有 Go 测试，不新增 Go 依赖。
- 不使用 UI token；只调用只读 `/api/status` 和 `/api/cert/status`。
- 不安装 CA，不开关系统代理；证书未安装只显示警告。
- 交付为 `browser-extension/` 未打包目录，无构建步骤。
- 代理端口从 `/api/status` 的 `proxyPort` 读取；UI 端口默认 `38470`。
- PAC URL 必须带 `?v=<时间戳>`，避免 Chrome 缓存旧 PAC。
- 应用离线时清空代理；`enabled` 用户意图保留，应用恢复后自动重设。
- 扩展版本固定 `0.1.0`；界面文案中文，代码标识英文。
- 每个任务结束运行 `node --test browser-extension/test/*.test.js`，并提交。

---

### Task 1: 纯状态模块与单元测试

**Files:**
- Create: `browser-extension/package.json`
- Create: `browser-extension/state.js`
- Create: `browser-extension/test/state.test.js`

**Interfaces:**
- Produces: `DEFAULT_SETTINGS`、`normalizeSettings(raw)`、`isValidPort(value)`、`statusURL(uiPort)`、`certStatusURL(uiPort)`、`webUIURL(uiPort)`、`pacURL(proxyPort, cacheBust)`、`parseStatus(data)`、`decideAction({enabled, online, conflict, proxyPort})`、`badgeFor({enabled, online, conflict})`
- Consumes: 无

- [ ] **Step 1: 写失败测试**

`browser-extension/test/state.test.js`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  normalizeSettings,
  isValidPort,
  statusURL,
  certStatusURL,
  webUIURL,
  pacURL,
  parseStatus,
  decideAction,
  badgeFor,
} from '../state.js';

test('normalizeSettings 使用默认值', () => {
  assert.deepEqual(normalizeSettings(), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings({}), DEFAULT_SETTINGS);
});

test('normalizeSettings 保留合法端口和 enabled', () => {
  assert.deepEqual(normalizeSettings({ uiPort: 40000, enabled: true }), {
    uiPort: 40000,
    enabled: true,
  });
});

test('normalizeSettings 修正非法端口', () => {
  for (const uiPort of [0, 65536, 1.5, 'abc', null]) {
    assert.equal(normalizeSettings({ uiPort }).uiPort, DEFAULT_SETTINGS.uiPort);
  }
});

test('isValidPort 只接受 1~65535 的整数', () => {
  assert.equal(isValidPort(1), true);
  assert.equal(isValidPort(65535), true);
  assert.equal(isValidPort('38470'), true);
  assert.equal(isValidPort(0), false);
  assert.equal(isValidPort(65536), false);
  assert.equal(isValidPort(38470.5), false);
});

test('URL helpers', () => {
  assert.equal(statusURL(38470), 'http://127.0.0.1:38470/api/status');
  assert.equal(certStatusURL(38470), 'http://127.0.0.1:38470/api/cert/status');
  assert.equal(webUIURL(38470), 'http://127.0.0.1:38470/');
  assert.equal(pacURL(38457, 123), 'http://127.0.0.1:38457/?v=123');
});

test('parseStatus 接受合法响应', () => {
  assert.deepEqual(parseStatus({ version: 'v0.6.3', proxyPort: 38457 }), {
    online: true,
    proxyPort: 38457,
    version: 'v0.6.3',
  });
});

test('parseStatus 拒绝非法响应', () => {
  assert.equal(parseStatus(null), null);
  assert.equal(parseStatus({}), null);
  assert.equal(parseStatus({ proxyPort: 0 }), null);
  assert.equal(parseStatus({ proxyPort: 70000 }), null);
});

test('decideAction: 冲突优先', () => {
  assert.deepEqual(
    decideAction({ enabled: true, online: true, conflict: true, proxyPort: 38457 }),
    { type: 'conflict' },
  );
});

test('decideAction: 未启用清空', () => {
  assert.deepEqual(
    decideAction({ enabled: false, online: true, conflict: false, proxyPort: 38457 }),
    { type: 'clear', reason: 'disabled' },
  );
});

test('decideAction: 离线清空', () => {
  assert.deepEqual(
    decideAction({ enabled: true, online: false, conflict: false, proxyPort: 38457 }),
    { type: 'clear', reason: 'offline' },
  );
});

test('decideAction: 端口非法清空', () => {
  assert.deepEqual(
    decideAction({ enabled: true, online: true, conflict: false, proxyPort: null }),
    { type: 'clear', reason: 'bad-port' },
  );
});

test('decideAction: 应用 PAC', () => {
  assert.deepEqual(
    decideAction({ enabled: true, online: true, conflict: false, proxyPort: 38457 }),
    { type: 'apply', proxyPort: 38457 },
  );
});

test('badgeFor', () => {
  assert.deepEqual(badgeFor({ enabled: true, online: true, conflict: false }), {
    text: 'ON',
    color: '#137333',
  });
  assert.deepEqual(badgeFor({ enabled: true, online: false, conflict: false }), {
    text: '!',
    color: '#B06000',
  });
  assert.deepEqual(badgeFor({ enabled: false, online: true, conflict: false }), {
    text: 'OFF',
    color: '#5F6368',
  });
  assert.deepEqual(badgeFor({ enabled: true, online: true, conflict: true }), {
    text: '!',
    color: '#B06000',
  });
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd browser-extension && node --test test/state.test.js`

Expected: FAIL，错误包含 `Cannot find module '../state.js'`。

- [ ] **Step 3: 创建 package.json**

`browser-extension/package.json`：

```json
{
  "name": "fastgithub-browser-extension",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "test": "node --test test/*.test.js"
  }
}
```

- [ ] **Step 4: 实现 state.js**

`browser-extension/state.js`：

```js
export const DEFAULT_SETTINGS = Object.freeze({
  uiPort: 38470,
  enabled: false,
});

export function isValidPort(value) {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function normalizeSettings(raw = {}) {
  return {
    uiPort: isValidPort(raw.uiPort) ? Number(raw.uiPort) : DEFAULT_SETTINGS.uiPort,
    enabled: raw.enabled === true,
  };
}

export function statusURL(uiPort) {
  return `http://127.0.0.1:${uiPort}/api/status`;
}

export function certStatusURL(uiPort) {
  return `http://127.0.0.1:${uiPort}/api/cert/status`;
}

export function webUIURL(uiPort) {
  return `http://127.0.0.1:${uiPort}/`;
}

export function pacURL(proxyPort, cacheBust = Date.now()) {
  return `http://127.0.0.1:${proxyPort}/?v=${cacheBust}`;
}

export function parseStatus(data) {
  if (!data || typeof data !== 'object' || !isValidPort(data.proxyPort)) {
    return null;
  }
  return {
    online: true,
    proxyPort: Number(data.proxyPort),
    version: typeof data.version === 'string' ? data.version : '',
  };
}

export function decideAction({ enabled, online, conflict, proxyPort }) {
  if (conflict) {
    return { type: 'conflict' };
  }
  if (!enabled) {
    return { type: 'clear', reason: 'disabled' };
  }
  if (!online) {
    return { type: 'clear', reason: 'offline' };
  }
  if (!isValidPort(proxyPort)) {
    return { type: 'clear', reason: 'bad-port' };
  }
  return { type: 'apply', proxyPort: Number(proxyPort) };
}

export function badgeFor({ enabled, online, conflict }) {
  if (conflict) {
    return { text: '!', color: '#B06000' };
  }
  if (!enabled) {
    return { text: 'OFF', color: '#5F6368' };
  }
  if (!online) {
    return { text: '!', color: '#B06000' };
  }
  return { text: 'ON', color: '#137333' };
}
```

- [ ] **Step 5: 运行测试，确认通过**

Run: `cd browser-extension && node --test test/state.test.js`

Expected: PASS，13 个测试全部通过。

- [ ] **Step 6: 提交**

```bash
git add browser-extension/package.json browser-extension/state.js browser-extension/test/state.test.js
git commit -m "feat(extension): 添加纯状态逻辑与单元测试"
```

---

### Task 2: 控制器与 Chrome API 假实现测试

**Files:**
- Create: `browser-extension/controller.js`
- Create: `browser-extension/test/controller.test.js`

**Interfaces:**
- Consumes: `normalizeSettings`、`statusURL`、`certStatusURL`、`pacURL`、`parseStatus`、`decideAction`、`badgeFor`、`isValidPort`（来自 Task 1）
- Produces: `ALARM = 'fastgithub-health'`、`createController({ chrome, fetchJSON, now })`，返回 `{ refresh, getState, setEnabled, setUIPort }`
- `refresh()`/`getState()` 返回 state：`{ enabled, online, conflict, version, proxyPort, uiPort, certInstalled, action, error }`

- [ ] **Step 1: 写失败测试**

`browser-extension/test/controller.test.js`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALARM, createController } from '../controller.js';

function fakeChrome({
  enabled = false,
  uiPort = 38470,
  level = 'controllable_by_this_extension',
} = {}) {
  const storage = { enabled, uiPort };
  const calls = { set: [], clear: 0, badgeText: [], badgeColor: [], saved: null };
  return {
    calls,
    storage,
    chrome: {
      storage: {
        local: {
          async get(keys) {
            return Object.fromEntries(keys.map((key) => [key, storage[key]]));
          },
          async set(values) {
            Object.assign(storage, values);
            calls.saved = { ...storage };
          },
        },
      },
      proxy: {
        settings: {
          async get() {
            return { levelOfControl: level };
          },
          async set(details) {
            calls.set.push(details);
          },
          async clear() {
            calls.clear += 1;
          },
        },
      },
      action: {
        async setBadgeBackgroundColor({ color }) {
          calls.badgeColor.push(color);
        },
        async setBadgeText({ text }) {
          calls.badgeText.push(text);
        },
      },
    },
  };
}

function fakeFetch(routes) {
  return async (url) => {
    for (const [path, value] of Object.entries(routes)) {
      if (url.endsWith(path)) {
        if (value instanceof Error) {
          throw value;
        }
        return value;
      }
    }
    throw new Error(`unexpected URL: ${url}`);
  };
}

test('ALARM 名称稳定', () => {
  assert.equal(ALARM, 'fastgithub-health');
});

test('应用在线且启用时设置 PAC', async () => {
  const { chrome, calls } = fakeChrome({ enabled: true });
  const controller = createController({
    chrome,
    now: () => 123,
    fetchJSON: fakeFetch({
      '/api/status': { version: 'v0.6.3', proxyPort: 38457 },
      '/api/cert/status': { installed: true },
    }),
  });
  const state = await controller.refresh();
  assert.equal(state.online, true);
  assert.equal(state.proxyPort, 38457);
  assert.equal(calls.set.length, 1);
  assert.equal(calls.set[0].value.mode, 'pac_script');
  assert.equal(calls.set[0].value.pacScript.url, 'http://127.0.0.1:38457/?v=123');
  assert.equal(calls.set[0].scope, 'regular');
  assert.equal(calls.badgeText.at(-1), 'ON');
  assert.equal(calls.badgeColor.at(-1), '#137333');
});

test('应用离线时清空代理并保留 enabled', async () => {
  const { chrome, calls } = fakeChrome({ enabled: true });
  const controller = createController({
    chrome,
    fetchJSON: async () => {
      throw new Error('offline');
    },
  });
  const state = await controller.refresh();
  assert.equal(state.enabled, true);
  assert.equal(state.online, false);
  assert.equal(calls.clear, 1);
  assert.equal(calls.badgeText.at(-1), '!');
});

test('未启用时清空代理', async () => {
  const { chrome, calls } = fakeChrome({ enabled: false });
  const controller = createController({
    chrome,
    fetchJSON: fakeFetch({
      '/api/status': { proxyPort: 38457 },
      '/api/cert/status': { installed: true },
    }),
  });
  await controller.refresh();
  assert.equal(calls.clear, 1);
  assert.equal(calls.set.length, 0);
  assert.equal(calls.badgeText.at(-1), 'OFF');
});

test('其他扩展接管时不覆盖也不清空', async () => {
  const { chrome, calls } = fakeChrome({
    enabled: true,
    level: 'controlled_by_other_extensions',
  });
  const controller = createController({
    chrome,
    fetchJSON: fakeFetch({
      '/api/status': { proxyPort: 38457 },
      '/api/cert/status': { installed: true },
    }),
  });
  const state = await controller.refresh();
  assert.equal(state.conflict, true);
  assert.equal(calls.set.length, 0);
  assert.equal(calls.clear, 0);
  assert.equal(calls.badgeText.at(-1), '!');
});

test('setEnabled(true) 写入存储并设置 PAC', async () => {
  const { chrome, calls, storage } = fakeChrome({ enabled: false });
  const controller = createController({
    chrome,
    now: () => 456,
    fetchJSON: fakeFetch({
      '/api/status': { version: 'v0.6.3', proxyPort: 38457 },
      '/api/cert/status': { installed: true },
    }),
  });
  const state = await controller.setEnabled(true);
  assert.equal(storage.enabled, true);
  assert.equal(state.enabled, true);
  assert.equal(calls.set.length, 1);
});

test('setEnabled(true) 离线时保留 enabled 并清空代理', async () => {
  const { chrome, calls, storage } = fakeChrome({ enabled: false });
  const controller = createController({
    chrome,
    fetchJSON: async () => {
      throw new Error('offline');
    },
  });
  const state = await controller.setEnabled(true);
  assert.equal(storage.enabled, true);
  assert.equal(state.enabled, true);
  assert.equal(calls.clear, 1);
  assert.equal(calls.badgeText.at(-1), '!');
});

test('证书状态未知时不误报', async () => {
  const { chrome } = fakeChrome({ enabled: true });
  const controller = createController({
    chrome,
    fetchJSON: fakeFetch({
      '/api/status': { proxyPort: 38457 },
      '/api/cert/status': new Error('no cert api'),
    }),
  });
  const state = await controller.refresh();
  assert.equal(state.certInstalled, null);
});

test('证书未安装时报告 false', async () => {
  const { chrome } = fakeChrome({ enabled: true });
  const controller = createController({
    chrome,
    fetchJSON: fakeFetch({
      '/api/status': { proxyPort: 38457 },
      '/api/cert/status': { installed: false },
    }),
  });
  const state = await controller.refresh();
  assert.equal(state.certInstalled, false);
});

test('setUIPort 拒绝非法端口', async () => {
  const { chrome } = fakeChrome({ enabled: false });
  const controller = createController({
    chrome,
    fetchJSON: fakeFetch({}),
  });
  await assert.rejects(() => controller.setUIPort(70000), /端口必须是/);
});
```

- [ ] **Step 2: 运行测试，确认失败**

Run: `cd browser-extension && node --test test/controller.test.js`

Expected: FAIL，错误包含 `Cannot find module '../controller.js'`。

- [ ] **Step 3: 实现 controller.js**

`browser-extension/controller.js`：

```js
import {
  normalizeSettings,
  statusURL,
  certStatusURL,
  pacURL,
  parseStatus,
  decideAction,
  badgeFor,
  isValidPort,
} from './state.js';

export const ALARM = 'fastgithub-health';

export function createController({ chrome, fetchJSON, now = Date.now }) {
  async function getSettings() {
    const raw = await chrome.storage.local.get(['enabled', 'uiPort']);
    return normalizeSettings(raw);
  }

  async function saveSettings(settings) {
    await chrome.storage.local.set({
      enabled: settings.enabled,
      uiPort: settings.uiPort,
    });
  }

  async function proxyLevel() {
    try {
      const result = await chrome.proxy.settings.get({ incognito: false });
      return result?.levelOfControl || '';
    } catch {
      return '';
    }
  }

  async function readApp(uiPort) {
    try {
      const status = parseStatus(await fetchJSON(statusURL(uiPort)));
      return status || { online: false, proxyPort: null, version: '' };
    } catch {
      return { online: false, proxyPort: null, version: '' };
    }
  }

  async function readCert(uiPort) {
    try {
      const data = await fetchJSON(certStatusURL(uiPort));
      return { installed: data?.installed === true, known: true };
    } catch {
      return { installed: null, known: false };
    }
  }

  async function setPAC(proxyPort) {
    await chrome.proxy.settings.set({
      value: {
        mode: 'pac_script',
        pacScript: { url: pacURL(proxyPort, now()) },
      },
      scope: 'regular',
    });
  }

  async function clearProxy() {
    await chrome.proxy.settings.clear({ scope: 'regular' });
  }

  async function setBadge({ enabled, online, conflict }) {
    const badge = badgeFor({ enabled, online, conflict });
    await chrome.action.setBadgeBackgroundColor({ color: badge.color });
    await chrome.action.setBadgeText({ text: badge.text });
  }

  async function refresh() {
    const settings = await getSettings();
    const level = await proxyLevel();
    const conflict =
      level === 'controlled_by_other_extensions' || level === 'not_controllable';
    const status = await readApp(settings.uiPort);
    const cert = await readCert(settings.uiPort);
    const action = decideAction({
      enabled: settings.enabled,
      online: status.online,
      conflict,
      proxyPort: status.proxyPort,
    });

    let error = '';
    try {
      if (action.type === 'apply') {
        await setPAC(action.proxyPort);
      } else if (action.type === 'clear') {
        await clearProxy();
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }

    const state = {
      enabled: settings.enabled,
      online: status.online,
      conflict,
      version: status.version,
      proxyPort: status.proxyPort,
      uiPort: settings.uiPort,
      certInstalled: cert.known ? cert.installed : null,
      action: action.type,
      error,
    };
    await setBadge({
      enabled: state.enabled,
      online: state.online,
      conflict: state.conflict || Boolean(error),
    });
    return state;
  }

  async function setEnabled(enabled) {
    const settings = await getSettings();
    settings.enabled = Boolean(enabled);
    await saveSettings(settings);
    return refresh();
  }

  async function setUIPort(uiPort) {
    if (!isValidPort(uiPort)) {
      throw new Error('端口必须是 1~65535 的整数');
    }
    const settings = await getSettings();
    settings.uiPort = Number(uiPort);
    await saveSettings(settings);
    return refresh();
  }

  return { refresh, getState: refresh, setEnabled, setUIPort };
}
```

- [ ] **Step 4: 运行全部单元测试**

Run: `cd browser-extension && node --test test/*.test.js`

Expected: PASS，state 与 controller 全部通过。

- [ ] **Step 5: 提交**

```bash
git add browser-extension/controller.js browser-extension/test/controller.test.js
git commit -m "feat(extension): 添加代理状态控制器与假 Chrome 测试"
```

---

### Task 3: Manifest、后台服务与弹窗

**Files:**
- Create: `browser-extension/manifest.json`
- Create: `browser-extension/background.js`
- Create: `browser-extension/popup.html`
- Create: `browser-extension/popup.js`
- Create: `browser-extension/popup.css`
- Create: `browser-extension/icons/icon16.png`、`icon32.png`、`icon48.png`、`icon128.png`

**Interfaces:**
- Consumes: `ALARM`、`createController`（Task 2）
- Produces: 可在 Edge/Chrome 加载的 MV3 扩展；action 弹窗；30 秒健康检查；badge 状态

- [ ] **Step 1: 写 manifest.json**

`browser-extension/manifest.json`：

```json
{
  "manifest_version": 3,
  "name": "FastGithub 浏览器代理",
  "version": "0.1.0",
  "description": "仅为此浏览器启用 FastGithub 代理（PAC），不改系统代理。",
  "permissions": ["proxy", "storage", "alarms"],
  "host_permissions": ["http://127.0.0.1/*"],
  "background": {
    "service_worker": "background.js",
    "type": "module"
  },
  "action": {
    "default_title": "FastGithub",
    "default_popup": "popup.html",
    "default_icon": {
      "16": "icons/icon16.png",
      "32": "icons/icon32.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  },
  "icons": {
    "16": "icons/icon16.png",
    "32": "icons/icon32.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
}
```

- [ ] **Step 2: 写后台服务**

`browser-extension/background.js`：

```js
import { ALARM, createController } from './controller.js';

async function fetchJSON(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

const controller = createController({ chrome, fetchJSON });

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
  controller.refresh();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
  controller.refresh();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) {
    controller.refresh();
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'getState') {
    controller
      .getState()
      .then(sendResponse)
      .catch((error) => sendResponse({ error: String(error) }));
    return true;
  }
  if (message?.type === 'setEnabled') {
    controller
      .setEnabled(Boolean(message.enabled))
      .then(sendResponse)
      .catch((error) => sendResponse({ error: String(error) }));
    return true;
  }
  if (message?.type === 'setUIPort') {
    controller
      .setUIPort(Number(message.uiPort))
      .then(sendResponse)
      .catch((error) => sendResponse({ error: String(error) }));
    return true;
  }
  return false;
});
```

- [ ] **Step 3: 写弹窗页面**

`browser-extension/popup.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>FastGithub</title>
    <link rel="stylesheet" href="popup.css" />
  </head>
  <body>
    <main class="card">
      <header class="header">
        <img src="icons/icon32.png" width="28" height="28" alt="" />
        <div>
          <h1>FastGithub</h1>
          <p class="subtitle">仅此浏览器</p>
        </div>
        <label class="switch" aria-label="启用 FastGithub 代理">
          <input id="toggle" type="checkbox" />
          <span class="slider"></span>
        </label>
      </header>
      <p id="status" class="status">正在读取状态…</p>
      <p id="cert" class="warn" hidden></p>
      <p id="error" class="error" hidden></p>
      <div class="actions">
        <button id="open-ui" type="button">打开 Web 界面</button>
        <button id="open-options" type="button" class="secondary">设置</button>
      </div>
    </main>
    <script type="module" src="popup.js"></script>
  </body>
</html>
```

- [ ] **Step 4: 写弹窗逻辑**

`browser-extension/popup.js`：

```js
const toggle = document.getElementById('toggle');
const statusEl = document.getElementById('status');
const certEl = document.getElementById('cert');
const errorEl = document.getElementById('error');
const openUI = document.getElementById('open-ui');
const openOptions = document.getElementById('open-options');

let state = null;

function render(next) {
  state = {
    enabled: false,
    online: false,
    conflict: false,
    version: '',
    proxyPort: null,
    uiPort: 38470,
    certInstalled: null,
    error: '',
    ...(next || {}),
  };

  toggle.checked = Boolean(state.enabled);
  toggle.disabled = Boolean(state.conflict);

  if (state.conflict) {
    statusEl.textContent = '代理设置被其他扩展接管';
  } else if (state.enabled && state.online) {
    const version = state.version ? ` · ${state.version}` : '';
    statusEl.textContent = `已启用${version} · 127.0.0.1:${state.proxyPort}`;
  } else if (state.enabled) {
    statusEl.textContent = '已启用，等待 FastGithub 启动（当前直连）';
  } else {
    statusEl.textContent = '未启用 · 浏览器直连';
  }

  if (state.certInstalled === false) {
    certEl.hidden = false;
    certEl.textContent = 'CA 未安装，HTTPS 站点会报证书错误';
  } else {
    certEl.hidden = true;
    certEl.textContent = '';
  }

  if (state.error) {
    errorEl.hidden = false;
    errorEl.textContent = state.error;
  } else {
    errorEl.hidden = true;
    errorEl.textContent = '';
  }
}

async function send(message) {
  return chrome.runtime.sendMessage(message);
}

toggle.addEventListener('change', async () => {
  toggle.disabled = true;
  try {
    render(await send({ type: 'setEnabled', enabled: toggle.checked }));
  } catch (error) {
    render({ enabled: toggle.checked, error: String(error) });
  }
});

openUI.addEventListener('click', () => {
  const port = state?.uiPort || 38470;
  chrome.tabs.create({ url: `http://127.0.0.1:${port}/` });
});

openOptions.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

send({ type: 'getState' })
  .then(render)
  .catch((error) => render({ error: String(error) }));
```

- [ ] **Step 5: 写弹窗样式**

`browser-extension/popup.css`：

```css
:root {
  color-scheme: light dark;
  --bg: #ffffff;
  --fg: #1f2328;
  --muted: #656d76;
  --line: #d0d7de;
  --accent: #1f883d;
  --warn: #9a6700;
  --error: #cf222e;
  --card: #f6f8fa;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0d1117;
    --fg: #e6edf3;
    --muted: #8b949e;
    --line: #30363d;
    --accent: #3fb950;
    --warn: #d29922;
    --error: #f85149;
    --card: #161b22;
  }
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  min-width: 320px;
  background: var(--bg);
  color: var(--fg);
  font:
    13px/1.5 -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    sans-serif;
}

.card {
  padding: 14px 16px 16px;
}

.header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.header img {
  border-radius: 7px;
}

h1 {
  margin: 0;
  font-size: 15px;
}

.subtitle {
  margin: 0;
  color: var(--muted);
  font-size: 11px;
}

.switch {
  position: relative;
  width: 42px;
  height: 24px;
  margin-left: auto;
  flex: none;
}

.switch input {
  position: absolute;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}

.slider {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: var(--line);
  transition: background 0.15s;
  pointer-events: none;
}

.slider::after {
  content: "";
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s;
}

.switch input:checked + .slider {
  background: var(--accent);
}

.switch input:checked + .slider::after {
  transform: translateX(18px);
}

.switch input:disabled + .slider {
  opacity: 0.5;
}

.status {
  margin: 12px 0 0;
  padding: 9px 10px;
  border-radius: 8px;
  background: var(--card);
  color: var(--muted);
}

.warn {
  margin: 8px 0 0;
  color: var(--warn);
}

.error {
  margin: 8px 0 0;
  color: var(--error);
}

.actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

button {
  flex: 1;
  padding: 7px 10px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--bg);
  color: var(--fg);
  font: inherit;
  cursor: pointer;
}

button:hover {
  border-color: var(--accent);
}

button.secondary {
  background: var(--card);
}
```

- [ ] **Step 6: 生成图标**

Run:

```bash
cd browser-extension
mkdir -p icons
for size in 16 32 48 128; do
  sips -z "$size" "$size" ../assets/AppIcon.png --out "icons/icon$size.png" >/dev/null
done
sips -g pixelWidth -g pixelHeight icons/icon16.png icons/icon128.png
```

Expected: `icon16.png` 为 16×16，`icon128.png` 为 128×128。

- [ ] **Step 7: 校验 manifest 和单元测试**

Run:

```bash
cd browser-extension
python3 -c 'import json; json.load(open("manifest.json")); print("manifest ok")'
node --test test/*.test.js
```

Expected: `manifest ok`，全部测试 PASS。

- [ ] **Step 8: 在 Edge 中加载并手动冒烟**

1. 打开 Edge：`open -a "Microsoft Edge"`，地址栏输入 `edge://extensions`。
2. 打开“开发人员模式”，点“加载解压缩的扩展”，选择 `browser-extension/` 目录。
3. 确认扩展卡片没有错误；点击工具栏的 FastGithub 图标，弹窗出现。
4. 先关闭 FastGithub 菜单栏里的“系统代理”，避免两层代理叠加。
5. 打开弹窗，开启开关；状态应显示 `已启用 · v0.6.3 · 127.0.0.1:38457`（版本以实际为准），badge 为 `ON`。
6. 在 `edge://extensions` 点 FastGithub 的“Service worker”，控制台执行：

```js
chrome.proxy.settings.get({ incognito: false }, console.log)
```

Expected: `mode` 为 `pac_script`，`pacScript.url` 含 `127.0.0.1:38457/?v=`。

7. 访问 `https://github.com`，FastGithub 的 Web UI 请求日志应出现对应记录；访问 `https://example.com` 不应经过 FastGithub。
8. 关闭开关；控制台再次执行上面的命令，`mode` 应为 `system` 或不再有 `pacScript`；badge 为 `OFF`。

- [ ] **Step 9: 提交**

```bash
git add browser-extension/manifest.json \
  browser-extension/background.js \
  browser-extension/popup.html \
  browser-extension/popup.js \
  browser-extension/popup.css \
  browser-extension/icons/icon16.png \
  browser-extension/icons/icon32.png \
  browser-extension/icons/icon48.png \
  browser-extension/icons/icon128.png
git commit -m "feat(extension): 添加 MV3 manifest、后台状态机与弹窗"
```

---

### Task 4: 设置页（Web UI 端口）

**Files:**
- Create: `browser-extension/options.html`
- Create: `browser-extension/options.js`
- Create: `browser-extension/options.css`
- Modify: `browser-extension/manifest.json`（增加 `options_ui`）

**Interfaces:**
- Consumes: 后台消息 `setUIPort`、`getState`（Task 3）
- Produces: 设置页保存并测试 UI 端口；错误端口有提示

- [ ] **Step 1: 写设置页**

`browser-extension/options.html`：

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>FastGithub 扩展设置</title>
    <link rel="stylesheet" href="options.css" />
  </head>
  <body>
    <main class="card">
      <h1>FastGithub 扩展设置</h1>
      <label class="field">
        <span>Web UI 端口</span>
        <input id="ui-port" type="number" min="1" max="65535" step="1" />
      </label>
      <p class="hint">默认 38470。代理端口会从运行中的 FastGithub 自动读取。</p>
      <div class="actions">
        <button id="save" type="button">保存并测试</button>
        <button id="test" type="button" class="secondary">测试连接</button>
      </div>
      <p id="result" class="status" hidden></p>
    </main>
    <script type="module" src="options.js"></script>
  </body>
</html>
```

- [ ] **Step 2: 写设置逻辑**

`browser-extension/options.js`：

```js
const input = document.getElementById('ui-port');
const saveButton = document.getElementById('save');
const testButton = document.getElementById('test');
const result = document.getElementById('result');

function show(text, ok) {
  result.hidden = false;
  result.textContent = text;
  result.className = ok ? 'status ok' : 'status error';
}

async function load() {
  const { uiPort = 38470 } = await chrome.storage.local.get(['uiPort']);
  input.value = String(uiPort);
}

async function savePort() {
  const port = Number(input.value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    show('端口必须是 1~65535 的整数', false);
    return;
  }
  try {
    const state = await chrome.runtime.sendMessage({
      type: 'setUIPort',
      uiPort: port,
    });
    if (state?.error) {
      show(state.error, false);
      return;
    }
    if (state.online) {
      show(`已连接 ${state.version || ''}，代理端口 ${state.proxyPort}`, true);
    } else {
      show('已保存，但暂时连不上 FastGithub（请确认应用已启动）', false);
    }
  } catch (error) {
    show(String(error), false);
  }
}

async function testConnection() {
  try {
    const state = await chrome.runtime.sendMessage({ type: 'getState' });
    if (state?.online) {
      show(`已连接 ${state.version || ''}，代理端口 ${state.proxyPort}`, true);
    } else {
      show('连不上 FastGithub，请检查 Web UI 端口和应用状态', false);
    }
  } catch (error) {
    show(String(error), false);
  }
}

saveButton.addEventListener('click', savePort);
testButton.addEventListener('click', testConnection);
load();
```

- [ ] **Step 3: 写设置页样式**

`browser-extension/options.css`：

```css
:root {
  color-scheme: light dark;
  --bg: #ffffff;
  --fg: #1f2328;
  --muted: #656d76;
  --line: #d0d7de;
  --card: #f6f8fa;
  --accent: #1f883d;
  --error: #cf222e;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #0d1117;
    --fg: #e6edf3;
    --muted: #8b949e;
    --line: #30363d;
    --card: #161b22;
    --accent: #3fb950;
    --error: #f85149;
  }
}

* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: var(--bg);
  color: var(--fg);
  font:
    14px/1.6 -apple-system,
    BlinkMacSystemFont,
    "Segoe UI",
    sans-serif;
}

.card {
  max-width: 520px;
  margin: 40px auto;
  padding: 24px;
}

h1 {
  margin: 0 0 20px;
  font-size: 18px;
}

.field {
  display: flex;
  align-items: center;
  gap: 12px;
}

.field span {
  min-width: 110px;
}

input {
  width: 140px;
  padding: 7px 9px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--bg);
  color: var(--fg);
  font: inherit;
}

.hint {
  margin: 8px 0 0;
  color: var(--muted);
}

.actions {
  display: flex;
  gap: 8px;
  margin-top: 20px;
}

button {
  padding: 8px 14px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--bg);
  color: var(--fg);
  font: inherit;
  cursor: pointer;
}

button:hover {
  border-color: var(--accent);
}

button.secondary {
  background: var(--card);
}

.status {
  margin: 16px 0 0;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--card);
  color: var(--muted);
}

.status.ok {
  color: var(--accent);
}

.status.error {
  color: var(--error);
}
```

- [ ] **Step 4: 修改 manifest 增加设置页**

在 `browser-extension/manifest.json` 的 `icons` 后增加：

```json
  "options_ui": {
    "page": "options.html",
    "open_in_tab": true
  }
```

完整文件应为合法 JSON；`icons` 对象后需要逗号。

- [ ] **Step 5: 校验并手动测试设置页**

Run:

```bash
cd browser-extension
python3 -c 'import json; json.load(open("manifest.json")); print("manifest ok")'
node --test test/*.test.js
```

Expected: `manifest ok`，全部测试 PASS。

在 Edge 中重新加载扩展，打开弹窗 → 设置：

1. 默认显示 38470。
2. 点“测试连接”，应用运行时显示 `已连接 v0.6.x，代理端口 38457`。
3. 输入 `39999` → 保存，显示“已保存，但暂时连不上 FastGithub”。
4. 改回 `38470` → 保存，显示已连接。

- [ ] **Step 6: 提交**

```bash
git add browser-extension/options.html \
  browser-extension/options.js \
  browser-extension/options.css \
  browser-extension/manifest.json
git commit -m "feat(extension): 添加 Web UI 端口设置页"
```

---

### Task 5: 文档与完整验收

**Files:**
- Create: `browser-extension/README.md`
- Modify: `README.md`（增加“浏览器扩展（Chrome/Edge）”小节）

**Interfaces:**
- Consumes: 前四个任务的全部产物
- Produces: 可交付的未打包扩展目录和安装/验收说明

- [ ] **Step 1: 写扩展 README**

`browser-extension/README.md`：

```markdown
# FastGithub 浏览器扩展（Chrome/Edge）

只在 Chrome/Edge 里启用 FastGithub，不改系统代理。扩展用现有 PAC：
命中 FastGithub 域名规则的请求走 `127.0.0.1:38457`，其余直连。

## 前提

- FastGithub 应用正在运行（默认代理端口 38457，Web UI 端口 38470）。
- HTTPS 站点需要先安装 FastGithub 的 CA（应用菜单或 Web UI）。
- Chrome/Edge 桌面版（Chromium MV3）；不支持 Safari/Firefox。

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
- 关闭开关后，浏览器恢复直连。
- “打开 Web 界面”进入 `http://127.0.0.1:38470/`；“设置”修改 Web UI 端口。

## 行为

- 扩展每 30 秒检查一次 FastGithub（Chrome 可能把 alarm 下限钳到 60 秒）。
- 应用退出后自动清空浏览器代理，浏览器恢复直连，badge 变 `!`。
- 应用恢复后，下一次检查自动重新设置 PAC，badge 回 `ON`。
- 其他扩展接管代理时，本扩展不覆盖，badge 显示 `!`。
- 证书未安装时弹窗显示警告，但不会自动安装。

## 限制

- 只影响当前浏览器；系统代理、其他应用不受影响。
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

1. Edge 加载扩展，无 manifest 错误。
2. 开启开关，控制台执行 `chrome.proxy.settings.get({incognito:false}, console.log)`，应为 `pac_script`。
3. 访问 `https://github.com`，FastGithub 日志有记录；访问 `https://example.com` 不经过 FastGithub。
4. 关闭开关，浏览器直连。
5. 退出 FastGithub，等待 30~60 秒，badge 变 `!`，普通网站仍可访问；启动 FastGithub 后 badge 回 `ON`。
6. 证书未安装时弹窗有警告；安装后警告消失。
7. 设置页改错端口有提示，改回 38470 能连上。
```

- [ ] **Step 2: 在主 README 增加入口**

在 `README.md` 的“macOS 菜单栏应用”小节之后增加：

```markdown
## 浏览器扩展（Chrome/Edge）

只想让浏览器走 FastGithub、不改系统代理时，可以加载 `browser-extension/`。它是未打包的 MV3 扩展，使用现有 PAC，只接管 Chrome/Edge；安装步骤和限制见 [browser-extension/README.md](browser-extension/README.md)。
```

- [ ] **Step 3: 跑完整检查**

Run:

```bash
cd browser-extension && node --test test/*.test.js
python3 -c 'import json; json.load(open("manifest.json")); print("manifest ok")'
cd .. && git diff --check
```

Expected: 全部 PASS，`git diff --check` 无输出。

- [ ] **Step 4: 完整手动验收**

按 `browser-extension/README.md` 的“手动验收”逐项执行，记录结果。重点：

- 先关闭 FastGithub 菜单栏的“系统代理”，避免两层代理叠加。
- 扩展开启时，`chrome.proxy.settings.get` 的 `levelOfControl` 应为 `controlled_by_this_extension`。
- 退出 FastGithub 后，badge 变 `!`，PAC 被清空；重新启动后恢复 `ON`。
- 证书警告可在 Web UI 卸载 CA 后验证，验证完记得重新安装。

- [ ] **Step 5: 提交**

```bash
git add browser-extension/README.md README.md
git commit -m "docs: 添加浏览器扩展使用说明"
```

---

## 完成标准

- `browser-extension/` 可在 Edge（以及 Chrome）开发者模式直接加载，无 manifest/Service Worker 错误。
- 开启后只有命中 PAC 规则的域名走 FastGithub；关闭后浏览器直连。
- FastGithub 退出后 30~60 秒内自动清空代理，badge 为 `!`；应用恢复后自动回到 `ON`。
- 弹窗显示应用版本、代理端口和证书警告；设置页可改 UI 端口。
- `node --test browser-extension/test/*.test.js` 全绿。
- 主 README 和 `browser-extension/README.md` 有安装/限制/验收说明。
- 不修改任何 Go 代码，不新增 npm/Go 依赖。
