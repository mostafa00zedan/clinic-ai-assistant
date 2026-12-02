import fs from 'node:fs';
import path from 'node:path';

export function loadTenants(dir) {
  const map = new Map();
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json') || f.startsWith('_')) continue;
    const t = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    map.set(t.id, t);
  }
  return map;
}

// A tenant with "live": true must be fully filled in. Demo tenants only warn.
export function validateTenant(t) {
  const problems = [];
  for (const k of ['id', 'name', 'timezone', 'workingHours', 'slotMinutes', 'messages', 'faq']) {
    if (!t[k]) problems.push(`missing ${k}`);
  }
  const placeholder = /\[[A-Z][A-Z _-]*\]/;
  for (const f of t.faq || []) if (placeholder.test(f.answer)) problems.push(`placeholder left in FAQ "${f.id}"`);
  if (t.live && !t.staff?.webhookUrl) problems.push('live tenant needs staff.webhookUrl');
  try { new Intl.DateTimeFormat('en', { timeZone: t.timezone }); } catch { problems.push('invalid timezone'); }
  return problems;
}
