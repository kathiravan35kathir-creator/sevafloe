import { $, $$, html, raw, esc, fmtDate, money, formData, todayISO, rangeFor, uid, debounce, copyText, toCSV } from '../util.js';
import {
  store, S, persist, flush, replaceData, can, searchCustomers, getCustomer, findByMobile, suggestionsFor, statusCounts, STATUSES,
  academicYear, ayLabel, stdLabel,
} from '../store.js';
import { icon, pill, toast, openDrawer, closeDrawer, confirmBox, emptyState, field, select } from '../ui.js';
import { go, refresh } from '../nav.js';
import { openAppForm } from './applications.js';
import { openCustomerForm, eligibilityBlock } from './customers.js';
import { syncPrefs, checkAlerts } from '../notifier.js';

// =============== Enquiries ===============
let enqTab = 'open';
export function renderEnquiries(el) {
  const list = store.data.enquiries.filter((e) => enqTab === 'all' || e.status === enqTab);
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Enquiries <span class="ta">விசாரணைகள்</span></h1><p class="muted">Walk-in விசாரணையை application ஆகும் முன்பே பதிவு செய்யுங்கள்.</p></div>
      <button class="btn primary" id="enq-add">${icon('plus')} புதிய விசாரணை</button></div>
    <div class="tabs">${[['open', 'திறந்தவை'], ['converted', 'Application ஆனவை'], ['closed', 'மூடியவை'], ['all', 'அனைத்தும்']].map(([k, t]) => html`<button data-t="${k}" class="${enqTab === k ? 'on' : ''}">${t}</button>`)}</div>
    <div class="card">${list.length ? html`<table class="grid clickable"><thead><tr><th>பெயர்</th><th>Mobile</th><th>என்ன தேவை</th><th>Follow-up</th><th>தேதி</th><th></th></tr></thead><tbody>
      ${list.map((e) => html`<tr data-id="${e.id}"><td><b>${e.name}</b>${findByMobile(e.mobile) ? html` <span class="chip good">Customer</span>` : ''}</td><td class="mono">${e.mobile}</td><td>${e.service}<small class="muted block">${e.note || ''}</small></td>
        <td>${e.followUp ? fmtDate(e.followUp) : '—'}</td><td class="muted">${fmtDate(e.createdAt)}</td>
        <td class="row gap end">${e.status === 'open' ? html`<button class="btn sm primary" data-conv="${e.id}">Application ஆக்கு</button><button class="btn sm ghost" data-close="${e.id}">மூடு</button>` : html`<span class="chip">${e.status}</span>`}</td></tr>`)}
    </tbody></table>` : emptyState('விசாரணை இல்லை')}</div>`);
  $$('.tabs button', el).forEach((b) => { b.onclick = () => { enqTab = b.dataset.t; refresh(); }; });
  $('#enq-add').onclick = () => openEnquiryForm();
  $$('tr[data-id]', el).forEach((tr) => { tr.onclick = (e) => { if (e.target.closest('button')) return; openEnquiryForm(tr.dataset.id); }; });
  $$('[data-close]', el).forEach((b) => { b.onclick = () => { store.data.enquiries.find((x) => x.id === b.dataset.close).status = 'closed'; persist(); refresh(); }; });
  $$('[data-conv]', el).forEach((b) => { b.onclick = () => convertEnquiry(store.data.enquiries.find((x) => x.id === b.dataset.conv)); });
}
function convertEnquiry(e) {
  const done = (cust) => { e.status = 'converted'; e.customerId = cust.id; persist(); openAppForm({ customerId: cust.id, service: e.service }); };
  const ex = findByMobile(e.mobile);
  if (ex) done(ex);
  else openCustomerForm({ name: e.name, mobile: e.mobile }, done);
}
function openEnquiryForm(id) {
  const e = store.data.enquiries.find((x) => x.id === id) || {};
  const d = openDrawer(e.id ? 'விசாரணை' : 'புதிய விசாரணை', html`<form class="form" id="enq-form">
    <div class="cols2">${field('Mobile', 'mobile', e.mobile, { required: true, attrs: 'autofocus inputmode="numeric" maxlength="10"' })}${field('பெயர்', 'name', e.name, { required: true })}</div>
    <div id="enq-known"></div>
    <label class="fld"><span>என்ன தேவை / Service</span><input name="service" list="enq-svc" value="${e.service || ''}" autocomplete="off"><datalist id="enq-svc">${S().services.map((s) => html`<option value="${s.name}">`)}</datalist></label>
    <label class="fld"><span>குறிப்பு</span><textarea name="note" rows="2">${e.note || ''}</textarea></label>
    ${field('Follow-up தேதி', 'followUp', e.followUp, { type: 'date' })}
    <div class="form-foot"><button class="btn primary">சேமி</button></div></form>`);
  const form = $('#enq-form', d);
  const check = () => {
    const ex = findByMobile(form.mobile.value);
    if (!ex) { $('#enq-known').innerHTML = ''; return; }
    if (!form.name.value) form.name.value = ex.name;
    const sg = suggestionsFor(ex);
    $('#enq-known').innerHTML = String(html`<div class="note good"><b>ஏற்கனவே customer: ${ex.name}</b>${sg.length ? html`<div>பரிந்துரை: ${sg.map((s) => html`<button type="button" class="chip-btn" data-s="${s.service}">${s.service} · ${s.who}</button>`)}</div>` : ''}</div>`);
    $$('#enq-known [data-s]').forEach((b) => { b.onclick = () => { form.service.value = b.dataset.s; }; });
  };
  form.mobile.oninput = () => { form.mobile.value = form.mobile.value.replace(/\D/g, ''); check(); };
  check();
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const v = formData(form);
    if (e.id) Object.assign(e, v);
    else store.data.enquiries.unshift({ id: uid(), ...v, status: 'open', createdAt: new Date().toISOString() });
    if (v.followUp && !e.id) store.data.reminders.push({ id: uid(), text: `விசாரணை follow-up — ${v.name} (${v.service || ''})`, date: v.followUp, customerId: findByMobile(v.mobile)?.id || '' });
    persist(); closeDrawer(); toast('சேமிக்கப்பட்டது'); refresh();
  };
}

// =============== Eligibility ===============
let eligCust = null;
export function renderEligibility(el) {
  const c = eligCust ? getCustomer(eligCust) : null;
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Eligibility Checker <span class="ta">தகுதி சோதனை</span></h1>
      <p class="muted">Government site திறப்பதற்கு முன்பே card நிலை, வயது, வகுப்பு, பாலின விதிகளை சரிபார்க்கவும்.</p></div></div>
    <div class="two-col wide-left">
      <section class="card">
        <div class="search-inline big">${icon('search')}<input id="el-q" placeholder="Customer mobile / பெயர்" autocomplete="off"></div>
        <div id="el-res" class="pick-res"></div>
        <div id="el-body" class="mt">${c ? html`<div class="row between"><h2>${c.name} <small class="muted">${c.mobile}</small></h2><button class="btn sm" id="el-open">Profile →</button></div>${eligibilityBlock(c)}` : html`<p class="muted">Customer-ஐ தேடவும்.</p>`}</div>
      </section>
      <section class="card">
        <h3>${icon('grad')} விரைவு சோதனை <small class="muted">(save செய்யாமல்)</small></h3>
        <form id="qk" class="form">
          ${select('பாலினம்', 'g', [['M', 'ஆண்'], ['F', 'பெண்']])}
          ${select('இப்போது வகுப்பு', 'std', [['0', 'LKG/UKG'], ...Array.from({ length: 12 }, (_, i) => [String(i + 1), `${i + 1} std`]), ...Array.from({ length: 5 }, (_, i) => [String(13 + i), `College yr ${i + 1}`])], '6')}
        </form>
        <div id="qk-out"></div>
        <p class="hint">விதிகள் Settings → Claim rules-ல் உள்ளன. அதிகாரப்பூர்வ நிபந்தனைகளுடன் சரிபார்த்து மாற்றிக்கொள்ளவும்.</p>
      </section>
    </div>`);
  const q = $('#el-q');
  q.oninput = debounce(() => {
    const res = q.value.trim() ? searchCustomers(q.value, 6) : [];
    $('#el-res').innerHTML = String(html`${res.map((x) => html`<button data-id="${x.id}"><b>${x.name}</b> <small>${x.mobile}</small></button>`)}`);
    $$('#el-res button').forEach((b) => { b.onclick = () => { eligCust = b.dataset.id; refresh(); }; });
  }, 80);
  const op = $('#el-open'); if (op) op.onclick = () => go('customer', c.id);
  const qk = $('#qk');
  const drawQ = () => {
    const g = qk.g.value, std = Number(qk.std.value);
    $('#qk-out').innerHTML = String(html`<div class="rule-list">${S().claimRules.map((r) => {
      const ok = std >= r.minStd && std <= r.maxStd && (r.gender === 'any' || r.gender === g);
      return html`<div class="rl ${ok ? 'ok' : ''}"><span>${ok ? '✓' : '✕'}</span><b>${r.service}</b><small>${stdLabel(r.minStd)}–${stdLabel(r.maxStd)}${r.gender !== 'any' ? (r.gender === 'F' ? ' · பெண்' : ' · ஆண்') : ''}</small></div>`;
    })}</div>`);
  };
  qk.onchange = drawQ; drawQ();
  setTimeout(() => q.focus(), 50);
}

