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
