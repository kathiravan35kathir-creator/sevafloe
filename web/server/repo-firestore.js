// Repository on Firebase Cloud Firestore. Same interface as repo-sql.js.
//
// Collections:
//   users/{id}            user fields + usernameLower
//   usernames/{lower}     { userId }               -> keeps usernames unique
//   sessions/{tokenHash}  { userId, expiresAt }
//   fails/{key}           { count, firstAt }       -> login throttling
//   meta/{key}            { value }                -> counters: version, receipt; setup_done marker
//   records/{coll~id}     { coll, id, data (JSON text), version, deleted, updatedBy, updatedAt }
//
// Credentials (Netlify env vars), either:
//   FIREBASE_SERVICE_ACCOUNT = the whole service-account JSON (or base64 of it), or
//   FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY
// For local tests FIRESTORE_EMULATOR_HOST + FIREBASE_PROJECT_ID is enough.

const MAX_TX_WRITES = 400; // Firestore allows 500 writes per transaction; keep a margin

function credentials() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (raw) {
    const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const j = JSON.parse(text);
    return { projectId: j.project_id, credentials: { client_email: j.client_email, private_key: j.private_key } };
  }
  const projectId = process.env.FIREBASE_PROJECT_ID;
  if (process.env.FIRESTORE_EMULATOR_HOST) return { projectId: projectId || 'demo-maiyam' };
  return {
    projectId,
    credentials: {
      client_email: process.env.FIREBASE_CLIENT_EMAIL,
      // Netlify stores multi-line values fine, but people often paste "\n" literally.
      private_key: String(process.env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    },
  };
}

const configured = () => !!(process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_PRIVATE_KEY ||
  (process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_PROJECT_ID));

