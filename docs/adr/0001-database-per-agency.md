# 1. One database and one container per agency

Date: 2026-12-12 (recording a decision made in October 2026)

## Context

The CRM is sold white-label to several agencies (Captain Prospect, Suzalink, pinglead, a demo).
Each agency's data is its clients' prospect data, under GDPR, and agencies must never see each
other's data.

## Decision

One Docker image for every agency. Each agency gets its own PostgreSQL database and its own
runtime container; there is no `tenantId` column. The brand lives in the agency's database
(`BrandSettings`), URLs and keys in its container environment. Migrations run as a separate,
one-shot `migrate` image before the new runtime takes traffic. The Console upgrades agencies one
after another.

## Consequences

- Strong isolation; exporting or deleting an agency is a database operation.
- Every migration runs once per agency, so migrations must be safe on live data and nothing may
  change a schema outside `prisma/migrations`.
- Operations scale with the number of agencies: backups, monitoring and upgrades must be
  automated per instance.
- Cross-agency reporting needs a separate pipeline.

Details: `docs/WHITE_LABEL.md`, `docs/WHITE_LABEL_PLAN.md`, `prisma/migrate-instance.ts`.
