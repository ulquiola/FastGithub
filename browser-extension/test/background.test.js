import test from 'node:test';
import assert from 'node:assert/strict';

test('服务工作线程启动时确保 alarm 存在', async () => {
  const created = [];
  const listeners = {};
  let alarm = null;

  globalThis.fetch = async () => {
    throw new Error('offline');
  };

  globalThis.chrome = {
    alarms: {
      get(name, callback) {
        callback(alarm?.name === name ? alarm : undefined);
      },
      create(name, options) {
        created.push({ name, options });
        alarm = { name, ...options };
      },
      onAlarm: {
        addListener(listener) {
          listeners.alarm = listener;
        },
      },
    },
    storage: {
      local: {
        async get() {
          return { enabled: false, uiPort: 38470 };
        },
        async set() {},
      },
    },
    proxy: {
      settings: {
        async get() {
          return { levelOfControl: 'controllable_by_this_extension' };
        },
        async set() {},
        async clear() {},
      },
    },
    action: {
      async setBadgeBackgroundColor() {},
      async setBadgeText() {},
    },
    runtime: {
      onInstalled: {
        addListener(listener) {
          listeners.installed = listener;
        },
      },
      onStartup: {
        addListener(listener) {
          listeners.startup = listener;
        },
      },
      onMessage: {
        addListener(listener) {
          listeners.message = listener;
        },
      },
    },
  };

  const { ALARM } = await import('../controller.js');
  await import('../background.js');

  assert.deepEqual(created, [
    { name: ALARM, options: { periodInMinutes: 0.5 } },
  ]);
  assert.equal(typeof listeners.alarm, 'function');
  assert.equal(typeof listeners.installed, 'function');
  assert.equal(typeof listeners.startup, 'function');
  assert.equal(typeof listeners.message, 'function');

  listeners.startup();
  assert.equal(created.length, 1, '已存在的 alarm 不应重复创建');

  alarm = null;
  listeners.startup();
  assert.equal(created.length, 2, '丢失的 alarm 应在启动时恢复');
  assert.deepEqual(created[1], {
    name: ALARM,
    options: { periodInMinutes: 0.5 },
  });
});
