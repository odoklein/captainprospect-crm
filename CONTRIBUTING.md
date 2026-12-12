# Contributing

Short rules so several people (and AI agents) can work in this repo without stepping on
each other or on customers.

## Flow

1. Branch from `main`: `feat/<short-name>`, `fix/<short-name>`, `chore/<short-name>`.
2. Keep pull requests small: one change, ideally under 400 changed lines. Split big work and
   hide unfinished parts behind a flag or an unlinked page.
3. Open a pull request. CI runs lint, typecheck and every test (`.github/workflows/checks.yml`).
4. One review before merging. The author merges once it is approved and green.
5. Customers get release tags (`v2026.12.1`), not every commit on `main`.

Hotfix: the same flow, with a reviewer on call. Pushing straight to `main` is for emergencies
and gets a pull request after the fact.

## Definition of done

- Tests for the logic you changed (`*.test.ts` next to the code; it is picked up by `npm test`).
- `npm run lint` adds no new warning, `npm run typecheck` adds no new error.
- UI change: a screenshot or short video in the pull request, checked at 1280 px and on a phone.
- Schema change: a Prisma migration (below) and a note in the PR on what it does to existing data.
- New environment variable: added to `.env.example` with a comment.

## Database changes

- Edit `prisma/schema.prisma`, then `npx prisma migrate dev --name <what_changes>`.
- Never ship a hand-run SQL file. Every agency database is upgraded by the same migrations,
  one after another, by the Console; anything outside `prisma/migrations` makes them drift.
- A migration must be safe on a live database: add columns as nullable or with a default,
  backfill in a later step, drop columns only after no deployed code reads them.

## Code

- Business logic lives in `lib/<domain>/`, not in route handlers or page components. New API
  routes validate input with zod, check the role, then call `lib/`.
- No new file over 800 lines; split the big ones you touch.
- UI uses `components/ui` and the tokens in `app/globals.css`. No hex colours or arbitrary
  Tailwind colours (`bg-[#...]`) in new code. Icons only from `@/components/icons`.
- Dates through the shared pickers (`DateInput`, `DateRangePicker`, `DateTimePicker`), never a
  native `<input type="date">`.
- Copy shown to users is in French.

## Secrets and data

- Secrets come from the secrets manager into `.env.local`; never commit them, never paste them in
  chat, tickets or pull requests.
- No production data on laptops or in fixtures. Use `prisma/seed.ts` and invented names.
- Client files (CSV imports, exports) never go into git.

## Commit messages

Imperative and specific: `Dialer: skip numbers flagged invalid`. One logical change per commit.
