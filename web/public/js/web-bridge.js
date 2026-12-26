// Web replacement for the desktop bridge (window.desk).
// Loads data from the server, sends only changed records, and pulls other staff members' changes.
const COLLS = ['customers', 'applications', 'enquiries', 'links', 'ledger', 'reminders'];
const DOCS = ['settings', 'dismissed'];
const LOCAL_KEY = 'maiyam-local'; // per-browser prefs: theme, popupShown, notified

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'maiyam', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) { location.href = '/login'; throw new Error('Login தேவை'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error || `Error ${res.status}`); e.status = res.status; throw e; }
  return data;
}

const snap = { colls: {}, docs: {} };
let version = 0;
let pending = Promise.resolve();
let inflight = 0;
const isDirty = () => inflight > 0;
let remoteHandler = null;
let errorHandler = null;

const localPrefs = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || '{}'); } catch (_) { return {}; } };

function takeSnapshot(data) {
  COLLS.forEach((c) => { snap.colls[c] = new Map((data[c] || []).map((r) => [r.id, JSON.stringify(r)])); });
  DOCS.forEach((k) => { snap.docs[k] = data[k] !== undefined ? JSON.stringify(data[k]) : undefined; });
}

function diff(obj) {
  const upserts = {}, deletes = {}, docs = {};
  let any = false;
  for (const c of COLLS) {
    const before = snap.colls[c] || new Map();
    const seen = new Set();
    for (const r of obj[c] || []) {
      seen.add(r.id);
      const j = JSON.stringify(r);
      if (before.get(r.id) !== j) { (upserts[c] = upserts[c] || []).push(r); any = true; }
    }
    for (const id of before.keys()) if (!seen.has(id)) { (deletes[c] = deletes[c] || []).push(id); any = true; }
  }
  for (const k of DOCS) {
    if (k === 'settings' && desk.user.role !== 'admin') continue; // only admin may change center settings
    const j = JSON.stringify(obj[k]);
    if (snap.docs[k] !== j) { docs[k] = obj[k]; any = true; }
  }
  return any ? { upserts, deletes, docs } : null;
}

async function pushChanges(obj) {
  const d = diff(obj);
  if (!d) return true;
  try {
    await api('/api/sync', { method: 'POST', body: d });
    // commit to snapshot only after the server accepted
    for (const [c, recs] of Object.entries(d.upserts)) recs.forEach((r) => snap.colls[c].set(r.id, JSON.stringify(r)));
    for (const [c, ids] of Object.entries(d.deletes)) ids.forEach((id) => snap.colls[c].delete(id));
    for (const [k, v] of Object.entries(d.docs)) snap.docs[k] = JSON.stringify(v);
    return true;
  } catch (e) {
    errorHandler && errorHandler(e);
    return false;
  }
}

async function poll() {
  if (isDirty() || !remoteHandler || document.hidden) return; // hidden tabs do not poll (saves server calls)
  try {
    const r = await api(`/api/changes?since=${version}`);
    if (isDirty()) return; // a local edit started meanwhile; next round will catch up
    version = r.version;
    const fresh = r.records.filter((x) => {
      if (x.coll === 'doc') return snap.docs[x.id] !== JSON.stringify(x.data);
      const cur = snap.colls[x.coll] && snap.colls[x.coll].get(x.id);
      return x.deleted ? cur !== undefined : cur !== JSON.stringify(x.data);
    });
    if (!fresh.length) return;
    fresh.forEach((x) => {
      if (x.coll === 'doc') snap.docs[x.id] = JSON.stringify(x.data);
      else if (x.deleted) snap.colls[x.coll].delete(x.id);
      else snap.colls[x.coll].set(x.id, JSON.stringify(x.data));
    });
    remoteHandler(fresh);
  } catch (_) { /* offline: try again later */ }
}

