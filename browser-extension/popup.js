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
    statusEl.textContent =
      '已启用，等待 FastGithub 启动；若应用已启动，请到设置检查 Web UI 端口（当前浏览器直连）';
  } else {
    statusEl.textContent = '未启用 · 浏览器直连';
  }

  if (state.online && state.certInstalled === false) {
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
