// App shell: navigation, global search palette, keyboard shortcuts.
import { $, $$, html, esc, debounce, maskMobile } from './util.js';
import desk from './web-bridge.js';
import { store, loadStore, S, searchCustomers, computeReminders, persist, flush, can, applyRemote } from './store.js';
import { icon, closeDrawer, drawerOpen, toast } from './ui.js';
import * as dashboard from './views/dashboard.js';
import * as customers from './views/customers.js';
import * as applications from './views/applications.js';
import * as reminders from './views/reminders.js';
import * as camp from './views/camp.js';
import * as misc from './views/misc.js';
import { startNotifier } from './notifier.js';
import * as users from './views/users.js';

const NAV = [
  { id: 'home', en: 'Today', ta: 'இன்று', icon: 'home', view: dashboard.render },
  { id: 'customers', en: 'Customers', ta: 'வாடிக்கையாளர்', icon: 'users', view: customers.renderList, key: 'F2' },
  { id: 'applications', en: 'Applications', ta: 'விண்ணப்பங்கள்', icon: 'file', view: applications.renderList, key: 'F3' },
  { id: 'reminders', en: 'Reminders', ta: 'நினைவூட்டல்', icon: 'bell', view: reminders.render, badge: true },
  { id: 'camp', en: 'Camp Queue', ta: 'முகாம் வரிசை', icon: 'queue', view: camp.render, key: 'F4' },
  { id: 'enquiries', en: 'Enquiries', ta: 'விசாரணை', icon: 'chat', view: misc.renderEnquiries },
  { id: 'eligibility', en: 'Eligibility', ta: 'தகுதி சோதனை', icon: 'shield', view: misc.renderEligibility },
  { id: 'links', en: 'Portals & Links', ta: 'இணைப்புகள்', icon: 'link', view: misc.renderLinks },
  { id: 'accounts', en: 'Cash Book', ta: 'வரவு / செலவு', icon: 'wallet', view: misc.renderLedger, perm: 'ledger' },
  { id: 'reports', en: 'Reports', ta: 'அறிக்கை', icon: 'chart', view: misc.renderReports, perm: 'reports' },
  { id: 'users', en: 'Users', ta: 'பயனர்கள்', icon: 'shield', view: users.render, perm: 'users' },
  { id: 'settings', en: 'Settings', ta: 'அமைப்புகள்', icon: 'gear', view: misc.renderSettings, perm: 'settings' },
];
const allowedNav = () => NAV.filter((n) => !n.perm || can(n.perm));
const ROLE_TA = { admin: 'Admin', manager: 'Manager', employee: 'Employee' };
const DETAIL = { customer: customers.renderDetail };

const nav = { id: 'home', param: null, history: [] };

export function go(id, param = null, { push = true } = {}) {
  if (push && (nav.id !== id || nav.param !== param)) nav.history.push({ id: nav.id, param: nav.param });
  nav.id = id; nav.param = param;
  closeDrawer();
  render();
  $('#view').scrollTop = 0;
}
export function back() {
  const prev = nav.history.pop();
  if (prev) go(prev.id, prev.param, { push: false });
}
export function refresh() {
  const v = $('#view');
  const top = v.scrollTop;
  render();
  v.scrollTop = top;
}
window.__go = go; // views use these via globals to avoid import cycles
window.__refresh = refresh;
window.__back = back;

function render() {
  const view = $('#view');
  $$('.rail-item').forEach((b) => b.classList.toggle('active', b.dataset.nav === nav.id || (nav.id === 'customer' && b.dataset.nav === 'customers')));
  let entry = allowedNav().find((n) => n.id === nav.id);
  if (!entry && !DETAIL[nav.id]) { nav.id = 'home'; entry = NAV[0]; }
  const fn = entry ? entry.view : DETAIL[nav.id];
  view.innerHTML = '';
  view.dataset.view = nav.id;
  fn(view, nav.param);
  updateBadges();
}

function updateBadges() {
  const n = computeReminders().length;
  const b = $('#rem-badge');
  if (b) { b.textContent = n > 99 ? '99+' : n; b.hidden = n === 0; }
  $('#center-name').textContent = S().centerName;
}

function buildShell() {
  $('#rail-nav').innerHTML = String(html`${allowedNav().map((n) => html`
    <button class="rail-item" data-nav="${n.id}" title="${n.en}${n.key ? ' (' + n.key + ')' : ''}">
      ${icon(n.icon)}<span class="rail-txt"><b>${n.en}</b><i>${n.ta}</i></span>
      ${n.badge ? html`<em class="badge" id="rem-badge" hidden></em>` : ''}
    </button>`)}`);
  $$('.rail-item').forEach((b) => { b.onclick = () => go(b.dataset.nav); });

  const u = desk.user;
  $('#me-name').textContent = u.name;
  $('#me-role').textContent = `${ROLE_TA[u.role]} portal · @${u.username}`;
  $('#me-av').textContent = (u.name || '?').trim().slice(0, 1).toUpperCase();
  document.body.dataset.role = u.role;
  $('#me-btn').onclick = () => users.openMyAccount();
  $('#logout-btn').onclick = () => desk.logout();
  if (window.MAIYAM_DEMO && !document.querySelector('.demo-banner')) {
    const bar = document.createElement('div');
    bar.className = 'demo-banner';
    bar.innerHTML = '<span title="Sample data, saved only in this browser. Do not enter real customer details."><b>DEMO</b> · sample data</span>';
    const reset = document.createElement('button'); reset.textContent = 'Reset demo data'; reset.onclick = () => window.MAIYAM_DEMO_RESET();
    const exit = document.createElement('button'); exit.textContent = 'Exit demo'; exit.onclick = () => window.MAIYAM_DEMO_EXIT();
    bar.append(reset, exit);
    document.body.prepend(bar);
  }
  store.onChange(updateBadges);

  $('#theme-btn').onclick = () => {
    store.data.ui.theme = store.data.ui.theme === 'dark' ? 'light' : 'dark';
    applyTheme(); persist();
  };
  $('#btn-new-customer').onclick = () => customers.openCustomerForm();
  $('#btn-new-app').onclick = () => applications.openAppForm();
  $('#scrim').onclick = closeDrawer;
  setupSearch();
}

