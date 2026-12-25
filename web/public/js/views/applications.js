import { $, $$, html, raw, esc, fmtDate, fmtDateTime, money, formData, debounce, rangeFor, todayISO, toCSV, maskMobile } from '../util.js';
import { store, S, STATUSES, STATUS_TA, getApp, saveApp, setStatus, deleteApp, getCustomer, memberOf, enqueue, searchCustomers, reserveReceiptNo, staffList, can } from '../store.js';
import { icon, pill, toast, openDrawer, closeDrawer, confirmBox, emptyState, field, select } from '../ui.js';
import { go, refresh } from '../nav.js';

const f = { q: '', status: 'all', range: 'month', from: '', to: '', service: '' };
const picked = new Set();

function filtered() {
  const [a, b] = rangeFor(f.range, f.from, f.to);
  const q = f.q.trim().toLowerCase();
  return store.data.applications.filter((x) => {
    const d = x.createdAt.slice(0, 10);
    if (d < a || d > b) return false;
    if (f.status !== 'all' && x.status !== f.status) return false;
    if (f.service && x.service !== f.service) return false;
    if (q) {
      const c = getCustomer(x.customerId);
      const hay = `${x.receiptNo} ${x.ackNo || ''} ${x.service} ${c?.name || ''} ${c?.mobile || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function renderList(el) {
  el.innerHTML = String(html`
    <div class="page-head">
      <div><h1>Applications <span class="ta">விண்ணப்பங்கள்</span></h1><p class="muted" id="app-count"></p></div>
      <div class="row gap"><button class="btn" id="app-csv">${icon('download')} CSV</button><button class="btn primary" id="app-new">${icon('plus')} புதிய Application <kbd>F3</kbd></button></div>
    </div>
    <div class="toolbar wrap">
      <div class="search-inline">${icon('search')}<input id="app-q" placeholder="பெயர் / mobile / receipt / ack no" value="${f.q}"></div>
      <div class="seg" id="app-range">${[['today', 'இன்று'], ['week', 'இந்த வாரம்'], ['month', 'இந்த மாதம்'], ['year', 'இந்த ஆண்டு'], ['all', 'அனைத்தும்'], ['custom', 'தேதி…']].map(([v, t]) => html`<button data-v="${v}" class="${f.range === v ? 'on' : ''}">${t}</button>`)}</div>
      <span id="custom-range" ${raw(f.range === 'custom' ? '' : 'hidden')}><input type="date" id="r-from" value="${f.from}"> – <input type="date" id="r-to" value="${f.to}"></span>
      <select id="app-svc"><option value="">எல்லா services</option>${S().services.map((s) => html`<option ${s.name === f.service ? 'selected' : ''}>${s.name}</option>`)}</select>
    </div>
    <div class="status-strip" id="st-strip"></div>
    <div class="bulkbar" id="bulkbar" hidden><span id="bulk-n"></span><button class="btn sm" id="bulk-print">${icon('print')} Receipts print (2 per A4)</button><button class="btn sm" id="bulk-queue">${icon('queue')} Queue-ல் சேர்</button><button class="btn sm ghost" id="bulk-clear">தேர்வை நீக்கு</button></div>
    <div id="app-table"></div>`);

  const draw = () => {
    const rows = filtered();
    const counts = {};
    store.data.applications.forEach(() => {});
    const [a, b] = rangeFor(f.range, f.from, f.to);
    store.data.applications.forEach((x) => { const d = x.createdAt.slice(0, 10); if (d >= a && d <= b) counts[x.status] = (counts[x.status] || 0) + 1; });
    const total = Object.values(counts).reduce((s, n) => s + n, 0);
    $('#st-strip').innerHTML = String(html`<button data-s="all" class="${f.status === 'all' ? 'on' : ''}"><b>${total}</b>அனைத்தும்</button>${STATUSES.map((s) => html`<button data-s="${s}" class="st-${s.toLowerCase()} ${f.status === s ? 'on' : ''}"><b>${counts[s] || 0}</b>${s}</button>`)}`);
    $$('#st-strip button').forEach((btn) => { btn.onclick = () => { f.status = btn.dataset.s; draw(); }; });
    $('#app-count').textContent = `${rows.length} பொருந்துகிறது · மொத்தம் ${money(rows.reduce((s, x) => s + (x.paid || 0), 0))}`;
    $('#app-table').innerHTML = rows.length ? String(html`<table class="grid clickable">
      <thead><tr><th class="ck"><input type="checkbox" id="ck-all"></th><th>Receipt</th><th>Customer</th><th>Service</th><th>Ack No</th><th>கட்டணம்</th><th>நிலை</th><th>தேதி</th></tr></thead>
      <tbody>${rows.map((x) => { const c = getCustomer(x.customerId); const m = memberOf(c, x.memberId); return html`<tr data-id="${x.id}">
        <td class="ck"><input type="checkbox" data-ck="${x.id}" ${raw(picked.has(x.id) ? 'checked' : '')}></td>
        <td class="mono">${x.receiptNo}</td><td><b>${c?.name || '—'}</b><small class="muted block">${m ? 'for ' + m.name : maskMobile(c?.mobile)}</small></td>
        <td>${x.service}${x.queue === 'waiting' ? html` <span class="chip q">Queue</span>` : ''}</td><td class="mono">${x.ackNo || '—'}</td><td>${money(x.fee)}</td><td>${pill(x.status)}</td><td class="muted">${fmtDate(x.createdAt)}</td></tr>`; })}</tbody></table>`)
      : String(emptyState('விண்ணப்பம் இல்லை', 'Filter-ஐ மாற்றவும் அல்லது F3 அழுத்தி புதியது சேர்க்கவும்'));
    $$('#app-table tr[data-id]').forEach((tr) => { tr.onclick = (e) => { if (e.target.matches('input')) return; openAppDetail(tr.dataset.id); }; });
    $$('#app-table [data-ck]').forEach((ck) => { ck.onchange = () => { ck.checked ? picked.add(ck.dataset.ck) : picked.delete(ck.dataset.ck); bulk(); }; });
    const all = $('#ck-all');
    if (all) all.onchange = () => { rows.forEach((x) => (all.checked ? picked.add(x.id) : picked.delete(x.id))); draw(); };
    bulk();
  };
  const bulk = () => {
    $('#bulkbar').hidden = picked.size === 0;
    $('#bulk-n').textContent = `${picked.size} தேர்வு`;
  };
  draw();
  $('#app-q').oninput = debounce((e) => { f.q = e.target.value; draw(); }, 100);
  $$('#app-range button').forEach((b) => { b.onclick = () => { f.range = b.dataset.v; $$('#app-range button').forEach((x) => x.classList.toggle('on', x === b)); $('#custom-range').hidden = f.range !== 'custom'; draw(); }; });
  $('#r-from').onchange = (e) => { f.from = e.target.value; draw(); };
  $('#r-to').onchange = (e) => { f.to = e.target.value; draw(); };
  $('#app-svc').onchange = (e) => { f.service = e.target.value; draw(); };
  $('#app-new').onclick = () => openAppForm();
  $('#bulk-print').onclick = () => printReceipts([...picked].map(getApp).filter(Boolean), { bulk: true });
  $('#bulk-queue').onclick = () => { picked.forEach((id) => enqueue(id)); toast(`${picked.size} queue-ல் சேர்க்கப்பட்டது`); picked.clear(); draw(); };
  $('#bulk-clear').onclick = () => { picked.clear(); draw(); };
  $('#app-csv').onclick = async () => {
    const rows = [['Receipt', 'Date', 'Customer', 'Mobile', 'Beneficiary', 'Service', 'Category', 'Ack No', 'Fee', 'Paid', 'Status', 'Handled by']];
    filtered().forEach((x) => { const c = getCustomer(x.customerId); rows.push([x.receiptNo, x.createdAt.slice(0, 10), c?.name, c?.mobile, memberOf(c, x.memberId)?.name || '', x.service, x.category, x.ackNo, x.fee, x.paid, x.status, x.handledBy]); });
    if (await window.desk.saveText('applications.csv', toCSV(rows), 'csv')) toast('CSV சேமிக்கப்பட்டது');
  };
}

// ---------------- form ----------------
export function openAppForm(pre = {}) {
  const editing = pre.id ? getApp(pre.id) : null;
  const a = editing ? { ...editing } : { status: 'Pending', handledBy: store.data.ui.staff, ...pre };
  let cust = a.customerId ? getCustomer(a.customerId) : null;
  const svcs = S().services;
  if (!editing && a.service && !a.fee) { const s = svcs.find((x) => x.name === a.service); if (s) { a.fee = s.fee; a.category = s.category; } }

  const d = openDrawer(editing ? `Edit — ${a.receiptNo}` : 'புதிய Application', html`
    <form id="app-form" class="form">
      <div class="fld"><span>Customer<b class="req">*</b></span>
        <div id="cust-pick"></div>
      </div>
      <div class="cols2">
        <label class="fld"><span>Service<b class="req">*</b></span><input name="service" list="svc-list" value="${a.service || ''}" required autocomplete="off" placeholder="Type to search…">
          <datalist id="svc-list">${svcs.map((s) => html`<option value="${s.name}">${s.category} · ${money(s.fee)}</option>`)}</datalist></label>
        ${select('Category', 'category', ['', ...S().categories], a.category)}
        <label class="fld"><span>பயனாளி / Beneficiary</span><select name="memberId" id="mem-sel"></select></label>
        ${select('நிலை / Status', 'status', STATUSES.map((s) => [s, `${s} · ${STATUS_TA[s]}`]), a.status)}
        ${field('கட்டணம் / Fee ₹', 'fee', a.fee ?? '', { type: 'number', attrs: 'min="0" step="1"' })}
        ${field('பெற்றது / Paid ₹', 'paid', editing ? a.paid : '', { type: 'number', attrs: 'min="0" step="1"', hint: 'காலியாக விட்டால் = கட்டணம்' })}
        ${field('Acknowledgement No', 'ackNo', a.ackNo)}
        ${select('Handled by', 'handledBy', [...new Set([...staffList(), a.handledBy].filter(Boolean))], a.handledBy)}
        ${field('கடைசி தேதி / Due date', 'dueDate', a.dueDate, { type: 'date', hint: 'இந்த தேதிக்கு முன் நினைவூட்டல் pop-up வரும்' })}
      </div>
      <label class="fld"><span>குறிப்பு / Remarks</span><textarea name="remarks" rows="2">${a.remarks || ''}</textarea></label>
      ${editing ? '' : html`<label class="check-row"><input type="checkbox" name="toQueue" ${raw(pre.toQueue ? 'checked' : '')}> Camp queue-ல் சேர் (processing desk-க்கு)</label>
      <label class="check-row"><input type="checkbox" name="printNow" checked> சேமித்ததும் receipt காட்டு</label>`}
      <div class="form-foot"><button type="button" class="btn ghost" data-cancel>ரத்து</button><button class="btn primary">சேமி <kbd>Ctrl+Enter</kbd></button></div>
    </form>`, { wide: true });

  const form = $('#app-form', d);
  const drawMembers = () => {
    const opts = [['', cust ? `${cust.name} (சுயம்)` : '—'], ...((cust?.family) || []).map((m) => [m.id, `${m.name} · ${m.relation}`])];
    $('#mem-sel').innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}" ${v === (a.memberId || '') ? 'selected' : ''}>${esc(t)}</option>`).join('');
  };
  const drawPick = () => {
    const box = $('#cust-pick');
    if (cust) {
      box.innerHTML = String(html`<div class="picked"><div><b>${cust.name}</b><small class="muted">${cust.mobile}${cust.cardNo ? ' · ' + cust.cardNo : ''}</small></div>${editing ? '' : html`<button type="button" class="btn sm ghost" id="chg">மாற்று</button>`}</div>`);
      const chg = $('#chg'); if (chg) chg.onclick = () => { cust = null; a.memberId = ''; drawPick(); drawMembers(); };
    } else {
      box.innerHTML = String(html`<div class="pick-search"><input id="cp-q" placeholder="Mobile எண் அல்லது பெயர்…" autocomplete="off"><div id="cp-res" class="pick-res"></div></div>`);
      const q = $('#cp-q'); setTimeout(() => q.focus(), 80);
      q.oninput = () => {
        const v = q.value.trim();
        const res = v ? searchCustomers(v, 6) : [];
        const digits = v.replace(/\D/g, '');
        $('#cp-res').innerHTML = String(html`${res.map((c) => html`<button type="button" data-id="${c.id}"><b>${c.name}</b> <small>${c.mobile}</small></button>`)}
          ${v ? html`<button type="button" data-new="1" class="new">+ புதிய customer: ${v}</button>` : ''}`);
        $$('#cp-res [data-id]').forEach((b) => { b.onclick = () => { cust = getCustomer(b.dataset.id); drawPick(); drawMembers(); }; });
        const nb = $('#cp-res [data-new]');
        if (nb) nb.onclick = async () => {
          const { openCustomerForm } = await import('./customers.js');
          const keep = formData(form);
          openCustomerForm(digits.length >= 10 ? { mobile: digits } : { name: v }, (saved) => openAppForm({ ...keep, customerId: saved.id }));
        };
      };
      q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); const first = $('#cp-res button'); first && first.click(); } };
    }
  };
  drawPick(); drawMembers();
  form.service.onchange = () => {
    const s = svcs.find((x) => x.name === form.service.value);
    if (s) { form.category.value = s.category; if (!editing || !form.fee.value) form.fee.value = s.fee; }
  };
  form.onkeydown = (e) => { if (e.ctrlKey && e.key === 'Enter') form.requestSubmit(); };
  form.querySelector('[data-cancel]').onclick = closeDrawer;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!cust) { toast('முதலில் customer-ஐ தேர்வு செய்யவும்', 'err'); return; }
    const v = formData(form);
    if (!editing) {
      const btn = form.querySelector('.btn.primary'); btn.disabled = true;
      try { v.receiptNo = await reserveReceiptNo(); } catch (err) { btn.disabled = false; toast(err.message, 'err'); return; }
    }
    const { toQueue, printNow } = v; delete v.toQueue; delete v.printNow;
    const saved = saveApp({ ...(editing ? { id: editing.id } : {}), ...v, customerId: cust.id });
    if (toQueue) enqueue(saved.id);
    closeDrawer();
    toast(editing ? 'Application update ஆனது' : `${saved.receiptNo} சேமிக்கப்பட்டது`);
    refresh();
    if (!editing && printNow) openReceipt(saved.id);
  };
}

