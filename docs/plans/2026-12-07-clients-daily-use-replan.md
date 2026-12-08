# Clients — replan for daily use

**Date:** 2026-12-07
**Scope:** everything reached from the sidebar item **Clients** (manager), plus the two other places that also say "Clients".
**Status:** decided by the owner on 2026-12-07 and built in the same session (see §10). Not committed.
**How this was made:** code read only (`app/manager/clients`, `ClientDrawer`, `ClientDetailWorkspace`, `lib/navigation/config.ts`, `SectionTabs`, the abandoned plan of 2026-11-13). The running app was **not** opened and nothing was screenshotted, so every visual statement below is inferred from markup.

---

## 1. What is inside Clients today

| # | Place | How you get there | What it is | Size |
|---|---|---|---|---|
| 1 | `/manager/clients` | Sidebar › Production › Clients (tab 1) | Header (4 controls), 4 stat tiles, 4 status tabs, search, grid of cards | 668 lines (after Phase 0) |
| 2 | `ClientDrawer` | Click a card, `?client=<id>` | **7 tabs**: Aperçu, Missions, Onboarding, Accès et interlocuteurs, Activité, Avis SDR, CR & Sessions | 2 544 lines |
| 3 | `MissionWorkspace` | Drawer › Missions › a mission, `?client=&mission=&tab=` | The whole mission brief, 9 panels (général, lancement, audience, stratégies, emails, équipe, feedback, réglages) | 4 472 lines |
| 4 | `/manager/clients/[id]` | Link "ouvrir" inside the drawer (4 links), file-upload notifications, weekly-bilan e-mails | **Second, older client page**: 4 tabs (Vue d'ensemble, Missions & Prospection, Sessions & CRs, Analytics) | 4 752 lines |
| 5 | `/manager/dashboard-projet` | Sidebar › Clients (tab 2, "Dashboard projet") | Staffing per mission: who is scheduled, who is missing | 712 lines |
| 6 | `/manager/missions`, `/manager/missions/[id]` | Old links only | Redirects into 2/3 | — |
| 7 | `/manager/billing/clients` | Sidebar › Facturation › **Clients** | Billing details of the same clients | 223 lines |
| 8 | `/bd/clients`, `/bd/clients/new`, `/bd/clients/[id]` | BizDev portal › "Mes clients" | Another list of clients for another role | 1 542 lines |
| 9 | ⌘K search | Everywhere | Finds clients and missions, deep-links into 2/3 | — |

Entry to a given client takes **two clicks minimum** (sidebar, card) and a **third** to reach a mission (Missions tab, then the mission).

## 2. What is wrong for daily use (evidence in code)

1. **The page answers "how many clients?", not "who needs me today?".** The four tiles (Clients, Actifs, RDV générés, Mission fin ≤ 30j) are totals. Only the last one is actionable, and it is not clickable. The "attention" logic already exists and is tested (`lib/manager/attention.ts`) but the page does not use it.
2. **Header carries 4 controls of near-equal weight** (invite agency, refresh, import playbook, new client), plus the top bar's own refresh since `0412f407`, so the page refresh button is redundant. The view should have one primary action.
3. **Two client UIs.** The drawer (7 tabs) and the legacy page (4 tabs, 4 752 lines) show overlapping information with different tab names ("Missions" vs "Missions & Prospection", "CR & Sessions" vs "Sessions & CRs"). The legacy page still owns Analytics, the ReachInbox embed and session → project, which is why it cannot just be deleted.
4. **Seven drawer tabs is more than one person scans.** Activité, Avis SDR and CR & Sessions are three views of "what happened with this client". Onboarding is a checklist that stops mattering once finished, yet keeps a permanent tab.
5. **"Clients" exists three times** (Production › Clients, Facturation › Clients, BizDev › Mes clients). ⌘K already needs a hub label to tell them apart (`GlobalSearchModal.tsx:42`).
6. **"Dashboard projet"** says nothing about what it contains (it is mission staffing and coverage).
7. **Cards are the only view.** Fine at 10 clients, slow to scan and compare at 40. There is no sort, no "last touched", no way to see two clients' health side by side.
8. **Status menu is a hand-rolled popover** (`fixed inset-0` backdrop + absolute menu) on every card, while the project has `ContextMenu` / `Select`.

## 3. Lesson from last time

On 2026-11-13 a full document-style workspace (tree, crumb, canvas, rail) replaced this area. The owner chose on 2026-11-17 to go back to **cards + drawer** (`809a7603`). I do not know the exact reason, so this plan does **not** change that structure. It keeps cards + drawer, keeps the `?client=&mission=&tab=&espace=&page=` URL contract (bookmarks, e-mails, redirects depend on it), and ships in small steps that each leave the app working and each can be reverted alone.

## 4. Design principles (from the design skills we use)

- **One question per screen.** List: "who needs me?". Drawer: "what is the state of this client and what do I do next?". Mission: "is it running well?".
- **Group with space, not boxes.** Gap between groups ≥ 2× the gap inside a group. Fewer bordered tiles, more whitespace (`better-layout`).
- **One primary action per view; more than three secondary → a ⋯ menu.**
- **Counts are filters.** Anything that shows a number must be clickable and filter the list.
- **Hidden content gets a cue.** Overflowing tabs, truncated names (tooltip, keyboard reachable), collapsed sections.
- **Nested radius = inner radius + padding** (card inside drawer inside page), shadows for elevation, borders for structure, hover styles only on hover-capable pointers, `overscroll-behavior: contain` on the drawer (`better-ui`).
- **Status is never color alone.** Dot + word, as today.
- **Plain French labels** that say what is inside (`better-writing`).
- **Keyboard first for daily users:** `/` search, `j`/`k` move, `Enter` open, `←`/`→` previous/next client inside the drawer, `Esc` close.

## 5. Target

### 5.1 Navigation

```
Production › Clients  (hub, 3 tabs)
  ├─ Portefeuille          /manager/clients            (was "Clients")
  ├─ Staffing              /manager/dashboard-projet   (was "Dashboard projet")  ← rename only
  └─ (Facturation › Coordonnées renamed from "Clients", link from each client drawer)
```

- Renames are label-only; routes do not change.
- "Reprendre" row on top of the list: the last 3 clients/missions opened (localStorage, already the pattern in `url.ts`).
- ⌘K: unchanged, but result rows show client status and active mission.

### 5.2 Portefeuille (list)

```
Clients                                   [ Nouveau client ]  [⋯]
                                                       ⋯ = Importer un playbook · Inviter une agence

À traiter ─────────────────────────────────────────────────────────
 ● Fin de mission ≤ 30j  (3)   ● Sans mission  (1)   ● Sans portail  (4)   ● Sans session depuis 14j (2)
 (each chip filters the list; hidden when 0)

[Tous 28] [Actifs 21] [En pause 4] [Arrêtés 3]      🔍 Rechercher       [Cartes | Tableau]   Trier : Urgence ▾
```

- Remove the four stat tiles. RDV générés moves to the Tableau column and to the drawer.
- Default sort = urgency (mission ending, no session, stalled), then name.
- **Cartes** keep their content but lose the footer noise (Portail badge becomes a small icon with tooltip). One line states the *reason* a card needs attention ("fin dans 12j", "aucune session depuis 21j").
- **Tableau** (new, `DataTable` already in the kit): client, statut, mission active, fin, jours travaillés / prévus, RDV, dernier contact. Sortable. Row click opens the same drawer.
- Status change moves to `ContextMenu` (⋯ on card, right-click on row).
- Loading = skeleton cards, not a spinner; error keeps retry; empty state names the next step.

### 5.3 Client drawer

7 tabs → **4**, onboarding folds in while unfinished:

| New tab | Contains | From |
|---|---|---|
| **Aperçu** | Header (name, statut, "ouvrir en pleine page"), next action, production of the month, onboarding checklist **as a banner until 100 %**, links to billing | Aperçu + Onboarding |
| **Missions** | Mission list with state, pace, end date; "Nouvelle mission"; opening one keeps the current mission workspace | Missions |
| **Suivi** | One timeline with filter chips *Sessions · Avis SDR · Activité*; "Bilan de la semaine" button | CR & Sessions + Avis SDR + Activité |
| **Contacts & accès** | Interlocuteurs and portal users (already merged once, TC-0029) | Accès et interlocuteurs |

- Header gets previous / next client arrows (follows the list's current filter and sort) so a daily review is `→ → →`, not close-and-reopen.
- URL: `?espace=` keeps working; old values map by alias (`onboarding → apercu`, `activite|avis-sdr|sessions → suivi`) with a test, like `url.ts` already does for mission tabs.

### 5.4 One client UI, not two

- Make the drawer content a component that renders in the drawer **and** full page (`/manager/clients/[id]`).
- Port what only the legacy page has: **Analytics**, **ReachInbox embed**, **session → project** (listed as "must be ported" in `work/clients-workspace/README.md`).
- Then replace `ClientDetailWorkspace` (4 752 lines) by the shared component. Old links keep working because the route stays.

### 5.5 Mission entry

No structural change. Two cheap wins: a mission row in the drawer shows its pace verdict and next action (data already computed in `lib/missions/pulse.ts`), and the mission opens with the tab last used for that mission.

## 6. What to use

**No new library.** Everything needed is already in the repo:

| Need | Use |
|---|---|
| Layout, headers, filter chips, sections | `components/ui/PageHeader`, `Chip`, `SegmentedControl`, `Section`, `board.tsx` |
| Table view | `components/ui/DataTable` |
| Menus (status, ⋯) | `components/ui/ContextMenu`, `Select` |
| Side panel | `components/ui/Drawer` (the single BoardUI drawer) |
| Attention chips | `lib/manager/attention.ts` (+ its tests), `lib/missions/readiness.ts`, `pulse.ts` |
| Icons | `@/components/icons` only (Kubai Line) |
| Shortcuts | `Kbd` component + a small `useListKeys` hook |
| Search | existing ⌘K (`GlobalSearchModal`) |

**Process and checks**

- Design rules: `better-layout`, `better-ui`, `better-typography`, `better-writing`, `better-accessibility` (loaded from the project's skills), applied per phase with `better-interface` as the final review of each phase.
- Verification per phase: scoped `tsc` (the repo has unrelated known errors, compare with a baseline), `eslint` on touched files, the existing `tsx --test` suites, and the browser pane at **1440 / 1024 / 390 px** with the dev server, mutations not exercised.
- Tests to add: tab-alias mapping, attention chip counts, sort order.

## 7. Phases

| Phase | What | Risk | Rough size* |
|---|---|---|---|
| **0 — done** | Remove the Leexi recap block on the list (panel, loading/error lines, per-card recap badge, query). The "Nouveau client" wizard still offers Leexi as a source. | none | done |
| **1 — List** | Remove tiles; attention chips (filter); ⋯ menu; urgency sort; reason line on cards; `ContextMenu` for status; Tableau view; "Reprendre"; keyboard | low — one file + small helper | ~1–2 days |
| **2 — Drawer** | 7 → 4 tabs, onboarding banner, prev/next arrows, `?espace=` aliases + tests | medium — 2 544-line file, URLs | ~2 days |
| **3 — One client UI** | Port Analytics / ReachInbox / session → project, swap the legacy page for the shared component | medium-high — biggest file | ~3 days |
| **4 — Names and links** | "Portefeuille", "Staffing", "Coordonnées" labels; billing link in drawer; ⌘K row details | low | ~½ day |
| **5 — Mission rows** | Pace verdict + next action on mission rows; remember last tab | low | ~½–1 day |

\*My estimates, not measured.

Each phase is its own commit, can be reverted alone, and leaves `/manager/clients` working.

## 8. Decisions needed from the owner

1. Is the Tableau view wanted, or cards only? (How many clients do you manage day to day: 10, 30, 100?)
2. 4 drawer tabs as above, or keep 7 and only reorder?
3. Rename "Dashboard projet" → "Staffing" and billing "Clients" → "Coordonnées"?
4. Phase 3 (delete the legacy page) now, or leave both UIs until the drawer is settled?
5. Why was the 2026-11 workspace rolled back (too dense, too slow, too different)? Knowing this avoids redoing it in another form.

## 9. Not covered

`/bd/*` (BizDev portal) and the client portal `/client/*`: same entity, other audiences. Worth a second pass once the manager side is settled.

---

## 10. Owner decisions (2026-12-07) and what was built

**Decisions**

1. 5 to 20 clients: no table view, cards stay.
2. The drawer is where missions are managed: 4 tabs, with the structure and the UX of the drawer and of the mission workspace as the priority.
3. Renames approved: Portefeuille, Staffing, Coordonnées.
4. The legacy client page is deleted. Most effort goes to the client drawer and mission management.
5. The Notion-style workspace was rolled back because the centered scroll area did not suit the work. Everything below is full-width, app-style (sticky header, sticky tabs, one scrolling body), no document column.

**Built**

| Area | Change |
|---|---|
| List (`app/manager/clients/page.tsx`) | Stat tiles and refresh button removed; "À traiter" chips that filter (mission terminée, fin ≤ 30 j, aucun jour travaillé ce mois, sans mission, sans accès portail); sorted by urgency; previous/next client from the drawer follows the list order. |
| Drawer (`components/drawers/ClientDrawer.tsx`) | 7 tabs → 4: **Missions** (default) · **Suivi** (Sessions & CR, Appels, Avis SDR, Performance) · **Contacts & accès** · **Fiche** (onboarding on top until finished, then infos, production, engagement, ICP). Vitals strip under the header (jours travaillés du mois, RDV, appels, prochaine fin de mission, accès portail). `[` and `]` go to the previous / next client. Old `?espace=` values still resolve (`apercu`, `onboarding`, `sessions`, `activite`, `avis-sdr`). |
| Missions tab | Live missions first, finished ones folded; end date and its urgency on each row; ReachInbox campaigns of the client moved here. |
| Mission workspace | Tabs 7 → 6: **Pilotage · Bases · Stratégie & scripts · Équipe & campagnes · Avis SDR · Réglages** (the two strategy tabs share one tab with a switch Par liste / Éditeur avancé; the URL ids are unchanged). Pilotage opens on a pace banner (RDV against the target, time elapsed, the one next action, inline target field) built on `lib/missions/pulse.ts`. The "Infos mission" card that repeated the header was removed; "RDV visés" is editable in the header. |
| Legacy page | `/manager/clients/[id]` is now a redirect into the drawer (`?tab=sessions` → Suivi, `?bilan=` kept). `ClientDetailWorkspace.tsx` (4 752 lines) deleted. Session management (Leexi → CR, tasks, e-mail, session → project) lives in `components/manager/ClientSessionsWorkspace.tsx`; Performance in `components/drawers/_sections/ClientAnalyticsPanel.tsx`. |
| Names | Portefeuille, Staffing (page title too), Coordonnées (billing). |

**Not done / to check**

- Left in place, unused: the Notion-style files (`app/manager/clients/workspace.css`, `components/manager/workspace/*`, `MissionPulse`, `MissionSetupPanel`). Deleting them is a separate cleanup.
- The old page's "Missions & Prospection" tab and the interlocuteur / portal-user editing there are covered by the drawer (Missions, Contacts & accès); the "Modifier le client" modal by the Fiche tab. No feature was ported that the drawer did not already have, except Analytics, ReachInbox and sessions.
- Type-checked with a scoped tsconfig (full `tsc` runs out of memory on this PC); lint on touched files. No type error in any touched file. Lint errors left are all in code that was already there (moved verbatim from the old workspace, or at HEAD): unescaped quotes and `any`.

**Checked on screen (local demo database, built-in browser, 2026-12-07)**

- List: cards, "À traiter" chips, draft mission reads "Mission en brouillon, pas encore lancée" with the chip "Mission à lancer".
- Drawer: opens on Missions with skeleton rows while loading (no "no mission" flash) and "—" in the vitals; the four tabs render (Suivi sub-views, Performance, Contacts & accès, Fiche with onboarding).
- Mission workspace: opens from the drawer, six tabs, "RDV visés" in the header, Par liste / Éditeur avancé switch.
- `/manager/clients/<id>?tab=analytics` redirects to `?client=<id>&espace=suivi.performance`.

**Not checked on screen**

- Pilotage pace banner on an ACTIVE mission with data (the demo mission is a draft), and the inline "RDV visés" save.
- Creating / editing in Contacts & accès and Fiche; sending from Sessions & CR.
- Narrow screens.

**Found, not part of this change**

- Fiche → "Email de contact": a copy `<button>` sits inside the `InlineText` button (React hydration warning "button cannot be a descendant of button"). Same at HEAD.

## 11. Follow-up (2026-12-08): mission header and Appels

**Mission header.** The pinned bar was three rows (title, subtitle, property row) plus a 24 px strip of scrolling content showing above it, on top of the brief and readiness panels that sat above the tabs on every tab. Now:

- Only the title row stays pinned (`sticky -top-6`, flush under the drawer header). The property row (Début, Fin, RDV visés, Commercial, Canal) scrolls away with the page and comes back when you scroll up. No JS, no layout shift.
- The readiness panel and the client brief moved into the Pilotage tab. The other tabs start right under the tab bar (Stratégie & scripts gained about 300 px).

**Suivi → Appels** (`components/drawers/_sections/ClientCallsPanel.tsx`). One toolbar drives the whole view: period (7 jours / 30 jours / Tout), Mission and SDR dropdowns, result chips with counts, contact or company search, "Réinitialiser". The four KPI tiles (Appels, RDV pris, Taux de RDV, Jours avec appels) are computed from what is listed. Result chips count under the other filters. Days are newest first. `DayBlock` got `showResultFilter` (default true, so the client portal is unchanged) to drop its per-day chips here.

Limit: the API returns the 80 latest calls; the panel says so when it hits that number.

Checked on screen (Kestrel demo client, 80 calls): chip + SDR filters combine, counts follow, removable chips, the pace banner on an active mission (12 / 20 RDV, ahead of pace), scrolled header. Not checked: narrow screens, the Mission dropdown with several missions.
