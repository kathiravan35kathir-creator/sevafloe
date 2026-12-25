// Small DOM + date helpers shared by all views.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => (v == null ? '' : String(v)).replace(/[&<>"']/g, (c) => ESC[c]);

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);

// Tagged template: escapes interpolations unless wrapped with raw(); arrays are joined.
export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < vals.length) out += fmtVal(vals[i]);
  });
  return raw(out);
}
function fmtVal(v) {
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(fmtVal).join('');
  if (v === false || v == null) return '';
  return esc(v);
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// ---- dates (all stored as ISO yyyy-mm-dd or full ISO timestamps) ----
export const todayISO = () => toISO(new Date());
export function toISO(d) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}
export function parseDate(s) {
  if (!s) return null;
  const d = new Date(s.length === 10 ? s + 'T00:00:00' : s);
  return isNaN(d) ? null : d;
}
export function fmtDate(s) {
  const d = parseDate(s);
  if (!d) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
export function fmtDateTime(s) {
  const d = parseDate(s);
  if (!d) return '—';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
export function daysBetween(a, b) {
  const da = parseDate(a), db = parseDate(b);
  if (!da || !db) return null;
  return Math.round((db.setHours(0, 0, 0, 0) - da.setHours(0, 0, 0, 0)) / 86400000);
}
export function addMonths(iso, n) {
  const d = parseDate(iso);
  if (!d) return null;
  d.setMonth(d.getMonth() + Number(n));
  return toISO(d);
}
export function ageFrom(dob, at = todayISO()) {
  const d = parseDate(dob), t = parseDate(at);
  if (!d || !t) return null;
  let a = t.getFullYear() - d.getFullYear();
  if (t.getMonth() < d.getMonth() || (t.getMonth() === d.getMonth() && t.getDate() < d.getDate())) a--;
  return a;
}
export function relDays(iso) {
  const n = daysBetween(todayISO(), iso);
  if (n == null) return '';
  if (n === 0) return 'இன்று';
  if (n === 1) return 'நாளை';
  if (n === -1) return 'நேற்று';
  return n > 0 ? `${n} நாளில்` : `${-n} நாள் முன்`;
}

// Date-range presets for filters
export function rangeFor(preset, from, to) {
  const t = new Date();
  const iso = toISO;
  switch (preset) {
    case 'today': return [iso(t), iso(t)];
    case 'week': { const s = new Date(t); s.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return [iso(s), iso(t)]; }
    case 'month': return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), iso(t)];
    case 'year': return [iso(new Date(t.getFullYear(), 0, 1)), iso(t)];
    case 'custom': return [from || '0000-01-01', to || '9999-12-31'];
    default: return ['0000-01-01', '9999-12-31'];
  }
}

export const money = (n) => '₹' + (Number(n) || 0).toLocaleString('en-IN');
export const maskMobile = (m) => (m && m.length >= 10 ? m.slice(0, 2) + '•••••' + m.slice(-3) : m || '');
export const initials = (name) => (name || '?').trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();

export function debounce(fn, ms = 150) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) { return false; }
}

export function toCSV(rows) {
  return rows.map((r) => r.map((c) => {
    const s = c == null ? '' : String(c);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }).join(',')).join('\r\n');
}

export function formData(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else o[el.name] = el.value.trim();
  }
  return o;
}
