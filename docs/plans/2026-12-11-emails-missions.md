# Emails for missions: analysis and plan (2026-12-11)

Scope: how mission emails work today, and what to build for AI templates (OpenAI), per-SDR signatures, open and click tracking, the SDR send screen and the manager screens.

## 1. What the data says (production, last 90 days)

| Fact | Value |
|---|---|
| Calls ending with an email result (`ENVOIE_MAIL` 22, `MAIL_UNIQUEMENT` 5, `MAIL_DOC` 3) | **30** |
| Emails actually sent through the CRM | **2** |
| Emails with an open recorded / a click recorded | 0 / 0 |
| Active mailboxes / with a signature / with a tracking domain | 7 / 2 / 0 |
| Active missions / with a default mailbox / with linked templates | 5 / 2 / 2 |
| Email templates in total | 6 |

**The main problem is not missing features. SDRs promise emails on calls, then send them from somewhere else, or not at all.** Managers can't see these emails, tracking never runs, and nobody can tell whether the promise was kept. Everything below is meant to make sending from the CRM the fastest path.

## 2. How it works today (code)

- **Mailboxes** (`Mailbox`): Gmail/Outlook OAuth or IMAP/SMTP. A mission has one `defaultMailboxId`, and every SDR on the mission sends from it (`lib/email/permissions.ts`).
- **Sending**: `POST /api/email/quick-send` (call screen and drawers, through `components/email/QuickEmailModal.tsx`), `POST /api/email/send` (inbox), and sequences through the cron. All of them go through `lib/email/services/sending-service.ts`.
- **Templates**: `EmailTemplate` plus `MissionEmailTemplate` (an ordered list per mission). They have `{{variables}}` (`lib/email/services/template-variables.ts`). They aren't linked to call results, and they have no approval step and no stats beyond `useCount`.
- **Signature**: `Mailbox.signatureHtml` is appended server-side when the email is sent. **There is one signature per mailbox, so on a shared mission mailbox every SDR signs the same way.** The From name is `Mailbox.displayName`. The SDR doesn't see the signature in the composer.
- **AI**: `app/api/ai/mistral/email-draft` (and `email-template`, `email-recap`) already call **OpenAI `gpt-4.1-mini`** directly with `fetch`. The routes are still named "mistral", and they skip the provider layer in `lib/ai/providers` and the usage logging in `lib/ai/usage.ts`. The context sent is only the recipient's name and title, the company name and the mission name. **The model never sees the mission pitch, ICP, script, the notes of the call that just ended, the call result, transcripts or the Captain AI client memory.** So the drafts are generic.
- **Tracking**: a 1×1 pixel (`/api/email/tracking/open`) and link wrapping (`/api/email/tracking/click`). Results are stored as counters on `Email` (`openCount`, `firstOpenedAt`, `clickCount`). There's no events table.

### Tracking bugs found

1. **Click tracking never reaches the recipient.** `sending-service.ts` (around line 361) wraps links in the *stored copy* after the email is already sent. The prospect gets the raw links, so `clickCount` stays at 0 forever.
2. **Open redirect.** `/api/email/tracking/click?url=` redirects to any URL with no signature check. Anyone can use our domain for phishing links, which also hurts deliverability.
3. **Self-opens (likely).** The manager "Envoyés" view strips the pixel (`app/api/manager/emails/_lib/sent.ts` `stripTracking`). The inbox `ThreadView` renders stored HTML without stripping it, so opening your own sent email in the CRM probably counts as a prospect open.
4. **No bot filtering.** Apple Mail Privacy Protection, the Gmail image proxy and corporate link scanners (Outlook Safe Links, Mimecast) open or click automatically. Without event-level data (time after sending, user agent, IP) a real open can't be told apart from a machine.
5. **Two click code paths.** The click route looks the email up by `eid`, while `emailSendingService.recordClick` looks it up by pixel id and is unused. Sequence step stats (`totalClicked`) are never incremented from the route.
6. **No tracking domain** on any mailbox. The pixel and links point to the CRM's own domain. That's a spam signal, and it's the same domain for every client.

## 3. Target design

### A. Tracking you can trust

- A new `EmailEvent` table: `emailId, type (OPEN|CLICK|REPLY|BOUNCE), at, url?, userAgent, ipHash, isMachine, reason`.
- Wrap links **before** sending (create the `Email` row first, or carry a token based on the pixel id). Click URLs are signed with HMAC (`eid`, `url`, `sig`). If the signature is wrong, there's no redirect.
- Machine rules: an event less than ~15 s after sending, a known scanner or proxy user agent, or several links clicked within the same second all count as `isMachine`. The UI shows three levels:
  - **Envoyé**
  - **Ouvert probable**: a human-looking open
  - **Engagé**: a human click or a reply (replies are already found by sync)
- Strip pixel and click wrappers whenever we render our own emails (inbox, timeline, client portal).
- A per-mission switch "Suivi des ouvertures" (some clients will refuse). Before turning it on for everyone, check the current CNIL position on tracking pixels in prospecting emails.
- A tracking domain per client (CNAME `track.client.com`), with a check button in the mailbox settings.

### B. Smart signatures per SDR

