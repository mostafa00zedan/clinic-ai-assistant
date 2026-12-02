import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { makeEnv, loadTenant, NOW } from '../eval/harness.js';
import { zonedToUtc } from '../src/time.js';
import { runReminders } from '../src/scheduler.js';
import { buildReport } from '../src/report.js';
import { verifySignature, parseInbound, verifyChallenge } from '../src/channels/whatsapp.js';
import { buildIcs } from '../src/ics.js';
import { validateTenant } from '../src/config.js';

test('zonedToUtc handles DST', () => {
  assert.equal(zonedToUtc(2026, 7, 1, 9, 0, 'Europe/London').toISOString(), '2026-07-01T08:00:00.000Z');
  assert.equal(zonedToUtc(2026, 1, 1, 9, 0, 'Europe/London').toISOString(), '2026-01-01T09:00:00.000Z');
  assert.equal(zonedToUtc(2026, 3, 1, 9, 0, 'Asia/Tokyo').toISOString(), '2026-03-01T00:00:00.000Z');
});

test('database refuses double booking', () => {
  const { store } = makeEnv();
  const a = store.createAppointment({ tenant: 't', contact: 'a', channel: 'web', name: 'A', slot: '2026-10-20T10:00:00.000Z' });
  const b = store.createAppointment({ tenant: 't', contact: 'b', channel: 'web', name: 'B', slot: '2026-10-20T10:00:00.000Z' });
  assert.ok(a); assert.equal(b, null);
  store.cancelAppointment(a);
  assert.ok(store.createAppointment({ tenant: 't', contact: 'b', channel: 'web', name: 'B', slot: '2026-10-20T10:00:00.000Z' }));
});

test('reminders: 48h and 3h, each once, skipped when booked late', async () => {
  const { store, tenant } = makeEnv();
  const tenants = new Map([[tenant.id, tenant]]);
  const slot = new Date(NOW.getTime() + 5 * 86400000).toISOString();
  store.createAppointment({ tenant: tenant.id, contact: 'c', channel: 'whatsapp', name: 'C', slot, now: NOW });
  const sent = [];
  const sendReminder = async (t, a, h) => { sent.push(h); };
  const at = (hoursBefore) => new Date(new Date(slot).getTime() - hoursBefore * 3600000);
  assert.equal(await runReminders({ store, tenants, sendReminder, now: at(60) }), 0);
  assert.equal(await runReminders({ store, tenants, sendReminder, now: at(47) }), 1);
  assert.equal(await runReminders({ store, tenants, sendReminder, now: at(40) }), 0);
  assert.equal(await runReminders({ store, tenants, sendReminder, now: at(2) }), 1);
  assert.deepEqual(sent, [48, 3]);
  // booked 10 hours ahead: no 48h reminder, only the 3h one
  const late = new Date(NOW.getTime() + 10 * 3600000).toISOString();
  store.createAppointment({ tenant: tenant.id, contact: 'd', channel: 'whatsapp', name: 'D', slot: late, now: NOW });
  sent.length = 0;
  await runReminders({ store, tenants, sendReminder, now: new Date(NOW.getTime() + 1 * 3600000) });
  assert.deepEqual(sent, []);
  await runReminders({ store, tenants, sendReminder, now: new Date(new Date(late).getTime() - 2 * 3600000) });
  assert.deepEqual(sent, [3]);
});

test('failed reminder is retried on the next run', async () => {
  const { store, tenant } = makeEnv();
  const tenants = new Map([[tenant.id, tenant]]);
  const slot = new Date(NOW.getTime() + 5 * 86400000).toISOString();
  store.createAppointment({ tenant: tenant.id, contact: 'c', channel: 'whatsapp', name: 'C', slot, now: NOW });
  const when = new Date(new Date(slot).getTime() - 40 * 3600000);
  assert.equal(await runReminders({ store, tenants, sendReminder: async () => { throw new Error('x'); }, now: when }), 0);
  assert.equal(await runReminders({ store, tenants, sendReminder: async () => {}, now: when }), 1);
});

test('report counts after-hours messages, bookings, no-shows', async () => {
  const e = makeEnv();
  await e.say('What are your opening hours?', 'p1');                                         // 08:00 UTC: before opening
  await e.say('book', 'p2'); await e.say('1', 'p2'); await e.say('Sam Lee', 'p2');
  const appt = e.store.upcomingFor(e.tenant.id, 'p2', NOW);
  e.store.setAppointmentStatus(e.tenant.id, appt.id, 'no_show');
  const r = buildReport(e.store, e.tenant, { now: new Date(NOW.getTime() + 20 * 86400000), days: 30 });
  assert.equal(r.patientsContacted, 2);
  assert.ok(r.afterHoursMessages >= 1);
  assert.equal(r.appointmentsBooked, 1);
  assert.equal(r.noShowRate, 100);
  assert.ok(r.handledAutomatically > 0);
});

test('WhatsApp signature, challenge and parsing', () => {
  const body = Buffer.from('{"a":1}');
  const sig = 'sha256=' + crypto.createHmac('sha256', 's3cret').update(body).digest('hex');
  assert.ok(verifySignature(body, sig, 's3cret'));
  assert.ok(!verifySignature(body, sig, 'wrong'));
  assert.ok(!verifySignature(body, undefined, 's3cret'));
  const q = new URLSearchParams({ 'hub.mode': 'subscribe', 'hub.verify_token': 'tok', 'hub.challenge': '123' });
  assert.equal(verifyChallenge(q, { WHATSAPP_VERIFY_TOKEN: 'tok' }), '123');
  assert.equal(verifyChallenge(q, { WHATSAPP_VERIFY_TOKEN: 'nope' }), null);
  const msgs = parseInbound({ entry: [{ changes: [{ value: { metadata: { phone_number_id: 'P1' }, contacts: [{ profile: { name: 'Ann' } }],
    messages: [{ id: 'm1', from: '2010', type: 'text', text: { body: 'hi' } }, { id: 'm2', from: '2010', type: 'audio' }] } }] }] });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].text, 'hi');
  assert.equal(msgs[1].text, null);
});

test('ICS feed and tenant validation', () => {
  const ics = buildIcs(loadTenant(), [{ id: 1, name: 'Sara, Ali', slot: '2026-10-20T10:00:00.000Z', contact: '2010' }], NOW);
  assert.match(ics, /DTSTART:20261020T100000Z/);
  assert.match(ics, /Sara\\, Ali/);
  assert.ok(validateTenant(loadTenant()).some((p) => p.includes('placeholder')));
  const live = { ...loadTenant(), live: true };
  assert.ok(validateTenant(live).some((p) => p.includes('webhookUrl')));
});
