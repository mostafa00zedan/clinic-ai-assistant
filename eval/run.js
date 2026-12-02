// Run before every client launch: node eval/run.js
// Add the clinic's own real patient messages to cases.json (target: 100 per client).
import fs from 'node:fs';
import { makeEnv } from './harness.js';

const cases = JSON.parse(fs.readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
let fail = 0;
for (const [i, [text, expected]] of cases.entries()) {
  const { say } = makeEnv();
  const r = await say(text, `eval-${i}`);
  if (r.reason !== expected) { fail++; console.log(`FAIL: "${text}" expected ${expected}, got ${r.reason}`); }
}
console.log(`${cases.length - fail}/${cases.length} passed`);
process.exit(fail ? 1 : 0);
