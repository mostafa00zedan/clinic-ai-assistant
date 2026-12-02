import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { openStore } from '../src/store.js';
import { createApp } from '../src/server.js';
import { loadTenant, NOW } from '../eval/harness.js';

async function boot(envExtra = {}) {
  const tenant = { ...loadTenant(), icsKey: 'k1', whatsapp: { phoneNumberId: 'PN1', tokenEnv: 'WHATSAPP_TOKEN', reminderTemplate: 'appointment_reminder' }, staff: { webhookUrl: 'https://staff.example/hook' } };
  const store = openStore(':memory:');
  const calls = [];
  const fetchImpl = async (url, opts) => { calls.push({ url, body: JSON.parse(opts.body) }); return { ok: true, status: 200 }; };
  const env = { WHATSAPP_APP_SECRET: 'sec', WHATSAPP_VERIFY_TOKEN: 'vt', WHATSAPP_TOKEN: 'tok', ADMIN_TOKEN: 'adm', WEB_KEY_DEMO_DENTAL: 'webkey', ...envExtra };
  const server = createApp({ store, tenants: new Map([[tenant.id, tenant]]), env, fetchImpl, clock: () => NOW, log: () => {} });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, server, calls, store, tenant };
}
const signed = (obj) => {
  const raw = JSON.stringify(obj);
  return { raw, sig: 'sha256=' + crypto.createHmac('sha256', 'sec').update(raw).digest('hex') };
};
const waBody = (id, type, text) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: 'PN1' }, contacts: [{ profile: { name: 'Ann' } }], messages: [{ id, from: '2010', type, ...(text ? { text: { body: text } } : {}) }] } }] }] });

test('website webhook needs the API key', async () => {
  const { base, server } = await boot();
  const post = (headers) => fetch(`${base}/webhook/demo-dental`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ from: 'w1', text: 'What are your opening hours?' }) });
  assert.equal((await post({})).status, 401);
  const ok = await post({ 'x-api-key': 'webkey' });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).reason, 'faq');
  server.closeAllConnections(); server.close();
});

test('WhatsApp: verification, signature check, reply, retry dedupe, unsupported media', async () => {
  const { base, server, calls } = await boot();
  assert.equal((await fetch(`${base}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=abc`)).status, 200);
  assert.equal((await fetch(`${base}/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=bad&hub.challenge=abc`)).status, 403);

  const post = (obj, sig) => fetch(`${base}/webhook/whatsapp`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body: obj });
  const { raw, sig } = signed(waBody('m1', 'text', 'What are your opening hours?'));
  assert.equal((await post(raw, 'sha256=bad')).status, 401);
  assert.equal((await post(raw, sig)).status, 200);
  const sends = () => calls.filter((c) => c.url.includes('/PN1/messages'));
  assert.equal(sends().length, 1);
  assert.match(sends()[0].body.text.body, /9:00/);
  assert.equal(sends()[0].body.to, '2010');
  await post(raw, sig); // Meta retry of the same message id
  assert.equal(sends().length, 1);

  const media = signed(waBody('m2', 'audio'));
  await post(media.raw, media.sig);
  assert.equal(sends().length, 2);
  assert.match(sends()[1].body.text.body, /only read text/);
  assert.ok(calls.some((c) => c.url === 'https://staff.example/hook'));
  server.closeAllConnections(); server.close();
});

test('admin: auth, pause (kill switch), report, ICS', async () => {
  const { base, server } = await boot();
  const adm = { authorization: 'Bearer adm' };
  assert.equal((await fetch(`${base}/admin/demo-dental/report`)).status, 401);
  assert.equal((await fetch(`${base}/admin/demo-dental/pause`, { method: 'POST', headers: adm })).status, 200);
  const r = await fetch(`${base}/webhook/demo-dental`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': 'webkey' }, body: JSON.stringify({ from: 'w2', text: 'hello' }) });
  assert.equal((await r.json()).reply, null);
  await fetch(`${base}/admin/demo-dental/resume`, { method: 'POST', headers: adm });
  const rep = await (await fetch(`${base}/admin/demo-dental/report?days=30`, { headers: adm })).json();
  assert.match(rep.text, /Patients who contacted us/);
  assert.equal((await fetch(`${base}/calendar/demo-dental.ics?key=nope`)).status, 401);
  const ics = await fetch(`${base}/calendar/demo-dental.ics?key=k1`);
  assert.match(await ics.text(), /BEGIN:VCALENDAR/);
  server.closeAllConnections(); server.close();
});

test('oversized bodies are rejected', async () => {
  const { base, server } = await boot();
  const r = await fetch(`${base}/webhook/demo-dental`, { method: 'POST', headers: { 'x-api-key': 'webkey' }, body: 'x'.repeat(200 * 1024) });
  assert.equal(r.status, 413);
  server.closeAllConnections(); server.close();
});
