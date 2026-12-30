# Contributing

## External contributions

This repository doesn't accept external contributions. It's hosted on a self-hosted Forgejo server at [git.sedaia-designs.org](https://git.sedaia-designs.org/Sedaia-Designs/web-platform), which isn't set up for outside accounts, issues or pull requests. Pull requests, patches and feature requests sent another way, including through the GitHub mirror, won't be reviewed or merged.

### Reporting a security issue

Security reports are welcome. Email [security@sedaia-designs.org](mailto:security@sedaia-designs.org) with a description of the issue, the affected site, API route or project, and the steps to reproduce it. Don't open a public issue or pull request for a vulnerability, and don't post it anywhere public before it's fixed.

The rest of this guide is for the maintainers working on this repository.

## Documentation

Documentation lives in one of two places, depending on how long it's meant to last.

| Location        | What goes there                                                                                  | Examples                                                        |
| --------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `docs/`         | Official repository documentation: lasting guides and references about the repository as a whole | Architecture overviews, setup and operating guides, conventions |
| `.scratchbook/` | Temporary, quick working documentation that supports work in progress                            | Plans, specs, todo logs, investigation notes                    |

- Keep active scratchbook documents in the root of `.scratchbook/`. When one is finished or superseded, move it to `.scratchbook/archive/` rather than deleting it, so the history behind a decision stays available.
- When something in a scratchbook document becomes lasting knowledge, such as a settled convention or an operating procedure, write it up in `docs/` (or the relevant app's README) instead of leaving it in a plan.
- Documentation for a single app belongs in that app's README. The public product documentation site is `frontends/docs`.
- Write new documents in Markdown.

## Agent guidelines

AI coding agents follow `CLAUDE.md` (Claude Code) and `AGENTS.md` (OpenCode, Codex), which also cover staging, commit messages and pushing. Keep the two files in step when either changes.
