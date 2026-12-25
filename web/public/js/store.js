// State, persistence and business rules (reminders, class progression, eligibility).
import { uid, todayISO, parseDate, daysBetween, addMonths, ageFrom, toISO } from './util.js';

export const STATUSES = ['Pending', 'Processing', 'Submitted', 'Returned', 'Approved', 'Completed', 'Rejected'];
export const STATUS_TA = {
  Pending: 'நிலுவை', Processing: 'செயலில்', Submitted: 'சமர்ப்பிக்கப்பட்டது', Returned: 'திருப்பி அனுப்பப்பட்டது',
  Approved: 'அனுமதி', Completed: 'முடிந்தது', Rejected: 'நிராகரிப்பு',
};
export const OPEN_STATUSES = ['Pending', 'Processing', 'Submitted'];
export const RELATIONS = ['Self', 'Wife', 'Husband', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'];

function defaultData() {
  return {
    schema: 1,
    settings: {
      centerName: 'என் E-Sevai மையம்',
      centerAddress: '',
      centerPhone: '',
      logo: '',
      receiptPrefix: 'R',
      receiptSize: 'A5',
      receiptShowFee: true,
      receiptFooter: 'நன்றி! மீண்டும் வருக.',
      followUpDays: 7,
      renewWindowDays: 30,
      academicYearStartMonth: 6,
      workerMinAge: 18,
      workerMaxAge: 60,
      notifyEnabled: true,      // Windows pop-up notifications
      notifyDaysBefore: 3,      // warn this many days before a due date
      deadlineWindowDays: 7,    // show application due dates in Reminders this early
      runInBackground: true,    // closing the window keeps the app in the tray
      autoStart: false,         // start with Windows (hidden, tray only)
      dailyPopup: true,         // in-app "today's due list" once a day
      staff: ['Admin'],
      categories: ['TN Nalavariyam', 'Revenue Certificate', 'Aadhaar / PAN', 'Ration Card', 'Pension', 'Others'],
      services: [
        { id: uid(), name: 'Nalavariyam Registration', category: 'TN Nalavariyam', fee: 100, renewalMonths: 0 },
        { id: uid(), name: 'Nalavariyam Card Renewal', category: 'TN Nalavariyam', fee: 100, renewalMonths: 0 },
        { id: uid(), name: 'Education Claim 6th–9th', category: 'TN Nalavariyam', fee: 60, renewalMonths: 0 },
        { id: uid(), name: 'Education Claim 10th–12th (Girls)', category: 'TN Nalavariyam', fee: 60, renewalMonths: 0 },
        { id: uid(), name: 'Education Claim 10th Pass', category: 'TN Nalavariyam', fee: 60, renewalMonths: 0 },
        { id: uid(), name: 'Education Claim 12th Pass', category: 'TN Nalavariyam', fee: 60, renewalMonths: 0 },
        { id: uid(), name: 'Education Claim Higher Studies', category: 'TN Nalavariyam', fee: 80, renewalMonths: 0 },
        { id: uid(), name: 'Marriage Claim', category: 'TN Nalavariyam', fee: 100, renewalMonths: 0 },
        { id: uid(), name: 'Maternity Claim', category: 'TN Nalavariyam', fee: 100, renewalMonths: 0 },
        { id: uid(), name: 'Income Certificate', category: 'Revenue Certificate', fee: 60, renewalMonths: 12 },
        { id: uid(), name: 'Community Certificate', category: 'Revenue Certificate', fee: 60, renewalMonths: 0 },
        { id: uid(), name: 'Nativity Certificate', category: 'Revenue Certificate', fee: 60, renewalMonths: 0 },
        { id: uid(), name: 'Aadhaar Update', category: 'Aadhaar / PAN', fee: 50, renewalMonths: 0 },
        { id: uid(), name: 'PAN Card Apply', category: 'Aadhaar / PAN', fee: 150, renewalMonths: 0 },
        { id: uid(), name: 'Ration Card Change', category: 'Ration Card', fee: 50, renewalMonths: 0 },
        { id: uid(), name: 'Old Age Pension', category: 'Pension', fee: 100, renewalMonths: 0 },
      ],
      // Editable defaults — verify against the current official scheme rules before relying on them.
      claimRules: [
        { id: 'r1', service: 'Education Claim 6th–9th', minStd: 6, maxStd: 9, gender: 'any' },
        { id: 'r2', service: 'Education Claim 10th–12th (Girls)', minStd: 10, maxStd: 12, gender: 'F' },
        { id: 'r3', service: 'Education Claim 10th Pass', minStd: 11, maxStd: 11, gender: 'any' },
        { id: 'r4', service: 'Education Claim 12th Pass', minStd: 13, maxStd: 13, gender: 'any' },
        { id: 'r5', service: 'Education Claim Higher Studies', minStd: 13, maxStd: 17, gender: 'any' },
      ],
    },
    counters: { receipt: 0 },
    customers: [],
    applications: [],
    enquiries: [],
    links: [],
    ledger: [],
    reminders: [], // manual reminders
    dismissed: {}, // reminderKey -> 'done' | snooze-until ISO date
    notified: {}, // reminderKey -> last alert stage sent ('soon' | 'today' | 'overdue')
    ui: { theme: 'light', staff: 'Admin' },
  };
}

export const store = {
  data: defaultData(),
  listeners: new Set(),
  onChange(fn) { this.listeners.add(fn); },
  emit() { this.listeners.forEach((fn) => fn()); },
};

let saveTimer = null;
export function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => window.desk.save(store.data), 250);
  store.emit();
}
export function flush() {
  clearTimeout(saveTimer);
  return window.desk.save(store.data);
}

