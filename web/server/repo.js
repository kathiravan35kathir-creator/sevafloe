// Picks the storage backend:
//   Firebase Firestore  if FIREBASE_SERVICE_ACCOUNT / FIREBASE_PRIVATE_KEY (or the emulator) is configured
//   Postgres            if NETLIFY_DATABASE_URL / DATABASE_URL is set
//   SQLite              otherwise (local PC / LAN)
const fs = require('./repo-firestore');
const sql = require('./repo-sql');

const KIND = fs.configured() ? 'firestore' : require('./store').DIALECT;
let ready;
function repo() {
  if (ready) return ready;
  ready = KIND === 'firestore'
    ? fs.create().catch((e) => {
      const err = new Error('DB_CONNECT_FAILED:' + (e.code || e.name || 'error'));
      err.cause = e;
      throw err;
    })
    : sql.create();
  ready.catch(() => { ready = null; }); // retry on the next request
  return ready;
}
module.exports = { repo, KIND };