// ---------------- detail drawer ----------------
export function openAppDetail(id) {
  const a = getApp(id);
  if (!a) return;
  const c = getCustomer(a.customerId);
  const m = memberOf(c, a.memberId);
  const d = openDrawer(`${a.receiptNo} · ${a.service}`, html`
    <div class="app-detail">
      <div class="kv-grid">
        <div><span>Customer</span><b><a href="#" id="ad-cust">${c?.name || '—'}</a></b><small>${c?.mobile || ''}</small></div>
        <div><span>பயனாளி</span><b>${m ? m.name + ' (' + m.relation + ')' : 'சுயம்'}</b></div>
        <div><span>Category</span><b>${a.category || '—'}</b></div>
        <div><span>Ack No</span><b class="mono">${a.ackNo || '—'}</b></div>
        <div><span>கட்டணம் / பெற்றது</span><b>${money(a.fee)} / ${money(a.paid)}</b></div>
        <div><span>Handled by</span><b>${a.handledBy || '—'}</b></div>
        ${a.dueDate ? html`<div><span>கடைசி தேதி</span><b>${fmtDate(a.dueDate)}</b></div>` : ''}
      </div>
      ${a.remarks ? html`<div class="note">${a.remarks}</div>` : ''}
      <div class="sec">நிலை மாற்று · Status</div>
      <div class="status-buttons">${STATUSES.map((s) => html`<button class="sbtn st-${s.toLowerCase()} ${a.status === s ? 'on' : ''}" data-s="${s}">${s}<small>${STATUS_TA[s]}</small></button>`)}</div>
      <div class="row gap wrap mt">
        <button class="btn primary" id="ad-receipt">${icon('print')} Receipt</button>
        <button class="btn" id="ad-edit">${icon('edit')} Edit</button>
        <button class="btn" id="ad-queue" ${raw(a.queue === 'waiting' ? 'disabled' : '')}>${icon('queue')} ${a.queue === 'waiting' ? 'Queue-ல் உள்ளது' : 'Queue-ல் சேர்'}</button>
        <button class="btn" id="ad-wa">${icon('wa')} Status WhatsApp</button>
        <span class="grow"></span>
        ${can('delete') ? html`<button class="btn ghost danger" id="ad-del">${icon('trash')}</button>` : ''}
      </div>
      <div class="sec">வரலாறு · History</div>
      <ol class="timeline">${[...(a.history || [])].reverse().map((h) => html`<li><b>${h.text}</b><small>${h.by || ''} · ${fmtDateTime(h.at)}</small></li>`)}</ol>
    </div>`);
  $('#ad-cust', d).onclick = (e) => { e.preventDefault(); go('customer', c.id); };
  $$('.sbtn', d).forEach((b) => {
    b.onclick = () => {
      const s = b.dataset.s;
      if (s === a.status) return;
      if (s === 'Submitted' && !a.ackNo) {
        const ack = prompt2('Acknowledgement No (விருப்பம்)');
        ack.then((v) => { setStatus(a.id, s, v ? { ackNo: v } : {}); toast(`நிலை: ${s}`); refresh(); openAppDetail(a.id); });
        return;
      }
      setStatus(a.id, s); toast(`நிலை: ${s}`); refresh(); openAppDetail(a.id);
    };
  });
  $('#ad-receipt', d).onclick = () => openReceipt(a.id);
  $('#ad-edit', d).onclick = () => openAppForm({ id: a.id });
  $('#ad-queue', d).onclick = () => { enqueue(a.id); toast('Queue-ல் சேர்க்கப்பட்டது'); refresh(); openAppDetail(a.id); };
  $('#ad-wa', d).onclick = () => {
    const msg = `வணக்கம் ${c?.name || ''},\nஉங்கள் ${a.service} விண்ணப்பம் (${a.ackNo || a.receiptNo}) நிலை: ${a.status} (${STATUS_TA[a.status]}).\n— ${S().centerName}`;
    window.desk.open(`https://wa.me/91${c?.mobile || ''}?text=${encodeURIComponent(msg)}`);
  };
  if ($('#ad-del', d)) $('#ad-del', d).onclick = async () => {
    if (!(await confirmBox(`${a.receiptNo} நிரந்தரமாக நீக்கவா?`, { ok: 'நீக்கு', danger: true }))) return;
    deleteApp(a.id); closeDrawer(); toast('நீக்கப்பட்டது'); refresh();
  };
}