export async function loadStore() {
  const saved = await window.desk.load();
  if (saved && saved.schema) store.data = mergeDefaults(saved);
}
export function replaceData(obj) {
  if (!obj || !obj.schema || !Array.isArray(obj.customers)) throw new Error('இது Maiyam Desk backup file அல்ல');
  store.data = mergeDefaults(obj);
  persist();
}
function mergeDefaults(saved) {
  const def = defaultData();
  const out = { ...def, ...saved };
  out.settings = { ...def.settings, ...(saved.settings || {}) };
  out.ui = { ...def.ui, ...(saved.ui || {}) };
  for (const k of ['customers', 'applications', 'enquiries', 'links', 'ledger', 'reminders']) if (!Array.isArray(out[k])) out[k] = [];
  if (!out.dismissed) out.dismissed = {};
  if (!out.notified) out.notified = {};
  if (!out.counters) out.counters = { receipt: 0 };
  return out;
}

const D = () => store.data;
export const S = () => store.data.settings;

// ---------- customers ----------
export const getCustomer = (id) => D().customers.find((c) => c.id === id);
export function findByMobile(m) {
  const k = (m || '').replace(/\D/g, '');
  return k ? D().customers.find((c) => c.mobile === k || c.altMobile === k) : null;
}
export function saveCustomer(c) {
  c.mobile = (c.mobile || '').replace(/\D/g, '');
  if (!c.id) {
    c.id = uid(); c.createdAt = new Date().toISOString(); c.family = c.family || []; c.notes = c.notes || [];
    D().customers.unshift(c);
  } else {
    const i = D().customers.findIndex((x) => x.id === c.id);
    D().customers[i] = { ...D().customers[i], ...c };
  }
  persist();
  return getCustomer(c.id);
}
export function deleteCustomer(id) {
  D().customers = D().customers.filter((c) => c.id !== id);
  D().applications = D().applications.filter((a) => a.customerId !== id);
  persist();
}
export function searchCustomers(q, limit = 50) {
  const s = (q || '').trim().toLowerCase();
  if (!s) return D().customers.slice(0, limit);
  const digits = s.replace(/\D/g, '');
  return D().customers.filter((c) =>
    (c.name || '').toLowerCase().includes(s) ||
    (digits.length >= 3 && ((c.mobile || '').includes(digits) || (c.altMobile || '').includes(digits) || (c.aadhaar || '').includes(digits))) ||
    (c.cardNo || '').toLowerCase().includes(s) ||
    (c.family || []).some((m) => (m.name || '').toLowerCase().includes(s))
  ).slice(0, limit);
}
export function memberOf(c, memberId) {
  if (!memberId) return null;
  return (c?.family || []).find((m) => m.id === memberId) || null;
}
export function addNote(customerId, text) {
  const c = getCustomer(customerId);
  c.notes = c.notes || [];
  c.notes.unshift({ id: uid(), text, at: new Date().toISOString(), by: D().ui.staff });
  persist();
}

