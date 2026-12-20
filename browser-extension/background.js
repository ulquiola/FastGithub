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

function ensureAlarm() {
  chrome.alarms.get(ALARM, (alarm) => {
    if (!alarm) {
      chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
    }
  });
}

// MV3 服务工作线程每次唤醒都会执行顶层代码；即使 Chrome 丢失了 alarm，
// 也能在下次唤醒时恢复 30 秒健康检查。
ensureAlarm();

chrome.runtime.onInstalled.addListener(() => {
  ensureAlarm();
  controller.refresh();
});

chrome.runtime.onStartup.addListener(() => {
  ensureAlarm();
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