export function prompt2(label, value = '') {
  return new Promise((resolve) => {
    const m = $('#modal');
    m.innerHTML = String(html`<form class="modal-card"><label class="fld"><span>${label}</span><input name="v" value="${value}" autocomplete="off"></label>
      <div class="row end gap"><button type="button" class="btn ghost" data-no>விடு</button><button class="btn primary">சரி</button></div></form>`);
    m.classList.add('show');
    const form = m.querySelector('form');
    const done = (v) => { m.classList.remove('show'); m.innerHTML = ''; resolve(v); };
    form.onsubmit = (e) => { e.preventDefault(); done(form.v.value.trim()); };
    m.querySelector('[data-no]').onclick = () => done('');
    form.v.focus();
  });
}

// ---------------- receipts ----------------
function receiptHTML(a, { showFee = S().receiptShowFee } = {}) {
  const s = S();
  const c = getCustomer(a.customerId) || {};
  const m = memberOf(c, a.memberId);
  return html`<div class="receipt">
    <header>${s.logo ? html`<img src="${s.logo}" alt="">` : ''}<div><h2>${s.centerName}</h2><p>${s.centerAddress}</p>${s.centerPhone ? html`<p>☎ ${s.centerPhone}</p>` : ''}</div></header>
    <div class="r-title"><span>ரசீது / RECEIPT</span><b>${a.receiptNo}</b></div>
    <table>
      <tr><td>தேதி</td><td>${fmtDateTime(a.createdAt)}</td></tr>
      <tr><td>பெயர்</td><td>${c.name || ''}</td></tr>
      <tr><td>Mobile</td><td>${c.mobile || ''}</td></tr>
      ${m ? html`<tr><td>பயனாளி</td><td>${m.name} (${m.relation})</td></tr>` : ''}
      <tr><td>சேவை</td><td><b>${a.service}</b></td></tr>
      ${a.category ? html`<tr><td>வகை</td><td>${a.category}</td></tr>` : ''}
      ${a.ackNo ? html`<tr><td>Ack No</td><td>${a.ackNo}</td></tr>` : ''}
      <tr><td>நிலை</td><td>${a.status}</td></tr>
      ${showFee ? html`<tr class="amt"><td>கட்டணம்</td><td>${money(a.paid ?? a.fee)}</td></tr>` : ''}
    </table>
    <footer><span>${s.receiptFooter}</span><span>கையொப்பம் ____________</span></footer>
  </div>`;
}

