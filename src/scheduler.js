// Appointment reminders at 48h and 3h before. Safe to run often; each reminder is sent once.
const H = 3600000;

export async function runReminders({ store, tenants, sendReminder, now = new Date() }) {
  let sent = 0;
  for (const a of store.dueReminders(now.toISOString())) {
    const tenant = tenants.get(a.tenant);
    if (!tenant) continue;
    const slot = new Date(a.slot).getTime();
    const lead = slot - new Date(a.created).getTime(); // booked far enough ahead for this reminder?
    const left = slot - now.getTime();
    let which = null;
    if (left <= 3 * H && !a.reminded3 && lead > 3 * H) which = 3;
    else if (left <= 48 * H && left > 3 * H && !a.reminded48 && lead > 48 * H) which = 48;
    if (left <= 3 * H) { if (!a.reminded48) store.markReminded(a.id, 48); }
    if (!which) continue;
    try {
      await sendReminder(tenant, a, which);
      store.markReminded(a.id, which);
      sent++;
    } catch (e) {
      console.error(JSON.stringify({ level: 'error', msg: 'reminder failed', id: a.id, err: String(e.message) })); // retried next tick
    }
  }
  return sent;
}
