const $ = (s) => document.querySelector(s);
const INFO = {
  admin: ['Admin portal', 'Center owner — முழு அனுமதி'],
  manager: ['Manager portal', 'Admin உருவாக்கிய Manager கணக்கு'],
  employee: ['Employee portal', 'Admin அல்லது Manager உருவாக்கிய கணக்கு'],
};
let portal = new URLSearchParams(location.search).get('portal');
if (!INFO[portal]) portal = localStorage.getItem('maiyam-portal') || 'employee';

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'maiyam' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'பிழை'), { data: d });
  return d;
}

function setPortal(p) {
  portal = p;
  localStorage.setItem('maiyam-portal', p);
  document.querySelectorAll('.portals button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.p === p)));
  document.body.dataset.portal = p;
  $('#portal-title').textContent = INFO[p][0];
  $('#portal-sub').textContent = INFO[p][1];
  $('#login-err').textContent = '';
  history.replaceState(null, '', `/login?portal=${p}`);
}

(async () => {
  const s = await fetch('/api/setup-status').then((r) => r.json()).catch(() => ({}));
  if (s.needsSetup) {
    $('#setup').hidden = false;
    if (s.needsCode) { $('#setup-code-row').hidden = false; $('#setup-form').setupCode.required = true; }
    $('#setup-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      if (f.password.value !== f.password2.value) { $('#setup-err').textContent = 'இரண்டு password-உம் ஒன்றாக இல்லை'; return; }
      try { await post('/api/setup', { name: f.name.value, username: f.username.value, password: f.password.value, setupCode: f.setupCode.value }); location.href = '/'; }
      catch (err) { $('#setup-err').textContent = err.message; }
    };
    return;
  }
  const me = await fetch('/api/me').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (me && me.user && me.user.role === portal) { location.href = '/'; return; }
  $('#login').hidden = false;
  if (s.error) {
    $('#login-err').textContent = `Server பிழை: ${s.error}${s.code ? ` (${s.code})` : ''}`;
    const a = document.createElement('a');
    a.href = '/login?demo=1&portal=admin'; a.className = 'demo-link'; a.textContent = 'அதுவரை Demo-வை முயற்சிக்க →';
    $('#login-err').after(a);
  }
  if (window.MAIYAM_DEMO) {
    const box = $('#demo-box');
    box.hidden = false;
    box.innerHTML = '<b>DEMO MODE</b> — data இந்த browser-ல் மட்டும் சேமிக்கப்படும். கீழே ஒன்றை click செய்யவும்:';
    for (const u of window.MAIYAM_DEMO_USERS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'demo-user';
      b.textContent = `${u.role}: ${u.username} / ${u.password}`;
      b.onclick = () => { setPortal(u.role); const f = $('#login-form'); f.username.value = u.username; f.password.value = u.password; f.requestSubmit(); };
      box.appendChild(b);
    }
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'demo-exit'; x.textContent = 'Demo-விலிருந்து வெளியேறு';
    x.onclick = () => window.MAIYAM_DEMO_EXIT();
    box.appendChild(x);
  }
  document.querySelectorAll('.portals button').forEach((b) => { b.onclick = () => setPortal(b.dataset.p); });
  setPortal(portal);
  $('#pw-eye').onclick = () => { const i = $('#login-form').password; i.type = i.type === 'password' ? 'text' : 'password'; };
  $('#login-form').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    $('#login-btn').disabled = true; $('#login-err').textContent = '';
    try { await post('/api/login', { username: f.username.value, password: f.password.value, portal }); location.href = '/'; }
    catch (err) {
      $('#login-err').textContent = err.message;
      if (err.data && err.data.role) { const b = document.querySelector(`.portals [data-p="${err.data.role}"]`); b && b.classList.add('hint'); }
      $('#login-btn').disabled = false;
    }
  };
})();
