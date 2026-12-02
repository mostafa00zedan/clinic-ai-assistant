# Setup and Operations Guide

## A. Setting up a new clinic (about 2-3 hours of work)
1. Copy `config/tenants/_template.json` to `config/tenants/<clinic-id>.json` and fill in every field. Remove all `[PLACEHOLDER]` text.
2. Set `timezone` (for example `Europe/London`), `workingHours`, `slotMinutes`, `closedDates`.
3. Set `staff.webhookUrl` (Slack incoming webhook, or an n8n/Zapier/Make webhook that sends email or SMS).
4. If the clinic's patients write in another language: translate `messages` and the FAQ, and add the language's emergency phrases to `extraEmergencyPatterns` (regular expressions). The built-in safety patterns are English only, so this step is mandatory for non-English clinics.
5. Add the clinic's real patient messages to `eval/cases.json` (with expected results) and run `npm run eval`. Do not launch below 100% on emergency and medical-question cases.
6. Set `"live": true`. The server refuses to start a live clinic with placeholders left in or without a staff webhook.
7. Set the environment variables (below), restart, and send test messages on every channel.
8. Soft launch: staff watch the alerts for 2 days before announcing it to patients.

## B. Environment variables
| Variable | Purpose |
|---|---|
| `PORT`, `DATA_DIR` | server port; folder for the SQLite database (mount as a persistent volume) |
| `ANTHROPIC_API_KEY`, `LLM_MODEL` | optional: AI phrasing of answers (otherwise answers come straight from the FAQ) |
| `WHATSAPP_APP_SECRET` | Meta app secret, used to verify webhook signatures |
| `WHATSAPP_VERIFY_TOKEN` | any long random string; used once when registering the webhook |
| `WHATSAPP_TOKEN` (or per-clinic `tokenEnv`) | WhatsApp Cloud API access token (use a system-user token that does not expire) |
| `WHATSAPP_API_VERSION` | optional; defaults to v21.0, update to a current version |
| `ADMIN_TOKEN` | long random string for the admin endpoints |
| `WEB_KEY_<CLINIC>` | API key for the website chat widget (name set by `webKeyEnv` in the clinic file) |

## C. WhatsApp setup (per clinic)
1. Create a Meta Business account for the clinic and complete business verification.
2. In the Meta developer console, add the WhatsApp product and a phone number (a number not in use on WhatsApp).
3. Put the number's Phone Number ID into the clinic file (`whatsapp.phoneNumberId`).
4. Register the webhook: callback URL `https://<your-domain>/webhook/whatsapp`, the verify token from your environment, and subscribe to `messages`.
5. Create and submit the reminder template named in `whatsapp.reminderTemplate`. Suggested body: "Hello {{1}}, this is a reminder of your appointment on {{2}} at {{3}}. Reply CANCEL or RESCHEDULE if your plans changed." Reminders are business-initiated, so they only work after the template is approved.
6. Free-form replies work only within 24 hours of the patient's last message; the assistant replies instantly so this normally isn't an issue.

## D. Hosting
- Any small VPS with Docker works: `docker build -t clinic-ai .` then `docker run -d -p 3000:3000 -v clinic-data:/app/data --env-file .env clinic-ai`.
- Put it behind HTTPS (for example Caddy or nginx with a Let's Encrypt certificate); WhatsApp requires HTTPS.
- Back up the `data/clinic.db` file daily (copy while idle, or use `sqlite3 .backup`) to storage outside the server.
- Run one instance only (the rate limiter and reminder scheduler are in-process).
- Watch `/health` with an uptime monitor and alert yourself on failure.

## E. Admin commands
```
# pause the assistant for a clinic (kill switch); messages are forwarded to staff
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://HOST/admin/<clinic-id>/pause
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" https://HOST/admin/<clinic-id>/resume
# monthly report (text + numbers)
curl -H "Authorization: Bearer $ADMIN_TOKEN" "https://HOST/admin/<clinic-id>/report?days=30"
# list appointments; mark attended / no_show so the no-show rate is tracked
curl -H "Authorization: Bearer $ADMIN_TOKEN" https://HOST/admin/<clinic-id>/appointments
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -d '{"status":"no_show"}' https://HOST/admin/<clinic-id>/appointments/<id>/status
```
**Calendar feed:** the clinic can subscribe to `https://HOST/calendar/<clinic-id>.ics?key=<icsKey>` in Google/Outlook/Apple Calendar to see every booking.

## F. How scheduling works (and its limits)
- The assistant keeps its own schedule per clinic, built from `workingHours`, `slotMinutes`, `closedDates`. The database prevents two patients getting the same slot.
- It does not read the clinic's existing calendar or practice software. To avoid clashes, give the assistant its own bookable windows (set `workingHours` to the hours the clinic wants online bookings in) and have staff add the bookings to their system from the alerts or the calendar feed.
- It models one provider/chair per clinic. Multiple dentists or rooms need a later version.
- Two-way sync with Google Calendar or practice-management software is planned for a later version.

## G. If something goes wrong
- **Wrong answer sent:** pause the clinic, correct the FAQ, add a test case, re-run the evaluation, resume, and tell the clinic what happened and what you changed.
- **Patient data incident:** pause, preserve logs, notify the clinic, and follow the data-protection law that applies.
- **WhatsApp outage:** the website channel and staff alerts continue; tell the clinic.