export function openReceipt(id) {
  const a = getApp(id);
  const c = getCustomer(a.customerId);
  let size = S().receiptSize, showFee = S().receiptShowFee;
  const d = openDrawer(`Receipt — ${a.receiptNo}`, html`
    <div class="row gap wrap"><div class="seg" id="rc-size">${['A5', 'A4'].map((x) => html`<button data-v="${x}" class="${x === size ? 'on' : ''}">${x}</button>`)}</div>
      <label class="check-row"><input type="checkbox" id="rc-fee" ${raw(showFee ? 'checked' : '')}> கட்டணம் காட்டு</label></div>
    <div class="receipt-preview" id="rc-prev"></div>
    <div class="row gap wrap"><button class="btn primary" id="rc-print">${icon('print')} Print</button><button class="btn" id="rc-pdf">${icon('download')} PDF</button><button class="btn" id="rc-wa">${icon('wa')} WhatsApp</button></div>`, { wide: true });
  const draw = () => { $('#rc-prev', d).innerHTML = String(receiptHTML(a, { showFee })); $('#rc-prev', d).dataset.size = size; };
  draw();
  $$('#rc-size button', d).forEach((b) => { b.onclick = () => { size = b.dataset.v; $$('#rc-size button', d).forEach((x) => x.classList.toggle('on', x === b)); draw(); }; });
  $('#rc-fee', d).onchange = (e) => { showFee = e.target.checked; draw(); };
  $('#rc-print', d).onclick = () => printReceipts([a], { size, showFee });
  $('#rc-pdf', d).onclick = () => printReceipts([a], { size, showFee, pdf: true });
  $('#rc-wa', d).onclick = () => {
    const msg = `${S().centerName}\nரசீது ${a.receiptNo}\n${a.service}${a.ackNo ? '\nAck: ' + a.ackNo : ''}${showFee ? '\nகட்டணம்: ' + money(a.paid) : ''}\nதேதி: ${fmtDate(a.createdAt)}\nநன்றி!`;
    window.desk.open(`https://wa.me/91${c?.mobile || ''}?text=${encodeURIComponent(msg)}`);
  };
}

export async function printReceipts(apps, { size = S().receiptSize, showFee = S().receiptShowFee, bulk = false, pdf = false } = {}) {
  if (!apps.length) return;
  const area = $('#print-area');
  const pageSize = bulk ? 'A4' : size;
  let pages = [];
  if (bulk) for (let i = 0; i < apps.length; i += 2) pages.push(html`<div class="pg a4 twoup">${receiptHTML(apps[i], { showFee })}${apps[i + 1] ? receiptHTML(apps[i + 1], { showFee }) : ''}</div>`);
  else pages = apps.map((a) => html`<div class="pg ${pageSize.toLowerCase()}">${receiptHTML(a, { showFee })}</div>`);
  area.innerHTML = String(html`${pages}`);
  $('#page-style').textContent = `@page { size: ${pageSize}; margin: 0; }`;
  document.body.classList.add('printing');
  try {
    if (pdf) { const p = await window.desk.printPdf({ name: `${apps[0].receiptNo}.pdf`, pageSize }); if (p) toast('PDF சேமிக்கப்பட்டது'); }
    else await window.desk.print();
  } finally {
    document.body.classList.remove('printing');
    area.innerHTML = '';
  }
}
