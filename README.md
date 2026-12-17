# MR Bot

WhatsApp bot that handles Medical Representative visit requests: the MR states a purpose
and (optionally) a doctor preference, the Purchase Coordinator (PC) manually curates
appointment options, the MR selects one, and the PC approves the selection before it's
confirmed. Redesigned per `docs/mr-chatbot-redesign/` from an earlier doctor-first,
MR-browses-a-slot-sheet version.

1. **Stores MR details**: a registry of Medical Representatives, keyed by WhatsApp number,
   including a visiting-card photo with OCR-extracted company/division/alternate contact.
2. **Books visits**: purpose + doctor preference → PC curates appointment options → MR
   selects → PC approves → confirmed → cancel / reschedule (reschedule keeps the original
   appointment active until the PC decides) → post-visit question and feedback.
3. **Logs everything**: every conversation and message, and one activity event per state
   change across the request / appointment / follow-up lifecycles.

## Stack

Next.js 16 (App Router), Prisma 6, SQLite (local), Tailwind 4, Zod, Tesseract.js (local
visiting-card OCR, no external vendor key).

## Run

```bash
npm install
npx prisma migrate dev     # creates prisma/dev.db
npm run dev                # http://localhost:3000
```

Copy `.env.example` to `.env` and set `API_KEY` and `DASHBOARD_PASSWORD`.

Reset the database (deletes all data): `npx prisma migrate reset`

Browse the data: `npx prisma studio`

## Data model

| Table | What it holds |
|---|---|
| `MR` | phone (unique), name, company, email, territory, designation, division/altContactPhone/altContactEmail (from visiting card), notes, active flag, source (`MANUAL` or `BOT`) |
| `VisitingCard` | a submitted card photo + OCR raw text + extracted fields + `extractionStatus` (`NEEDS_REVIEW`/`AUTO_ACCEPTED`) |
| `Conversation` | one chat session: MR, status `OPEN`/`CLOSED`, `startedAt`, `lastMessageAt`, `endedAt`, `endReason`, message count, `requestRef` |
| `Message` | every message: direction `IN`/`OUT`, actor, type, body, WhatsApp message id, delivery status, raw metadata |
| `ActivityEvent` | audit trail: time, MR, conversation, request ref, actor, event type, old state → new state, note |
| `VisitRequest` | ref `REQ-2026-0001`, purpose, doctor preference (mode + name), `requestStatus`, PC-notified/reminder/escalation times |
| `AppointmentOption` | one PC-curated candidate: doctor name, location, instructions, `scheduledAt` (freeform — no FK to Doctor/Slot) |
| `Appointment` | the MR's selection, pending then confirmed: `appointmentStatus`, selected/pending option, cancellation fields |
| `RescheduleRequest` | a reschedule round: reason, status (`PENDING_REVIEW`/`APPROVED`/`REJECTED`) — the appointment stays confirmed while pending |
| `FollowUp` | post-visit question state, one per confirmed appointment |
| `Feedback` | free-text feedback after a completed meeting |
| `Doctor`, `Slot` | the PC's own optional manual availability bookkeeping (not referenced by AppointmentOption) |
| `Staff` | Purchase Coordinators (and deputies), by WhatsApp number |
| `StaffMessage` | messages with coordinators and doctors |
| `ChatState` | which question the bot is waiting on for each number |

## Visit flow

`VisitRequest.requestStatus`: `DRAFT → SUBMITTED → OPTIONS_SENT → AWAITING_PC_APPROVAL →
CONFIRMED`, plus `ESCALATED`, `CANCELLED`, `CLOSED`. `Appointment.appointmentStatus`
(separate field, so request/appointment/follow-up progress never share one column):
`SELECTED_PENDING_APPROVAL → CONFIRMED → RESCHEDULE_REQUESTED → CANCELLED`. Every move goes
through `transitionRequest()`/`transitionAppointment()` in `src/lib/services/visit.ts`, which
check the move is allowed and log one event.

