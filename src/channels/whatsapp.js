import crypto from 'node:crypto';

const base = (env) => `https://graph.facebook.com/${env.WHATSAPP_API_VERSION || 'v21.0'}`;

export function verifyChallenge(query, env) {
  if (query.get('hub.mode') === 'subscribe' && env.WHATSAPP_VERIFY_TOKEN && query.get('hub.verify_token') === env.WHATSAPP_VERIFY_TOKEN) {
    return query.get('hub.challenge');
  }
  return null;
}

export function verifySignature(rawBody, header, appSecret) {
  if (!appSecret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(header || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Returns [{ phoneNumberId, from, name, id, text|null, type }]
export function parseInbound(body) {
  const out = [];
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const phoneNumberId = v.metadata?.phone_number_id;
      for (const m of v.messages || []) {
        let text = null;
        if (m.type === 'text') text = m.text?.body ?? null;
        else if (m.type === 'interactive') text = m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? null;
        out.push({ phoneNumberId, from: m.from, id: m.id, type: m.type, text, name: v.contacts?.[0]?.profile?.name || null });
      }
    }
  }
  return out;
}

async function post(env, fetchImpl, token, phoneNumberId, payload) {
  const res = await fetchImpl(`${base(env)}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
  });
  if (!res.ok) throw new Error(`WhatsApp send failed ${res.status}`);
}

// Free-form text: only allowed inside the 24h customer-service window (after the patient wrote).
export const sendText = ({ env = process.env, fetchImpl = fetch, token, phoneNumberId, to, text }) =>
  post(env, fetchImpl, token, phoneNumberId, { to, type: 'text', text: { body: text } });

// Business-initiated messages (reminders) must use a pre-approved template.
export const sendTemplate = ({ env = process.env, fetchImpl = fetch, token, phoneNumberId, to, template, language = 'en', params = [] }) =>
  post(env, fetchImpl, token, phoneNumberId, {
    to,
    type: 'template',
    template: {
      name: template,
      language: { code: language },
      components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: String(p) })) }],
    },
  });
