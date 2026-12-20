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
