# Pilotage: live hero and the 8 a.m. morning brief (16 December 2026)

Agreed with Odo on 16 December 2026, in a brainstorm on the manager « Salle de pilotage » (`/manager/pilotage`).

## The problem

The top of Pilotage is « Atterrissage du mois » (`components/manager/pilotage/LandingHero.tsx`): a forecast of where the month lands, with levers. Managers do not use it. What they want first, on opening the page, is **what is happening right now**: who is really online, who is on a call, which missions are being worked, and what moved.

They also want a **daily report at 8 a.m.**, written by AI through tailee, that **reads the call vault transcripts in depth**, not just counts.

« En ligne » today only means « an action less than 15 min ago » (`lib/manager-pilotage/team.ts`). An SDR who has the CRM open and is reading a company sheet shows as silent. An SDR who is on a 6-minute call shows as online only because of the previous call.

## Decisions

| Question | Decision |
|---|---|
| Where the brief reaches managers | Card at the top of Pilotage, with day-by-day history, **plus** a short version on Slack at 8:00 |
| How deep the brief reads | **Every real conversation**: full transcript of every answered call with ≥ 45 s of talk, read mission by mission, then one summary. Short calls and voicemails are only counted |
| What Slack gets | **Team level only**: 3 decisions, mission highlights, RDV at risk. Per-SDR coaching stays in the CRM, for managers |
| The forecast band | **Folded lower down**: a compact card (projection / target, verdict); curve and levers open on click |
| How the brief runs | **Its own CRM cron job `morning-brief`** in the instance cron catalog (`lib/instance/cron-jobs.ts`), 08:00 Paris, Monday to Friday. First agreed as a Captain Agent playbook; changed the same day because no agent worker runs on the VPS (checked 2026-12-16: no agent service or container), and lite mode defers DIGEST runs |
| Model gateway | **Tailee whenever `TAILEE_API_KEY` is set**, even if `AI_GATEWAY` is off; OpenAI direct otherwise |
| Slack channel | A dedicated incoming webhook, `SLACK_PILOTAGE_WEBHOOK_URL`. No fallback to `SLACK_WEBHOOK_URL`, which feeds the client-facing #clients-live. (The messaging outbox does not render event content yet: it posts « Event: <type> », so it is not used.) |
| The 7:30 « Point du matin » (`digest.morning`) | Kept as it is, separate |

## A. The « En direct » hero

Replaces `LandingHero` at the top of the page. Fed by a new light endpoint, `GET /api/manager/pilotage/live`, polled every 15 s. The heavy `GET /api/manager/pilotage` stays at 60 s.

### Presence, per SDR (strongest signal wins)

| State | Signal | Source |
|---|---|---|
| **En appel** · `m:ss` | a call ringing or in conversation, not ended, started less than 2 h ago | `TelephonyCall.status` in `RINGING` / `IN_PROGRESS`, `endedAt` null (Twilio and Kavkom both write here) |
| **Actif** | an action less than 15 min ago | `Action.createdAt` (existing `LIVE_WINDOW_MS`) |
| **CRM ouvert** | a signed-in session seen less than 4 min ago | `UserSession.lastSeenAt`, refreshed at most every 2 min on every request (`lib/user-session.ts`) |
| **Inactif en créneau** · `N min` | inside a planned block, none of the above | `ScheduleBlock` (existing silence logic) |
| **Pause / Créneau à HH:MM / Terminé / Absent** | existing states | unchanged |
| **Hors ligne** | nothing | — |

A stuck call (no end after 2 h) does not count as « en appel ». `kavkom-cdr-sync` and `dialer-sweep` already close those rows.

### Content of the hero

1. **Team strip**: one chip per SDR in the states above, sorted by what needs a look first (inactive during a slot first, then on a call, active, CRM open…). A count line on top: « 4 en appel · 2 actifs · 1 CRM ouvert · 1 inactif en créneau ».
2. **Missions being worked now**: a mission is « en cours » when an SDR is in its block now, or acted on it in the last 30 min. For each: SDRs on it now, calls in the last 60 min, prospects reached, RDV today.
3. **Live feed**: the last 20 events of the day: RDV booked, a conversation over 2 min ended, callback set, email opened. Each with SDR, company, time, and a link (contact or call).
4. **Pulse of the day**: calls, reached and RDV so far, against yesterday at the same minute.

« L'équipe en direct » (`TeamLive.tsx`) repeats this and is removed; its per-SDR pace bar (calls / expected) moves into the hero's SDR chip details.

### New page order

En direct → Brief du matin → À décider maintenant → Atterrissage (compact, opens on click) → pitch heatmap → closers.

## B. The « Brief du matin »

### Schedule and window

