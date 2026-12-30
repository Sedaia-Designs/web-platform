<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->

## Running Nx Commands

- Run Nx commands with `npx` (for example, `npx nx build` or `npx nx run ui:test`). Do not use `pnpm` to run Nx commands.
- This rule overrides any package-manager guidance in the Nx-managed section above.

## Documentation

- `docs/` is for official repository documentation: lasting guides and references about the repository that don't belong to one app. App documentation lives in each app's README, and the public documentation site is `frontends/docs`.
- `.scratchbook/` is for temporary, quick working documentation, such as plans, specs, todo logs, and investigation notes. Keep active documents in its root and move finished or superseded ones to `.scratchbook/archive/`.
- Write new documents in Markdown. See `CONTRIBUTING.md`.

## Database Migrations

- Change the schema by editing the pending migration in place, not by adding a numbered file. Nothing is pending now: `016_admin_panel.sql` reached production on 2026-12-28, so the next schema change starts `database/017_<name>.sql`, and later changes edit that file until production applies it. A file counts as applied only once it is in production's ledger (`productionLedger` in `database/production-ledger.mjs`); the local container having run it doesn't count.
- Add a new numbered file only when nothing is pending, or for a statement that can't run in the same transaction as the pending file. See "Editing or adding a migration" in `database/README.md`.
- After editing a pending migration, rebuild the local container with the `reset-dev-db` skill.

## Public Assets

- All fonts, images, and other public assets must be stored locally in the project that uses them or served from a CDN on `sedaia-designs.org`, `sakura-sedaia.com`, or their subdomains.
- Do not load public assets at runtime from any other external domain, including Google Fonts stylesheets and font CDNs. Upstream sources may be used to download assets into the project; preserve their required licenses and attribution locally.
- Exception: a marketplace's official embed (such as the JetBrains Marketplace `mp-widget.js` install widget) may be loaded from that marketplace, because it shows the marketplace's own data. The exception covers only the embed's script and frames, loaded by the component that shows it; allow its origins in the site's CSP, and don't take images, fonts or styles from the marketplace.
- When adding or updating fonts, use the `add-project-font` skill and follow the project's existing font storage and stylesheet conventions.

## Claude Code Configuration

- Store project skills in `.claude/skills/<name>/SKILL.md`, with supporting resources alongside it. Put skills that apply to a single app in that app's own `.claude/skills/` directory (for example `frontends/portfolio-svelte/.claude/skills/`), and its instructions in a nested `CLAUDE.md`.
- Nx skills, agents, and the Nx MCP server come from the `nx@nx-claude-plugins` plugin enabled in `.claude/settings.json`. Do not copy them into the repository.
- Declare shared project MCP servers in `.mcp.json` and enable them in `.claude/settings.json`.
- For Svelte or SvelteKit work, use the `svelte-docs` skill to check the official documentation before writing or reviewing code.

## Git Guidelines

### Staging

- Inspect `git status` and the relevant diffs before staging anything.
- Stage only files that belong to the requested change; never include unrelated user work or generated files.
- Prefer explicit file paths over `git add .` or `git add -A`.
- Review the staged diff with `git diff --staged` before committing.
- Do not discard, overwrite, reset, or otherwise alter existing user changes to produce a clean working tree.

### Commits

- Create a commit only when the user explicitly requests one.
- Exception: when working through an audit, ticket, or issue list, commit each item as soon as it is resolved and verified, without waiting to be asked. Keep one commit per item, and do not start the next item until the previous one is committed.
- Keep each commit focused on one cohesive change and ensure its staged contents match its description.
- Use the required format `[Type: module]: Description`.
- Use a short, meaningful module name identifying the affected area, such as `ktor`, `solidjs`, `gradle`, `docs`, or `git`.
- The module may be omitted when the change spans the entire repository, has no meaningful single module, or including it would prevent the message from meeting the length limit. The resulting format is `[Type]: Description`.
- Use an appropriate, consistently capitalized type such as `Add`, `Fix`, `Update`, `Refactor`, `Test`, `Docs`, `Build`, or `Chore`.
- Write the description in the imperative mood, start it with a capital letter, and do not end it with a period.
- Limit the complete commit message to 150 characters, including the prefix, spaces, and punctuation.
- Add an AI trailer only to commits containing changes the AI wrote. When the user and Claude both wrote code in the commit, use `Assisted-by: <model name> <noreply address>`. When Claude wrote all of the commit's changes, use `Generated-by: <model name> <noreply address>`. Never use `Co-Authored-By` or `Generated with`. The user often asks for batch commits of their own work; commit code the AI did not write or edit, including formatter output, under the user alone with no trailer. Split commits by authorship, and if the user has since replaced an AI edit, treat that code as the user's.
- Do not amend, squash, rebase, rewrite, or otherwise modify existing commits on a working branch unless the user explicitly requests it.
- When the user authorizes merging a pull request, use a merge method permitted by the repository rules. A GitHub rebase merge may create new commits on the target branch without rewriting or force-pushing the source branch; this does not require separate rewrite authorization.

Examples:

```text
[Add: solidjs]: Configure the frontend development proxy
[Fix: gradle]: Run pnpm installs in a non-interactive environment
[Docs]: Explain the production build workflow
```

### Pull requests

- End a pull request description with `🤖 Assisted by [Claude Code](https://claude.com/claude-code)`, never `Generated with`. The user writes and directs the work, and Claude Code assists.

### Pushing

- Push only when the user explicitly requests it.
- Before pushing, verify the current branch, configured remote, intended upstream, and commits that will be sent.
- Use a normal push by default; never force-push unless the user explicitly requests it and the exact target has been verified.
- Report the destination remote and branch after a successful push, or clearly report any failure without repeatedly retrying unsafe alternatives.
