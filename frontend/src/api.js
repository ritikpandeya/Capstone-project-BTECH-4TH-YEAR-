// All backend calls live here. Change VITE_API_URL in frontend/.env if the backend uses another port.
// Inside a Capacitor app, "localhost" is the phone itself, so the server address can be overridden at runtime
// (Settings → Server connection). The override is stored on this device only.
const KEY = 'smartspend_api_url';
const TOKEN_KEY = 'smartspend_auth_token';
export const getAuthToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
export const clearAuthToken = () => { try { sessionStorage.removeItem(TOKEN_KEY); } catch {} };
const stored = (() => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } })();
export let BASE = stored || import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
export const defaultBase = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';
export function setApiBase(url) {
  try { if (url) localStorage.setItem(KEY, url); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  BASE = url || defaultBase;
}

async function request(path, { method = 'GET', body, auth = true } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(auth && getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(`Cannot reach the backend at ${BASE}. Start it with "npm run dev" in the backend folder.`);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && auth) {
    clearAuthToken();
    window.dispatchEvent(new Event('smartspend:unauthorized'));
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.details = data?.details;
    err.status = res.status;
    throw err;
  }
  return data;
}

export const qs = (o = {}) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => { if (v !== '' && v != null) p.set(k, v); });
  const s = p.toString();
  return s ? '?' + s : '';
};

export const api = {
  auth: {
    login: async (username, password) => {
      const result = await request('/auth/login', { method: 'POST', body: { username, password }, auth: false });
      sessionStorage.setItem(TOKEN_KEY, result.token);
      return result;
    },
  },
  health: () => request('/health'),
  meta: () => request('/transactions/meta'),
  dashboard: (params) => request('/dashboard/summary' + qs(params)),
  transactions: {
    list: (params) => request('/transactions' + qs(params)),
    get: (id) => request(`/transactions/${id}`),
    create: (b) => request('/transactions', { method: 'POST', body: b }),
    update: (id, b) => request(`/transactions/${id}`, { method: 'PUT', body: b }),
    remove: (id) => request(`/transactions/${id}`, { method: 'DELETE' }),
    exportUrl: (params) => BASE + '/transactions/export' + qs(params),
  },
  budgets: {
    list: (month) => request('/budgets' + qs({ month })),
    history: () => request('/budgets/history'),
    create: (b) => request('/budgets', { method: 'POST', body: b }),
    update: (id, b) => request(`/budgets/${id}`, { method: 'PUT', body: b }),
    remove: (id) => request(`/budgets/${id}`, { method: 'DELETE' }),
  },
  insights: (month) => request('/insights' + qs({ month })),
  reports: {
    monthly: (months) => request('/reports/monthly' + qs({ months })),
    categories: (from, to) => request('/reports/categories' + qs({ from, to })),
  },
  importer: {
    alertPreview: (text) => request('/import/alert/preview', { method: 'POST', body: { text } }),
    alertConfirm: (text, transaction, reference) => request('/import/alert/confirm', { method: 'POST', body: { text, transaction, reference } }),
    csvPreview: (csv) => request('/import/csv/preview', { method: 'POST', body: { csv } }),
    csvConfirm: (csv) => request('/import/csv/confirm', { method: 'POST', body: { csv } }),
  },
  ml: {
    status: () => request('/ml/status'),
    predict: (description, merchant) => request('/ml/predict', { method: 'POST', body: { description, merchant } }),
    feedback: (b) => request('/ml/feedback', { method: 'POST', body: b }),
    retrain: (includeTransactions = true) => request('/ml/retrain', { method: 'POST', body: { includeTransactions } }),
    reset: () => request('/ml/reset', { method: 'POST', body: {} }),
  },
  gmail: {
    status: () => request('/gmail/status'),
    authUrl: () => request('/gmail/auth-url'),
    scan: (b) => request('/gmail/scan', { method: 'POST', body: b }),
    import: (items) => request('/gmail/import', { method: 'POST', body: { items } }),
    disconnect: () => request('/gmail/disconnect', { method: 'POST', body: {} }),
  },
  sms: {
    pairingCode: () => request('/sms/pairing-code', { method: 'POST', body: {} }),
    devices: () => request('/sms/devices'),
    revokeDevice: (id) => request(`/sms/devices/${id}`, { method: 'DELETE' }),
    inbox: () => request('/sms/inbox'),
    confirm: (items) => request('/sms/inbox/confirm', { method: 'POST', body: { items } }),
    dismiss: (ids) => request('/sms/inbox/dismiss', { method: 'POST', body: { ids } }),
  },
  data: {
    backupUrl: () => BASE + '/data/backup',
    backup: () => request('/data/backup'),
    restore: (backup) => request('/data/restore', { method: 'POST', body: { confirm: true, backup } }),
    resetDemo: () => request('/data/demo/reset', { method: 'POST', body: { confirm: true } }),
    clearDemo: () => request('/data/demo/clear', { method: 'POST', body: { confirm: true } }),
    clearAll: () => request('/data/clear-all', { method: 'POST', body: { confirm: true } }),
  },
};

// Authenticated browser download (the backend sends Content-Disposition: attachment)
export async function download(url) {
  const headers = getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {};
  const response = await fetch(url, { headers });
  if (response.status === 401) {
    clearAuthToken();
    window.dispatchEvent(new Event('smartspend:unauthorized'));
    throw new Error('Please log in again.');
  }
  if (!response.ok) throw new Error('Download failed.');
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}