const desk = {
  isWeb: true,
  user: null,
  staffNames: [],
  async load() {
    const me = await api('/api/me');
    desk.user = me.user;
    const [data, staff] = await Promise.all([api('/api/data'), api('/api/staff')]);
    desk.staffNames = staff.names;
    version = data.version;
    const obj = { schema: 1 };
    COLLS.forEach((c) => { obj[c] = data[c] || []; });
    if (data.docs.settings) obj.settings = data.docs.settings;
    obj.dismissed = data.docs.dismissed || {};
    const lp = localPrefs();
    obj.ui = { theme: lp.theme || 'light', popupShown: lp.popupShown, staff: desk.user.name };
    obj.notified = lp.notified || {};
    takeSnapshot(obj);
    if (!data.docs.settings) snap.docs.settings = undefined; // admin's first save will store defaults
    setInterval(poll, 20000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
    return obj;
  },
  save(obj) {
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ theme: obj.ui?.theme, popupShown: obj.ui?.popupShown, notified: obj.notified }));
    inflight++;
    pending = pending.then(() => pushChanges(obj)).finally(() => { inflight--; });
    return pending;
  },
  onRemote(fn) { remoteHandler = fn; },
  onError(fn) { errorHandler = fn; },
  async reloadAll() { location.reload(); },
  info: async () => ({ dataDir: 'Server database', version: 'web 2.0' }),
  async nextReceipt(prefix) { return (await api('/api/receipt-no', { method: 'POST', body: { prefix } })).receiptNo; },
  async logout() { await api('/api/logout', { method: 'POST', body: {} }); location.href = `/login?portal=${desk.user.role}`; },
  changePassword: (current, next) => api('/api/me/password', { method: 'POST', body: { current, next } }),
  listUsers: () => api('/api/users'),
  createUser: (u) => api('/api/users', { method: 'POST', body: u }),
  updateUser: (id, p) => api(`/api/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: p }),
  async refreshStaff() { desk.staffNames = (await api('/api/staff')).names; },

  async exportBackup() {
    const a = document.createElement('a');
    if (window.MAIYAM_DEMO) {
      const blob = new Blob([JSON.stringify(await api('/api/backup'), null, 2)], { type: 'application/json' });
      a.href = URL.createObjectURL(blob); a.download = `maiyam-demo-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      return 'download';
    }
    a.href = '/api/backup'; a.download = '';
    document.body.appendChild(a); a.click(); a.remove();
    return 'download';
  },
  importBackup: () => pickFile('.json').then(async (f) => (f ? JSON.parse(await f.text()) : null)),
  restoreBackup: (obj) => api('/api/restore', { method: 'POST', body: obj }),
  async saveText(name, text, ext) {
    const blob = new Blob(['\ufeff' + text], { type: ext === 'csv' ? 'text/csv' : 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return name;
  },
  async pickImage() {
    const f = await pickFile('image/png,image/jpeg,image/webp');
    if (!f) return null;
    if (f.size > 600 * 1024) return { error: 'Logo 600KB-க்கு குறைவாக இருக்க வேண்டும்' };
    return { dataUrl: await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); }) };
  },
  encrypt: async (text) => (text ? (await api('/api/secret/encrypt', { method: 'POST', body: { text } })).blob : ''),
  decrypt: async (blob) => { try { return (await api('/api/secret/decrypt', { method: 'POST', body: { blob } })).text; } catch (_) { return null; } },
  open: async (url) => { if (/^(https?:|mailto:|tel:)/i.test(url)) window.open(url, '_blank', 'noopener'); },
  showData: async () => {},
  printPdf: async () => { window.print(); return 'print'; },
  print: async () => { window.print(); return { ok: true }; },
  async notify({ title, body }) {
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'default') await Notification.requestPermission();
    if (Notification.permission !== 'granted') return false;
    const n = new Notification(title, { body, icon: '/icon.png', tag: title });
    n.onclick = () => { window.focus(); window.__go && window.__go('reminders'); n.close(); };
    return true;
  },
  setReminderCount: async (n) => { document.title = n ? `(${n}) Maiyam Desk` : 'Maiyam Desk'; },
  setPrefs: async () => {},
  onNav: () => {},
};

function pickFile(accept) {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept;
    i.onchange = () => resolve(i.files[0] || null);
    window.addEventListener('focus', () => setTimeout(() => { if (!i.files.length) resolve(null); }, 600), { once: true });
    i.click();
  });
}

window.desk = desk;
export default desk;
