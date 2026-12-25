// Users: Admin creates Managers & Employees; Manager creates Employees.
import { $, $$, html, fmtDateTime, formData } from '../util.js';
import { role } from '../store.js';
import { icon, toast, openDrawer, closeDrawer, emptyState, field } from '../ui.js';
import { refresh } from '../nav.js';

const ROLE_LABEL = { admin: 'Admin', manager: 'Manager', employee: 'Employee' };
const roleChip = (r) => html`<span class="role-chip role-${r}">${ROLE_LABEL[r]}</span>`;
const canManage = (actor, target) => (actor === 'admin' ? ['manager', 'employee'].includes(target) : actor === 'manager' && target === 'employee');

export async function render(el) {
  const me = window.desk.user;
  el.innerHTML = String(html`<div class="page-head"><div><h1>Users <span class="ta">பயனர்கள்</span></h1>
    <p class="muted">${me.role === 'admin' ? 'Admin: Manager மற்றும் Employee கணக்குகளை உருவாக்கலாம்.' : 'Manager: Employee கணக்குகளை உருவாக்கலாம்.'}</p></div>
    <div class="row gap">
      ${me.role === 'admin' ? html`<button class="btn" id="u-add-m">${icon('plus')} Manager</button>` : ''}
      <button class="btn primary" id="u-add-e">${icon('plus')} Employee</button></div></div>
    <div class="card" id="u-list"><p class="muted">ஏற்றுகிறது…</p></div>`);
  if ($('#u-add-m')) $('#u-add-m').onclick = () => userForm('manager');
  $('#u-add-e').onclick = () => userForm('employee');
  let users;
  try { users = (await window.desk.listUsers()).users; } catch (e) { $('#u-list').innerHTML = String(emptyState('ஏற்ற முடியவில்லை', e.message)); return; }
  const counts = { admin: 0, manager: 0, employee: 0 };
  users.forEach((u) => { if (u.active) counts[u.role]++; });
  $('#u-list').innerHTML = String(html`
    <div class="row gap mb">${Object.entries(counts).filter(([r]) => me.role === 'admin' || r === 'employee').map(([r, n]) => html`<span class="chip">${ROLE_LABEL[r]}: <b>${n}</b></span>`)}</div>
    <table class="grid"><thead><tr><th>பெயர்</th><th>Username</th><th>Role</th><th>உருவாக்கியவர்</th><th>கடைசி login</th><th>நிலை</th><th></th></tr></thead><tbody>
    ${users.map((u) => html`<tr class="${u.active ? '' : 'inactive'}"><td><b>${u.name}</b>${u.id === me.id ? html` <small class="muted">(நீங்கள்)</small>` : ''}</td>
      <td class="mono">${u.username}</td><td>${roleChip(u.role)}</td><td class="muted">${u.created_by_name || '—'}</td>
      <td class="muted">${u.last_login ? fmtDateTime(u.last_login) : 'இல்லை'}</td>
      <td>${u.active ? html`<span class="chip good">Active</span>` : html`<span class="chip bad">முடக்கப்பட்டது</span>`}</td>
      <td class="end">${canManage(me.role, u.role) ? html`<button class="btn sm" data-edit="${u.id}">${icon('edit')} மாற்று</button>` : ''}</td></tr>`)}
    </tbody></table>`);
  $$('[data-edit]').forEach((b) => { b.onclick = () => editForm(users.find((u) => u.id === b.dataset.edit)); });
}

