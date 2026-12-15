# Company edition: a simpler CRM for a single company

**Date:** 2026-12-08
**Status:** plan, nothing built.
**How this was made:** by reading the CRM code. The app was not run. The Console repository (`odoklein/console`) was not opened, so section 8 describes what it must do, not which files change.

---

## 1. Goal

Today the CRM is made for agencies: many clients, seven roles, a client portal, billing, staffing. We also want to sell it to a company that prospects **for itself**, with several campaigns and two roles.

- The Console creates it the same way as an agency CRM.
- A **manager** runs the campaigns, lists, team and results.
- A **commercial** calls, emails, books meetings and attends them.
- Nobody sees the word "client", a client portal or an agency screen.

Existing CRMs must not change.

## 2. Decisions

| # | Decision | Why |
|---|---|---|
| D1 | One codebase, one image, two **editions**: `AGENCY` (default) and `COMPANY` | A fork means fixing every bug twice. The Console already deploys one image to every customer. |
| D2 | The edition is a column on `InstanceLicense`, pushed by the Console | The licence already reaches the CRM, the middleware and the root layout. |
| D3 | The company is **one hidden `Client` row** with the fixed id `cowncompany` | `Mission.clientId` is required and about 416 files mention `clientId`. |
| D4 | "Campagne" on screen is a `Mission` in the database. The `Campaign` row becomes its "Script" | `Mission` already has lists, people, meeting target, mailbox and dates. |
| D5 | The commercial is the existing **`SDR`** role, labelled "Commercial" | The existing `COMMERCIAL` role is a 4-page portal without calling, and takes no paid seat. |
| D6 | Each user who takes meetings gets a linked `ClientInterlocuteur` row | Booking links, meeting assignment and meeting emails already work from that row. |
| D7 | Meetings are confirmed when they are booked | The approval step protects an agency's client. Here there is none. |

## 3. Out of scope for the first version

- Moving an existing agency CRM to the company edition.
- Several companies inside one CRM.
- A new mobile app, a deal pipeline or quotes.
- Renaming database tables or API routes.

## 4. Edition setting and server rules

**Data.** Additive migration: `InstanceLicense.edition String @default("AGENCY")`. No row or an unknown value means `AGENCY`.

**Code.**

| File | Change |
|---|---|
| `lib/license/resolve.ts` | `edition` in the types, defaults, `mergeLicense` and `validateLicenseInput` |
| `lib/license/editions.ts` (new, pure) | Which pages and API routes each edition allows, and which roles |
| `app/api/license-state/route.ts`, `lib/license/edge-state.ts` | Pass the edition to the middleware |
| `middleware.ts` | Read the licence for pages too. Today it only does so for `/api` and server actions |
| `lib/runtime-config/types.ts`, `app/layout.tsx` | Give the edition to the browser, so menus do not flash |
| `app/api/instance/license/route.ts` | Accept the edition, then create the hidden client (section 5) |
| `app/api/instance/health/route.ts` | Report the edition to the Console |

**What is blocked in `COMPANY`.**

- **Pages: allow-list.** Only the pages in section 6 open; anything else under `/manager` or `/sdr` goes to the role's home. A page added later for agencies then stays hidden by default. `/client`, `/commercial`, `/bd` and `/developer` are closed.
- **API: block-list.** Billing, payroll (`/api/hr`), BD, client portal, commercial portal, vault and playbook import. Shared routes stay open because lists, calls and email use them.
- **Roles.** User creation and editing accept only `MANAGER` and `SDR`.
- **Scheduled jobs.** `billing-month-end` is skipped.

**Limit to know.** The middleware treats the licence as "everything allowed" for about 3 seconds when it cannot read it. That is acceptable for hiding features. The rules that protect data (one client, two roles) are therefore also checked inside the routes.

**Changing edition later.** `COMPANY` to `AGENCY` is allowed: the hidden client simply becomes visible. `AGENCY` to `COMPANY` is refused with a 409 as soon as another client exists.

## 5. The hidden client

