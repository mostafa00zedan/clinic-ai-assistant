import { zonedToUtc, localParts } from './time.js';

// Single-provider schedule per tenant, stored in SQLite.
// The unique index on (tenant, slot) makes double-booking impossible.
export class Calendar {
  constructor(store) { this.store = store; }

  availableSlots(tenant, { now = new Date(), limit = 3, after = null, daysAhead = 21 } = {}) {
    const tz = tenant.timezone || 'UTC';
    const taken = this.store.bookedSlots(tenant.id);
    const minStart = new Date(now.getTime() + (tenant.minNoticeMinutes ?? 120) * 60000);
    const afterTs = after ? new Date(after).getTime() : 0;
    const closed = new Set(tenant.closedDates || []);
    const base = localParts(now, tz);
    const out = [];
    for (let i = 0; i < daysAhead && out.length < limit; i++) {
      const dayUtc = new Date(Date.UTC(base.y, base.mo - 1, base.d + i));
      const y = dayUtc.getUTCFullYear(), mo = dayUtc.getUTCMonth() + 1, d = dayUtc.getUTCDate();
      const key = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (closed.has(key)) continue;
      const hours = tenant.workingHours[['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][dayUtc.getUTCDay()]];
      if (!hours) continue;
      const [sh, sm] = hours[0].split(':').map(Number);
      const [eh, em] = hours[1].split(':').map(Number);
      for (let m = sh * 60 + sm; m + tenant.slotMinutes <= eh * 60 + em && out.length < limit; m += tenant.slotMinutes) {
        const slot = zonedToUtc(y, mo, d, Math.floor(m / 60), m % 60, tz);
        if (slot < minStart || slot.getTime() <= afterTs) continue;
        const iso = slot.toISOString();
        if (!taken.has(iso)) out.push(iso);
      }
    }
    return out;
  }

  book(tenant, { contact, channel, name, slot, now = new Date() }) {
    return this.store.createAppointment({ tenant: tenant.id, contact, channel, name, slot, now });
  }
}
