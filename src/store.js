import { DatabaseSync } from 'node:sqlite';

export function openStore(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY, tenant TEXT, contact TEXT, direction TEXT, text TEXT, reason TEXT, escalate INTEGER DEFAULT 0, ts TEXT);
    CREATE INDEX IF NOT EXISTS idx_msg ON messages(tenant, contact, ts);
    CREATE TABLE IF NOT EXISTS sessions(tenant TEXT, contact TEXT, state TEXT, updated TEXT, PRIMARY KEY(tenant, contact));
    CREATE TABLE IF NOT EXISTS appointments(id INTEGER PRIMARY KEY, tenant TEXT, contact TEXT, channel TEXT, name TEXT, slot TEXT, status TEXT DEFAULT 'booked', created TEXT, reminded48 INTEGER DEFAULT 0, reminded3 INTEGER DEFAULT 0);
    CREATE UNIQUE INDEX IF NOT EXISTS uniq_slot ON appointments(tenant, slot) WHERE status = 'booked';
    CREATE TABLE IF NOT EXISTS escalations(id INTEGER PRIMARY KEY, tenant TEXT, contact TEXT, reason TEXT, text TEXT, ts TEXT, resolved INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS flags(tenant TEXT PRIMARY KEY, paused INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS seen(id TEXT PRIMARY KEY, ts TEXT);
  `);
  const iso = (d) => new Date(d).toISOString();

  return {
    db,
    logMessage({ tenant, contact, direction, text, reason = null, escalate = false, now = new Date() }) {
      db.prepare('INSERT INTO messages(tenant,contact,direction,text,reason,escalate,ts) VALUES (?,?,?,?,?,?,?)')
        .run(tenant, contact, direction, text, reason, escalate ? 1 : 0, iso(now));
    },
    messageCount(tenant, contact) {
      return db.prepare('SELECT COUNT(*) c FROM messages WHERE tenant=? AND contact=?').get(tenant, contact).c;
    },
    getSession(tenant, contact) {
      const row = db.prepare('SELECT state FROM sessions WHERE tenant=? AND contact=?').get(tenant, contact);
      return row ? JSON.parse(row.state) : { state: 'idle' };
    },
    saveSession(tenant, contact, state, now = new Date()) {
      db.prepare('INSERT INTO sessions(tenant,contact,state,updated) VALUES (?,?,?,?) ON CONFLICT(tenant,contact) DO UPDATE SET state=excluded.state, updated=excluded.updated')
        .run(tenant, contact, JSON.stringify(state), iso(now));
    },
    createAppointment({ tenant, contact, channel, name, slot, now = new Date() }) {
      try {
        const r = db.prepare('INSERT INTO appointments(tenant,contact,channel,name,slot,created) VALUES (?,?,?,?,?,?)')
          .run(tenant, contact, channel, name, slot, iso(now));
        return Number(r.lastInsertRowid);
      } catch (e) {
        if (String(e.message).includes('UNIQUE')) return null; // slot already taken
        throw e;
      }
    },
    cancelAppointment(id) {
      db.prepare("UPDATE appointments SET status='cancelled' WHERE id=? AND status='booked'").run(id);
    },
    setAppointmentStatus(tenant, id, status) {
      if (!['attended', 'no_show', 'cancelled', 'booked'].includes(status)) throw new Error('bad status');
      return db.prepare('UPDATE appointments SET status=? WHERE id=? AND tenant=?').run(status, id, tenant).changes > 0;
    },
    upcomingFor(tenant, contact, now = new Date()) {
      return db.prepare("SELECT * FROM appointments WHERE tenant=? AND contact=? AND status='booked' AND slot>? ORDER BY slot LIMIT 1")
        .get(tenant, contact, iso(now));
    },
    bookedSlots(tenant) {
      return new Set(db.prepare("SELECT slot FROM appointments WHERE tenant=? AND status='booked'").all(tenant).map((r) => r.slot));
    },
    appointmentsFor(tenant) {
      return db.prepare("SELECT * FROM appointments WHERE tenant=? AND status IN ('booked','attended') ORDER BY slot").all(tenant);
    },
    dueReminders(nowIso) {
      return db.prepare("SELECT * FROM appointments WHERE status='booked' AND slot>? AND (reminded48=0 OR reminded3=0)").all(nowIso);
    },
    markReminded(id, which) {
      db.prepare(`UPDATE appointments SET reminded${which === 3 ? 3 : 48}=1 WHERE id=?`).run(id);
    },
    addEscalation({ tenant, contact, reason, text, now = new Date() }) {
      db.prepare('INSERT INTO escalations(tenant,contact,reason,text,ts) VALUES (?,?,?,?,?)').run(tenant, contact, reason, text, iso(now));
    },
    setPaused(tenant, paused) {
      db.prepare('INSERT INTO flags(tenant,paused) VALUES (?,?) ON CONFLICT(tenant) DO UPDATE SET paused=excluded.paused').run(tenant, paused ? 1 : 0);
    },
    isPaused(tenant) {
      const r = db.prepare('SELECT paused FROM flags WHERE tenant=?').get(tenant);
      return !!(r && r.paused);
    },
    markSeen(id, now = new Date()) {
      try { db.prepare('INSERT INTO seen(id,ts) VALUES (?,?)').run(id, iso(now)); return true; } catch { return false; }
    },
    stats(tenant, fromIso, toIso) {
      const one = (sql, ...a) => db.prepare(sql).get(tenant, ...a).c;
      return {
        contacts: one("SELECT COUNT(DISTINCT contact) c FROM messages WHERE tenant=? AND direction='in' AND ts>=? AND ts<?", fromIso, toIso),
        inbound: one("SELECT COUNT(*) c FROM messages WHERE tenant=? AND direction='in' AND ts>=? AND ts<?", fromIso, toIso),
        autoHandled: one("SELECT COUNT(*) c FROM messages WHERE tenant=? AND direction='out' AND escalate=0 AND reason NOT IN ('paused') AND ts>=? AND ts<?", fromIso, toIso),
        escalated: one("SELECT COUNT(*) c FROM messages WHERE tenant=? AND direction='out' AND escalate=1 AND ts>=? AND ts<?", fromIso, toIso),
        booked: one('SELECT COUNT(*) c FROM appointments WHERE tenant=? AND created>=? AND created<?', fromIso, toIso),
        cancelled: one("SELECT COUNT(*) c FROM appointments WHERE tenant=? AND status='cancelled' AND created>=? AND created<?", fromIso, toIso),
        attended: one("SELECT COUNT(*) c FROM appointments WHERE tenant=? AND status='attended' AND slot>=? AND slot<?", fromIso, toIso),
        noShow: one("SELECT COUNT(*) c FROM appointments WHERE tenant=? AND status='no_show' AND slot>=? AND slot<?", fromIso, toIso),
        inboundTimes: db.prepare("SELECT ts FROM messages WHERE tenant=? AND direction='in' AND ts>=? AND ts<?").all(tenant, fromIso, toIso).map((r) => r.ts),
      };
    },
  };
}
