// Browser-only stand-in for the Electron bridge, used when the UI is opened outside the app (development/testing).
const KEY = 'maiyam-dev-data';
window.desk = {
  load: async () => JSON.parse(localStorage.getItem(KEY) || 'null'),
  save: async (o) => { localStorage.setItem(KEY, JSON.stringify(o)); return true; },
  info: async () => ({ dataDir: '(browser localStorage)', version: 'dev' }),
  exportBackup: async (o) => { console.log('export', o); return 'mock.json'; },
  importBackup: async () => null,
  saveText: async (n, t) => { console.log(n, t); return n; },
  pickImage: async () => null,
  encrypt: async (t) => 'b64:' + btoa(unescape(encodeURIComponent(t))),
  decrypt: async (b) => (b && b.startsWith('b64:') ? decodeURIComponent(escape(atob(b.slice(4)))) : b),
  open: async (u) => { console.log('open', u); window.__lastOpen = u; },
  showData: async () => {},
  printPdf: async () => 'mock.pdf',
  notify: async (o) => { (window.__notes = window.__notes || []).push(o); return true; },
  setReminderCount: async (n) => { window.__count = n; },
  setPrefs: async (p) => { window.__prefs = p; },
  onNav: () => {},
  print: async () => { window.__printed = document.getElementById('print-area').innerHTML; return { ok: true }; },
};
