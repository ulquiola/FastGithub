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
