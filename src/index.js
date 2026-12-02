import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTenants, validateTenant } from './config.js';
import { openStore } from './store.js';
import { createLLM } from './llm.js';
import { createApp, makeReminderSender } from './server.js';
import { runReminders } from './scheduler.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.env.DATA_DIR || path.join(root, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const tenants = loadTenants(path.join(root, 'config', 'tenants'));
for (const t of tenants.values()) {
  const problems = validateTenant(t);
  if (problems.length) {
    const msg = `tenant ${t.id}: ${problems.join('; ')}`;
    if (t.live) { console.error(`REFUSING TO START, ${msg}`); process.exit(1); }
    console.warn(`warning, ${msg}`);
  }
}

const store = openStore(path.join(dataDir, 'clinic.db'));
const llm = createLLM();
const server = createApp({ store, tenants, llm });
const sendReminder = makeReminderSender({});

setInterval(() => runReminders({ store, tenants, sendReminder }).catch((e) => console.error(e.message)), 5 * 60 * 1000).unref();

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`clinic-ai-assistant on :${port} (${llm ? 'LLM on' : 'FAQ-only'}), tenants: ${[...tenants.keys()].join(', ')}`));
