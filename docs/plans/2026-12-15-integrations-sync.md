# Integrations and syncing: from "read the calls" to two-way work (15 December 2026)

## Where we are

Every integration today goes one way: **the tool talks, the CRM listens.**

| Tool | What comes in | What goes out | How |
|---|---|---|---|
| Allo | calls, transcripts, recordings | nothing | vault polls each line every 2 min, webhook to CRM |
| Kavkom | CDRs, recordings | « Appeler » (click-to-call) | CRM reads cdr/list (the webhook was never set in Kavkom) |
| Twilio | calls, recordings | calls from the browser, parallel dialer | our own database |
| Onoff | calls | nothing | webhook |
| Leexi, Modjo, Claap… | meeting transcripts | nothing | on demand, from « Nouveau client » |
| **Vitecall** (new, 15 Dec) | calls, transcripts, summaries, recordings | nothing (their API cannot write yet) | vault reads `updated_since` every 3 min |
| Google Calendar / booking links | the RDV a booking tool confirmed | nothing | booking-success parser |
| Spruce (LinkedIn) | not wired yet | not wired yet | trial |

What is missing:
- **No way to send work to a tool.** A list built in the CRM must be exported by hand to be dialled
  in Vitecall or Allo.
- **No way to send results to the client's own tools.** RDVs, call outcomes and opt-outs stay in our
  CRM. The client copies them into HubSpot or Pipedrive by hand, or never does.
- **Each integration has its own plumbing.** Keys, cursors, retries and "is it working?" are written
  again for every tool. Nobody can see in one place which sync is late or broken.

## The idea: the CRM is the hub, each tool is a connector

The CRM is the **record**: people, companies, missions, outcomes, RDVs and opt-outs. Each tool is
where some of the **work** happens. A connector moves things in three directions:

1. **Pull: work there, update here.** The SDR works in Vitecall (or Allo, Kavkom). The call, its
   outcome, its note and its transcript come back to the right contact and action. If the SDR forgot
   to log the call, the CRM still has it. Vitecall now does this as far as the vault.
2. **Push: work here, act there.** The manager builds the list and the order in the CRM. The CRM sends
   it to the dialer as a queue. It sends the RDV to the client's calendar and CRM, and the opt-out to
   every tool.
3. **Mirror: the same field in both places.** One side owns each field. The other side copies it.
   For example: the CRM owns the contact's opt-out and the mission's qualification codes. The dialer
   owns the call's duration and recording. An SDR's outcome in Vitecall becomes the CRM result,
   through a mapping set per mission.

### Building blocks (one time, used by every connector)

| Piece | What it does |
|---|---|
| `Connector` contract (`lib/connectors/<slug>`) | Says what a tool can do: `pullCalls`, `pullOutcomes`, `pushContacts`, `pushOutcome`, `pushOptOut`, `receiveWebhook`. The sync code asks what a connector can do. It never asks which tool it is. The vault's `PollableCallProvider` already works this way for calls. |
| `ExternalLink` table | `(connector, externalId) ↔ (crm entity, crm id)`, plus a hash of the last version sent or received. This is what makes every push and pull idempotent. It also answers "which Vitecall contact is this CRM contact?" |
| `SyncOutbox` table | Every push is a row: pending, sent, failed, with retries and the last error. The same pattern as `messaging-outbox` and the vault's `WebhookDelivery`. A failed push stays visible. It never disappears silently. |
| Event bus (`lib/comms/events.ts` grows) | CRM events: `call.logged`, `rdv.booked`, `rdv.status_changed`, `contact.opted_out`, `list.ready`. Connectors and client webhooks subscribe to them. |
| Identity map | Users by email (done for Vitecall: `/api/v1/vault/sdr-directory`). Contacts by phone in E.164 and by email. Missions by `list_id` ↔ CRM list. |
| Health page (Paramètres → Intégrations) | One row per connector: last success, delay, last error, items in the outbox, calls in the vault vs actions logged (`get_call_coverage` already measures this for calls). |

## Vitecall, step by step

