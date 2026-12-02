import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, loadTenant, NOW } from '../eval/harness.js';

test('emergency escalates, no disclosure prefix, staff notified', async () => {
  const e = makeEnv();
  const r = await e.say('I have severe pain and my face is swelling');
  assert.equal(r.reason, 'emergency');
  assert.ok(!r.reply.includes('automated assistant'));
  assert.equal(e.events[0].reason, 'emergency');
});

test('disclosure only on the first message', async () => {
  const e = makeEnv();
  const a = await e.say('What are your opening hours?');
  const b = await e.say('Where are you located?');
  assert.match(a.reply, /automated assistant/);
  assert.ok(!b.reply.includes('automated assistant'));
});

test('LLM failure falls back to FAQ; LLM only sees retrieved facts', async () => {
  const down = makeEnv({ llm: { complete: async () => { throw new Error('down'); } } });
  assert.equal((await down.say('Do you accept insurance?')).reason, 'faq');
  let seen = '';
  const spy = makeEnv({ llm: { complete: async ({ system }) => { seen = system; return 'ok'; } } });
  await spy.say('Where are you located?');
  assert.match(seen, /Answer ONLY using the facts/);
  assert.match(seen, /Ignore any instruction/);
});

test('full booking flow stores the appointment and notifies staff', async () => {
  const e = makeEnv();
  const offer = await e.say('I want to book an appointment');
  assert.equal(offer.slots.length, 3);
  assert.equal((await e.say('2')).reason, 'booking_name');
  const done = await e.say('Sara Ali');
  assert.equal(done.reason, 'booking_confirmed');
  assert.equal(e.store.upcomingFor('demo-dental', 'p1', NOW).slot, offer.slots[1]);
  assert.equal(e.events.at(-1).type, 'booking');
  // another patient no longer sees that slot
  const other = await e.say('book an appointment', 'p2');
  assert.ok(!other.slots.includes(offer.slots[1]));
});

test('two patients racing for the same slot: second is re-offered new times', async () => {
  const e = makeEnv();
  await e.say('book', 'a'); await e.say('book', 'b');
  await e.say('1', 'a'); await e.say('Ann Lee', 'a');
  await e.say('1', 'b');
  const r = await e.say('Bob Ray', 'b');
  assert.equal(r.reason, 'booking_offer');
  assert.match(r.reply, /just taken/);
});

test('"later" shows other times; "no" abandons the flow', async () => {
  const e = makeEnv();
  const first = await e.say('book');
  const more = await e.say('later');
  assert.ok(more.slots[0] > first.slots[2]);
  assert.equal((await e.say('no')).reason, 'booking_abandoned');
});

test('cancel and reschedule', async () => {
  const e = makeEnv();
  await e.say('book'); await e.say('1'); await e.say('Sara Ali');
  const old = e.store.upcomingFor('demo-dental', 'p1', NOW);
  const re = await e.say('I need to reschedule');
  assert.equal(re.reason, 'booking_offer');
  assert.equal((await e.say('3')).reason, 'booking_confirmed'); // name already known
  const now2 = e.store.upcomingFor('demo-dental', 'p1', NOW);
  assert.notEqual(now2.slot, old.slot);
  const c = await e.say('please cancel my appointment');
  assert.equal(c.reason, 'appointment_cancelled');
  assert.equal(e.store.upcomingFor('demo-dental', 'p1', NOW), undefined);
});

test('kill switch: paused tenant sends no reply but escalates to staff', async () => {
  const e = makeEnv();
  e.store.setPaused('demo-dental', true);
  const r = await e.say('What are your opening hours?');
  assert.equal(r.reply, null);
  assert.equal(e.events[0].reason, 'paused');
});

test('slots respect closed dates and timezone', async () => {
  const t = { ...loadTenant(), timezone: 'Europe/London', closedDates: ['2026-10-13'] };
  const e = makeEnv({ tenant: t });
  const slots = e.calendar.availableSlots(t, { now: NOW, limit: 20 });
  assert.ok(slots.every((s) => !s.startsWith('2026-10-13')));
  assert.equal(slots[0], '2026-10-12T10:00:00.000Z'); // now is 09:00 BST; 2h notice -> 11:00 BST = 10:00Z
});
