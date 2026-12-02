import http from 'node:http';
import { handleMessage } from './assistant.js';
import { Calendar } from './calendar.js';
import { createNotifier } from './notifier.js';
import { verifyChallenge, verifySignature, parseInbound, sendText, sendTemplate } from './channels/whatsapp.js';
import { buildReport, formatReport } from './report.js';
import { buildIcs } from './ics.js';
import { formatLocal } from './time.js';

const MAX_BODY = 100 * 1024;

export function createApp({ store, tenants, env = process.env, fetchImpl = fetch, llm = null, clock = () => new Date(), log = console.log }) {
  const calendar = new Calendar(store);
  const notify = createNotifier({ fetchImpl, log });
  const byPhoneId = new Map([...tenants.values()].filter((t) => t.whatsapp?.phoneNumberId).map((t) => [t.whatsapp.phoneNumberId, t]));
  const hits = new Map(); // naive in-memory rate limiter: key -> { n, reset }

  const limited = (key, max = 30) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + 60000 }); return false; }
    return ++h.n > max;
  };
  const waToken = (t) => env[t.whatsapp?.tokenEnv || 'WHATSAPP_TOKEN'];
  const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) throw Object.assign(new Error('too_large'), { code: 413 });
      chunks.push(c);
    }
    return Buffer.concat(chunks);
  }

  async function converse(tenant, channel, contact, text) {
    const history = [];
    return handleMessage({ tenant, contact, channel, text, history, store, calendar, llm, notify, now: clock() });
  }

  async function handleWhatsApp(req, res, raw) {
    if (!env.WHATSAPP_APP_SECRET || !verifySignature(raw, req.headers['x-hub-signature-256'], env.WHATSAPP_APP_SECRET)) {
      return json(res, 401, { error: 'bad_signature' });
    }
    let body;
    try { body = JSON.parse(raw.toString('utf8')); } catch { return json(res, 400, { error: 'invalid_json' }); }
    for (const m of parseInbound(body)) {
      const tenant = byPhoneId.get(m.phoneNumberId);
      if (!tenant || !store.markSeen(`${m.phoneNumberId}:${m.id}`, clock())) continue; // unknown number or retry
      let text = m.text;
      if (!text) { // voice notes, images, etc.
        store.logMessage({ tenant: tenant.id, contact: m.from, direction: 'in', text: `[${m.type}]`, now: clock() });
        store.addEscalation({ tenant: tenant.id, contact: m.from, reason: 'unsupported_message', text: `[${m.type}]`, now: clock() });
        await notify(tenant, { type: 'escalation', reason: 'unsupported_message', contact: m.from, text: `[${m.type}]` });
        text = null;
        await sendText({ env, fetchImpl, token: waToken(tenant), phoneNumberId: m.phoneNumberId, to: m.from, text: tenant.messages.unsupported }).catch((e) => log(String(e.message)));
        continue;
      }
      if (limited(`wa:${tenant.id}:${m.from}`, 20)) continue;
      try {
        const r = await converse(tenant, 'whatsapp', m.from, text);
        if (r.reply) await sendText({ env, fetchImpl, token: waToken(tenant), phoneNumberId: m.phoneNumberId, to: m.from, text: r.reply });
      } catch (e) {
        log(JSON.stringify({ level: 'error', tenant: tenant.id, err: String(e.message) }));
      }
    }
    return json(res, 200, { ok: true }); // always 200 so Meta doesn't retry-storm
  }

  async function handleAdmin(req, res, url, parts) {
    const auth = req.headers.authorization || '';
    if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) return json(res, 401, { error: 'unauthorized' });
    const tenant = tenants.get(parts[1]);
    if (!tenant) return json(res, 404, { error: 'unknown_tenant' });
    if (req.method === 'POST' && parts[2] === 'pause') { store.setPaused(tenant.id, true); return json(res, 200, { paused: true }); }
    if (req.method === 'POST' && parts[2] === 'resume') { store.setPaused(tenant.id, false); return json(res, 200, { paused: false }); }
    if (req.method === 'GET' && parts[2] === 'report') {
      const days = Math.min(Number(url.searchParams.get('days')) || 30, 365);
      const r = buildReport(store, tenant, { now: clock(), days });
      return json(res, 200, { report: r, text: formatReport(tenant, r) });
    }
    if (req.method === 'GET' && parts[2] === 'appointments') {
      return json(res, 200, store.appointmentsFor(tenant.id).map((a) => ({ ...a, local: formatLocal(a.slot, tenant.timezone) })));
    }
    if (req.method === 'POST' && parts[2] === 'appointments' && parts[3] && parts[4] === 'status') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      try { return json(res, store.setAppointmentStatus(tenant.id, Number(parts[3]), body.status) ? 200 : 404, { ok: true }); }
      catch { return json(res, 400, { error: 'bad_status' }); }
    }
    return json(res, 404, { error: 'not_found' });
  }

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const parts = url.pathname.split('/').filter(Boolean);
      const ip = req.socket.remoteAddress || '?';
      if (limited(`ip:${ip}`, 300)) return json(res, 429, { error: 'rate_limited' });

      if (req.method === 'GET' && url.pathname === '/health') return json(res, 200, { ok: true, tenants: [...tenants.keys()] });

      if (parts[0] === 'webhook' && parts[1] === 'whatsapp') {
        if (req.method === 'GET') {
          const c = verifyChallenge(url.searchParams, env);
          res.writeHead(c ? 200 : 403); return res.end(c || 'forbidden');
        }
        if (req.method === 'POST') return handleWhatsApp(req, res, await readBody(req));
      }

      if (req.method === 'POST' && parts[0] === 'webhook' && parts.length === 2) { // website chat widget
        const tenant = tenants.get(parts[1]);
        if (!tenant) return json(res, 404, { error: 'unknown_tenant' });
        const key = env[tenant.webKeyEnv || ''] ;
        if (!key || req.headers['x-api-key'] !== key) return json(res, 401, { error: 'unauthorized' });
        const rawBody = await readBody(req); // may throw 413
        let body;
        try { body = JSON.parse(rawBody.toString('utf8')); } catch { return json(res, 400, { error: 'invalid_json' }); }
        if (!body.from || !body.text || String(body.text).length > 1000) return json(res, 400, { error: 'from_and_text_required' });
        if (limited(`web:${tenant.id}:${body.from}`, 20)) return json(res, 429, { error: 'rate_limited' });
        const r = await converse(tenant, 'web', `web:${body.from}`, String(body.text));
        return json(res, 200, { reply: r.reply, escalate: r.escalate, reason: r.reason });
      }

      if (req.method === 'GET' && parts[0] === 'calendar' && parts[1]?.endsWith('.ics')) {
        const tenant = tenants.get(parts[1].slice(0, -4));
        if (!tenant || !tenant.icsKey || url.searchParams.get('key') !== tenant.icsKey) return json(res, 401, { error: 'unauthorized' });
        res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' });
        return res.end(buildIcs(tenant, store.appointmentsFor(tenant.id), clock()));
      }

      if (parts[0] === 'admin') return handleAdmin(req, res, url, parts);
      return json(res, 404, { error: 'not_found' });
    } catch (e) {
      if (e.code === 413) return json(res, 413, { error: 'too_large' });
      log(JSON.stringify({ level: 'error', err: String(e.message) }));
      return json(res, 500, { error: 'server_error' });
    }
  });
}

// Reminder sender: WhatsApp template messages (business-initiated). Web contacts get no push.
export function makeReminderSender({ env = process.env, fetchImpl = fetch }) {
  return async (tenant, appt, hours) => {
    if (appt.channel !== 'whatsapp' || !tenant.whatsapp?.reminderTemplate) return;
    await sendTemplate({
      env, fetchImpl, token: env[tenant.whatsapp.tokenEnv || 'WHATSAPP_TOKEN'], phoneNumberId: tenant.whatsapp.phoneNumberId,
      to: appt.contact, template: tenant.whatsapp.reminderTemplate, language: tenant.whatsapp.language || 'en',
      params: [appt.name, formatLocal(appt.slot, tenant.timezone), tenant.name],
    });
  };
}