| Step | Direction | What | Depends on | Status |
|---|---|---|---|---|
| V1 | pull | Vitecall calls go into the vault: watermark, transcripts, recordings, one line per member, mapped to the CRM user by email | a `vc_live_` key | **built 15 Dec** (vault `cc4f256`, CRM `6b6cbfdc`), never run against Vitecall |
| V2 | pull | First key: run `npm run vitecall-probe`, fix the field names in `normalize.ts` | V1 + key | to do |
| V3 | pull | **Action from the call**: a vault call that no action claims after 30 min becomes a CRM action. Its result comes from `outcome_label` → `ActionResult` (mapping per mission). Its note comes from the Vitecall note, its summary from the Vitecall summary. This is "work there, update here". | V2 | to design |
| V4 | push | **List to Vitecall**: « Envoyer vers Vitecall » on a CRM list. It creates the Vitecall list and its contacts and keeps `ExternalLink`. Today Vitecall only allows this through OAuth, with 2,000 contacts at most. | Vitecall import by key, or OAuth | blocked by Vitecall |
| V5 | push | Outcome and note written in the CRM go back to the Vitecall call | Vitecall writes ("bientôt") | blocked by Vitecall |
| V6 | pull | Vitecall webhooks replace the 3-minute poll. Polling stays as a nightly catch-up. | Vitecall webhooks ("bientôt") | blocked by Vitecall |

V3 is the step that makes the pull worth having. It also works for Allo, Kavkom and Onoff calls
with no action. The vault already knows which calls no action claims (`CrmAction.matchStatus`, coverage).

## The same pattern, other tools

**Telephony (pull is done, push is next)**
- Kavkom: set the webhook in the Kavkom portal, so the CDR arrives at once and not on the next read.
  Then put Kavkom CDRs in the vault too, so the MCP and coverage see every line in one place.
- Allo, Onoff: V3 ("action from the call") applies to them as it is.
- Opt-out push: a contact marked « ne plus contacter » is removed from every dialer queue that has
  an API (Vitecall when it allows writes, Twilio dialer at once).

**The client's own tools (push, the biggest gain for clients)**
- **Client webhooks**: in the client portal, « Recevoir nos RDV » takes a URL and a secret. The CRM
  signs and sends `rdv.booked`, `rdv.status_changed` and `call.logged` (filtered per mission). This
  works with Make, Zapier, n8n or their own code, and costs one outbox and one settings screen.
- **HubSpot / Pipedrive connectors**: OAuth, and each RDV creates or updates the company, the contact,
  the deal and the meeting in the client's CRM. Sync goes one way (ours → theirs). Only one field
  comes back: the deal stage, so « RDV transformé » fills itself.
- **Calendar**: the RDV is put in the commercial's Google or Outlook calendar. A move or a cancel in
  their calendar comes back to the RDV (the RDV lifecycle plan of 14 Dec needs this for « RDV
  validé »).

**Prospecting data (pull and push)**
- Spruce / LinkedIn: LinkedIn touches are pulled into the contact's timeline. A CRM sequence step
  pushes the contact to a Spruce campaign. Waiting for Spruce's payload.
- Enrichment (Explorium, Landbase): already pulled on demand. Next, an "enrich on import" rule per mission.

**Internal**
- Slack: events (`rdv.booked`, sync broken) posted to the agency's channel.
- MCP and API v1: already read everything. Write tools (create a task, log a call) come after the
  outbox exists, so every write leaves a trace.

## Order

1. **Now (this week)**: get a Vitecall key and run V2. Set the Kavkom webhook in their portal.
2. **Building blocks (about 1 week)**: `ExternalLink`, `SyncOutbox`, events, health page. Without
   them, each push below is built from scratch again.
3. **V3, action from the call (about 1 week)**: pays off at once for every dialer.
4. **Client webhooks (2–3 days)**: the first push, the most useful one for clients, and a test of
   the outbox.
5. **HubSpot, then Pipedrive (about 1 week each)**, then calendar sync with the RDV lifecycle work.
6. **Vitecall push (V4–V6)** as soon as Vitecall ships writes, import by key and webhooks.

## Decisions needed

1. **V3, a call with no action**: should the CRM create the action itself (result from the mapping),
   or put it in a « À qualifier » queue for the SDR? The queue is safer at first.
2. **Who owns the result** when the SDR sets one outcome in Vitecall and another in the CRM? Proposal:
   the CRM wins, Vitecall's outcome is kept in the action's history.
3. **Client webhooks and HubSpot**: offer them in every pack, or only in some? `features.*` in the
   licence already lets us switch them per pack.
4. **Vitecall relies on Twilio** (see `work/vitecall-recherche.md`): accept the dependence, or keep
   Vitecall only for clients who ask for it?

## What was not checked

- The Vitecall sync never ran against Vitecall: there is no key. The call object's field names are
  read from guessed candidates, because Vitecall's docs do not list them.
- The vault change is committed in `Desktop/call-vault` and not pushed. Both the CRM change and the
  vault change still need to be deployed. The vault needs `VITECALL_API_KEY`, `npm run seed:providers`
  and a worker restart.
