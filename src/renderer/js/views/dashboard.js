import { $, $$, html, fmtDate, money, todayISO, relDays, maskMobile } from '../util.js';
import { store, S, STATUSES, STATUS_TA, statusCounts, computeReminders, getCustomer, academicYear, ayLabel, queueList } from '../store.js';
import { icon, pill } from '../ui.js';
import { go } from '../nav.js';
import { openAppForm, openAppDetail } from './applications.js';
import { openCustomerForm } from './customers.js';
import { reminderRow, bindReminderRows } from './reminders.js';

export function render(el) {
  const today = todayISO();
  const apps = store.data.applications;
  const todays = apps.filter((a) => a.createdAt.slice(0, 10) === today);
  const collected = store.data.ledger.filter((l) => l.date === today).reduce((s, l) => s + (l.type === 'income' ? l.amount : -l.amount), 0);
  const counts = statusCounts();
  const rems = computeReminders();
  const dueNow = rems.filter((r) => r.due <= today);
  const q = queueList();
  const hour = new Date().getHours();
  const greet = hour < 12 ? 'காலை வணக்கம்' : hour < 17 ? 'மதிய வணக்கம்' : 'மாலை வணக்கம்';

  el.innerHTML = String(html`
    <div class="hello">
      <div><p class="muted">${new Date().toLocaleDateString('ta-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · கல்வியாண்டு ${ayLabel(academicYear())}</p>
      <h1>${greet}, ${store.data.ui.staff} 👋</h1></div>
    </div>
    <div class="quick-grid">
      <button class="quick" id="q-cust"><span class="qi">${icon('users')}</span><b>புதிய Customer</b><kbd>F2</kbd></button>
      <button class="quick" id="q-app"><span class="qi">${icon('file')}</span><b>புதிய Application</b><kbd>F3</kbd></button>
      <button class="quick" id="q-camp"><span class="qi">${icon('queue')}</span><b>Camp Queue <em>${q.length}</em></b><kbd>F4</kbd></button>
      <button class="quick" id="q-search"><span class="qi">${icon('search')}</span><b>Mobile எண்ணால் தேடு</b><kbd>Ctrl K</kbd></button>
    </div>

    <div class="kpis">
      <div class="kpi"><span>இன்றைய விண்ணப்பங்கள்</span><b>${todays.length}</b></div>
      <div class="kpi"><span>இன்றைய வசூல்</span><b>${money(collected)}</b></div>
      <div class="kpi"><span>மொத்த Customers</span><b>${store.data.customers.length}</b></div>
      <div class="kpi accent"><span>இன்று செய்ய வேண்டியவை</span><b>${dueNow.length}</b></div>
    </div>

    <h2 class="h2">விண்ணப்ப நிலை <span class="ta">Application status</span></h2>
    <div class="status-cards">${STATUSES.map((s) => html`<button class="scard st-${s.toLowerCase()}" data-s="${s}"><b>${counts[s] || 0}</b><span>${s}</span><small>${STATUS_TA[s]}</small></button>`)}</div>

    <div class="two-col">
      <section class="card">
        <div class="row between"><h3>${icon('bell')} நினைவூட்டல்கள் <small class="muted">${rems.length}</small></h3><button class="btn sm ghost" id="all-rem">அனைத்தும் →</button></div>
        <div class="rem-list" id="dash-rems">${rems.length ? rems.slice(0, 7).map((r) => reminderRow(r)) : html`<p class="muted pad">எல்லாம் சரியாக உள்ளது ✓</p>`}</div>
      </section>
      <section class="card">
        <div class="row between"><h3>${icon('clock')} சமீபத்திய விண்ணப்பங்கள்</h3><button class="btn sm ghost" id="all-app">அனைத்தும் →</button></div>
        <div class="mini-list">${apps.slice(0, 8).map((a) => { const c = getCustomer(a.customerId); return html`<button class="mini" data-a="${a.id}"><div><b>${c?.name || '—'}</b><small>${a.service} · ${a.receiptNo}</small></div>${pill(a.status)}</button>`; })}
        ${apps.length ? '' : html`<p class="muted pad">இன்னும் விண்ணப்பம் இல்லை. F3 அழுத்தவும்.</p>`}</div>
      </section>
    </div>`);

  $('#q-cust').onclick = () => openCustomerForm();
  $('#q-app').onclick = () => openAppForm();
  $('#q-camp').onclick = () => go('camp');
  $('#q-search').onclick = () => $('#global-search').focus();
  $('#all-rem').onclick = () => go('reminders');
  $('#all-app').onclick = () => go('applications');
  $$('.scard').forEach((b) => { b.onclick = async () => { const m = await import('./applications.js'); go('applications'); const btn = document.querySelector(`#st-strip [data-s="${b.dataset.s}"]`); btn && btn.click(); }; });
  $$('.mini[data-a]').forEach((b) => { b.onclick = () => openAppDetail(b.dataset.a); });
  bindReminderRows($('#dash-rems'), rems);
}