async function create() {
  const { Firestore } = require('@google-cloud/firestore');
  // REST transport starts faster on serverless; the local emulator needs the default (gRPC) transport.
  const db = new Firestore({ ...credentials(), preferRest: !process.env.FIRESTORE_EMULATOR_HOST, ignoreUndefinedProperties: true });
  const users = db.collection('users');
  const usernames = db.collection('usernames');
  const sessions = db.collection('sessions');
  const fails = db.collection('fails');
  const meta = db.collection('meta');
  const records = db.collection('records');

  const recRef = (coll, id) => records.doc(`${coll}~${encodeURIComponent(id)}`);
  const failRef = (key) => fails.doc(encodeURIComponent(key).slice(0, 1400));
  const num = (snap) => (snap.exists ? Number(snap.get('value')) || 0 : 0);
  const fromUser = (s) => (s.exists ? { ...s.data() } : undefined);
  const chunk = (arr, n) => { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; };

  // Fail fast with a clear error if credentials / project are wrong.
  await meta.doc('version').get();

  const repo = {
    kind: 'firestore',

    // ---------- users ----------
    async hasUsers() { return !(await users.limit(1).get()).empty; },
    async userByName(name) {
      const u = await usernames.doc(String(name).toLowerCase()).get();
      if (!u.exists) return undefined;
      return fromUser(await users.doc(u.get('userId')).get());
    },
    async userById(id) { return fromUser(await users.doc(String(id)).get()); },
    async insertUser(u) {
      const lower = u.username.toLowerCase();
      return db.runTransaction(async (t) => {
        if ((await t.get(usernames.doc(lower))).exists) return false;
        t.set(usernames.doc(lower), { userId: u.id });
        t.set(users.doc(u.id), { ...u, usernameLower: lower, active: 1, last_login: null });
        return true;
      });
    },
    async createFirstAdmin(u) {
      const lower = u.username.toLowerCase();
      return db.runTransaction(async (t) => {
        const marker = await t.get(meta.doc('setup_done'));
        const any = await t.get(users.limit(1));
        if (marker.exists || !any.empty) return false;
        t.set(meta.doc('setup_done'), { value: u.created_at });
        t.set(usernames.doc(lower), { userId: u.id });
        t.set(users.doc(u.id), { ...u, role: 'admin', created_by: null, usernameLower: lower, active: 1, last_login: null });
        return true;
      });
    },
    async listUsers() {
      const all = (await users.get()).docs.map((d) => d.data());
      const names = new Map(all.map((u) => [u.id, u.name]));
      return all.map((u) => ({
        id: u.id, username: u.username, name: u.name, role: u.role, active: u.active,
        created_at: u.created_at, last_login: u.last_login || null, created_by_name: names.get(u.created_by) || null,
      }));
    },
    async updateUser(id, f, { killSessions = false } = {}) {
      const upd = {};
      if (f.name !== undefined) upd.name = f.name;
      if (f.pass_hash !== undefined) upd.pass_hash = f.pass_hash;
      if (f.active !== undefined) upd.active = f.active ? 1 : 0;
      if (f.last_login !== undefined) upd.last_login = f.last_login;
      if (Object.keys(upd).length) await users.doc(id).update(upd);
      if (killSessions) {
        const snap = await sessions.where('userId', '==', id).get();
        for (const part of chunk(snap.docs, MAX_TX_WRITES)) {
          const b = db.batch(); part.forEach((d) => b.delete(d.ref)); await b.commit();
        }
      }
    },
    async staffNames() { return (await users.where('active', '==', 1).get()).docs.map((d) => d.get('name')); },

    // ---------- sessions ----------
    insertSession: (hash, userId, exp) => sessions.doc(hash).set({ userId, expiresAt: exp }),
    async sessionWithUser(hash) {
      const s = await sessions.doc(hash).get();
      if (!s.exists) return undefined;
      const u = await users.doc(s.get('userId')).get();
      if (!u.exists) return undefined;
      const x = u.data();
      return { id: x.id, username: x.username, name: x.name, role: x.role, active: x.active, expires_at: Number(s.get('expiresAt')) };
    },
    deleteSession: (hash) => sessions.doc(hash).delete(),
    async purgeSessions(t) {
      const snap = await sessions.where('expiresAt', '<', t).limit(200).get();
      if (snap.empty) return;
      const b = db.batch(); snap.docs.forEach((d) => b.delete(d.ref)); await b.commit();
    },

    // ---------- login throttling ----------
    async getFail(key) {
      const s = await failRef(key).get();
      return s.exists ? { count: Number(s.get('count')), first_at: Number(s.get('firstAt')) } : undefined;
    },
    noteFail: (key, t, windowMs) => db.runTransaction(async (tx) => {
      const ref = failRef(key);
      const s = await tx.get(ref);
      if (!s.exists || Number(s.get('firstAt')) < t - windowMs) tx.set(ref, { count: 1, firstAt: t });
      else tx.update(ref, { count: Number(s.get('count')) + 1 });
    }),
    clearFail: (key) => failRef(key).delete(),

    // ---------- counters ----------
    async getCounter(key) { return num(await meta.doc(key).get()); },
    incrCounter: (key) => db.runTransaction(async (t) => {
      const v = num(await t.get(meta.doc(key))) + 1;
      t.set(meta.doc(key), { value: v });
      return v;
    }),

    // ---------- records ----------
    async allLive() {
      const version = num(await meta.doc('version').get());
      const snap = await records.where('deleted', '==', 0).get();
      return { version, rows: snap.docs.map((d) => ({ coll: d.get('coll'), id: d.get('id'), data: JSON.parse(d.get('data')) })) };
    },
    async since(v) {
      // The counter and the records it numbers are written in the same transaction,
      // so every record with version <= counter is already visible here.
      const version = num(await meta.doc('version').get());
      const snap = await records.where('version', '>', Number(v) || 0).orderBy('version').get();
      return {
        version,
        rows: snap.docs.filter((d) => d.get('version') <= version).map((d) => ({
          coll: d.get('coll'), id: d.get('id'), deleted: !!d.get('deleted'),
          data: d.get('deleted') ? null : JSON.parse(d.get('data')),
        })),
      };
    },
    // items: [{coll, id, del, rec}] ; compute(item, oldData) -> { data, receipt? } (or throws).
    async sync(items, compute, by, ts) {
      const clone = (it) => ({ ...it, rec: it.rec === undefined ? undefined : JSON.parse(JSON.stringify(it.rec)) });
      // 1) Check permissions for everything first, so a refusal never leaves half the batch written.
      for (const part of chunk(items, 100)) {
        const snaps = part.length ? await db.getAll(...part.map((it) => recRef(it.coll, it.id))) : [];
        part.forEach((it, i) => compute(clone(it), snaps[i].exists && !snaps[i].get('deleted') ? JSON.parse(snaps[i].get('data')) : null));
      }
      // 2) Write; each transaction updates the version counter together with its records.
      let version = 0;
      for (const part of chunk(items, MAX_TX_WRITES - 2)) {
        version = await db.runTransaction(async (t) => {
          const refs = part.map((it) => recRef(it.coll, it.id));
          const [vSnap, rSnap, ...snaps] = await t.getAll(meta.doc('version'), meta.doc('receipt'), ...refs);
          let v = num(vSnap);
          let receipt = num(rSnap);
          const receiptBefore = receipt;
          part.forEach((it, i) => {
            const old = snaps[i].exists && !snaps[i].get('deleted') ? JSON.parse(snaps[i].get('data')) : null;
            const out = compute(clone(it), old);
            if (out.receipt && out.receipt > receipt) receipt = out.receipt;
            v += 1;
            t.set(refs[i], {
              coll: it.coll, id: it.id, data: it.del ? null : JSON.stringify(out.data),
              version: v, deleted: it.del ? 1 : 0, updatedBy: by, updatedAt: ts,
            });
          });
          t.set(meta.doc('version'), { value: v });
          if (receipt !== receiptBefore) t.set(meta.doc('receipt'), { value: receipt });
          return v;
        });
      }
      return version || num(await meta.doc('version').get());
    },
    async restore(rows, receipt, by, ts) {
      const writeVersioned = (ops) => db.runTransaction(async (t) => {
        let v = num(await t.get(meta.doc('version')));
        for (const op of ops) {
          v += 1;
          if (op.ref) t.update(op.ref, { data: null, deleted: 1, version: v });
          else t.set(recRef(op.coll, op.id), { coll: op.coll, id: op.id, data: JSON.stringify(op.data), version: v, deleted: 0, updatedBy: by, updatedAt: ts });
        }
        t.set(meta.doc('version'), { value: v });
      });
      const live = await records.where('deleted', '==', 0).get();
      for (const part of chunk(live.docs.map((d) => ({ ref: d.ref })), MAX_TX_WRITES - 1)) await writeVersioned(part);
      for (const part of chunk(rows, MAX_TX_WRITES - 1)) await writeVersioned(part);
      await meta.doc('receipt').set({ value: receipt });
    },
  };
  return repo;
}

module.exports = { create, configured };