**Rep (WhatsApp)**
- First message: name → email → a visiting-card photo (OCR-extracted company/division/
  alternate contact, shown back for confirmation; one retry, then manual entry), then a
  two-option menu: *Book a Visit* / *Help*.
- Booking: purpose (free text) → doctor preference (*Name a doctor* / *Any doctor* /
  *No preference* — all three still go to the PC) → confirm → sent to the PC.
- The PC curates appointment options (via the dashboard); the bot presents them as a list.
  Selecting one does **not** confirm it — it's sent to the PC for approval.
- Once confirmed: appointment details, with *Reschedule* / *Cancel visit* buttons.
  Rescheduling asks for a reason and keeps the original appointment active while the PC
  reviews it — only a PC **rejection** cancels the original visit.
- After the appointment time: "Has your meeting been completed?" Yes (→ feedback) / No
  (→ reason, optional reschedule request).
- Commands anywhere: `BOOK`, `STATUS`, `CANCEL`, `RESCHEDULE`, `MENU`, `HELP`, `END`.

**Purchase Coordinator (WhatsApp + dashboard)**
- Gets a WhatsApp notice when a request arrives; curates `AppointmentOption`s and sends them
  from the dashboard (`/requests/:ref`). A single reminder goes out 4 wall-clock hours after
  the request reaches the PC if still un-actioned; after 24 wall-clock hours the MR is
  escalated and given the PC's number directly.
- Approves/rejects the MR's selection (dashboard buttons, or WhatsApp `APPROVE REQ-…` /
  `REJECT REQ-…`) — approval confirms the appointment.
- Approves/rejects reschedule requests from the dashboard's reschedule panel.

**Staff and doctor replies**: coordinators only get answers to actions and commands;
anything else they send ("ok", "thanks") is logged without a reply. Doctors only receive
FYIs: whatever they send is logged and never answered.

Timed rules run every minute in the server (`src/instrumentation.ts`); set
`BOT_SCHEDULER=false` and call `POST /api/cron/tick` from a cron job instead. Rule values are
in `.env` (see `.env.example`). Message wording is in `src/lib/messages.ts`.

### Conversation lifecycle

- **Start:** the first message logged for an MR with no open conversation starts one
  (`CONVERSATION_STARTED` event).
- **End:** one of three ways:
  - the bot calls `POST /api/conversations/:id/end` with a reason (`COMPLETED`,
    `REJECTED`, `ESCALATED`, `CANCELLED`, …)
  - an admin ends it from the dashboard
  - it goes idle for `CONVERSATION_IDLE_MINUTES` (default 24h). It is then closed as
    `IDLE_TIMEOUT` when the next message arrives, or by the `close-idle` sweep.
- Messages from unknown numbers auto-create an MR (`source = BOT`) so nothing is lost.
- Webhook retries are de-duplicated by `waMessageId`.

## API

All `/api/*` routes require the header `x-api-key: <API_KEY>`.

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/messages` | **Log a message** (main endpoint for the bot) |
| `GET` | `/api/mrs?q=&phone=&active=` | List / search MRs |
| `POST` | `/api/mrs` | Create an MR |
| `GET` | `/api/mrs/:id` | MR with recent conversations |
| `PATCH` | `/api/mrs/:id` | Update an MR (`isActive: false` to deactivate; MRs are never deleted) |
| `GET` | `/api/conversations?mrId=&phone=&status=&from=&to=` | List conversations |
| `GET` | `/api/conversations/:id` | Full transcript + events |
| `POST` | `/api/conversations/:id/end` | End a conversation `{ reason, note?, actor? }` |
| `POST` | `/api/conversations/close-idle` | Close idle conversations (run from cron) |
| `POST` | `/api/cron/tick` | Run reminders, escalations, post-visit questions, no-shows now |
| `GET` | `/api/events?mrId=&conversationId=&requestRef=&eventType=&actor=` | Activity log |
| `POST` | `/api/events` | Record a custom event (approval, reminder, escalation, …) |

List endpoints accept `limit` (max 200) and `offset`.

### Logging a message

```bash
curl -X POST http://localhost:3000/api/messages \
  -H "x-api-key: change-me" -H "content-type: application/json" \
  -d '{
    "phone": "919876543210",
    "direction": "IN",
    "body": "Hi, I want to book a visit",
    "waMessageId": "wamid.HBgM...",
    "profileName": "Ravi Kumar"
  }'