function applyTheme() { document.documentElement.dataset.theme = store.data.ui.theme; }

// ---------- global search (top bar + Ctrl+K) ----------
function setupSearch() {
  const input = $('#global-search');
  const box = $('#search-results');
  let sel = 0, items = [];
  const close = () => { box.hidden = true; };
  const draw = () => {
    const q = input.value.trim();
    if (!q) { close(); return; }
    const cs = searchCustomers(q, 8);
    const ql = q.toLowerCase();
    const apps = store.data.applications.filter((a) => (a.ackNo || '').toLowerCase().includes(ql) || (a.receiptNo || '').toLowerCase().includes(ql)).slice(0, 5);
    items = [
      ...cs.map((c) => ({ kind: 'c', id: c.id, title: c.name, sub: `${maskMobile(c.mobile)}${c.cardNo ? ' · ' + c.cardNo : ''} · ${(c.family || []).length} உறுப்பினர்` })),
      ...apps.map((a) => ({ kind: 'a', id: a.id, title: `${a.receiptNo} · ${a.service}`, sub: `${a.ackNo || 'Ack இல்லை'} · ${a.status}` })),
    ];
    const digits = q.replace(/\D/g, '');
    items.push({ kind: 'new', title: `+ புதிய customer "${q}"`, sub: 'Enter அழுத்தி உருவாக்கவும்', q: digits.length >= 10 ? digits : q });
    sel = 0;
    box.innerHTML = String(html`${items.map((it, i) => html`<div class="sr-item ${i === 0 ? 'sel' : ''}" data-i="${i}">
      <span class="sr-kind k-${it.kind}">${it.kind === 'c' ? 'Customer' : it.kind === 'a' ? 'Application' : 'New'}</span>
      <div><b>${it.title}</b><small>${it.sub}</small></div></div>`)}`);
    box.hidden = false;
    $$('.sr-item', box).forEach((el) => { el.onmousedown = (e) => { e.preventDefault(); pick(items[+el.dataset.i]); }; });
  };
  const pick = (it) => {
    input.value = ''; close(); input.blur();
    if (it.kind === 'c') go('customer', it.id);
    else if (it.kind === 'a') applications.openAppDetail(it.id);
    else customers.openCustomerForm(/^\d{10,}$/.test(it.q) ? { mobile: it.q } : { name: it.q });
  };
  input.oninput = debounce(draw, 80);
  input.onfocus = draw;
  input.onblur = () => setTimeout(close, 120);
  input.onkeydown = (e) => {
    if (box.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      $$('.sr-item', box).forEach((el, i) => el.classList.toggle('sel', i === sel));
    } else if (e.key === 'Enter') { e.preventDefault(); items[sel] && pick(items[sel]); }
    else if (e.key === 'Escape') { input.value = ''; close(); input.blur(); }
  };
}

function shortcuts() {
  document.addEventListener('keydown', (e) => {
    const k = e.key;
    if ((e.ctrlKey && k.toLowerCase() === 'k') || (k === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) {
      e.preventDefault(); $('#global-search').focus(); $('#global-search').select(); return;
    }
    if (k === 'Escape') {
      if ($('#modal').classList.contains('show')) return;
      if (drawerOpen()) { closeDrawer(); return; }
    }
    if (k === 'F2') { e.preventDefault(); customers.openCustomerForm(); }
    if (k === 'F3') { e.preventDefault(); applications.openAppForm(); }
    if (k === 'F4') { e.preventDefault(); go('camp'); }
    if (e.altKey && k === 'ArrowLeft') { e.preventDefault(); back(); }
    if (e.ctrlKey && k.toLowerCase() === 's') { e.preventDefault(); flush().then(() => toast('சேமிக்கப்பட்டது')); }
  });
}

(async function boot() {
  try { await loadStore(); } catch (e) { document.body.innerHTML = `<p style="padding:40px">Server-ஐ அணுக முடியவில்லை: ${esc(e.message)}</p>`; return; }
  desk.onError((e) => { toast(e.message || 'சேமிக்க முடியவில்லை', 'err'); setTimeout(() => location.reload(), 1800); });
  desk.onRemote((records) => {
    applyRemote(records);
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (!drawerOpen() && !typing && !$('#modal').classList.contains('show')) refresh();
  });
  applyTheme();
  buildShell();
  shortcuts();
  window.addEventListener('beforeunload', () => { flush(); });
  render();
  startNotifier();
})();
