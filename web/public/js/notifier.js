// Due-date alerts: Windows pop-up notifications + a once-a-day in-app summary.
import { $, $$, html, fmtDate, relDays, todayISO } from './util.js';
import { store, S, persist, pendingAlerts, markAlerted, dueSummary, computeReminders } from './store.js';
import { icon } from './ui.js';
import { go } from './nav.js';

const STAGE_TXT = { soon: 'விரைவில் due', today: 'இன்று கடைசி நாள்', overdue: 'தேதி கடந்துவிட்டது!' };

function body(r) {
  const when = r.stage === 'soon' ? `${relDays(r.due)} (${fmtDate(r.due)})` : STAGE_TXT[r.stage];
  return `${r.sub ? r.sub + '\n' : ''}${when}`;
}

export async function checkAlerts() {
  window.desk.setReminderCount?.(dueSummary().overdue.length + dueSummary().today.length);
  if (!S().notifyEnabled || !window.desk.notify) return;
  const list = pendingAlerts();
  if (!list.length) return;
  if (list.length <= 3) {
    for (const r of list) {
      if (r.type === 'education') await window.desk.notify({ title: `🎓 Claim-க்கு தகுதி — ${r.title}`, body: r.sub, route: 'reminders' });
      else await window.desk.notify({ title: `⏰ ${STAGE_TXT[r.stage]} — ${r.title}`, body: body(r), route: 'reminders', urgent: r.stage !== 'soon' });
    }
  } else {
    const dl = list.filter((r) => r.type !== 'education');
    const o = dl.filter((r) => r.stage === 'overdue').length;
    const t = dl.filter((r) => r.stage === 'today').length;
    const s = dl.filter((r) => r.stage === 'soon').length;
    const e = list.length - dl.length;
    const parts = [o && `${o} தேதி கடந்தது`, t && `${t} இன்று`, s && `${s} விரைவில்`, e && `${e} claim தகுதி`].filter(Boolean).join(' · ');
    await window.desk.notify({
      title: `⏰ ${list.length} நினைவூட்டல்கள் கவனிக்க வேண்டும்`,
      body: `${parts}\n${list.slice(0, 3).map((r) => '• ' + r.title).join('\n')}`,
      route: 'reminders', urgent: o + t > 0,
    });
  }
  markAlerted(list);
}

// In-app popup listing what is overdue / due today / due soon — shown once per day.
export function showDailyPopup(force = false) {
  const today = todayISO();
  if (!force && (!S().dailyPopup || store.data.ui.popupShown === today)) return;
  const { overdue, today: due, soon } = dueSummary();
  if (!force && !overdue.length && !due.length && !soon.length) return;
  store.data.ui.popupShown = today; persist();
  const m = $('#modal');
  const sec = (title, cls, list) => (list.length ? html`<div class="dp-sec ${cls}"><h4>${title} <em>${list.length}</em></h4>
    ${list.slice(0, 6).map((r) => html`<button class="dp-item" data-c="${r.customerId || ''}"><b>${r.title}</b><small>${r.sub} · ${fmtDate(r.due)}</small></button>`)}
    ${list.length > 6 ? html`<small class="muted">+ ${list.length - 6} மேலும்</small>` : ''}</div>` : '');
  m.innerHTML = String(html`<div class="modal-card daily-pop">
    <div class="row between"><h2>${icon('bell')} இன்றைய நினைவூட்டல்கள்</h2><span class="muted">${fmtDate(today)}</span></div>
    ${sec('⛔ தேதி கடந்தவை · Overdue', 'over', overdue)}
    ${sec('⏰ இன்று கடைசி நாள் · Due today', 'today', due)}
    ${sec(`📅 அடுத்த ${S().notifyDaysBefore} நாளில் · Due soon`, 'soon', soon)}
    ${!overdue.length && !due.length && !soon.length ? html`<p class="muted">இன்று due எதுவும் இல்லை ✓</p>` : ''}
    <div class="row end gap mt"><button class="btn ghost" data-x>பிறகு</button><button class="btn primary" data-all>அனைத்தையும் பார் →</button></div></div>`);
  m.classList.add('show');
  const close = () => { m.classList.remove('show'); m.innerHTML = ''; };
  m.querySelector('[data-x]').onclick = close;
  m.querySelector('[data-all]').onclick = () => { close(); go('reminders'); };
  $$('.dp-item', m).forEach((b) => { b.onclick = () => { close(); b.dataset.c ? go('customer', b.dataset.c) : go('reminders'); }; });
  m.onkeydown = (e) => { if (e.key === 'Escape') close(); };
  m.querySelector('[data-all]').focus();
}

export function syncPrefs() {
  window.desk.setPrefs?.({ runInBackground: !!S().runInBackground, autoStart: !!S().autoStart });
}

export function startNotifier() {
  syncPrefs();
  window.desk.onNav?.((route) => go(route));
  setTimeout(() => { showDailyPopup(); checkAlerts(); }, 2500);
  setInterval(checkAlerts, 60 * 1000);
  // a new day while the app stays open: show the day's popup again
  setInterval(() => { if (store.data.ui.popupShown !== todayISO() && document.visibilityState === 'visible') showDailyPopup(); }, 10 * 60 * 1000);
}
export { computeReminders };
