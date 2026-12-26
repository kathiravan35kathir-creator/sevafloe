// DEMO MODE — a prototype that runs completely inside the browser.
// When demo mode is on, every fetch('/api/...') is answered here (data kept in localStorage),
// so the site works on Netlify without any database. Real data never goes to a server in demo mode.
// Turn on:  /demo  (or ?demo=1)      Turn off: ?demo=0 or the "Exit demo" button.
(function () {
  const FLAG = 'maiyam-demo';
  const DB_KEY = 'maiyam-demo-db';
  const qs = new URLSearchParams(location.search);
  if (qs.get('demo') === '1') localStorage.setItem(FLAG, '1');
  if (qs.get('demo') === '0') { localStorage.removeItem(FLAG); localStorage.removeItem(DB_KEY); }
  const on = localStorage.getItem(FLAG) === '1';
  // Lets the local Node server serve the app page without a real session.
  document.cookie = `md_demo=${on ? '1' : ''}; Path=/; SameSite=Strict${on ? '' : '; Max-Age=0'}`;
  window.MAIYAM_DEMO = on;
  if (!on) return;

  // Demo-only accounts (shown on the login page). Not used anywhere outside demo mode.
  const DEMO_USERS = [
    { id: 'u-admin', username: 'admin', password: 'admin123', name: 'Demo Admin', role: 'admin', created_by: null },
    { id: 'u-manager', username: 'manager', password: 'manager123', name: 'Mani (Manager)', role: 'manager', created_by: 'u-admin' },
    { id: 'u-employee', username: 'employee', password: 'employee123', name: 'Divya (Employee)', role: 'employee', created_by: 'u-manager' },
  ];
  window.MAIYAM_DEMO_USERS = DEMO_USERS.map(({ username, password, role }) => ({ username, password, role }));

  const COLLS = ['customers', 'applications', 'enquiries', 'links', 'ledger', 'reminders'];
  const iso = (d) => d.toISOString().slice(0, 10);
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const at = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString(); };
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function seed() {
    const now = new Date().toISOString();
    const users = DEMO_USERS.map((u) => ({ ...u, active: 1, created_at: now, last_login: null }));
    const cust = [
      { id: 'c1', name: 'Senthil Kumar', mobile: '9876500001', gender: 'M', cardNo: 'TNC-104522', cardExpiry: day(20), address: 'Gandhi St, Tiruppur', district: 'Tiruppur',
        family: [{ id: 'f1', name: 'Kavya', relation: 'Daughter', gender: 'F', std: 10, stdYear: new Date().getFullYear(), studying: true }, { id: 'f2', name: 'Arun', relation: 'Son', gender: 'M', std: 7, stdYear: new Date().getFullYear(), studying: true }] },
      { id: 'c2', name: 'Lakshmi Devi', mobile: '9876500002', gender: 'F', cardNo: 'TNC-209331', cardExpiry: day(-12), address: 'Anna Nagar, Erode', district: 'Erode', family: [] },
      { id: 'c3', name: 'Murugan P', mobile: '9876500003', gender: 'M', cardNo: 'TNC-118870', cardExpiry: day(300), address: 'Main Road, Salem', district: 'Salem',
        family: [{ id: 'f3', name: 'Priya', relation: 'Daughter', gender: 'F', std: 13, stdYear: new Date().getFullYear(), studying: true }] },
      { id: 'c4', name: 'Fathima Begum', mobile: '9876500004', gender: 'F', cardNo: '', address: 'Bazaar St, Coimbatore', district: 'Coimbatore', family: [] },
      { id: 'c5', name: 'Rajesh Kannan', mobile: '9876500005', gender: 'M', cardNo: 'TNC-330145', cardExpiry: day(5), address: 'Kamaraj Nagar, Karur', district: 'Karur', family: [] },
    ].map((c) => ({ ...c, notes: [], createdAt: at(-40) }));
    const mk = (id, c, service, category, fee, status, rno, dueIn, by, daysAgo, extra = {}) => ({
      id, customerId: c, service, category, fee, paid: fee, status, receiptNo: `R-${String(rno).padStart(5, '0')}`,
      dueDate: dueIn == null ? '' : day(dueIn), handledBy: by, ackNo: status === 'Pending' ? '' : `ACK${100200 + rno}`,
      createdAt: at(-daysAgo), updatedAt: at(-daysAgo),
      history: [{ at: at(-daysAgo), by, text: `Application created — ${service} (Pending)` }], ...extra,
    });
    const apps = [
      mk('a1', 'c1', 'Education Claim 10th–12th (Girls)', 'TN Nalavariyam', 60, 'Processing', 1, 2, 'Divya (Employee)', 6, { memberId: 'f1' }),
      mk('a2', 'c2', 'Nalavariyam Card Renewal', 'TN Nalavariyam', 100, 'Pending', 2, -1, 'Mani (Manager)', 9),
      mk('a3', 'c3', 'Education Claim Higher Studies', 'TN Nalavariyam', 80, 'Submitted', 3, 6, 'Divya (Employee)', 4, { memberId: 'f3' }),
      mk('a4', 'c4', 'Income Certificate', 'Revenue Certificate', 60, 'Approved', 4, null, 'Mani (Manager)', 15),
      mk('a5', 'c5', 'Aadhaar Update', 'Aadhaar / PAN', 50, 'Completed', 5, null, 'Demo Admin', 20),
      mk('a6', 'c1', 'Community Certificate', 'Revenue Certificate', 60, 'Returned', 6, 1, 'Divya (Employee)', 3, { remarks: 'Photo not clear — re-upload' }),
      mk('a7', 'c3', 'PAN Card Apply', 'Aadhaar / PAN', 150, 'Pending', 7, 0, 'Mani (Manager)', 1),
    ];
    const ledger = apps.map((a) => ({ id: 'l-' + a.id, type: 'income', amount: a.paid, date: a.createdAt.slice(0, 10), note: `${a.receiptNo} · ${a.service}`, appId: a.id }))
      .concat([{ id: 'l-x1', type: 'expense', amount: 350, date: day(-2), note: 'Printer ink' }, { id: 'l-x2', type: 'expense', amount: 120, date: day(-5), note: 'Tea / snacks' }]);
    const records = {
      customers: cust, applications: apps, ledger,
      enquiries: [{ id: 'e1', name: 'Saravanan', mobile: '9876500010', service: 'Marriage Claim', note: 'Documents பற்றி கேட்டார்', followUp: day(1), status: 'open', createdAt: at(-1) }],
      links: [
        { id: 'k1', title: 'TN Nalavariyam Portal', url: 'https://tnuwwb.tn.gov.in', category: 'Nalavariyam', username: 'center01', password: 'demo:' + btoa('demo-pass'), note: 'Demo entry' },
        { id: 'k2', title: 'e-Sevai (TNeGA)', url: 'https://www.tnesevai.tn.gov.in', category: 'Revenue', username: '', password: '', note: '' },
      ],
      reminders: [{ id: 'm1', text: 'Lakshmi Devi-க்கு card renewal பற்றி call', date: day(0), time: '11:00', customerId: 'c2' }],
    };
    const db = { users, records: {}, docs: {}, version: 1, receipt: 7, session: null };
    for (const c of COLLS) { db.records[c] = {}; for (const r of records[c] || []) db.records[c][r.id] = r; }
    return db;
  }

  const load = () => { try { return JSON.parse(localStorage.getItem(DB_KEY)) || null; } catch (_) { return null; } };
  let db = load();
  if (!db) { db = seed(); save(); }
  function save() { localStorage.setItem(DB_KEY, JSON.stringify(db)); }

  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const pub = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role });
  const me = () => db.users.find((u) => u.id === db.session && u.active);
  const canManage = (a, t) => (a === 'admin' ? t === 'manager' || t === 'employee' : a === 'manager' ? t === 'employee' : false);
  const visible = (user, coll, d) => {
    if (user.role !== 'employee') return d;
    if (coll === 'ledger') return null;
    if (coll === 'links' && d) return { ...d, password: d.password ? '(hidden)' : '' };
    return d;
  };
  const vUser = (u) => /^[a-zA-Z0-9._-]{3,32}$/.test(u || '') ? null : 'Username: 3–32 எழுத்துகள் (a-z, 0-9, . _ -) மட்டும்';
  const vPass = (p) => (typeof p === 'string' && p.length >= 6 ? null : 'Password குறைந்தது 6 எழுத்துகள் இருக்க வேண்டும்');

  function route(method, path, body, query) {
    if (path === '/api/setup-status') return json(200, { needsSetup: false, needsCode: false, db: 'demo' });
    if (path === '/api/login' && method === 'POST') {
      const u = db.users.find((x) => x.username.toLowerCase() === String(body.username || '').trim().toLowerCase());
      if (!u || u.password !== body.password) return json(401, { error: 'Username அல்லது password தவறு' });
      if (!u.active) return json(403, { error: 'இந்த கணக்கு முடக்கப்பட்டுள்ளது. Admin-ஐ தொடர்பு கொள்ளவும்.' });
      if (body.portal && body.portal !== u.role) return json(403, { error: `இது ${body.portal} portal. உங்கள் கணக்கு ${u.role} — ${u.role} portal-ல் login செய்யவும்.`, role: u.role });
      u.last_login = new Date().toISOString(); db.session = u.id; save();
      return json(200, { user: pub(u) });
    }
    if (path === '/api/logout') { db.session = null; save(); return json(200, { ok: true }); }
    const user = me();
    if (!user) return json(401, { error: 'Login தேவை' });
    const deny = (msg) => json(403, { error: msg || 'இந்த செயலுக்கு அனுமதி இல்லை' });
    const staffOnly = () => user.role === 'admin' || user.role === 'manager';

    if (path === '/api/me') return json(200, { user: pub(user) });
    if (path === '/api/me/password') {
      if (body.current !== user.password) return json(400, { error: 'தற்போதைய password தவறு' });
      const e = vPass(body.next); if (e) return json(400, { error: e });
      user.password = body.next; save(); return json(200, { ok: true });
    }
    if (path === '/api/staff') return json(200, { names: db.users.filter((u) => u.active).map((u) => u.name).sort() });
    if (path === '/api/users' && method === 'GET') {
      if (!staffOnly()) return deny();
      const name = (id) => (db.users.find((u) => u.id === id) || {}).name || null;
      const all = db.users.map((u) => ({ id: u.id, username: u.username, name: u.name, role: u.role, active: u.active, created_at: u.created_at, last_login: u.last_login, created_by_name: name(u.created_by) }));
      return json(200, { users: user.role === 'admin' ? all : all.filter((u) => u.role === 'employee' || u.id === user.id) });
    }
    if (path === '/api/users' && method === 'POST') {
      if (!staffOnly()) return deny();
      if (!canManage(user.role, body.role)) return deny(body.role === 'manager' ? 'Manager-ஐ Admin மட்டுமே உருவாக்க முடியும்' : 'இந்த வகை user-ஐ உருவாக்க அனுமதி இல்லை');
      const e = vUser(body.username) || vPass(body.password) || (!String(body.name || '').trim() && 'பெயர் தேவை');
      if (e) return json(400, { error: e });
      if (db.users.some((u) => u.username.toLowerCase() === body.username.trim().toLowerCase())) return json(409, { error: 'இந்த username ஏற்கனவே உள்ளது' });
      const u = { id: rid(), username: body.username.trim(), password: body.password, name: body.name.trim(), role: body.role, active: 1, created_by: user.id, created_at: new Date().toISOString(), last_login: null };
      db.users.push(u); save(); return json(200, { user: pub(u) });
    }
    const um = /^\/api\/users\/(.+)$/.exec(path);
    if (um && method === 'PATCH') {
      if (!staffOnly()) return deny();
      const t = db.users.find((u) => u.id === decodeURIComponent(um[1]));
      if (!t) return json(404, { error: 'User இல்லை' });
      if (!canManage(user.role, t.role)) return deny('இந்த user-ஐ மாற்ற அனுமதி இல்லை');
      if (body.name !== undefined) { if (!String(body.name).trim()) return json(400, { error: 'பெயர் தேவை' }); t.name = String(body.name).trim(); }
      if (body.password) { const e = vPass(body.password); if (e) return json(400, { error: e }); t.password = body.password; }
      if (body.active !== undefined) t.active = body.active ? 1 : 0;
      save(); return json(200, { user: pub(t) });
    }
    if (path === '/api/data') {
      const out = { version: db.version, docs: {} };
      for (const c of COLLS) out[c] = Object.values(db.records[c]).map((d) => visible(user, c, d)).filter((d) => d != null);
      for (const [k, v] of Object.entries(db.docs)) out.docs[k] = v;
      return json(200, out);
    }
    if (path === '/api/changes') return json(200, { version: db.version, records: [] }); // one browser = no other writers
    if (path === '/api/sync' && method === 'POST') {
      const emp = user.role === 'employee';
      for (const [coll, recs] of Object.entries(body.upserts || {})) {
        if (!COLLS.includes(coll)) return deny();
        for (const rec of recs) {
          const old = db.records[coll][rec.id];
          if (emp && coll === 'links') return deny('Employee-க்கு இணைப்புகளை மாற்ற அனுமதி இல்லை');
          if (emp && coll === 'ledger' && old) return deny('Employee-க்கு வரவு/செலவு மாற்ற அனுமதி இல்லை');
        }
      }
      if (emp && Object.values(body.deletes || {}).some((ids) => ids.length)) return deny('Employee-க்கு நீக்க அனுமதி இல்லை');
      if (body.docs && body.docs.settings && user.role !== 'admin') return deny('Settings-ஐ Admin மட்டுமே மாற்ற முடியும்');
      for (const [coll, recs] of Object.entries(body.upserts || {})) {
        for (const rec of recs) {
          const old = db.records[coll][rec.id];
          if (coll === 'links' && rec.password === '(hidden)') rec.password = old ? old.password : '';
          if (coll === 'applications') {
            const oldLen = old && old.history ? old.history.length : 0;
            (rec.history || []).forEach((x, i) => { if (i >= oldLen && x) x.by = user.name; });
            const m = /(\d+)\s*$/.exec(rec.receiptNo || ''); if (m && Number(m[1]) > db.receipt) db.receipt = Number(m[1]);
          }
          if (coll === 'customers') {
            const ids = new Set(((old && old.notes) || []).map((n) => n.id));
            (rec.notes || []).forEach((n) => { if (n && !ids.has(n.id)) n.by = user.name; });
          }
          db.records[coll][rec.id] = rec; db.version++;
        }
      }
      for (const [coll, ids] of Object.entries(body.deletes || {})) for (const id of ids) { delete db.records[coll][id]; db.version++; }
      for (const [k, v] of Object.entries(body.docs || {})) { db.docs[k] = v; db.version++; }
      save(); return json(200, { version: db.version });
    }
    if (path === '/api/receipt-no') {
      db.receipt++; save();
      const prefix = String(body.prefix || 'R').replace(/[^\w-]/g, '').slice(0, 8) || 'R';
      return json(200, { receiptNo: `${prefix}-${String(db.receipt).padStart(5, '0')}` });
    }
    if (path === '/api/secret/encrypt') return staffOnly() ? json(200, { blob: body.text ? 'demo:' + btoa(unescape(encodeURIComponent(body.text))) : '' }) : deny();
    if (path === '/api/secret/decrypt') {
      if (!staffOnly()) return deny();
      const b = String(body.blob || '');
      return json(200, { text: b.startsWith('demo:') ? decodeURIComponent(escape(atob(b.slice(5)))) : null });
    }
    if (path === '/api/backup') {
      if (user.role !== 'admin') return deny();
      const out = { schema: 1, exportedAt: new Date().toISOString(), counters: { receipt: db.receipt } };
      for (const c of COLLS) out[c] = Object.values(db.records[c]);
      Object.assign(out, db.docs);
      return json(200, out);
    }
    if (path === '/api/restore') {
      if (user.role !== 'admin') return deny();
      if (!body.schema || !Array.isArray(body.customers)) return json(400, { error: 'இது Maiyam Desk backup file அல்ல' });
      for (const c of COLLS) { db.records[c] = {}; for (const r of body[c] || []) if (r && r.id) db.records[c][r.id] = r; }
      if (body.settings) db.docs.settings = body.settings;
      if (body.dismissed) db.docs.dismissed = body.dismissed;
      db.receipt = Number(body.counters && body.counters.receipt) || db.receipt; db.version++;
      save(); return json(200, { ok: true, customers: body.customers.length, applications: (body.applications || []).length });
    }
    return json(404, { error: 'Not found' });
  }

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
    let body = {};
    try { body = init.body ? JSON.parse(init.body) : {}; } catch (_) { body = {}; }
    return route((init.method || 'GET').toUpperCase(), url.pathname, body || {}, url.searchParams);
  };

  window.MAIYAM_DEMO_RESET = () => { localStorage.removeItem(DB_KEY); location.href = '/login?portal=admin'; };
  window.MAIYAM_DEMO_EXIT = () => { localStorage.removeItem(FLAG); localStorage.removeItem(DB_KEY); document.cookie = 'md_demo=; Path=/; Max-Age=0'; location.href = '/login'; };
})();
