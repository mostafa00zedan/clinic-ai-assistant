const fmt = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s) => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');

export function buildIcs(tenant, appointments, now = new Date()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Clinic AI Assistant//EN', `X-WR-CALNAME:${esc(tenant.name)} bookings`];
  for (const a of appointments) {
    const end = new Date(new Date(a.slot).getTime() + tenant.slotMinutes * 60000);
    lines.push(
      'BEGIN:VEVENT', `UID:appt-${a.id}@${tenant.id}`, `DTSTAMP:${fmt(now)}`, `DTSTART:${fmt(a.slot)}`, `DTEND:${fmt(end)}`,
      `SUMMARY:${esc(a.name)} (booked by assistant)`, `DESCRIPTION:${esc(`Contact: ${a.contact}`)}`, 'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
