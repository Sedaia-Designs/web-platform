# Repository docs

Notes about operating and planning the platform. They don't belong to any one app; app documentation lives in each app's README, and the public documentation site is `apps/docs`.

| Path                                                                                         | What it is                                                                        |
| -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`todo-log.md`](todo-log.md)                                                                 | Open frontend tasks and their status                                              |
| [`plans/cloudflare-frontend-migration-plan.md`](plans/cloudflare-frontend-migration-plan.md) | Contingency plan for moving the SvelteKit frontends to Cloudflare (not scheduled) |
| [`records/apex-rollout-2026-10-16.md`](records/apex-rollout-2026-10-16.md)                   | Release evidence and rollback targets for the 2026-10-16 production rollout       |
| [`records/sveltekit-cutover.md`](records/sveltekit-cutover.md)                               | Completed runbook for the SolidJS → SvelteKit production cutover                  |
| [`vendor/svelte/`](vendor/svelte/README.md)                                                  | Vendored Svelte and SvelteKit docs, used by the `svelte-docs` skill               |

The repo root's `READINESS_REPORT.md` tracks remaining production-readiness work.

- **`plans/`** holds work that hasn't started.
- **`records/`** holds finished work. Don't rewrite a record; add a status note instead.
