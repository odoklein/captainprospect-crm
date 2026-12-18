# Allô SDR: an instance for a network of independent SDRs

**Date:** 2026-12-14
**Status:** branch `allosdr/lot-0`. Lot 0: two pieces built and tested (§3). Lot 1: the grille's data, rules and API built and tested (§6). The rest is a plan.
**Source:** the Allô SDR platform design (`allosdr/livrables/05_conception_plateforme.md`, internal) and a reading of this code. The app was not run against a database for this work.

---

## 1. Goal

Allô SDR sells **validated meetings** produced by **independent SDRs**, checked one by one by a salaried *chef de mission* before they reach the client. It runs on this engine, under its own brand, and nothing it sends out may name the engine.

The engine was built for an agency that staffs employees by the day. Allô SDR must not: no hours set by someone else, no presence tracking, no pay by the day. These are signs of an employment relationship (EU directive 2024/2831, legal review pending).

Existing instances must not change.

## 2. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | One codebase. Allô SDR is **its own instance** (own database, own `BrandSettings`), provisioned by the Console like any other | "One instance = one database = one brand" is how the engine already works. A fork means fixing every bug twice. |
| D2 | Staffing is a **license feature**, `staffing`, on by default. The Allô SDR license sets it to `false` | Features already switch whole API prefixes off in the middleware. A missing key means enabled, so no existing instance moves. |
| D3 | With `staffing` off, reads are blocked too, and the pages redirect to the role's home | With the feature off, those records must not exist, let alone be shown. |
| D4 | The engine's name is checked on the **running instance**, not only in the source | `brand:check` finds hard-coded names in the code; it cannot see a brand setting left at its default, a cookie name or a script file. |
| D5 | Legal entity: a structure attached to **Suzali Conseil** (Hichem Hammouche). Its exact form (separate company or trade name) is still to be given | Decided 2026-12-14. "Suzali" is close to the engine's name: it appears only where the law requires it (invoices, legal notices, contracts). |

## 3. Built on this branch

**`staffing` feature.**

| File | Change |
|---|---|
| `lib/license/resolve.ts` | `staffing` in `LICENSE_FEATURES` and `DEFAULT_LICENSE` (true) |
| `lib/license/gates.ts` | API gates for `/api/hr`, `/api/planning`, `/api/schedule-blocks`, `/api/sdr-absences`, `/api/sdr-allocations`, `/api/sdr-capacity`, `/api/mission-plans`, `/api/mission-month-plans`, all methods. New `PAGE_GATES`: `/manager/planning`, `/manager/rh` → `/manager/dashboard`; `/sdr/planning`, `/sdr/calendar` → `/sdr/action` |
| `middleware.ts` | For a gated page only, reads the license and redirects. Other pages do not read the license, as before |
| `lib/license/license.test.ts` | Two tests: every staffing prefix is blocked for GET and POST, neighbours (`/api/sdr/*`, `/api/missions/*`) stay open; pages redirect, `/manager/planning-other` does not |

**Invisibility check.**

| File | Change |
|---|---|
| `lib/brand/invisibility.ts` (new, pure) | Finds terms in bodies, header names and values, cookies; lists the same-origin scripts, styles, icons and manifest of an HTML page |
| `scripts/invisibility-check.ts` (new) | `npm run invisibility:check -- --url <instance> [--terms …] [--paths …] [--cookie …]`. Exit 1 on any hit or unreadable page |
| `lib/brand/invisibility.test.ts` | Six tests. Also run once against a throwaway local server: it found a name hidden in a cookie and in a script file |
| `package.json` | `invisibility:check`; `test:license` now runs both test files (16 tests) |

Checked: `npm run test:license` (16 pass), `tsc` on the changed files and what they import, `eslint` on the changed files. The full `tsc` run ran out of memory on this machine and was not completed.

## 4. Lot 0: what is left

**Code (this repository).**

1. **Console:** accept `staffing` in the license it pushes. `lib/license/resolve.ts` says the Console copies it as-is: copy it again. Until then the Allô SDR license cannot switch it off.
2. **Menus:** the planning and payroll entries still show, then redirect. Either remove `pages.planning` and `pages.hr` from the roles on the Allô SDR instance (no code), or give the browser the license features and filter `lib/navigation/config.ts`, `components/layout/SdrRail.tsx`, `components/sdr/home/QuickAccess.tsx`.
3. **Screens that still call staffing APIs** and will show an error: `components/missions/MissionPlanForm.tsx` (inside `components/drawers/ClientDrawer.tsx`) and the planning block of `app/manager/utilisateurs/[id]/page.tsx`. Hide them when the feature is off.
4. **Day-based fields** (contract days per week on the client, total days on the mission, worked days per month in onboarding): hidden in every screen and absent from every document. To list by reading the forms; not done.
5. **Compensation profile:** for an SDR of this instance, type independent, mode variable, no daily quota. Enforce on write.
6. **Role label:** `MANAGER` shows as "chef de mission". The label is not a brand setting today; to design (a label map per instance, or a brand field).
7. **Invisibility of jobs:** emails (sender, reply-to, technical headers, links), PDFs (content, author, producer), calendar invitations (organiser), call announcement and voicemail. Each needs a check that renders one sample and runs `findTerms` on it.