// =============== Links & bookmarks ===============
let linkQ = '';
export function renderLinks(el) {
  const q = linkQ.toLowerCase();
  const list = store.data.links.filter((l) => !q || `${l.title} ${l.category} ${l.url} ${l.username}`.toLowerCase().includes(q));
  const cats = [...new Set(list.map((l) => l.category || 'Others'))].sort();
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Portals & Links <span class="ta">முக்கிய இணைப்புகள்</span></h1><p class="muted">Password-கள் Windows-ன் பாதுகாப்பான encryption-ல் சேமிக்கப்படுகின்றன.</p></div>
      ${can('editLinks') ? html`<button class="btn primary" id="ln-add">${icon('plus')} இணைப்பு சேர்</button>` : ''}</div>
    <div class="toolbar"><div class="search-inline">${icon('search')}<input id="ln-q" placeholder="தேடு…" value="${linkQ}"></div></div>
    ${list.length ? cats.map((cat) => html`<h2 class="h2">${cat}</h2><div class="link-grid">${list.filter((l) => (l.category || 'Others') === cat).map((l) => html`
      <div class="link-card" data-id="${l.id}">
        <div class="lc-top"><span class="fav">${(l.title || '?')[0]}</span><div><b>${l.title}</b><small>${l.url.replace(/^https?:\/\//, '').slice(0, 40)}</small></div>${can('editLinks') ? html`<button class="icon-btn" data-act="edit">${icon('edit')}</button>` : ''}</div>
        ${l.username ? html`<div class="cred"><span>User</span><code>${l.username}</code><button class="icon-btn" data-act="cu" title="Copy">${icon('copy')}</button></div>` : ''}
        ${l.password ? html`<div class="cred"><span>Pass</span><code class="pw">••••••••</code>${can('revealPasswords') ? html`<button class="icon-btn" data-act="show" title="காட்டு">${icon('eye')}</button><button class="icon-btn" data-act="cp" title="Copy">${icon('copy')}</button>` : html`<small class="muted" title="Admin/Manager-இடம் கேட்கவும்">மறைக்கப்பட்டது</small>`}</div>` : ''}
        <button class="btn sm block" data-act="open">${icon('ext')} திற</button>
      </div>`)}</div>`) : emptyState('இணைப்பு இல்லை', 'TN Nalavariyam, eSevai, Aadhaar, PAN போன்ற portal-களை சேர்க்கவும்')}`);
  if ($('#ln-add')) $('#ln-add').onclick = () => openLinkForm();
  $('#ln-q').oninput = debounce((e) => { linkQ = e.target.value; refresh(); setTimeout(() => { const i = $('#ln-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }); }, 200);
  $$('.link-card').forEach((card) => {
    const l = store.data.links.find((x) => x.id === card.dataset.id);
    $$('[data-act]', card).forEach((b) => {
      b.onclick = async () => {
        const a = b.dataset.act;
        if (a === 'edit') openLinkForm(l.id);
        else if (a === 'open') window.desk.open(l.url);
        else if (a === 'cu') { await copyText(l.username); toast('Username copied'); }
        else if (a === 'cp' || a === 'show') {
          const pw = await window.desk.decrypt(l.password);
          if (pw == null) { toast('Password-ஐ திறக்க முடியவில்லை (வேறு கணினி/பயனர்?)', 'err'); return; }
          if (a === 'cp') { await copyText(pw); toast('Password copied — 30 வினாடியில் clipboard அழியும்'); setTimeout(() => copyText(''), 30000); }
          else { const code = $('.pw', card); code.textContent = code.textContent.startsWith('•') ? pw : '••••••••'; }
        }
      };
    });
  });
}
function openLinkForm(id) {
  const l = store.data.links.find((x) => x.id === id) || {};
  const cats = [...new Set(['Government portals', 'Welfare board', 'Aadhaar / PAN', 'Banking', 'Others', ...store.data.links.map((x) => x.category)])];
  const d = openDrawer(l.id ? `Edit — ${l.title}` : 'புதிய இணைப்பு', html`<form class="form" id="ln-form">
    ${field('பெயர் / Title', 'title', l.title, { required: true, attrs: 'autofocus' })}
    ${field('URL', 'url', l.url, { required: true, placeholder: 'https://…' })}
    <label class="fld"><span>Category</span><input name="category" list="ln-cats" value="${l.category || ''}"><datalist id="ln-cats">${cats.map((c) => html`<option value="${c}">`)}</datalist></label>
    ${field('Username / Login ID', 'username', l.username)}
    ${field('Password', 'password', '', { type: 'password', placeholder: l.password ? '(மாற்றாமல் விட காலியாக விடவும்)' : '', attrs: 'autocomplete="new-password"' })}
    <div class="form-foot">${l.id ? html`<button type="button" class="btn ghost danger" data-del>${icon('trash')}</button>` : ''}<span class="grow"></span><button class="btn primary">சேமி</button></div></form>`);
  const form = $('#ln-form', d);
  const del = form.querySelector('[data-del]');
  if (del) del.onclick = async () => { if (await confirmBox('இந்த இணைப்பை நீக்கவா?', { ok: 'நீக்கு', danger: true })) { store.data.links = store.data.links.filter((x) => x.id !== l.id); persist(); closeDrawer(); refresh(); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = formData(form);
    if (!/^https?:\/\//i.test(v.url)) v.url = 'https://' + v.url;
    const rec = { ...l, ...v, password: v.password ? await window.desk.encrypt(v.password) : (l.password || '') };
    if (!rec.id) { rec.id = uid(); store.data.links.push(rec); } else store.data.links = store.data.links.map((x) => (x.id === rec.id ? rec : x));
    persist(); closeDrawer(); toast('சேமிக்கப்பட்டது'); refresh();
  };
}

// =============== Ledger ===============
const lf = { range: 'month', from: '', to: '' };
export function renderLedger(el) {
  const [a, b] = rangeFor(lf.range, lf.from, lf.to);
  const rows = store.data.ledger.filter((l) => l.date >= a && l.date <= b).sort((x, y) => y.date.localeCompare(x.date));
  const inc = rows.filter((r) => r.type === 'income').reduce((s, r) => s + r.amount, 0);
  const exp = rows.filter((r) => r.type === 'expense').reduce((s, r) => s + r.amount, 0);
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Cash Book <span class="ta">வரவு / செலவு</span></h1><p class="muted">Application கட்டணங்கள் தானாக வரவில் சேரும்.</p></div>
      <div class="row gap"><button class="btn" id="lg-exp">${icon('plus')} செலவு</button><button class="btn primary" id="lg-inc">${icon('plus')} வரவு</button></div></div>
    <div class="toolbar"><div class="seg" id="lg-range">${[['today', 'இன்று'], ['week', 'வாரம்'], ['month', 'மாதம்'], ['year', 'ஆண்டு'], ['all', 'அனைத்தும்'], ['custom', 'தேதி…']].map(([v, t]) => html`<button data-v="${v}" class="${lf.range === v ? 'on' : ''}">${t}</button>`)}</div>
      ${lf.range === 'custom' ? html`<span><input type="date" id="lg-from" value="${lf.from}"> – <input type="date" id="lg-to" value="${lf.to}"></span>` : ''}</div>
    <div class="kpis"><div class="kpi good"><span>வரவு</span><b>${money(inc)}</b></div><div class="kpi bad"><span>செலவு</span><b>${money(exp)}</b></div><div class="kpi accent"><span>நிகர லாபம்</span><b>${money(inc - exp)}</b></div></div>
    <div class="card">${rows.length ? html`<table class="grid"><thead><tr><th>தேதி</th><th>விவரம்</th><th class="num">வரவு</th><th class="num">செலவு</th><th></th></tr></thead><tbody>
      ${rows.map((r) => html`<tr><td>${fmtDate(r.date)}</td><td>${r.note}</td><td class="num good-t">${r.type === 'income' ? money(r.amount) : ''}</td><td class="num bad-t">${r.type === 'expense' ? money(r.amount) : ''}</td>
        <td class="end">${r.appId ? '' : html`<button class="icon-btn" data-del="${r.id}">${icon('trash')}</button>`}</td></tr>`)}</tbody></table>` : emptyState('பதிவு இல்லை')}</div>`);
  $$('#lg-range button').forEach((x) => { x.onclick = () => { lf.range = x.dataset.v; refresh(); }; });
  const fr = $('#lg-from'); if (fr) { fr.onchange = (e) => { lf.from = e.target.value; refresh(); }; $('#lg-to').onchange = (e) => { lf.to = e.target.value; refresh(); }; }
  $('#lg-inc').onclick = () => ledgerForm('income');
  $('#lg-exp').onclick = () => ledgerForm('expense');
  $$('[data-del]', el).forEach((x) => { x.onclick = async () => { if (await confirmBox('இந்த பதிவை நீக்கவா?', { danger: true, ok: 'நீக்கு' })) { store.data.ledger = store.data.ledger.filter((l) => l.id !== x.dataset.del); persist(); refresh(); } }; });
}
function ledgerForm(type) {
  const d = openDrawer(type === 'income' ? 'வரவு சேர்' : 'செலவு சேர்', html`<form class="form" id="lg-form">
    ${field('தொகை ₹', 'amount', '', { type: 'number', required: true, attrs: 'autofocus min="1"' })}
    ${field('விவரம்', 'note', '', { required: true, placeholder: type === 'expense' ? 'e.g. Printer ink, EB bill, வாடகை' : 'e.g. Xerox, Photo' })}
    ${field('தேதி', 'date', todayISO(), { type: 'date', required: true })}
    <div class="form-foot"><button class="btn primary">சேர்</button></div></form>`);
  $('#lg-form', d).onsubmit = (e) => {
    e.preventDefault();
    const v = formData(e.target);
    store.data.ledger.unshift({ id: uid(), type, amount: Number(v.amount), note: v.note, date: v.date });
    persist(); closeDrawer(); toast('சேர்க்கப்பட்டது'); refresh();
  };
}

// =============== Reports ===============
let repMonth = todayISO().slice(0, 7);
export function renderReports(el) {
  const [y, m] = repMonth.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  const apps = store.data.applications.filter((a) => a.createdAt.slice(0, 7) === repMonth);
  const counts = statusCounts(apps);
  const done = (counts.Approved || 0) + (counts.Completed || 0);
  const pct = apps.length ? Math.round((done / apps.length) * 100) : 0;
  const perDay = Array.from({ length: days }, (_, i) => apps.filter((a) => Number(a.createdAt.slice(8, 10)) === i + 1).length);
  const max = Math.max(1, ...perDay);
  const bySvc = {};
  apps.forEach((a) => { const s = (bySvc[a.service] = bySvc[a.service] || { n: 0, amt: 0 }); s.n++; s.amt += a.paid || 0; });
  const byStaff = {};
  apps.forEach((a) => { byStaff[a.handledBy || '—'] = (byStaff[a.handledBy || '—'] || 0) + 1; });
  const led = store.data.ledger.filter((l) => l.date.slice(0, 7) === repMonth);
  const inc = led.filter((l) => l.type === 'income').reduce((s, l) => s + l.amount, 0);
  const exp = led.filter((l) => l.type === 'expense').reduce((s, l) => s + l.amount, 0);
  const newCust = store.data.customers.filter((c) => (c.createdAt || '').slice(0, 7) === repMonth).length;

  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Reports <span class="ta">அறிக்கை</span></h1></div><input type="month" id="rep-m" value="${repMonth}"></div>
    <div class="kpis">
      <div class="kpi"><span>விண்ணப்பங்கள்</span><b>${apps.length}</b></div>
      <div class="kpi"><span>புதிய customers</span><b>${newCust}</b></div>
      <div class="kpi good"><span>வரவு</span><b>${money(inc)}</b></div>
      <div class="kpi bad"><span>செலவு</span><b>${money(exp)}</b></div>
      <div class="kpi accent"><span>முடிந்த %</span><b>${pct}%</b></div>
    </div>
    <div class="card"><h3>தினசரி விண்ணப்பங்கள்</h3>
      <div class="bars">${perDay.map((n, i) => html`<div class="bar" title="${i + 1}: ${n}"><i style="height:${Math.round((n / max) * 100)}%"></i><span>${(i + 1) % 5 === 1 ? i + 1 : ''}</span></div>`)}</div></div>
    <div class="two-col">
      <div class="card"><h3>Service வாரியாக</h3>${Object.keys(bySvc).length ? html`<table class="grid"><thead><tr><th>Service</th><th class="num">எண்ணிக்கை</th><th class="num">தொகை</th></tr></thead><tbody>
        ${Object.entries(bySvc).sort((a, b) => b[1].n - a[1].n).map(([s, v]) => html`<tr><td>${s}</td><td class="num">${v.n}</td><td class="num">${money(v.amt)}</td></tr>`)}</tbody></table>` : html`<p class="muted">—</p>`}</div>
      <div class="card"><h3>நிலை வாரியாக</h3>
        ${STATUSES.map((s) => html`<div class="hbar"><span>${pill(s)}</span><div><i class="st-bg-${s.toLowerCase()}" style="width:${apps.length ? ((counts[s] || 0) / apps.length) * 100 : 0}%"></i></div><b>${counts[s] || 0}</b></div>`)}
        <h3 class="mt">Staff வாரியாக</h3>
        ${Object.entries(byStaff).map(([s, n]) => html`<div class="kv"><span>${s}</span><b>${n}</b></div>`)}
      </div>
    </div>`);
  $('#rep-m').onchange = (e) => { if (e.target.value) { repMonth = e.target.value; refresh(); } };
}

// =============== Settings ===============
export async function renderSettings(el) {
  const s = S();
  const info = await window.desk.info();
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Settings <span class="ta">அமைப்புகள்</span></h1><p class="muted">Data: <a href="#" id="st-folder">${info.dataDir}</a> · v${info.version}</p></div></div>
    <div class="settings">
      <section class="card"><h3>மையம் · Center</h3>
        <form class="form" id="st-center">
          ${field('மையத்தின் பெயர்', 'centerName', s.centerName, { required: true })}
          <label class="fld"><span>முகவரி</span><textarea name="centerAddress" rows="2">${s.centerAddress}</textarea></label>
          ${field('Phone', 'centerPhone', s.centerPhone)}
          <div class="row gap"><div class="logo-box">${s.logo ? html`<img src="${s.logo}">` : html`<span class="muted">Logo</span>`}</div><button type="button" class="btn sm" id="st-logo">Logo தேர்வு</button>${s.logo ? html`<button type="button" class="btn sm ghost" id="st-logo-x">நீக்கு</button>` : ''}</div>
          <div class="sec">Receipt</div>
          <div class="cols3">${field('Receipt prefix', 'receiptPrefix', s.receiptPrefix)}${select('Default size', 'receiptSize', ['A5', 'A4'], s.receiptSize)}
            <label class="check-row"><input type="checkbox" name="receiptShowFee" ${raw(s.receiptShowFee ? 'checked' : '')}> கட்டணம் காட்டு</label></div>
          ${field('Receipt footer', 'receiptFooter', s.receiptFooter)}
          <div class="sec">Reminders</div>
          <div class="cols2">${field('Follow-up (நாள் மாற்றமில்லை எனில்)', 'followUpDays', s.followUpDays, { type: 'number' })}${field('Renewal முன்கூட்டியே (நாள்)', 'renewWindowDays', s.renewWindowDays, { type: 'number' })}
            ${select('கல்வியாண்டு தொடக்க மாதம்', 'academicYearStartMonth', Array.from({ length: 12 }, (_, i) => [String(i + 1), new Date(2000, i, 1).toLocaleString('en', { month: 'long' })]), String(s.academicYearStartMonth))}
            <div class="cols2">${field('Worker min வயது', 'workerMinAge', s.workerMinAge, { type: 'number' })}${field('Max வயது', 'workerMaxAge', s.workerMaxAge, { type: 'number' })}</div></div>
          <div class="sec">🔔 Pop-up நினைவூட்டல்கள் · Notifications</div>
          <label class="check-row"><input type="checkbox" name="notifyEnabled" ${raw(s.notifyEnabled ? 'checked' : '')}> Due date நெருங்கும்போது Windows pop-up காட்டு</label>
          <div class="cols2">${field('எத்தனை நாள் முன்பே எச்சரிக்க', 'notifyDaysBefore', s.notifyDaysBefore, { type: 'number', attrs: 'min="0" max="60"' })}${field('Application due date-ஐ list-ல் காட்ட (நாள் முன்)', 'deadlineWindowDays', s.deadlineWindowDays, { type: 'number', attrs: 'min="1" max="90"' })}</div>
          <label class="check-row"><input type="checkbox" name="dailyPopup" ${raw(s.dailyPopup ? 'checked' : '')}> App திறந்ததும் இன்றைய due பட்டியல் காட்டு (நாளுக்கு ஒருமுறை)</label>
          <p class="hint">Website-ல் browser tab திறந்திருக்கும் வரை மட்டுமே pop-up வரும். முதல் முறை browser "Allow notifications" கேட்கும் — Allow அழுத்தவும்.</p>
          <div class="form-foot"><button class="btn primary">சேமி</button></div>
        </form></section>

      <section class="card"><h3>Staff / Users</h3>
        <p class="hint">Staff login கணக்குகளை <a href="#" id="to-users">Users</a> பக்கத்தில் உருவாக்கவும்.</p>
        <h3 class="mt">Categories</h3>
        <div class="tags" id="st-cats">${s.categories.map((x, i) => html`<span class="tag">${x}<button data-i="${i}">×</button></span>`)}</div>
        <form class="row gap mt" id="st-cat-add"><input name="n" placeholder="Category" class="grow"><button class="btn sm">சேர்</button></form>
        <h3 class="mt">Backup · பாதுகாப்பு</h3>
        <p class="hint">தினமும் தானியங்கி backup (14 நாள்) data folder-ல் உள்ளது. Pen-drive / Google Drive-க்கு வாரம் ஒருமுறை export செய்யவும்.</p>
        <p class="hint">Desktop app-ன் backup (.json) file-ஐயும் இங்கே Restore செய்து website-க்கு மாற்றலாம்.</p>
        <div class="row gap wrap"><button class="btn primary" id="bk-exp">${icon('download')} Backup download</button><button class="btn" id="bk-imp">Restore</button></div>
      </section>

      <section class="card span2"><div class="row between"><h3>Services & கட்டணம்</h3><button class="btn sm" id="svc-add">${icon('plus')} Service</button></div>
        <table class="grid edit"><thead><tr><th>Service</th><th>Category</th><th class="num">கட்டணம் ₹</th><th class="num" title="0 = renewal இல்லை">Renewal (மாதம்)</th><th></th></tr></thead><tbody id="svc-body">
        ${s.services.map((x) => html`<tr data-id="${x.id}"><td><input data-k="name" value="${x.name}"></td><td><select data-k="category">${s.categories.map((c) => html`<option ${raw(c === x.category ? 'selected' : '')}>${c}</option>`)}</select></td>
          <td><input data-k="fee" type="number" value="${x.fee}"></td><td><input data-k="renewalMonths" type="number" value="${x.renewalMonths}"></td><td><button class="icon-btn" data-del>${icon('trash')}</button></td></tr>`)}</tbody></table></section>

      <section class="card span2"><div class="row between"><h3>${icon('grad')} Education claim rules</h3><button class="btn sm" id="rule-add">${icon('plus')} Rule</button></div>
        <p class="hint">⚠ இவை மாற்றக்கூடிய மாதிரி விதிகள் — அதிகாரப்பூர்வ நலவாரிய நிபந்தனைகளுடன் சரிபார்க்கவும். "10th Pass" = இப்போது 11 std; "12th Pass" = College yr 1.</p>
        <table class="grid edit"><thead><tr><th>Service (பெயர் Services-ல் உள்ளது போல்)</th><th>முதல் வகுப்பு</th><th>கடைசி வகுப்பு</th><th>பாலினம்</th><th></th></tr></thead><tbody id="rule-body">
        ${s.claimRules.map((r) => html`<tr data-id="${r.id}"><td><input data-k="service" value="${r.service}" list="rule-svcs"></td>
          <td>${stdSel('minStd', r.minStd)}</td><td>${stdSel('maxStd', r.maxStd)}</td>
          <td><select data-k="gender">${[['any', 'அனைவரும்'], ['F', 'பெண் மட்டும்'], ['M', 'ஆண் மட்டும்']].map(([v, t]) => html`<option value="${v}" ${raw(v === r.gender ? 'selected' : '')}>${t}</option>`)}</select></td>
          <td><button class="icon-btn" data-del>${icon('trash')}</button></td></tr>`)}</tbody></table>
        <datalist id="rule-svcs">${s.services.map((x) => html`<option value="${x.name}">`)}</datalist></section>
    </div>`);

  $('#st-folder').onclick = (e) => { e.preventDefault(); window.desk.showData(); };
  $('#st-center').onsubmit = (e) => {
    e.preventDefault();
    const v = formData(e.target);
    for (const k of ['followUpDays', 'renewWindowDays', 'academicYearStartMonth', 'workerMinAge', 'workerMaxAge', 'notifyDaysBefore', 'deadlineWindowDays']) v[k] = Number(v[k]) || 0;
    Object.assign(s, v); persist(); syncPrefs(); checkAlerts(); toast('Settings சேமிக்கப்பட்டது');
  };
  $('#st-logo').onclick = async () => { const r = await window.desk.pickImage(); if (!r) return; if (r.error) return toast(r.error, 'err'); s.logo = r.dataUrl; persist(); refresh(); };
  const lx = $('#st-logo-x'); if (lx) lx.onclick = () => { s.logo = ''; persist(); refresh(); };
  const tagList = (sel, arr, formSel) => {
    $$(`${sel} button`).forEach((b) => { b.onclick = () => { arr.splice(+b.dataset.i, 1); persist(); refresh(); }; });
    $(formSel).onsubmit = (e) => { e.preventDefault(); const n = e.target.n.value.trim(); if (n && !arr.includes(n)) { arr.push(n); persist(); refresh(); } };
  };
  $('#to-users').onclick = (e) => { e.preventDefault(); go('users'); };
  tagList('#st-cats', s.categories, '#st-cat-add');

  const bindTable = (bodySel, arr) => {
    $$(`${bodySel} tr`).forEach((tr) => {
      const rec = arr.find((x) => x.id === tr.dataset.id);
      $$('[data-k]', tr).forEach((inp) => {
        inp.onchange = () => {
          const k = inp.dataset.k;
          const old = rec[k];
          rec[k] = ['fee', 'renewalMonths', 'minStd', 'maxStd'].includes(k) ? Number(inp.value) || 0 : inp.value.trim();
          if (bodySel === '#svc-body' && k === 'name' && old) s.claimRules.forEach((r) => { if (r.service === old) r.service = rec.name; });
          persist(); toast('சேமிக்கப்பட்டது');
        };
      });
      tr.querySelector('[data-del]').onclick = async () => {
        if (!(await confirmBox('இந்த வரியை நீக்கவா?', { danger: true, ok: 'நீக்கு' }))) return;
        arr.splice(arr.indexOf(rec), 1); persist(); refresh();
      };
    });
  };
  bindTable('#svc-body', s.services);
  bindTable('#rule-body', s.claimRules);
  $('#svc-add').onclick = () => { s.services.push({ id: uid(), name: 'புதிய service', category: s.categories[0] || 'Others', fee: 0, renewalMonths: 0 }); persist(); refresh(); };
  $('#rule-add').onclick = () => { s.claimRules.push({ id: uid(), service: '', minStd: 1, maxStd: 12, gender: 'any' }); persist(); refresh(); };

  $('#bk-exp').onclick = async () => { await flush(); const p = await window.desk.exportBackup(store.data); if (p) toast('Backup சேமிக்கப்பட்டது'); };
  $('#bk-imp').onclick = async () => {
    let obj;
    try { obj = await window.desk.importBackup(); } catch (err) { toast('File படிக்க முடியவில்லை', 'err'); return; }
    if (!obj) return;
    if (!(await confirmBox(`இந்த backup-ல் ${obj.customers?.length ?? 0} customers, ${obj.applications?.length ?? 0} applications உள்ளன. தற்போதைய data முழுவதும் மாற்றப்படும். தொடரவா?`, { ok: 'Restore', danger: true }))) return;
    try { await flush(); await window.desk.restoreBackup(obj); toast('Restore முடிந்தது — மீண்டும் ஏற்றுகிறது…'); setTimeout(() => location.reload(), 900); } catch (err) { toast(err.message, 'err'); }
  };
}
function stdSel(k, v) {
  const opts = [[0, 'LKG/UKG'], ...Array.from({ length: 12 }, (_, i) => [i + 1, `${i + 1} std`]), ...Array.from({ length: 5 }, (_, i) => [13 + i, `College yr ${i + 1}`])];
  return html`<select data-k="${k}">${opts.map(([n, t]) => html`<option value="${n}" ${raw(n === Number(v) ? 'selected' : '')}>${t}</option>`)}</select>`;
}