// ---------- class progression ----------
export function academicYear(dateISO = todayISO()) {
  const d = parseDate(dateISO);
  const start = Number(S().academicYearStartMonth) || 6;
  return d.getMonth() + 1 >= start ? d.getFullYear() : d.getFullYear() - 1;
}
export const ayLabel = (y) => `${y}–${String(y + 1).slice(2)}`;
// std: 0 = LKG/UKG, 1..12 school, 13..17 = college year 1..5. Returns null if not studying.
export function currentStd(m, ay = academicYear()) {
  if (m.std === '' || m.std == null || m.studying === false) return null;
  const n = Number(m.std) + (ay - (Number(m.stdYear) || ay));
  return n > 17 ? null : n;
}
export function stdLabel(n) {
  if (n == null) return '—';
  if (n <= 0) return 'LKG/UKG';
  if (n <= 12) return `${n} std`;
  return `College yr ${n - 12}`;
}

// ---------- applications ----------
export const getApp = (id) => D().applications.find((a) => a.id === id);
// Ask the server for a unique receipt number (falls back to a local counter outside the web edition).
export async function reserveReceiptNo() {
  if (window.desk.nextReceipt) return window.desk.nextReceipt(S().receiptPrefix || 'R');
  return nextReceiptNo();
}
export const staffList = () => (window.desk.staffNames && window.desk.staffNames.length ? window.desk.staffNames : S().staff);
export const role = () => (window.desk.user ? window.desk.user.role : 'admin');
// Permission helper used to hide UI the server would reject anyway.
export function can(action) {
  const r = role();
  const rules = {
    delete: ['admin', 'manager'],
    settings: ['admin'],
    users: ['admin', 'manager'],
    createManager: ['admin'],
    ledger: ['admin', 'manager'],
    reports: ['admin', 'manager'],
    editLinks: ['admin', 'manager'],
    revealPasswords: ['admin', 'manager'],
    backup: ['admin'],
  };
  return (rules[action] || ['admin', 'manager', 'employee']).includes(r);
}

// Merge records other staff saved on the server into the in-memory data.
export function applyRemote(records) {
  for (const x of records) {
    if (x.coll === 'doc') {
      if (x.id === 'settings') store.data.settings = { ...defaultData().settings, ...x.data };
      else if (x.id === 'dismissed') store.data.dismissed = x.data || {};
      continue;
    }
    const arr = store.data[x.coll];
    if (!Array.isArray(arr)) continue;
    const i = arr.findIndex((r) => r.id === x.id);
    if (x.deleted) { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) arr[i] = x.data;
    else arr.unshift(x.data);
  }
  store.emit();
}

