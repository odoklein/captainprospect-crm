# Captain Prospect CRM (Suzalink)

A B2B outbound prospecting CRM for SDR phone teams. Agencies run missions for their own
clients: SDRs call and email prospects, managers steer missions and billing, clients follow
results in their portal. One codebase is sold white-label: every agency gets the same image,
its own database and its own brand.

## The product in one minute

| Area | Path | Who uses it |
| --- | --- | --- |
| Manager | `app/manager` | Agency managers: clients, missions, lists, planning, billing, stats |
| SDR | `app/sdr` | Callers: queue, cockpit, agenda, callbacks, daily report |
| Client portal | `app/client` | The agency's customers: meetings, results, reports |
| Commercial / BD | `app/commercial`, `app/bd` | The client's sales people and business developers |
| Developer | `app/developer` | Internal tools, API keys |
| API | `app/api` (656 routes), `docs/API_V1.md` | The UI, integrations, the public v1 API |

Roles are enforced in `middleware.ts` and in each API route.

## Stack

Next.js 16 (App Router) and React 19, TypeScript, Tailwind 4, Prisma 6 on PostgreSQL,
NextAuth, Redis and BullMQ for background workers, Sentry. Telephony through Kavkom, Allo and
Twilio; AI through OpenAI-compatible gateways. Tests use `node:test` through `tsx`, with
PGlite for SQL tests.

## Run it locally

Requirements: Node 20, Docker Desktop, Git.

```bash
npm ci
cp .env.example .env.local      # then fill NEXTAUTH_SECRET and ENCRYPTION_KEY
npm run setup                   # starts Postgres + Redis, builds the schema, seeds demo data
npm run dev                     # http://localhost:5000
```

The seed creates demo users with the password `test123` (see `prisma/seed.ts`). Never copy
production data to a laptop: it is our clients' prospect data and falls under GDPR.

## Everyday commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 5000 |
| `npm test` | Every test file (`npm test -- lib/dialer` for one area) |
| `npm run test:<area>` | One feature's tests, as listed in `package.json` |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, whole project (needs about 8 GB of memory) |
| `npx prisma migrate dev --name <change>` | New migration after editing `prisma/schema.prisma` |

## Repository map

| Folder | Holds |
| --- | --- |
| `app/` | Pages and API routes, one folder per portal |
| `components/` | React components; `components/ui` is the design system |
| `lib/` | Business logic, one folder per domain (`lib/dialer`, `lib/billing`...) |
| `prisma/` | Schema, migrations, seeds; `prisma/legacy-sql` holds old hand-run SQL |
| `worker/`, `workers/` | Background workers (agent, enrichment, messaging) |
| `brand/` | Default brand; agencies override it in their database |
| `scripts/` | Maintenance and provisioning scripts; `scripts/legacy` holds old one-offs |
| `docs/` | Guides and plans; `docs/archive` holds old notes kept for history |
| `suzalink-site/`, `tutorials/` | Separate projects (marketing site, tutorial videos) with their own toolchains |
| `work/` | Scratch space for working files; nothing in the app depends on it |

## How it ships

1. A push to `main` runs `.github/workflows/image.yml`: tests, then three images to GHCR
   (runtime, migrate, agent worker), tagged with the commit.
2. Each agency is upgraded in turn by the Console (control plane, separate repository): backup,
   then the migrate image against that agency's database, then the new runtime image.
3. Agencies run on Dokploy. Details: `docs/PROVISION_AGENCY.md`, `docs/WHITE_LABEL.md`,
   `docs/DEPLOY_ALL_CRMS_HANDOFF.md`.

The runtime image never migrates on start. A schema change is a Prisma migration in
`prisma/migrations`, never a hand-run SQL file.

## Contributing

Read `CONTRIBUTING.md` before your first pull request. AI coding agents follow `AGENTS.md`.

## Key documents

- `docs/system-overview.md`: every portal, page by page, down to the APIs
- `docs/WHITE_LABEL.md`: one image, many agencies
- `docs/PROVISION_AGENCY.md`: creating a new agency instance
- `prisma/README.md`: migrations and seeds
- `brand/README.md`: brand settings
