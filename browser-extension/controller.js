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