export function nextReceiptNo() {
  D().counters.receipt = (D().counters.receipt || 0) + 1;
  return `${S().receiptPrefix || 'R'}-${String(D().counters.receipt).padStart(5, '0')}`;
}
const TRACKED = { service: 'Service', category: 'Category', fee: 'Fee', paid: 'Paid', ackNo: 'Ack No', status: 'Status', dueDate: 'Due date', memberId: 'Beneficiary', handledBy: 'Handled by', remarks: 'Remarks' };
export function saveApp(a) {
  const who = D().ui.staff;
  const now = new Date().toISOString();
  a.fee = Number(a.fee) || 0;
  a.paid = a.paid === '' || a.paid == null ? a.fee : Number(a.paid) || 0;
  if (!a.id) {
    a.id = uid(); a.createdAt = a.createdAt || now; a.updatedAt = now;
    a.receiptNo = a.receiptNo || nextReceiptNo();
    a.status = a.status || 'Pending';
    a.history = [{ at: now, by: who, text: `Application created — ${a.service} (${a.status})` }];
    D().applications.unshift(a);
    if (a.paid > 0) D().ledger.unshift({ id: uid(), type: 'income', amount: a.paid, date: todayISO(), note: `${a.receiptNo} · ${a.service}`, appId: a.id });
  } else {
    const old = getApp(a.id);
    const changes = [];
    for (const [k, label] of Object.entries(TRACKED)) {
      if (k in a && String(old[k] ?? '') !== String(a[k] ?? '')) {
        if (k === 'memberId') changes.push(`${label} changed`);
        else changes.push(`${label}: ${old[k] || '—'} → ${a[k] || '—'}`);
      }
    }
    if (a.status && a.status !== old.status && ['Approved', 'Completed'].includes(a.status)) a.completedAt = now;
    Object.assign(old, a);
    if (changes.length) {
      old.updatedAt = now;
      old.history = old.history || [];
      old.history.push({ at: now, by: who, text: changes.join(' · ') });
    }
    const led = D().ledger.find((l) => l.appId === a.id);
    if (led) led.amount = old.paid;
  }
  persist();
  return getApp(a.id);
}
export function setStatus(id, status, extra = {}) {
  return saveApp({ ...getApp(id), ...extra, status });
}
export function deleteApp(id) {
  D().applications = D().applications.filter((a) => a.id !== id);
  D().ledger = D().ledger.filter((l) => l.appId !== id);
  persist();
}
export function statusCounts(apps = D().applications) {
  const o = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  apps.forEach((a) => { o[a.status] = (o[a.status] || 0) + 1; });
  return o;
}

// ---------- eligibility ----------
export function cardState(c) {
  if (!c.cardNo) return { ok: false, label: 'Card இல்லை', cls: 'muted' };
  if (!c.cardExpiry) return { ok: true, label: 'Active (expiry தெரியவில்லை)', cls: 'warn' };
  const d = daysBetween(todayISO(), c.cardExpiry);
  if (d < 0) return { ok: false, label: `Expired · ${-d} நாள் முன்`, cls: 'bad', days: d };
  if (d <= S().renewWindowDays) return { ok: true, label: `Active · ${d} நாளில் expiry`, cls: 'warn', days: d };
  return { ok: true, label: `Active · ${c.cardExpiry.split('-').reverse().join('-')} வரை`, cls: 'good', days: d };
}
function claimedThisYear(c, m, rule, ay) {
  return D().applications.some((a) => a.customerId === c.id && a.memberId === m.id && a.service === rule.service &&
    academicYear(a.createdAt.slice(0, 10)) === ay && !['Returned', 'Rejected'].includes(a.status));
}
export function memberRuleCheck(c, m, rule, ay = academicYear()) {
  const reasons = [];
  const std = currentStd(m, ay);
  if (std == null) reasons.push('படிப்பு விவரம் இல்லை');
  else if (std < rule.minStd || std > rule.maxStd) reasons.push(`${stdLabel(std)} — ${stdLabel(rule.minStd)}–${stdLabel(rule.maxStd)} வேண்டும்`);
  if (rule.gender !== 'any' && m.gender !== rule.gender) reasons.push(rule.gender === 'F' ? 'பெண் குழந்தைக்கு மட்டும்' : 'ஆண் குழந்தைக்கு மட்டும்');
  const card = cardState(c);
  const cardIssue = !card.ok ? `Card: ${card.label}` : null;
  const claimed = reasons.length === 0 && claimedThisYear(c, m, rule, ay);
  return { eligible: reasons.length === 0 && !cardIssue && !claimed, ruleMatch: reasons.length === 0, reasons, cardIssue, claimed, std };
}
export function workerCheck(c) {
  const age = ageFrom(c.dob);
  const out = [];
  const card = cardState(c);
  out.push({ label: 'Welfare card', ok: card.ok, detail: card.label });
  if (age == null) out.push({ label: 'வயது', ok: null, detail: 'DOB பதிவு செய்யவில்லை' });
  else out.push({ label: 'வயது', ok: age >= S().workerMinAge && age <= S().workerMaxAge, detail: `${age} வயது (வரம்பு ${S().workerMinAge}–${S().workerMaxAge})` });
  return out;
}
export function suggestionsFor(c) {
  const out = [];
  const ay = academicYear();
  for (const m of c.family || []) {
    for (const r of S().claimRules) {
      const chk = memberRuleCheck(c, m, r, ay);
      if (chk.ruleMatch && !chk.claimed) out.push({ service: r.service, memberId: m.id, who: m.name, why: `${stdLabel(chk.std)}${chk.cardIssue ? ' · ' + chk.cardIssue : ''}`, warn: !!chk.cardIssue });
    }
  }
  const card = cardState(c);
  if (c.cardNo && card.days != null && card.days <= S().renewWindowDays) out.push({ service: 'Nalavariyam Card Renewal', who: c.name, why: card.label, warn: card.days < 0 });
  return out;
}