```

`direction`: `IN` = MR → bot, `OUT` = bot → MR. `actor` defaults to `REP` for IN and `BOT`
for OUT. Optional: `type`, `timestamp` (ISO), `metadata` (any JSON).

The response includes `mr`, `conversation`, `message`, and the flags `conversationStarted`,
`mrCreated`, `duplicate`. The bot can use `mr.isActive` to decide whether to serve the rep.

## WhatsApp (Cloud API)

| Path | Purpose |
|---|---|
| `GET /api/whatsapp/webhook` | Meta's verification handshake (checks `WHATSAPP_VERIFY_TOKEN`) |
| `POST /api/whatsapp/webhook` | Incoming messages + delivery receipts (checks `X-Hub-Signature-256` with `WHATSAPP_APP_SECRET`) |
| `POST /api/whatsapp/send` | Send a text and log it (`x-api-key` required) `{ phone, body, actor? }` |

Setup:

1. Fill the `WHATSAPP_*` values in `.env` (Meta App Dashboard → WhatsApp → API Setup; app
   secret under App settings → Basic).
2. Start the app and expose it publicly:
   `npm run dev`, then in a second terminal `npm run tunnel` (portable cloudflared in `tools/`).
   The printed `https://….trycloudflare.com` URL changes every time the tunnel restarts.
3. Meta App Dashboard → WhatsApp → Configuration → Webhook:
   Callback URL `https://<tunnel-host>/api/whatsapp/webhook`, Verify token = `WHATSAPP_VERIFY_TOKEN`.
   Then **subscribe to the `messages` field**.
4. On a test number, add your phone under "To" (allowed recipients) in API Setup.
5. Send a message to the test number from WhatsApp.

The bot lives in `src/lib/bot/` (`index.ts` routes staff vs. rep, `rep.ts`, `staff.ts`).
Set `BOT_AUTO_REPLY=false` to only log. The dashboard conversation page has a
**Reply via WhatsApp** box.

Notes:
- A temporary access token expires after 24h.
- Free-form messages are allowed only within 24h of the recipient's last message. Staff and
  doctors must message the bot first; messages that arrive later (a pass approved days after
  the chat, the post-visit question) need approved message templates in production. Failed
  sends are logged with deliveryStatus `FAILED`.
- A test number can only message the numbers in its allowed recipients list.
- For one-phone testing, add your number as an MR and as a coordinator: approve / reject
  buttons and staff commands go to the staff side, everything else to the rep side.

## Dashboard

Gated behind a single shared password (`DASHBOARD_PASSWORD` — sign in at `/login`; see
`SECURITY_AND_AUDIT.md` for why this is a minimal option, not per-staff login).

- `/`: counts plus latest conversations and activity
- `/requests`: every visit request; open one to curate/send appointment options, approve or
  reject the MR's selection, approve/reject a reschedule, or cancel/withdraw
- `/doctors`: the PC's own optional availability bookkeeping (not tied to appointment options)
- `/staff`: Purchase Coordinators
- `/mrs`: search, add, edit, deactivate MRs; view submitted visiting cards and extracted fields
- `/conversations`: filter by MR, status, date; open a transcript
- `/conversations/:id`: WhatsApp-style transcript with lifecycle events inline; end it manually
- `/activity`: full event log with filters

Each MR page and each conversation page has a **Log a test message** box, for trying the
flow before WhatsApp is connected.

## Moving to Postgres

In `prisma/schema.prisma` set `provider = "postgresql"`, point `DATABASE_URL` at the
database, delete `prisma/migrations`, and run `npx prisma migrate dev --name init`.