- `MissionSenderProfile (missionId, userId, displayName, title, phone, signatureHtml?)`, plus a **mission signature template** that the manager designs once in the client's branding: logo, colours, `{{sender.firstName}}`, `{{sender.title}}`, `{{sender.phone}}` (Kavkom line), `{{mission.clientName}}`, a booking link.
- Resolution order when sending: the SDR's own override, then the mission template filled with the SDR's profile, then the mailbox signature, then nothing.
- The From name is personal on a shared address ("Sarah — Acme"). Gmail API accepts the name in the From header. **Outlook Graph uses the mailbox display name**, so this needs a test there.
- The composer **shows** the signature (read-only, with "Modifier ma signature"). No more hidden server-side appending. The server only fills a marker, which `SIGNATURE_MARKER` already supports.
- The manager sees one line per SDR: signature complete or missing (phone, title).

### C. Smart templates written by AI (OpenAI)

1. **Mission email kit.** On the mission page, a "Générer le kit email" button. The AI reads the pitch, ICP, script, offer and the Captain AI client memory, and proposes one template per email-type call result:
   - `ENVOIE_MAIL`: information after a call
   - `MAIL_DOC`: brochure or documentation
   - `MAIL_UNIQUEMENT`: written intro for a prospect who only wants email
   - Rappel confirmation
   - RDV confirmation
   - Unanswered or voicemail follow-up

   The manager edits them and approves them. **SDRs only see approved templates.**
2. **Template ↔ result mapping.** Add `MissionEmailTemplate.triggerResult` (a call status key from the fixed catalogue). Choosing the result picks the template.
3. **Personalising at send time.** "Adapter à cet appel" rewrites the approved template using the notes the SDR just typed, the result, the contact's title and the company's sector. Guardrails:
   - keep the structure
   - no fact that isn't in the inputs
   - the mission's forbidden words
   - vous/tu set per mission
   - a maximum length

   Changed sentences are highlighted so the SDR reviews them in 2 seconds.
4. **Three subject suggestions** per email.
5. **Learning loop.** Per template and per version: sent, probable open, reply, RDV within 14 days. The manager sees the winner, and the AI suggests a new version based on the best one. A/B testing comes later.
6. **Technical work.** Move the email AI routes onto `lib/ai/providers` (the OpenAI wire already exists) with usage logging, rename them away from `mistral`, and keep one prompt module (`lib/email/ai/`) with tests on the guardrails.

### D. SDR: sending in the flow of the call

- Choosing "Envoi mail" in the `ResultPicker` opens an **inline composer in the SDR pane** (not a modal), already filled in:
  - the recipient (contact email, or the company email)
  - the template mapped to the result, adapted from the call notes
  - the visible signature
- `Ctrl+Enter` sends **and** logs the call in one action. There's a 10 s undo ("Annuler l'envoi"), and an "Envoyer à 8 h 30" option for late calls.
- Checks before sending:
  - a variable is empty (red chip "{{contact.firstName}} vide")
  - a placeholder like `[...]` is left in the text
  - a link is missing
  - the email is too long
  - the address is unsure (catch-all or bounced before)
- "Classer seulement" creates a **"Mail à envoyer"** item: a counter on the rail and an "À envoyer" queue, with a reminder at the end of the day. Nothing promised gets lost.
- After sending, the timeline shows **Envoyé → Ouvert probable → Engagé → Répondu**.
- **Call-on-open.** When a prospect opens or clicks within the hour, the SDR gets a toast: "Marie Dupont vient d'ouvrir votre mail — appeler". The SDR first screen gets a "Chauds" card sorted by the latest human engagement. This is the feature that will make SDRs *want* to send from the CRM.

### E. Manager: managing emails per mission

- An **"Emails" tab in each mission** with:
  - mailbox health
  - the template kit with stats and approval status
  - SDR signatures (complete or missing)
  - the tracking switch
  - the key indicator **"promis vs envoyés"**: email results versus emails sent within 24 h, per SDR, with the median time between call and email
- **Envoyés**: filters by mission, SDR, template and call result; a "délai après appel" column; the engagement level instead of raw open counts.
- **Approval queue**: AI-generated templates, and edits SDRs propose to them.
- The overview hub (`/manager/emails`) gets three alert lines:
  - emails promised but not sent today
  - mailboxes near their daily limit or in error
  - templates with 0 replies after 30 sends

## 4. Phases

| Phase | Content | Size |
|---|---|---|
| **P0 — fix the base** | Links wrapped before sending, signed click URLs, `EmailEvent` and machine flag, pixel stripped in the inbox, "promis vs envoyés" figure on the manager overview | 1–2 days |
| **P1 — signatures** | `MissionSenderProfile`, mission signature template, "Ma signature" settings, signature visible in the composer, personal From name (Gmail; Outlook to test) | 2 days |
| **P2 — send in the flow** | Result → template mapping, inline composer in the SDR pane, send + log in one action, undo, scheduled send, "À envoyer" queue | 3 days |
| **P3 — AI** | Mission kit generation, adapt-to-call, subject suggestions, approval, move to the provider layer | 3 days |
| **P4 — engagement** | Call-on-open alerts, "Chauds" card, "Emails" tab per mission, per-template stats | 3 days |

## 5. Open questions

1. Tracking on by default for every client, or off until the client agrees (CNIL)?
2. One shared mission mailbox per client, or one mailbox per SDR per client? Per-SDR mailboxes make signatures and the From name trivial, but cost warm-up and licences.
3. Should SDRs be allowed to edit an approved template freely before sending, or only through the "adapter à cet appel" path?
4. Should the client portal show the emails sent on its behalf with their engagement level?
