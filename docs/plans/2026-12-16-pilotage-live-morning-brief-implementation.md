# Pilotage live hero + morning brief: implementation plan (16 December 2026)

Design: `docs/plans/2026-12-16-pilotage-live-morning-brief-design.md`. Pure logic first, each with a `node:test` file run by `tsx --test`; then the reads, the routes and the UI. Nothing is run against a database; a scoped tsconfig checks types (full `tsc` runs out of memory on this PC).

## Part 1: « En direct » hero

1. **`lib/manager-pilotage/live.ts`** (pure) + `live.test.ts`
   - `presenceOf({ call, lastActionAt, sessionSeenAt, team, now })` → `on_call | active | crm_open | <existing TeamStatus>` with the precedence of the design; stuck calls (> 2 h) ignored.
   - `liveMissions(...)`: a mission is « en cours » if an SDR is in its block now or acted on it in the last 30 min; per mission SDRs now, calls 60 min, reached 60 min, RDV today.
   - `pulse(todayCounts, yesterdayCounts)`; `sortLiveTeam`.
2. **`lib/manager-pilotage/live-server.ts`**: `loadPilotageLive(now)`. Bounded reads: open `TelephonyCall` rows, today's `Action` (sdr, campaign, result, createdAt), yesterday's actions up to the same minute (counts only), `UserSession.lastSeenAt` of SDRs (max per user, last 10 min), today's blocks and absences (reuses `teamMember`), last 20 feed events (RDV, conversations ≥ 2 min from `TelephonyCall`, callbacks, human email opens from `EmailEvent`).
3. **`app/api/manager/pilotage/live/route.ts`**: `GET`, MANAGER only.
4. **`components/manager/pilotage/LiveHero.tsx`**: team strip with state chips (and the calls / expected bar from TeamLive), « Missions en cours », live feed, pulse. Polled every 15 s from `PilotageView` (its own query).
5. **`components/manager/pilotage/LandingCompact.tsx`**: compact card (projection / target, verdict, one line); « Voir la courbe et les leviers » opens the existing `LandingHero` inside.
6. **`PilotageView.tsx`**: order En direct → Brief → À décider → Atterrissage (compact) → heatmap → closers; `TeamLive.tsx` deleted (its content now lives in the hero).

## Part 2: « Brief du matin »

7. **Schema**: `ManagerMorningBrief` in `prisma/schema.prisma` + `prisma/migrations/20261216100000_manager_morning_brief/migration.sql` (hand SQL, same style as the other migrations).
8. **`lib/manager-pilotage/brief/window.ts`** (pure) + test: `briefDayFor(todayKey, holidays)` → day read, `[from, to)` in UTC ISO (Friday + weekend on Monday), French label; `isBriefTime(now)` (≥ 08:00 Paris, weekday).
9. **`brief/select.ts`** (pure) + test: keep linked calls ≥ 45 s with a transcript; order by RDV first, then length; caps (400 calls, 1.6 M chars); `batchByMission` cut by a char budget per model call; transcript rendered as `SDR:` / `PROSPECT:` lines, capped at 30,000 chars.
10. **`brief/quotes.ts`** (pure) + test: `normalize` (case, accents, spaces, punctuation) and `verifyQuote(quote, transcript)`.
11. **`brief/compile.ts`** (pure) + test: checks the mission JSON (drops bad quotes, unknown call ids, unknown SDR ids), assembles the stored `sections`, keeps only figures that code produced (`findUnverifiedNumbers`), builds the Slack text with no SDR name (any SDR name left in the model's team-level text is removed).
12. **`brief/prompts.ts`**: French system prompts and the JSON shapes for the mission read and the final write-up.
13. **`brief/model.ts`**: `briefChatJson({ model, system, user, runId })`: Chat Completions in JSON mode; tailee when `TAILEE_API_KEY` is set (forced), else OpenAI; usage returned; AI ledger entry (`pilotage.brief`); one tailee outcome per brief.
14. **`brief/collect.ts`**: per mission and per SDR figures for the day (calls, reached, RDV, callbacks, refusals), the day's RDV list, `SdrDailyFeedback` of the day, vault coverage; vault listing (`searchCalls` paged) and `getCall` with small concurrency (4).
15. **`brief/run.ts`**: `startMorningBrief({ trigger, now, actorId })` → day lock (insert RUNNING, or take over a stale/failed row, max 3 attempts; manual trigger replaces DONE) then background `runBrief(day)`: collect → read → per-mission calls → final call → compile → store DONE / EMPTY / FAILED → deliver (Slack webhook `SLACK_PILOTAGE_WEBHOOK_URL`, one in-app notification per active manager). Off switch SystemConfig `pilotage.brief.enabled`.
16. **`app/api/cron/morning-brief/route.ts`** (Bearer CRON_SECRET) + entry in `lib/instance/cron-jobs.ts`, schedule `*/15 6-9 * * 1-5`.
17. **`app/api/manager/pilotage/brief/route.ts`**: `GET ?day=` (that day, else latest, plus the list of the last 30 days), `POST` (regenerate today's brief, MANAGER).
18. **`components/manager/pilotage/MorningBrief.tsx`**: card with 3 decisions, missions (objections + quotes linked to the call in the vault player), SDR coaching, RDV at risk, vault gaps, footer (calls read / skipped, model, time); day picker; « Régénérer »; RUNNING and FAILED states.

## Part 3: checks and handover

19. `tsx --test` on the new test files; scoped tsconfig on every new or changed file.
20. Commit only these paths. Not done here: applying the migration, setting `SLACK_PILOTAGE_WEBHOOK_URL`, running the brief once against real data, looking at the page in a browser.
