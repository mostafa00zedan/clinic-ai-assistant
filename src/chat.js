// Talk to the assistant in your terminal: npm run chat [clinic-id]
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTenants } from './config.js';
import { openStore } from './store.js';
import { Calendar } from './calendar.js';
import { createLLM } from './llm.js';
import { handleMessage } from './assistant.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tenants = loadTenants(path.join(root, 'config', 'tenants'));
const tenant = tenants.get(process.argv[2] || 'demo-dental');
if (!tenant) { console.error('Unknown clinic. Available:', [...tenants.keys()].join(', ')); process.exit(1); }

const store = openStore(':memory:'); // nothing is saved in chat mode
const calendar = new Calendar(store);
const llm = createLLM();
const notify = async (t, e) => console.log(`   [STAFF ALERT] ${JSON.stringify(e)}`);

console.log(`Chatting with ${tenant.name} (${llm ? 'AI on' : 'FAQ-only mode'}). Type "exit" to quit.\n`);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'You: ' });
rl.prompt();
rl.on('line', async (line) => {
  const text = line.trim();
  if (text === 'exit') return rl.close();
  if (text) {
    const r = await handleMessage({ tenant, contact: 'terminal', text, store, calendar, llm, notify });
    console.log(`\nAssistant: ${r.reply ?? '(paused)'}\n   (${r.reason}${r.escalate ? ', passed to staff' : ''})\n`);
  }
  rl.prompt();
});