// ---------- reminders ----------
export function computeReminders({ includeDismissed = false } = {}) {
  const today = todayISO();
  const s = S();
  const out = [];
  const ay = academicYear();
  const add = (r) => {
    const d = D().dismissed[r.key];
    r.dismissed = d === 'done' || (d && d > today);
    if (includeDismissed || !r.dismissed) out.push(r);
  };
  for (const c of D().customers) {
    if (c.cardExpiry) {
      const days = daysBetween(today, c.cardExpiry);
      if (days <= s.renewWindowDays) add({ key: `card:${c.id}:${c.cardExpiry}`, type: 'renewal', title: `Welfare card renewal — ${c.name}`, sub: c.cardNo || '', due: c.cardExpiry, customerId: c.id, service: 'Nalavariyam Card Renewal' });
    }
    for (const m of c.family || []) {
      for (const r of s.claimRules) {
        const chk = memberRuleCheck(c, m, r, ay);
        if (chk.ruleMatch && !chk.claimed) {
          add({ key: `edu:${m.id}:${r.id}:${ay}`, type: 'education', title: `${r.service} — ${m.name}`, sub: `${c.name} · ${stdLabel(chk.std)} · AY ${ayLabel(ay)}${chk.cardIssue ? ' · ⚠ ' + chk.cardIssue : ''}`, due: `${ay}-${String(s.academicYearStartMonth).padStart(2, '0')}-01`, customerId: c.id, memberId: m.id, service: r.service, warn: !!chk.cardIssue });
        }
      }
    }
  }
  // service renewals (latest completed application per customer+service)
  const latest = {};
  for (const a of D().applications) {
    if (!['Approved', 'Completed'].includes(a.status)) continue;
    const k = a.customerId + '|' + a.service + '|' + (a.memberId || '');
    if (!latest[k] || latest[k].createdAt < a.createdAt) latest[k] = a;
  }
  const svc = Object.fromEntries(s.services.map((x) => [x.name, x]));
  for (const a of Object.values(latest)) {
    const months = Number(svc[a.service]?.renewalMonths) || 0;
    if (!months) continue;
    const due = addMonths((a.completedAt || a.createdAt).slice(0, 10), months);
    if (daysBetween(today, due) <= s.renewWindowDays) {
      const c = getCustomer(a.customerId);
      add({ key: `ren:${a.id}`, type: 'renewal', title: `${a.service} renewal — ${c?.name || ''}`, sub: `முந்தைய ${a.receiptNo}`, due, customerId: a.customerId, memberId: a.memberId, service: a.service });
    }
  }
  for (const a of D().applications) {
    const c = getCustomer(a.customerId);
    if (a.status === 'Returned') {
      if (a.dueDate && daysBetween(today, a.dueDate) <= (Number(s.deadlineWindowDays) || 7)) add({ key: `dl:${a.id}:${a.dueDate}`, type: 'deadline', title: `கடைசி தேதி — ${a.service} (Returned)`, sub: `${c?.name || ''} · திருத்தி மீண்டும் சமர்ப்பிக்கவும்`, due: a.dueDate, customerId: a.customerId, appId: a.id });
      add({ key: `ret:${a.id}:${a.updatedAt}`, type: 'returned', title: `Returned — ${a.service}`, sub: `${c?.name || ''} · ${a.ackNo || a.receiptNo}`, due: a.updatedAt.slice(0, 10), customerId: a.customerId, appId: a.id });
    } else if (OPEN_STATUSES.includes(a.status)) {
      const idle = daysBetween(a.updatedAt.slice(0, 10), today);
      if (a.dueDate && daysBetween(today, a.dueDate) <= (Number(s.deadlineWindowDays) || 7)) {
        const left = daysBetween(today, a.dueDate);
        add({ key: `dl:${a.id}:${a.dueDate}`, type: 'deadline', title: `கடைசி தேதி — ${a.service}`, sub: `${c?.name || ''} · ${a.receiptNo}${left < 0 ? ' · தேதி கடந்துவிட்டது!' : ''}`, due: a.dueDate, customerId: a.customerId, appId: a.id });
      }
      if (idle >= s.followUpDays) add({ key: `fu:${a.id}:${a.updatedAt}`, type: 'followup', title: `Follow-up — ${a.service}`, sub: `${c?.name || ''} · ${a.status} · ${idle} நாள் மாற்றமில்லை`, due: toISO(new Date(parseDate(a.updatedAt).getTime() + s.followUpDays * 86400000)), customerId: a.customerId, appId: a.id });
    }
  }
  for (const r of D().reminders) {
    if (r.done) continue;
    const c = getCustomer(r.customerId);
    add({ key: `man:${r.id}`, type: 'manual', title: r.text, sub: (c ? c.name : '') + (r.time ? ` · ${r.time}` : ''), due: r.date, time: r.time || '', customerId: r.customerId, manualId: r.id });
  }
  out.sort((a, b) => (a.due || '').localeCompare(b.due || ''));
  return out;
}
export function dismissReminder(r, until) {
  if (r.manualId && !until) {
    const m = D().reminders.find((x) => x.id === r.manualId);
    if (m) m.done = true;
  } else D().dismissed[r.key] = until || 'done';
  persist();
}
// Alert stage for a reminder relative to today: null (not yet), 'soon', 'today' or 'overdue'.
export function alertStage(r, today = todayISO(), nowHM = new Date().toTimeString().slice(0, 5)) {
  if (!r.due) return null;
  const left = daysBetween(today, r.due);
  if (left < 0) return 'overdue';
  if (left === 0) return r.time && r.time > nowHM ? null : 'today';
  if (left <= (Number(S().notifyDaysBefore) || 0)) return 'soon';
  return null;
}
const STAGE_RANK = { soon: 1, today: 2, overdue: 3 };
// Reminders that need a new alert now (each reminder alerts once per stage).
export function pendingAlerts() {
  const out = [];
  for (const r of computeReminders()) {
    const st = alertStage(r);
    if (!st) continue;
    const prev = D().notified[r.key];
    if (prev && STAGE_RANK[prev] >= STAGE_RANK[st]) continue;
    // education eligibility is not a deadline: alert once only
    if (prev && r.type === 'education') continue;
    out.push({ ...r, stage: st });
  }
  return out;
}
export function markAlerted(list) {
  list.forEach((r) => { D().notified[r.key] = r.stage; });
  persist();
}
export function dueSummary() {
  const today = todayISO();
  const all = computeReminders();
  return {
    overdue: all.filter((r) => r.due && r.due < today && r.type !== 'education'),
    today: all.filter((r) => r.due === today),
    soon: all.filter((r) => { const d = daysBetween(today, r.due); return d > 0 && d <= (Number(S().notifyDaysBefore) || 0); }),
    all,
  };
}
export function addManualReminder(rem) {
  D().reminders.push({ id: uid(), ...rem });
  persist();
}

// ---------- queue (camp mode) ----------
export function queueList() {
  return D().applications.filter((a) => a.queue === 'waiting').sort((a, b) => (a.queuedAt || '').localeCompare(b.queuedAt || ''));
}
export function enqueue(appId) {
  const a = getApp(appId);
  a.queue = 'waiting'; a.queuedAt = new Date().toISOString();
  persist();
}
export function dequeue(appId, state = 'done') {
  const a = getApp(appId);
  a.queue = state; a.processedAt = new Date().toISOString(); a.processedBy = D().ui.staff;
  persist();
}
