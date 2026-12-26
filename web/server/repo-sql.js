// Repository on top of SQL (SQLite locally, or Postgres). Same interface as repo-firestore.js.
const { open, DIALECT } = require('./store');

const Q = {
  anyUser: 'SELECT id FROM users LIMIT 1',
  userByName: 'SELECT * FROM users WHERE lower(username) = lower(?)',
  userById: 'SELECT * FROM users WHERE id = ?',
  insUser: 'INSERT INTO users(id, username, name, role, pass_hash, active, created_by, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
  listUsers: `SELECT u.id, u.username, u.name, u.role, u.active, u.created_at, u.last_login, c.name AS created_by_name
              FROM users u LEFT JOIN users c ON c.id = u.created_by`,
  getRec: 'SELECT data, deleted FROM records WHERE coll = ? AND id = ?',
  upsertRec: `INSERT INTO records(coll, id, data, version, deleted, updated_by, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)
              ON CONFLICT(coll, id) DO UPDATE SET data = excluded.data, version = excluded.version, deleted = 0,
              updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  delRec: 'UPDATE records SET data = NULL, deleted = 1, version = ?, updated_by = ?, updated_at = ? WHERE coll = ? AND id = ?',
};
const isUnique = (e) => e && (e.code === '23505' || /UNIQUE/i.test(String(e.code || e.message)));

async function counter(d, key) {
  const r = await d.get('SELECT value FROM meta WHERE key = ?', [key]);
  return r ? Number(r.value) : 0;
}
async function incr(d, key) {
  const r = await d.get(
    `INSERT INTO meta(key, value) VALUES(?, '1')
     ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(meta.value AS INTEGER) + 1 AS TEXT) RETURNING value`, [key]);
  return Number(r.value);
}
const raiseTo = (d, key, n) =>
  d.run(`INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value
         WHERE CAST(meta.value AS INTEGER) < CAST(excluded.value AS INTEGER)`, [key, String(n)]);
const setCounter = (d, key, n) =>
  d.run('INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, String(n)]);

async function create() {
  const d = await open();
  const repo = {
    kind: DIALECT,
    raw: d.raw,

    // ---------- users ----------
    async hasUsers() { return !!(await d.get(Q.anyUser)); },
    userByName: (name) => d.get(Q.userByName, [name]),
    userById: (id) => d.get(Q.userById, [id]),
    async insertUser(u) {
      if (await d.get(Q.userByName, [u.username])) return false;
      try { await d.run(Q.insUser, [u.id, u.username, u.name, u.role, u.pass_hash, u.created_by, u.created_at]); return true; }
      catch (e) { if (isUnique(e)) return false; throw e; }
    },
    async createFirstAdmin(u) {
      return d.tx(async (t) => {
        if (await t.get(Q.anyUser)) return false;
        // Unique marker row: a concurrent second setup blocks here and then gets nothing back.
        const won = await t.get("INSERT INTO meta(key, value) VALUES('setup_done', ?) ON CONFLICT(key) DO NOTHING RETURNING key", [u.created_at]);
        if (!won) return false;
        await t.run(Q.insUser, [u.id, u.username, u.name, 'admin', u.pass_hash, null, u.created_at]);
        return true;
      });
    },
    listUsers: () => d.all(Q.listUsers),
    async updateUser(id, f, { killSessions = false } = {}) {
      await d.tx(async (t) => {
        if (f.name !== undefined) await t.run('UPDATE users SET name = ? WHERE id = ?', [f.name, id]);
        if (f.pass_hash !== undefined) await t.run('UPDATE users SET pass_hash = ? WHERE id = ?', [f.pass_hash, id]);
        if (f.active !== undefined) await t.run('UPDATE users SET active = ? WHERE id = ?', [f.active ? 1 : 0, id]);
        if (f.last_login !== undefined) await t.run('UPDATE users SET last_login = ? WHERE id = ?', [f.last_login, id]);
        if (killSessions) await t.run('DELETE FROM sessions WHERE user_id = ?', [id]);
      });
    },
    async staffNames() { return (await d.all('SELECT name FROM users WHERE active = 1')).map((r) => r.name); },

    // ---------- sessions ----------
    insertSession: (hash, userId, exp) => d.run('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)', [hash, userId, exp]),
    sessionWithUser: (hash) => d.get(
      `SELECT u.id, u.username, u.name, u.role, u.active, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`, [hash]),
    deleteSession: (hash) => d.run('DELETE FROM sessions WHERE token_hash = ?', [hash]),
    purgeSessions: (t) => d.run('DELETE FROM sessions WHERE expires_at < ?', [t]),

    // ---------- login throttling ----------
    getFail: (key) => d.get('SELECT count, first_at FROM fails WHERE key = ?', [key]),
    noteFail: (key, t, windowMs) => d.run(
      `INSERT INTO fails(key, count, first_at) VALUES (?, 1, ?)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN fails.first_at < ? THEN 1 ELSE fails.count + 1 END,
         first_at = CASE WHEN fails.first_at < ? THEN excluded.first_at ELSE fails.first_at END`,
      [key, t, t - windowMs, t - windowMs]),
    clearFail: (key) => d.run('DELETE FROM fails WHERE key = ?', [key]),

    // ---------- counters ----------
    getCounter: (key) => counter(d, key),
    incrCounter: (key) => incr(d, key),

    // ---------- records ----------
    async allLive() {
      const version = await counter(d, 'version');
      const rows = await d.all('SELECT coll, id, data FROM records WHERE deleted = 0');
      return { version, rows: rows.map((r) => ({ coll: r.coll, id: r.id, data: JSON.parse(r.data) })) };
    },
    async since(v) {
      const version = await counter(d, 'version');
      const rows = await d.all('SELECT coll, id, data, deleted, version FROM records WHERE version > ? ORDER BY version', [v]);
      return {
        version,
        rows: rows.filter((r) => r.version <= version)
          .map((r) => ({ coll: r.coll, id: r.id, deleted: !!r.deleted, data: r.deleted ? null : JSON.parse(r.data) })),
      };
    },
    // items: [{coll, id, del, rec}] ; compute(item, oldData) -> { data } (or throws). All in one transaction.
    async sync(items, compute, by, ts) {
      return d.tx(async (t) => {
        for (const it of items) {
          const row = await t.get(Q.getRec, [it.coll, it.id]);
          const old = row && !row.deleted ? JSON.parse(row.data) : null;
          const out = compute(it, old);
          if (out.receipt) await raiseTo(t, 'receipt', out.receipt);
          if (it.del) await t.run(Q.delRec, [await incr(t, 'version'), by, ts, it.coll, it.id]);
          else await t.run(Q.upsertRec, [it.coll, it.id, JSON.stringify(out.data), await incr(t, 'version'), by, ts]);
        }
        return counter(t, 'version');
      });
    },
    async restore(records, receipt, by, ts) {
      await d.tx(async (t) => {
        await t.run('UPDATE records SET data = NULL, deleted = 1, version = ? WHERE deleted = 0', [await incr(t, 'version')]);
        for (const r of records) await t.run(Q.upsertRec, [r.coll, r.id, JSON.stringify(r.data), await incr(t, 'version'), by, ts]);
        await setCounter(t, 'receipt', receipt);
      });
    },
  };
  return repo;
}

module.exports = { create };