- `lib/instance/own-company.ts` (new): `ensureOwnCompany()`, safe to run twice. It creates `Client { id: "cowncompany", name: <company name from the brand> }`.
- It runs when the Console sends `edition: COMPANY`. Provisioning already sends the brand before the licence and creates the first manager last, so the order works.
- The id looks odd on purpose: the API key route only accepts ids in the `cuid` format (a "c", then lowercase letters and digits). `cowncompany` passes that check; an id with a hyphen or underscore does not.
- Server side, a missing `clientId` becomes `cowncompany` in mission creation. The browser never sends it.
- Client creation is refused in the four places that do it: `app/api/clients`, `app/api/bd/clients`, `app/api/playbook/import`, `lib/onboarding/agency-invite.ts`. The last one is reached through `/api/onboarding`, which the middleware does not cover.

**People who take meetings.** When a user is created in `COMPANY`, create a `ClientInterlocuteur` on `cowncompany` and link it with `User.interlocuteurId`, in the same transaction. The first manager gets one too. The person edits their own booking link in their settings.

> **Risk.** Deleting an interlocuteur today suspends or deletes the linked user (`lib/clients/commercial-access.ts`). In `COMPANY` that route must refuse, or a manager could delete a colleague's account by accident.

## 6. Screens

### Manager

| Menu | Page | Work |
|---|---|---|
| Accueil | `/manager/dashboard` | Reuse. Replace the links to clients and "Valider les RDV" |
| Campagnes | `/manager/missions`, `/manager/missions/[id]` | **New pages** (below) |
| Listes | `/manager/lists`, `/manager/lists/sourcing`, `/manager/exclusions` | Reuse. Hide client filters |
| Appels | `/manager/prospection`, `/manager/appels` | Reuse |
| Rendez-vous | `/manager/rdv` | Reuse without the approval queue |
| Messages | `/manager/emails`, `/manager/messages` | Reuse. Hide client filters |
| Statistiques | `/manager/analytics` | Reuse |
| Équipe | `/manager/utilisateurs` | Two roles only |
| Paramètres | `/manager/settings` | Reuse. Hide agency-only options |

Also open, without a menu entry: tasks and notifications. The AI assistant follows its own licence option.

**Campaign pages.** `/manager/missions` and `/manager/missions/[id]` only redirect into the client drawer today. In `COMPANY` they become real pages:

- **List:** name, status, people, contacts left to call, calls, meetings against target.
- **Detail:** the existing `MissionWorkspace`, hosted in a page instead of the drawer. It already takes a mission id, a tab and callbacks. Portal launch and other client controls are hidden. Tabs: Pilotage, Listes, Script, Équipe, Réglages.
- About 30 files link to `/manager/clients`. One helper, `missionHref(mission, edition)`, replaces the links that can appear in this edition.

**New campaign.** One form: name, target, pitch, script opening, channels, dates, meeting target, people. Then "add a list", which opens the existing import.

### Commercial

The five-item rail stays and loses a few pages.

| Menu | Pages |
|---|---|
| Appeler | `/sdr/action` |
| Agenda | Rappels, Mes RDV, Calendrier |
| Messages | Emails, SMS |
| Historique | Mes actions, Mes appels, Mes stats |
| Moi | Mes tâches, Réglages |

Removed: staffing planning, projects, technical support, SDR suggestions, end-of-day client report.

### Wording

One small file, `lib/edition/labels.ts`, holds the words that differ: Mission → Campagne, SDR → Commercial, Client → nothing. We change only the screens listed above. The most "client" wording is in the shared contact and action drawers, the meetings pages and the settings.

## 7. Meetings and emails

This is the part with the most behaviour to change.

| Today (agency) | Company edition |
|---|---|
| A meeting is created `PENDING`, in `booking-success` (2 places) and by default in `ActionService.createAction` | Created `CONFIRMED`, with `confirmedAt` and `confirmedById`. One helper decides for all three |
| The 24 h automatic confirmation only runs when a manager opens the meetings page | Not needed |
| Booked for the client's salesperson | Booked for the commercial by default, and can be given to a colleague |
| Email goes to the client and the salesperson, with a link to `/commercial/portal/meetings` | Email goes to the assigned person, with a link to `/sdr/meetings` |
| After the meeting, the client is asked for feedback in the portal | The commercial is asked, and answers in "Mes RDV": went well, not a fit, absent |
| An absence emails the client | No email. The meeting returns to the commercial's callbacks |

