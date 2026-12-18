# Infra

Local development stack. Production (maybe Kubernetes) will come later. Until then, production is built by the root `Dockerfile` (see `docs/WHITE_LABEL.md`).

## Start

From the repo root:

```sh
docker compose -f infra/docker-compose.dev.yml watch
```

The first start takes about five minutes: the image installs the dependencies, then the `setup` service creates the database. Later starts take about a minute.

Open http://localhost:5001 and sign in with a demo account (password `test123`):

| Role | Email |
|---|---|
| Manager | manager@suzali.com |
| SDR | sdr@suzali.com |
| Client | client@techcorp.com |

The first visit to each page is slow (15 to 30 seconds) because Next compiles it on request. After that it loads in well under a second.

Ctrl+C stops `watch` but leaves the containers running. To stop them:

```sh
docker compose -f infra/docker-compose.dev.yml down        # keeps the data
docker compose -f infra/docker-compose.dev.yml down -v     # deletes the database and files too
```

## What runs

| Service | Address on your machine | Notes |
|---|---|---|
| `app` | http://localhost:5001 | `next dev`, hot reload |
| `postgres` | `localhost:5442`, user `crm`, password `crm`, database `crm` | Postgres 17 |
| `minio` | API `localhost:9110`, console http://localhost:9111 (`crm-dev` / `crm-dev-secret`) | The bucket is created on the first upload |
| `setup` | none | Runs once on each start, then exits |
| `agent` | none | Optional, see below |
| `redis` | none | Optional, see below |

The ports differ from the usual defaults (5000, 5432, 9000) so the stack can run next to other projects that already use them. To change them, set `CRM_PORT`, `POSTGRES_PORT`, `MINIO_PORT` or `MINIO_CONSOLE_PORT` in your shell or in a `infra/.env` file.

`setup` runs `prisma/migrate-instance.ts` (the production migration script), then `prisma/seed-instance.ts`. On an empty database it also runs the demo seed `prisma/seed.ts`.

## Hot reload

The source is copied into the container by `docker compose watch`; it is not mounted from your disk. On Windows (Docker Desktop with WSL 2), a bind mount took over a minute to read the source once, delivered no file-change events, and returned I/O errors when Next read many files at once.

| You change | What happens |
|---|---|
| Any source file | Synced in 1 to 5 seconds. Next recompiles and the open page updates on its own. In tests the change showed 4 to 5 seconds after saving, once 20 seconds. |
| `package.json`, `package-lock.json` or `prisma/schema.prisma` | The image is rebuilt and `app` is restarted. `setup` runs again and applies the schema change. Takes about a minute. |
| A deleted or renamed file | **Not synced** with Docker Compose 2.24.3, the version this was tested with. The old file stays in the container. Stop `watch` and start it again, which rebuilds from your disk. A newer Docker Desktop may sync deletions; this was not tested. |

Files listed in the root `.dockerignore` (such as `docs`, `.env` and `node_modules`) are never synced.

### Schema changes

The dev database follows `schema.prisma` through the production script, which runs `prisma migrate deploy`. A model change therefore needs a migration in `prisma/migrations`, just as in production.

`prisma migrate dev` does not work on this repo: it replays the migration history into a scratch database, and that history cannot build an empty database (error P3006). Generate the SQL by comparing the dev database with your edited schema instead:

```sh
docker compose -f infra/docker-compose.dev.yml exec app sh -c 'npx prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script'
```

Save the output as `prisma/migrations/<timestamp>_<name>/migration.sql` on your disk. Run it after the rebuild that saving `schema.prisma` starts: the container only gets the new schema through that rebuild, and the rebuild does not change the database. Once the migration file exists, restart `watch` and `setup` applies it. A migration that already exists when the dev database is first created is recorded as applied without being run.

## Optional services

**Agent worker** (Captain Agent, restarts when its code changes):

```sh
docker compose -f infra/docker-compose.dev.yml --profile agent watch
```

It needs `OPENAI_API_KEY` to do real work. Without it, it starts and logs `agent.not_configured`.

**Redis** is off by default, as on provisioned agencies:

```sh
REDIS_HOST=redis docker compose -f infra/docker-compose.dev.yml --profile redis watch
```

Nothing in the repo starts the BullMQ workers. With Redis on, lead intake and email sync put jobs in queues that nobody reads. With Redis off, email sync runs directly.

## Keys for third-party services

The stack starts without any key. To use OpenAI, Twilio, Gmail and the others, put their keys in a `.env` file at the repo root (git ignores it). The stack reads it if it exists. The database, auth, encryption and storage values in `docker-compose.dev.yml` always win over it, so a production `.env` cannot point the dev app at a real database.

Every secret in `docker-compose.dev.yml` is a throwaway for local use. Never reuse one anywhere else.

## Not covered yet

- Production images and deployment (Kubernetes or other).
- Provider callbacks (Twilio, Gmail push, Slack). They need a public URL such as a tunnel.
- The Console, Call Vault, Socket.IO server and OAuth relay. Each lives in its own repository.
