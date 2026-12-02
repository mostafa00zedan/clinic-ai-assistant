// Timezone helpers (no dependencies). All stored times are UTC ISO strings.

function offsetMs(ts, tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(ts)).map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ts / 1000) * 1000;
}

export function zonedToUtc(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const o1 = offsetMs(guess, tz);
  let utc = guess - o1;
  const o2 = offsetMs(utc, tz);
  if (o2 !== o1) utc = guess - o2;
  return new Date(utc);
}

export function localParts(date, tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', weekday: 'short',
    }).formatToParts(date).map((x) => [x.type, x.value]),
  );
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, wd: p.weekday.toLowerCase().slice(0, 3) };
}

export function formatLocal(isoOrDate, tz) {
  return new Date(isoOrDate).toLocaleString('en-GB', {
    timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  });
}

export function isOpenAt(tenant, date) {
  const { h, mi, wd } = localParts(date, tenant.timezone || 'UTC');
  const hours = tenant.workingHours[wd];
  if (!hours) return false;
  const m = h * 60 + mi;
  const [sh, sm] = hours[0].split(':').map(Number);
  const [eh, em] = hours[1].split(':').map(Number);
  return m >= sh * 60 + sm && m < eh * 60 + em;
}
