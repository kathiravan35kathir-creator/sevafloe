// Maiyam Desk — local / LAN / VPS server. (On Netlify, netlify/functions/api.js uses the same app.)
const path = require('path');
const fs = require('fs');
const { createApp } = require('./app');
const { repo, KIND } = require('./repo');
const { DATA_DIR } = require('./store');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';

// ---------- automatic daily backup of the SQLite file (keeps 14 days) ----------
async function dailyBackup() {
  if (KIND !== 'sqlite') return; // Firestore / hosted Postgres keep their own backups
  try {
    const d = await repo();
    const dir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `maiyam-${new Date().toISOString().slice(0, 10)}.db`);
    if (!fs.existsSync(file)) await d.raw.backup(file);
    const old = fs.readdirSync(dir).filter((f) => f.endsWith('.db')).sort();
    while (old.length > 14) fs.unlinkSync(path.join(dir, old.shift()));
  } catch (e) { console.error('backup failed', e.message); }
}

(async () => {
  const r = await repo(); // connect / create tables before taking requests
  createApp().listen(PORT, HOST, async () => {
    console.log(`Maiyam Desk web running → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}  (database: ${KIND})`);
    if (HOST === '0.0.0.0') {
      const ips = Object.entries(require('os').networkInterfaces())
        .filter(([n]) => !/vEthernet|VirtualBox|VMware|WSL|Hyper-V/i.test(n)).flatMap(([, v]) => v)
        .filter((i) => i && i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')).map((i) => i.address);
      console.log('Other PCs on the same Wi-Fi/LAN can open:');
      for (const ip of ips) console.log(`   http://${ip}:${PORT}`);
    }
    if (!(await r.hasUsers())) console.log('First run: open the address above and create the Admin account.');
  });
  dailyBackup();
  setInterval(dailyBackup, 3600000).unref();
})().catch((e) => { console.error('Could not start:', e.message); process.exit(1); });
