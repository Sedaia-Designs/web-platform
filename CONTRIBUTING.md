# Contributing

## Documentation

Documentation lives in one of two places, depending on how long it's meant to last.

| Location        | What goes there                                                                                  | Examples                                                        |
| --------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `docs/`         | Official repository documentation: lasting guides and references about the repository as a whole | Architecture overviews, setup and operating guides, conventions |
| `.scratchbook/` | Temporary, quick working documentation that supports work in progress                            | Plans, specs, todo logs, investigation notes                    |

- Keep active scratchbook documents in the root of `.scratchbook/`. When one is finished or superseded, move it to `.scratchbook/archive/` rather than deleting it, so the history behind a decision stays available.
- When something in a scratchbook document becomes lasting knowledge, such as a settled convention or an operating procedure, write it up in `docs/` (or the relevant app's README) instead of leaving it in a plan.
- Documentation for a single app belongs in that app's README. The public product documentation site is `apps/docs`.
- Write new documents in Markdown.

## Agent guidelines

AI coding agents follow `CLAUDE.md` (Claude Code) and `AGENTS.md` (OpenCode, Codex), which also cover staging, commit messages and pushing. Keep the two files in step when either changes.
