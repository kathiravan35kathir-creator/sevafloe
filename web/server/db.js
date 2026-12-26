// Encryption for saved portal passwords (AES-256-GCM).
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { KIND } = require('./repo');
const { DATA_DIR } = require('./store');

let KEY;
function secretKey() {
  if (KEY) return KEY;
  if (process.env.SECRET_KEY) return (KEY = crypto.createHash('sha256').update(process.env.SECRET_KEY).digest());
  if (KIND !== 'sqlite') throw new Error('SECRET_KEY environment variable is not set');
  const file = path.join(DATA_DIR, 'secret.key');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return (KEY = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex'));
}
function encrypt(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return 'gcm:' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64');
}
function decrypt(blob) {
  if (!blob) return '';
  if (!blob.startsWith('gcm:')) return null;
  const key = secretKey();
  try {
    const b = Buffer.from(blob.slice(4), 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  } catch (_) { return null; }
}
module.exports = { encrypt, decrypt };