- Cron catalog job `morning-brief`, schedule `*/15 6-9 * * 1-5` (UTC). It acts only from 08:00 Paris, so it is right in winter and summer time, and later ticks retry a failed day.
- **One row per day is the lock**: the tick inserts the day's `ManagerMorningBrief` row as RUNNING (unique `day`); a second tick finds it and does nothing. The work then runs in the background inside the CRM process and the request returns at once. A RUNNING row not updated for 20 min is stale: the next tick takes it over (at most 3 attempts).
- It reads **the previous working day** (Paris), skipping weekends and global `PlanningHoliday`. On Monday it reads Friday **plus** any weekend calls.
- A manager can press « Régénérer » in Pilotage: same start, the day's row is replaced.
- Off switch: SystemConfig `pilotage.brief.enabled` = `false`.

### Pipeline

1. **Collect (code only, no model).** For the day, per active mission: calls, reached, RDV, callbacks, refusals (same families as Pilotage, `lib/manager-pilotage/dictionary.ts`); SDR « Retour journée » (`SdrDailyFeedback`); vault coverage per SDR (`vaultReader.coverage`). Every number in the brief comes from here.
2. **Read the vault.** `vaultReader.searchCalls({ from, to, hasTranscript: true })`, all pages, then keep calls with `durationSec ≥ 45` and a CRM link. `getCall(id)` for each: full transcript, segments by speaker, link (mission, action, result). Each transcript is capped at 30,000 characters, like the MCP.
3. **Read each mission.** Calls are grouped by mission and cut into batches that fit the model's context. Each batch returns **strict JSON**:
   - objections (label, how often, **verbatim quote + call id**),
   - buying signals and who said them,
   - what worked / failed in the pitch,
   - per-SDR observations (one strength, one point to fix, the call that shows it),
   - RDV at risk: a booked RDV whose transcript shows weak interest, with the quote.
4. **Check the quotes.** Code keeps a quote only if it is found in that call's transcript (normalised spaces, case and accents). Unverified quotes are dropped and counted.
5. **Write the brief.** One model call takes the checked mission results and the code figures and writes:
   - **3 décisions pour aujourd'hui** (each pointing to a mission or an SDR),
   - **per mission**: what prospects said, objections with quotes linked to their calls, what to change in the pitch,
   - **per SDR** (CRM only): one call to replay, one point to fix,
   - **RDV à risque**,
   - **trous dans le coffre**: calls the CRM logged that the vault does not hold.

   The same guard as `digest.morning`: a sentence with a figure not in the code figures (`findUnverifiedNumbers`) is dropped.
6. **Store.** New table `ManagerMorningBrief`: `day` (unique), `status` (RUNNING / DONE / FAILED / EMPTY), `sections` (JSON), `slackText`, counts (calls read, skipped, quotes dropped), tokens, cost, model, tailee run ids, `error`, `agentRunId`, `createdAt`.
7. **Deliver.**
   - The Pilotage card shows today's brief, with « Jours précédents » to read older ones.
   - Slack: one post to `SLACK_PILOTAGE_WEBHOOK_URL`, **team-level text only** (no SDR names; code removes any SDR name the model let through).
   - One in-app notification to each active manager.

### Budget

Capped by volume, not euros (we do not hold tailee's prices): at most 400 conversations and about 1.6 M characters of transcript a day (≈ 400 k tokens). Over the cap, the brief reads first the calls that ended in RDV, then the longest conversations, and says plainly how many it skipped. No silent truncation. Tokens of every model call are stored on the row and in the AI ledger (`lib/ai/ledger.ts`, surface `pilotage.brief`).

### Nothing to read

No answered call with a transcript: no model call; the row is `EMPTY` with the code figures only; Slack gets nothing.

## C. Tailee

The brief makes plain Chat Completions calls in JSON mode (`lib/manager-pilotage/brief/model.ts`), not agent turns: no tools are needed. Tailee is used whenever `TAILEE_API_KEY` is set, regardless of `AI_GATEWAY` (model renamed with `taileeModelId`, run header `TAILEE_RUN_HEADER`); without it, OpenAI direct with `OPENAI_API_KEY`. One tailee run per brief: all its model calls share the run id, and one outcome is reported at the end. Models: the assistant's standard model for the mission reads, the deep model for the final write-up (`getAssistantModelConfig`).

Known limits: tailee serves only chat completions (no transcription, no web search); the EU residency question sent to Tailee is still unanswered.

## D. Tests

- Pure functions with `node:test`: presence state, mission « en cours », working-day window (Monday, holidays), batching, quote check, the final assembly and the Slack text without SDR names.
- The day lock (insert / stale takeover) is pure SQL-free logic plus one Prisma call; tested with an injected store.
- Never run against the live database. The model and the vault are injected, as in the MCP transcript services.

## Out of scope

- Changing the Console (the cron and the worker already exist there).
- Live push (websockets): polling every 15 s is enough for now.
- Per-SDR briefs sent to the SDRs themselves.
