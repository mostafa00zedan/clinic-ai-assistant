import fs from 'node:fs';
import { handleMessage } from '../src/assistant.js';
import { openStore } from '../src/store.js';
import { Calendar } from '../src/calendar.js';

export const NOW = new Date('2026-10-12T08:00:00Z'); // a Monday, 08:00 UTC
export const loadTenant = (name = 'demo-dental') =>
  JSON.parse(fs.readFileSync(new URL(`../config/tenants/${name}.json`, import.meta.url), 'utf8'));

export function makeEnv({ tenant = loadTenant(), now = NOW, llm = null } = {}) {
  const store = openStore(':memory:');
  const calendar = new Calendar(store);
  const events = [];
  const notify = async (t, e) => { events.push(e); };
  const say = (text, contact = 'p1', extra = {}) =>
    handleMessage({ tenant, contact, text, store, calendar, llm, notify, now, ...extra });
  return { tenant, store, calendar, events, say, now };
}
