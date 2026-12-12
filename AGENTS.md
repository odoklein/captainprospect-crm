# Rules for AI coding agents

Claude Code, Cursor, Codex and other agents follow the same rules as people
(`CONTRIBUTING.md`), plus these.

- Work on a branch or in a worktree and open a pull request. Never push to `main` unless the
  person you work for tells you to in this session.
- Several agent sessions often share one checkout. Touch only the files of your task, stage by
  hunk, and check `git diff --cached` before every commit.
- Full `tsc` needs about 8 GB. On a small machine, typecheck only the files you changed with a
  scoped tsconfig, and say what was not checked.
- Run the tests of the area you changed: `npm test -- lib/<area>`.
- Never run commands against a production database or server unless asked, and read-only first.
- Never print, commit or paste secrets, connection strings or client data.
- Schema changes are Prisma migrations, never hand-run SQL.
- UI: `components/ui`, tokens, icons from `@/components/icons`; no hex colours in TSX.
- Notes, audits and plans go to `docs/` (or `work/` for scratch), never the repository root.
- Report honestly what you did not run or check.