function userForm(r) {
  const d = openDrawer(`புதிய ${ROLE_LABEL[r]}`, html`<form class="form" id="u-form" autocomplete="off">
    ${field('பெயர் / Full name', 'name', '', { required: true, attrs: 'autofocus' })}
    ${field('Username (login-க்கு)', 'username', '', { required: true, attrs: 'pattern="[a-zA-Z0-9._\\-]{3,32}" autocomplete="off"', hint: '3–32 எழுத்து: a-z, 0-9, . _ -' })}
    ${field('Password', 'password', '', { type: 'password', required: true, attrs: 'minlength="6" autocomplete="new-password"', hint: 'குறைந்தது 6 எழுத்துகள். இதை அந்த நபரிடம் நேரில் கொடுக்கவும்.' })}
    ${field('Password மீண்டும்', 'password2', '', { type: 'password', required: true, attrs: 'minlength="6" autocomplete="new-password"' })}
    <div class="note">${r === 'manager'
      ? 'Manager: தினசரி வேலை, Cash Book, Reports, Employee கணக்குகள். Settings மாற்ற முடியாது.'
      : 'Employee: Customers, Applications, Camp Queue, Reminders, Enquiries. நீக்க, Cash Book, Reports, Settings அனுமதி இல்லை.'}</div>
    <div class="form-foot"><button type="button" class="btn ghost" data-cancel>ரத்து</button><button class="btn primary">உருவாக்கு</button></div></form>`);
  const form = $('#u-form', d);
  form.querySelector('[data-cancel]').onclick = closeDrawer;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = formData(form);
    if (v.password !== v.password2) { toast('இரண்டு password-உம் ஒன்றாக இல்லை', 'err'); return; }
    try {
      await window.desk.createUser({ name: v.name, username: v.username, password: v.password, role: r });
      await window.desk.refreshStaff();
      closeDrawer(); toast(`${ROLE_LABEL[r]} "${v.username}" உருவாக்கப்பட்டது`); refresh();
    } catch (err) { toast(err.message, 'err'); }
  };
}

function editForm(u) {
  const d = openDrawer(`${u.name} — ${ROLE_LABEL[u.role]}`, html`<form class="form" id="ue-form" autocomplete="off">
    ${field('பெயர்', 'name', u.name, { required: true })}
    <div class="fld"><span>Username</span><code class="mono">${u.username}</code></div>
    ${field('புதிய password (மாற்ற மட்டும்)', 'password', '', { type: 'password', attrs: 'minlength="6" autocomplete="new-password"', hint: 'காலியாக விட்டால் மாறாது. மாற்றினால் அவர் மீண்டும் login செய்ய வேண்டும்.' })}
    <label class="check-row"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> கணக்கு Active (எடுத்தால் login செய்ய முடியாது)</label>
    <div class="form-foot"><button type="button" class="btn ghost" data-cancel>ரத்து</button><button class="btn primary">சேமி</button></div></form>`);
  const form = $('#ue-form', d);
  form.querySelector('[data-cancel]').onclick = closeDrawer;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = formData(form);
    const patch = { name: v.name, active: v.active };
    if (v.password) patch.password = v.password;
    try { await window.desk.updateUser(u.id, patch); await window.desk.refreshStaff(); closeDrawer(); toast('சேமிக்கப்பட்டது'); refresh(); }
    catch (err) { toast(err.message, 'err'); }
  };
}

export function openMyAccount() {
  const me = window.desk.user;
  const d = openDrawer('என் கணக்கு', html`<div class="kv-grid"><div><span>பெயர்</span><b>${me.name}</b></div><div><span>Username</span><b class="mono">${me.username}</b></div><div><span>Role</span><b>${roleChip(me.role)}</b></div></div>
    <form class="form" id="pw-form" autocomplete="off"><div class="sec">Password மாற்று</div>
    ${field('தற்போதைய password', 'current', '', { type: 'password', required: true, attrs: 'autocomplete="current-password"' })}
    ${field('புதிய password', 'next', '', { type: 'password', required: true, attrs: 'minlength="6" autocomplete="new-password"' })}
    ${field('புதிய password மீண்டும்', 'next2', '', { type: 'password', required: true, attrs: 'minlength="6" autocomplete="new-password"' })}
    <div class="form-foot"><button type="button" class="btn ghost" id="pw-logout">Logout</button><span class="grow"></span><button class="btn primary">Password மாற்று</button></div></form>`);
  $('#pw-logout', d).onclick = () => window.desk.logout();
  $('#pw-form', d).onsubmit = async (e) => {
    e.preventDefault();
    const v = formData(e.target);
    if (v.next !== v.next2) { toast('இரண்டு password-உம் ஒன்றாக இல்லை', 'err'); return; }
    try { await window.desk.changePassword(v.current, v.next); closeDrawer(); toast('Password மாற்றப்பட்டது'); }
    catch (err) { toast(err.message, 'err'); }
  };
}
export { role };