- The outcome needs a new commercial route, limited to the user's own meetings, because the manager's route accepts managers only. It also needs a new `MeetingFeedbackSource` value (additive migration).
- The wording "pour une de vos missions" must not appear in any email or notification.
- Meetings do not sync with Google or Outlook calendars in this version. The booking link creates the calendar event, as today.

## 8. Console and provisioning

1. **Creation form:** first question "Agence" or "Entreprise". "Entreprise" shows only the fields that apply.
2. **Licence call:** send `edition: "COMPANY"` with the seats and options.
3. **Fleet page:** show the edition. Allow changing from company to agency only.
4. **Script:** `licensePayload` in `scripts/provision-agency/plan.ts` sends a fixed list of fields, so `edition` must be added there and in the example file.

**Order matters.** A CRM that does not know `edition` refuses the whole licence call. Release the CRM first and create company CRMs only on that version or later. For agency CRMs, the Console should leave the field out.

## 9. Steps

Each step can be released alone and changes nothing for existing CRMs. Durations are rough estimates for one developer.

| Step | Content | Estimate |
|---|---|---|
| **1. Base** | Edition setting, page and API rules, hidden client, two roles, linked meeting person | 3 to 4 days |
| **2. Campaigns** | Menus, campaign list and page, creation form, link helper | 4 to 5 days |
| **3. Meetings** | Immediate confirmation, assignment, emails, outcome after the meeting | 3 to 4 days |
| **4. Wording** | Labels, hidden filters, settings, empty states | 2 to 3 days |
| **5. Console** | Form, licence call, fleet page, script | 2 to 3 days, to confirm after reading that repository |
| **6. Test company** | Create one from the Console, do a full day of use, fix | 2 days |

Total: about 3 to 4 weeks.

**Fix first, whatever we decide.** `createMission` in `app/actions/mission-wizard.ts` does not check who is calling it. The other two functions in that file do not either. They need a manager check before the campaign form relies on them.

## 10. Checks

**Automatic**
- Licence: no row, unknown value and `AGENCY` all behave as today.
- Every menu link of the company edition is in its allow-list, and no agency page is.
- The hidden client is created once, even when the licence is sent twice.
- A second client, or a role other than the two, is refused.
- A meeting is `CONFIRMED` in `COMPANY` and still `PENDING` in `AGENCY`, for each of the three creation paths.
- A commercial cannot record the outcome of someone else's meeting.

**By hand, on the test company**
1. Create it from the Console and open the invitation.
2. Add two commercials, then create two campaigns with one list each.
3. Call, send an email, book one meeting for yourself and one for a colleague.
4. Check who receives each email and where its links go.
5. Record an outcome and an absence.
6. Type `/manager/billing`, `/manager/clients` and `/client/portal` in the address bar: none opens.
7. Look for the word "client" on every screen of section 6.

**On an agency CRM:** book and approve a meeting, and check the client's email is unchanged.

## 11. Questions for you

Each has a default, so the work can start without an answer, except where a step is named.

| # | Question | Default | Needed before |
|---|---|---|---|
| Q1 | Does the commercial attend the meetings they book? | Yes, and they can give one to a colleague | Step 3 |
| Q2 | Can a commercial create a campaign or import a list? | No, managers only | Step 2 |
| Q3 | Does the manager also call? Managers cannot open the calling page today, and in a small company they often call. | Not in the first version | Step 2 |
| Q4 | Does a commercial see only their campaigns or all of them? | Only theirs | Step 2 |
| Q5 | Which options are in the company offer: AI assistant, call recordings, own brand? | Same options as agencies, chosen in the Console | Step 5 |
| Q6 | What is the product name for companies? | Same name | Step 5 |
