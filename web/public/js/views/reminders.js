import { $, $$, html, fmtDate, relDays, todayISO, toISO } from '../util.js';
import { computeReminders, dismissReminder, S } from '../store.js';
import { showDailyPopup, checkAlerts } from '../notifier.js';
import { openReminderForm } from './customers.js';
import { icon, toast, emptyState } from '../ui.js';
import { go, refresh } from '../nav.js';
import { openAppForm, openAppDetail } from './applications.js';

const TYPES = {
  deadline: { t: 'Due date', ta: 'கடைசி தேதி', ic: 'clock' },
  education: { t: 'Education claim', ta: 'கல்வி உதவி', ic: 'grad' },
  renewal: { t: 'Renewal', ta: 'புதுப்பித்தல்', ic: 'clock' },
  followup: { t: 'Follow-up', ta: 'பின்தொடர்', ic: 'file' },
  returned: { t: 'Returned', ta: 'திருப்பி வந்தது', ic: 'next' },
  manual: { t: 'My reminders', ta: 'என் நினைவூட்டல்', ic: 'bell' },
};
let tab = 'all';
let showDismissed = false;

export function reminderRow(r, i) {
  const ty = TYPES[r.type];
  const today = todayISO();
  const overdue = r.due && r.due < today;
  return html`<div class="rem t-${r.type} ${r.warn ? 'warn' : ''} ${r.dismissed ? 'dim' : ''}" data-key="${r.key}">
    <span class="rem-ic">${icon(ty.ic)}</span>
    <div class="rem-body"><b>${r.title}</b><small>${r.sub}</small></div>
    <span class="rem-due ${overdue && r.type !== 'education' ? 'over' : ''}" title="${fmtDate(r.due)}">${r.type === 'education' ? 'இப்போது தகுதி' : overdue ? `⛔ ${relDays(r.due)}` : relDays(r.due)}${r.time ? ' · ' + r.time : ''}</span>
    <div class="rem-act">
      ${r.service && !r.appId ? html`<button class="btn sm" data-act="apply">Apply</button>` : ''}
      ${r.appId ? html`<button class="btn sm" data-act="open">திற</button>` : ''}
      <button class="btn sm ghost" data-act="snooze" title="7 நாள் தள்ளிவை">+7d</button>
      <button class="btn sm ghost" data-act="done" title="முடிந்தது / மறை">✓</button>
    </div></div>`;
}
export function bindReminderRows(root, list) {
  $$('.rem', root).forEach((row) => {
    const r = list.find((x) => x.key === row.dataset.key);
    row.querySelector('.rem-body').onclick = () => r.customerId && go('customer', r.customerId);
    $$('[data-act]', row).forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const act = b.dataset.act;
        if (act === 'apply') openAppForm({ customerId: r.customerId, memberId: r.memberId || '', service: r.service });
        else if (act === 'open') openAppDetail(r.appId);
        else if (act === 'snooze') { const d = new Date(); d.setDate(d.getDate() + 7); dismissReminder(r, toISO(d)); toast('7 நாள் தள்ளி வைக்கப்பட்டது'); refresh(); }
        else { dismissReminder(r); toast('முடிந்தது'); refresh(); }
        checkAlerts();
      };
    });
  });
}

export function render(el) {
  const all = computeReminders({ includeDismissed: showDismissed });
  const list = tab === 'all' ? all : all.filter((r) => r.type === tab);
  const count = (t) => all.filter((r) => r.type === t && !r.dismissed).length;
  el.innerHTML = String(html`
    <div class="page-head"><div><h1>Reminders <span class="ta">நினைவூட்டல்கள்</span></h1>
      <p class="muted">கல்வி வகுப்பு உயர்வு, card expiry, நிலுவை விண்ணப்பங்கள் — அனைத்தும் தானாக கணக்கிடப்படுகிறது.</p></div>
      <div class="row gap wrap"><label class="check-row"><input type="checkbox" id="show-dis" ${showDismissed ? 'checked' : ''}> மறைத்தவற்றையும் காட்டு</label>
      <button class="btn" id="rem-pop">${icon('bell')} இன்றைய summary</button>
      <button class="btn" id="rem-test" title="Windows notification வேலை செய்கிறதா என பார்க்க">Test pop-up</button>
      <button class="btn primary" id="rem-add">${icon('plus')} Reminder</button></div></div>
    <div class="note ${S().notifyEnabled ? 'good' : 'warn'} mb">${S().notifyEnabled
      ? `🔔 Due date-க்கு ${S().notifyDaysBefore} நாள் முன்பு, அன்றைய நாள், தேதி கடந்ததும் Windows pop-up வரும்.${window.desk.isWeb ? ' (இந்த browser tab திறந்திருக்கும்போது)' : S().runInBackground ? ' Window-ஐ மூடினாலும் tray-ல் இயங்கும்.' : ''}`
      : 'Pop-up நினைவூட்டல்கள் off-ல் உள்ளன — Settings-ல் on செய்யவும்.'}</div>
    <div class="tabs">
      <button data-t="all" class="${tab === 'all' ? 'on' : ''}">அனைத்தும் (${all.filter((r) => !r.dismissed).length})</button>
      ${Object.entries(TYPES).map(([k, v]) => html`<button data-t="${k}" class="${tab === k ? 'on' : ''}">${v.ta} (${count(k)})</button>`)}
    </div>
    <div class="card rem-list" id="rem-list">${list.length ? list.map((r) => reminderRow(r)) : emptyState('நினைவூட்டல் இல்லை', 'எல்லாம் சரியான நேரத்தில் ✓')}</div>`);
  $$('.tabs button', el).forEach((b) => { b.onclick = () => { tab = b.dataset.t; refresh(); }; });
  $('#rem-pop').onclick = () => showDailyPopup(true);
  $('#rem-add').onclick = () => openReminderForm('');
  $('#rem-test').onclick = async () => {
    const ok = await window.desk.notify?.({ title: '⏰ Maiyam Desk — test', body: 'நினைவூட்டல் pop-up சரியாக வேலை செய்கிறது ✓', route: 'reminders' });
    toast(ok ? 'Test pop-up அனுப்பப்பட்டது (திரையின் கீழ் வலது மூலையில் பார்க்கவும்)' : 'இந்த கணினியில் notification ஆதரவு இல்லை', ok ? 'ok' : 'err');
  };
  $('#show-dis').onchange = (e) => { showDismissed = e.target.checked; refresh(); };
  bindReminderRows($('#rem-list'), list);
}
