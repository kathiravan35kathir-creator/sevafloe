import { $, $$, html, copyText, fmtDateTime, todayISO, ageFrom } from '../util.js';
import { store, queueList, getCustomer, memberOf, dequeue, setStatus, getApp, persist, stdLabel, currentStd } from '../store.js';
import { icon, pill, toast, emptyState } from '../ui.js';
import { refresh, go } from '../nav.js';
import { openAppForm, openAppDetail } from './applications.js';

export function render(el) {
  const q = queueList();
  const cur = q[0];
  const today = todayISO();
  const doneToday = store.data.applications.filter((a) => a.processedAt && a.processedAt.slice(0, 10) === today);
  const byStaff = {};
  doneToday.forEach((a) => { byStaff[a.processedBy || '—'] = (byStaff[a.processedBy || '—'] || 0) + 1; });

  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Camp Queue <span class="ta">முகாம் வரிசை</span></h1>
      <p class="muted">Counter-ல் ஒருவர் data சேர்க்க, desk-ல் மற்றொருவர் வரிசையாக process செய்யலாம். Captcha & final submit எப்போதும் உங்கள் கையில்.</p></div>
      <button class="btn primary" id="cq-add">${icon('plus')} Queue-க்கு சேர் </button></div>
    <div class="camp">
      <section class="camp-desk card">
        <div class="row between"><h3>${icon('next')} Processing desk</h3><span class="muted">${q.length} காத்திருக்கிறது</span></div>
        <div id="desk">${cur ? deskCard(cur) : emptyState('Queue காலியாக உள்ளது', 'இடதுபக்கம் "Queue-க்கு சேர்" அழுத்தவும்')}</div>
      </section>
      <aside class="camp-side">
        <div class="card"><h3>வரிசை · Waiting</h3>
          <ol class="qlist">${q.map((a, i) => { const c = getCustomer(a.customerId); return html`<li class="${i === 0 ? 'now' : ''}" data-a="${a.id}"><span class="qn">${i + 1}</span><div><b>${c?.name || '—'}</b><small>${a.service}</small></div></li>`; })}</ol>
          ${q.length ? '' : html`<p class="muted">—</p>`}
        </div>
        <div class="card"><h3>இன்றைய camp report</h3>
          <div class="kv"><span>Process ஆனவை</span><b>${doneToday.length}</b></div>
          ${Object.entries(byStaff).map(([s, n]) => html`<div class="kv"><span>${s}</span><b>${n}</b></div>`)}
        </div>
      </aside>
    </div>`);

  $('#cq-add').onclick = () => openAppForm({ toQueue: true });
  $$('.qlist li').forEach((li) => { li.onclick = () => openAppDetail(li.dataset.a); });
  if (!cur) return;
  const c = getCustomer(cur.customerId);
  $$('#desk .qc-row').forEach((b) => {
    b.onclick = async () => { await copyText(b.dataset.v); b.classList.add('copied'); setTimeout(() => b.classList.remove('copied'), 600); toast(`${b.dataset.k} copied`); };
  });
  const ack = $('#desk-ack');
  setTimeout(() => ack.focus(), 50);
  const finish = (status) => {
    setStatus(cur.id, status, ack.value.trim() ? { ackNo: ack.value.trim() } : {});
    dequeue(cur.id);
    toast(`${c?.name || ''} — ${status}. அடுத்தது →`);
    refresh();
  };
  $('#desk-submit').onclick = () => finish('Submitted');
  ack.onkeydown = (e) => { if (e.key === 'Enter') finish('Submitted'); };
  $('#desk-return').onclick = () => finish('Returned');
  $('#desk-skip').onclick = () => { const a = getApp(cur.id); a.queuedAt = new Date().toISOString(); persist(); toast('கடைசிக்கு நகர்த்தப்பட்டது'); refresh(); };
  $('#desk-remove').onclick = () => { dequeue(cur.id, 'removed'); toast('Queue-லிருந்து நீக்கப்பட்டது'); refresh(); };
  $('#desk-open').onclick = () => go('customer', c.id);
}

function deskCard(a) {
  const c = getCustomer(a.customerId) || {};
  const m = memberOf(c, a.memberId);
  const rows = [
    ['பெயர்', c.name], ['Mobile', c.mobile], ['DOB', c.dob ? c.dob.split('-').reverse().join('/') : ''], ['Aadhaar', c.aadhaar], ['Card No', c.cardNo],
    ['முகவரி', c.address], ['District', c.district], ['Taluk', c.taluk], ['Account', c.accNo], ['IFSC', c.ifsc],
  ];
  if (m) rows.push(['பயனாளி', m.name], ['பயனாளி DOB', m.dob ? m.dob.split('-').reverse().join('/') : ''], ['பயனாளி Aadhaar', m.aadhaar], ['வகுப்பு', currentStd(m) != null ? stdLabel(currentStd(m)) : ''], ['பள்ளி', m.school], ['EMIS', m.emis]);
  return html`
    <div class="desk-head"><div><span class="eyebrow">இப்போது · NOW</span><h2>${c.name}</h2><p>${a.service}${m ? ' · for ' + m.name : ''} · ${a.receiptNo}</p></div>${pill(a.status)}</div>
    <div class="qc-grid">${rows.filter(([, v]) => v).map(([k, v]) => html`<button class="qc-row" data-k="${k}" data-v="${v}"><span>${k}</span><b>${v}</b>${icon('copy')}</button>`)}</div>
    <label class="fld mt"><span>Acknowledgement No (portal-ல் submit ஆனதும்)</span><input id="desk-ack" value="${a.ackNo || ''}" placeholder="Enter = Submitted & அடுத்தது" autocomplete="off"></label>
    <div class="row gap wrap">
      <button class="btn primary big" id="desk-submit">${icon('check')} Submitted · அடுத்தது</button>
      <button class="btn" id="desk-return">பிரச்சனை / Returned</button>
      <button class="btn ghost" id="desk-skip">பின்னர் (skip)</button>
      <button class="btn ghost" id="desk-open">Profile</button>
      <span class="grow"></span>
      <button class="btn ghost danger" id="desk-remove">Queue-லிருந்து நீக்கு</button>
    </div>`;
}
