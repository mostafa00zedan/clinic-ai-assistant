# Clinic AI Assistant

A multi-tenant AI front-desk assistant for dental and medical clinics. It answers patient questions, books, cancels and reschedules appointments, and sends reminders over **WhatsApp** and **website chat**, and it hands anything urgent or medical to clinic staff.

Built with **Node.js 22 and no npm dependencies**: it uses Node's built-in SQLite, `fetch` and test runner.

![Node.js](https://img.shields.io/badge/Node.js_22-339933?style=flat-square&logo=nodedotjs&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)
![WhatsApp Cloud API](https://img.shields.io/badge/WhatsApp_Cloud_API-25D366?style=flat-square&logo=whatsapp&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white)
![Tests](https://img.shields.io/badge/tests-20_passing-brightgreen?style=flat-square)
![Eval](https://img.shields.io/badge/safety_eval-41%2F41-brightgreen?style=flat-square)

## Design decisions

**Safety runs before the model.** Every message first goes through a deterministic layer (`src/safety.js`) that detects emergencies (for example chest pain, heavy bleeding, breathing trouble) and medical questions (dosage, diagnosis). Those are escalated to staff and never reach the language model. Each clinic can add its own emergency patterns, for example in another language.

**Answers come from the clinic, not the model.** Replies are built from each clinic's own FAQ (`src/knowledge.js`). The language model is optional: it only rephrases the retrieved facts, and if it fails or no API key is set, the assistant answers straight from the FAQ.

**The database prevents double booking.** A partial unique index on `(tenant, slot)` for booked appointments means two patients can never get the same slot, even under concurrent requests. Slots are timezone-aware and respect working hours, closed dates and minimum notice.

**Webhooks are treated as untrusted.** WhatsApp webhooks are verified by signature, retried deliveries are de-duplicated, and the website chat endpoint needs an API key. Requests are rate-limited and body size is capped.

**Provider-agnostic LLM layer.** `src/llm.js` exposes one `complete()` interface; the rest of the code never imports a vendor SDK.

## Features

- FAQ answers with optional LLM phrasing restricted to retrieved facts
- Emergency and medical-question escalation to staff
- Booking, cancel, reschedule, and "later" for more times
- WhatsApp Cloud API channel with template reminders 48 hours and 3 hours before each appointment (sent once, retried on failure)
- Website chat webhook
- Staff alerts by webhook (Slack, Teams, n8n, Zapier), a per-clinic kill switch, a monthly report, no-show tracking and a calendar (`.ics`) feed
- One JSON config file per clinic, validated at startup: a clinic marked `live` won't start with placeholders left in

## Run it

```bash
npm test            # 20 tests (Node's built-in test runner)
npm run eval        # 41 safety and routing cases
npm run chat        # talk to the demo clinic in your terminal
cp .env.example .env && npm start
```

Or with Docker:

```bash
docker build -t clinic-ai .
docker run -d -p 3000:3000 -v clinic-data:/app/data --env-file .env clinic-ai
```

## Project layout

| Path | Purpose |
| --- | --- |
| `src/assistant.js` | Conversation flow |
| `src/safety.js` | Emergency and medical-question rules |
| `src/knowledge.js`, `src/llm.js` | FAQ retrieval and the LLM interface |
| `src/calendar.js`, `src/store.js`, `src/time.js` | Slots, timezone handling and SQLite storage |
| `src/channels/whatsapp.js`, `src/server.js` | WhatsApp channel and HTTP endpoints |
| `src/scheduler.js`, `src/report.js`, `src/ics.js` | Reminders, monthly report and calendar feed |
| `config/tenants/` | One JSON file per clinic (`_template.json` to copy, `demo-dental.json` as an example) |
| `eval/` | Safety and routing evaluation cases |
| `docs/setup-guide.md` | Setup, WhatsApp configuration, hosting and known limits |

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /health` | Health check |
| `GET/POST /webhook/whatsapp` | WhatsApp webhook |
| `POST /webhook/<clinic>` | Website chat (header `x-api-key`) |
| `GET /calendar/<clinic>.ics?key=` | Calendar feed |
| `/admin/<clinic>/pause`, `resume`, `report`, `appointments` | Admin actions (Bearer token) |

## Known limits

- One provider or chair per clinic
- Calendar sync is export-only (`.ics`); two-way sync with Google Calendar or practice software is planned
- Built-in safety patterns are English; other languages need clinic-specific patterns
- Single instance (rate limiter and scheduler are in-process)

---

Built by [Mostafa Zedan](https://github.com/mostafa00zedan).
