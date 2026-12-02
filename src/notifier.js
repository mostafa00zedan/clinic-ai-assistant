// Staff notifications. Posts JSON to the clinic's webhook (Slack-compatible `text` field;
// works with Slack/Teams incoming webhooks, n8n, Zapier, Make for email/SMS).

export function formatEvent(tenant, e) {
  switch (e.type) {
    case 'escalation': {
      const urgent = e.reason === 'emergency' ? 'URGENT: ' : '';
      return `${urgent}${tenant.name}: patient ${e.contact} needs a human (${e.reason}). Message: "${String(e.text).slice(0, 300)}"`;
    }
    case 'booking': return `${tenant.name}: new booking, ${e.name} (${e.contact}) on ${e.when}.`;
    case 'reschedule': return `${tenant.name}: rescheduled, ${e.name} (${e.contact}) now on ${e.when}.`;
    case 'cancel': return `${tenant.name}: cancelled, ${e.name} (${e.contact}), was ${e.when}.`;
    default: return `${tenant.name}: ${JSON.stringify(e)}`;
  }
}

export function createNotifier({ fetchImpl = fetch, log = console.log } = {}) {
  return async function notify(tenant, event) {
    const text = formatEvent(tenant, event);
    log(JSON.stringify({ t: new Date().toISOString(), tenant: tenant.id, notify: event.type, reason: event.reason }));
    const url = tenant.staff?.webhookUrl;
    if (!url) return;
    try {
      await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, event, tenant: tenant.id }),
      });
    } catch (e) {
      log(JSON.stringify({ level: 'error', msg: 'staff webhook failed', tenant: tenant.id, err: String(e.message) }));
    }
  };
}