**Settings (on the Allô SDR instance, no code).**

- `BrandSettings`: name, product name, sender, notification and support addresses, app URL, email domains, colours, logos: all Allô SDR. `companyName`: the legal entity of D5 once its exact name is known. `companyShortName`: not "Suzali".
- License: `features.staffing = false`.
- Secrets: the telephony and AI keys found in the general configuration table move to the vault, and every use of the master password is logged.
- Then `npm run invisibility:check -- --url <allô sdr instance>` must exit 0, also with a signed-in cookie for each role.

Lot 0 is done when an outside person creates an account and sees only "Allô SDR".

## 5. Lot 1, the proof chain: first cut

In dependency order. Each one is its own plan before code.

1. **Grille**: versions, mandatory and wished criteria, exclusion reasons, acceptance by the client (who, when). A meeting is judged on the version in force on the day of the call.
2. **Sas decision**: per criterion (met, missing, contradicted), closed list of reasons, excerpt, advice, second listening by another person. The recording must be attached before a meeting can enter the sas.
3. **Meeting as an object** of its own, with date changes, replacements and its own life cycle. Today it is a call row with result "meeting booked".
4. **Feedback delay**: one-click signed link, reminders at 24 h and 48 h, "réputé tenu" at 72 h, kept apart from "tenu".
5. **Meeting account** per contract, plus set-up fee and monthly minimum on the contract; the invoice uses them.

What already exists and is reused: validation status with author and date on the call, client feedback with absence and off-target, three-scope exclusions, Factur-X invoicing, post-call proposals with evidence (base for the sas assistant).

## 6. Lot 1, step 1: the grille (built)

| File | What it does |
|---|---|
| `prisma/schema.prisma` | `Grille` (one row per version: target, change note, proposed / accepted / superseded dates, who accepted and their name that day, the client's request for changes) and `GrilleCriterion` (MANDATORY, WISHED, EXCLUSION; label, how to check it, position) |
| `prisma/migrations/20261214100000_grille` | Additive. Two partial unique indexes: one open version (DRAFT or PROPOSED) and one ACCEPTED version per mission |
| `lib/grille/rules.ts` (pure) | Cleaning a draft; what is missing before it can be proposed (a sector, a function, 3 to 6 mandatory criteria, no duplicate); who may move what; `versionInForce(versions, callDate)`; a new draft copied from the accepted version |
| `lib/grille/service.ts` | `getGrilleState` (a client never sees a draft being written, an SDR sees only the version in force), `saveDraft`, `moveGrille`. One transaction per move; accepting supersedes the previous version first |
| `app/api/missions/[id]/grille` | `GET`, `PUT` (chef de mission writes the draft); `POST …/propose`, `…/withdraw` (chef de mission), `…/accept`, `…/request-changes` (a user of the mission's client, also while the portal is in launch) |
| `lib/grille/*.test.ts` | `npm run test:grille`: 11 tests, the migration replayed on an in-process Postgres |

Checked: the tests above, `tsc` and `eslint` on these files. **Not checked:** the service and routes against a real database, and the migration against the real schema (only against stub `Mission` and `User` tables). The migration has not been applied anywhere.

**Next for the grille.**

1. Screens: a « Grille » tab on the mission for the chef de mission (edit, propose, history); a page in the client portal to read it, accept it or ask for changes; the version in force shown to the SDR next to the brief.
2. Notifications: the client is told when a version is proposed; the chef de mission when it is accepted or changes are asked for.
3. Rule 1, « no mission without a signed grille »: refuse to activate a mission, and to open the calling page, while `versionInForce(now)` is null. Only on an instance that asks for it (a license feature or instance setting, off by default), so agency instances do not change.
4. Each meeting records the grille version it is judged on (needed by the sas, step 2).

## 7. Wave 1: three agents, shared contracts

Three agents work on this branch at once, each on its own files. The contracts between them were fixed first:

| Contract | Where | Used by |
|---|---|---|
| `SasReview`, `SasAppeal`, `SasVerdict`, `SasReason`; `Action.grilleId`; `BrandSettings.roleLabels` | `prisma/schema.prisma`, migration `20261214110000_sas` (additive; both migrations replayed in order on pglite) | sas, instance |
| License feature `unsignedMissions` (default true = agency behaviour) | `lib/license/resolve.ts` | grille, sas |
| `grilleForCall`, `signedGrilleRequired`, `assertGrilleSigned` | `lib/grille/enforce.ts` | grille (mission activation), sas (booking stamps `Action.grilleId`, confirmation différée) |

| Agent | Scope |
|---|---|
| Instance | Phase 1 rest: features in the browser and menus, staffing screens hidden, day-based fields, compensation rule, role labels, brand-sourced emails / PDFs / invitations with invisibility tests |
| Grille | Manager tab, client portal page, SDR view, rule 1 on mission activation, notifications |
| Sas | Per-criterion review, closed reasons, deadlines in working days, second listening, confirmation différée, manager and SDR screens |

Wave 2, after integration: the site link (phase 3), feedback in one click and the 72 h rule, the meeting account and the invoice (rest of phase 2).
