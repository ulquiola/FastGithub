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

function deferredFetch() {
  const calls = [];
  const fetchJSON = (url) => {
    const call = { url, settled: false };
    call.promise = new Promise((resolve, reject) => {
      call.resolve = (value) => {
        call.settled = true;
        resolve(value);
      };
      call.reject = (error) => {
        call.settled = true;
        reject(error);
      };
    });
    calls.push(call);
    return call.promise;
  };
  return { calls, fetchJSON };
}

async function takePending(fetch, path) {
  for (let i = 0; i < 200; i += 1) {
    const call = fetch.calls.find(
      (item) => !item.settled && item.url.endsWith(path),
    );
    if (call) {
      return call;
    }
    await Promise.resolve();
  }
  throw new Error(`fetch 未被调用: ${path}`);
}

async function drain(turns = 50) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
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

test('离线时不读取证书状态，混合失败不误报', async () => {
  const { chrome } = fakeChrome({ enabled: true });
  const urls = [];
  const controller = createController({
    chrome,
    fetchJSON: async (url) => {
      urls.push(url);
      if (url.endsWith('/api/status')) {
        throw new Error('HTTP 503');
      }
      return { installed: false };
    },
  });
  const state = await controller.refresh();
  assert.equal(state.online, false);
  assert.equal(state.certInstalled, null);
  assert.equal(
    urls.some((url) => url.endsWith('/api/cert/status')),
    false,
  );
});

test('并发刷新串行化：较早的启用刷新不会覆盖后续关闭', async () => {
  const { chrome, calls, storage } = fakeChrome({ enabled: true });
  const fetch = deferredFetch();
  const controller = createController({
    chrome,
    now: () => 789,
    fetchJSON: fetch.fetchJSON,
  });

  const first = controller.refresh();
  const firstStatus = await takePending(fetch, '/api/status');
  const second = controller.setEnabled(false);

  await drain();
  assert.equal(
    fetch.calls.filter((call) => call.url.endsWith('/api/status')).length,
    1,
  );
  assert.equal(storage.enabled, true);
  assert.equal(calls.set.length, 0);
  assert.equal(calls.clear, 0);

  firstStatus.resolve({ version: 'v0.6.3', proxyPort: 38457 });
  const firstCert = await takePending(fetch, '/api/cert/status');
  firstCert.resolve({ installed: true });
  await first;
  assert.equal(calls.set.length, 1);
  assert.equal(calls.badgeText.at(-1), 'ON');

  const secondStatus = await takePending(fetch, '/api/status');
  secondStatus.resolve({ version: 'v0.6.3', proxyPort: 38457 });
  const secondCert = await takePending(fetch, '/api/cert/status');
  secondCert.resolve({ installed: true });
  const final = await second;

  assert.equal(storage.enabled, false);
  assert.equal(final.enabled, false);
  assert.equal(final.action, 'clear');
  assert.equal(calls.set.length, 1);
  assert.equal(calls.clear, 1);
  assert.equal(calls.badgeText.at(-1), 'OFF');
  assert.equal(calls.badgeColor.at(-1), '#5F6368');
});

test('一次刷新失败不会阻塞后续刷新', async () => {
  const { chrome, calls } = fakeChrome({ enabled: true });
  const local = chrome.storage.local;
  let failOnce = true;
  chrome.storage.local = {
    async get(keys) {
      if (failOnce) {
        failOnce = false;
        throw new Error('storage unavailable');
      }
      return local.get(keys);
    },
    set: local.set,
  };
  const controller = createController({
    chrome,
    fetchJSON: fakeFetch({
      '/api/status': { proxyPort: 38457 },
      '/api/cert/status': { installed: true },
    }),
  });
  await assert.rejects(() => controller.refresh(), /storage unavailable/);
  const state = await controller.refresh();
  assert.equal(state.online, true);
  assert.equal(calls.set.length, 1);
  assert.equal(calls.badgeText.at(-1), 'ON');
});

test('setUIPort 拒绝非法端口', async () => {
  const { chrome } = fakeChrome({ enabled: false });
  const controller = createController({
    chrome,
    fetchJSON: fakeFetch({}),
  });
  await assert.rejects(() => controller.setUIPort(70000), /端口必须是/);
});
