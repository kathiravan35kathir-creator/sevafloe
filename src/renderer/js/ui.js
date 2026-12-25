// Shared UI pieces: icons, drawer, modal, toast, status pills.
import { $, html, raw, esc } from './util.js';
import { STATUS_TA } from './store.js';

const P = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.9.7 3.1 2.4 3.5 5.2"/>',
  file: '<path d="M6 2h8l5 5v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z"/><path d="M14 2v5h5M8.5 13h7M8.5 17h5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  queue: '<rect x="3" y="4" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="16" width="12" height="4" rx="1"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  check: '<path d="M4 12.5l5 5L20 6.5"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M16 15h2"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="1"/><path d="M6 14h12v7H6z"/>',
  phone: '<path d="M5 3h4l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 5a2 2 0 0 1 2-2"/>',
  wa: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9.5c.3 2 2.5 4.2 4.5 4.5l1-1.2 1.8.8c-.2 1-1 1.7-2 1.7-3 0-6.3-3.3-6.3-6.3 0-1 .7-1.8 1.7-2l.8 1.8z"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  grad: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
};
export const icon = (name, cls = '') => raw(`<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`);

export const pill = (status) => html`<span class="pill st-${(status || '').toLowerCase()}" title="${STATUS_TA[status] || ''}">${status}</span>`;

// ---------- toast ----------
let toastTimer;
export function toast(msg, kind = 'ok') {
  const el = $('#toast');
  el.className = `toast show ${kind}`;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 2400);
}

// ---------- drawer (right slide-over used for all forms) ----------
let drawerClose = null;
export function openDrawer(title, body, { wide = false, onClose } = {}) {
  const d = $('#drawer');
  d.className = 'drawer open' + (wide ? ' wide' : '');
  d.innerHTML = String(html`
    <div class="drawer-head"><h2>${title}</h2><button class="icon-btn" data-close title="Close (Esc)">${icon('x')}</button></div>
    <div class="drawer-body">${body}</div>`);
  $('#scrim').classList.add('show');
  d.querySelector('[data-close]').onclick = closeDrawer;
  drawerClose = onClose || null;
  setTimeout(() => { const f = d.querySelector('[autofocus], input:not([type=hidden]), select, textarea'); f && f.focus(); }, 60);
  return d;
}
export function closeDrawer() {
  $('#drawer').className = 'drawer';
  $('#scrim').classList.remove('show');
  if (drawerClose) { const f = drawerClose; drawerClose = null; f(); }
}
export const drawerOpen = () => $('#drawer').classList.contains('open');

// ---------- confirm ----------
export function confirmBox(message, { ok = 'சரி', danger = false } = {}) {
  return new Promise((resolve) => {
    const m = $('#modal');
    m.innerHTML = String(html`<div class="modal-card"><p>${message}</p><div class="row end gap">
      <button class="btn ghost" data-no>ரத்து</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${ok}</button></div></div>`);
    m.classList.add('show');
    const done = (v) => { m.classList.remove('show'); m.innerHTML = ''; resolve(v); };
    m.querySelector('[data-yes]').onclick = () => done(true);
    m.querySelector('[data-no]').onclick = () => done(false);
    m.querySelector('[data-yes]').focus();
    m.onkeydown = (e) => { if (e.key === 'Escape') done(false); };
  });
}

export function emptyState(title, sub = '', action = '') {
  return html`<div class="empty"><div class="empty-mark">◌</div><h3>${title}</h3><p>${sub}</p>${action}</div>`;
}

export function field(label, name, value = '', { type = 'text', placeholder = '', required = false, attrs = '', hint = '' } = {}) {
  return html`<label class="fld"><span>${label}${required ? raw('<b class="req">*</b>') : ''}</span>
    <input type="${type}" name="${name}" value="${value ?? ''}" placeholder="${placeholder}" ${raw(required ? 'required' : '')} ${raw(attrs)}>${hint ? html`<small>${hint}</small>` : ''}</label>`;
}
export function select(label, name, options, value = '', { attrs = '' } = {}) {
  return html`<label class="fld"><span>${label}</span><select name="${name}" ${raw(attrs)}>
    ${options.map((o) => { const [v, t] = Array.isArray(o) ? o : [o, o]; return html`<option value="${v}" ${raw(String(v) === String(value ?? '') ? 'selected' : '')}>${t}</option>`; })}
  </select></label>`;
}
export { esc };
