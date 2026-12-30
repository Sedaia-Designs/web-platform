---
name: svelte-docs
description: Look up official Svelte 5 and SvelteKit documentation. Use when writing, reviewing, or debugging code in frontends/business-svelte or any Svelte/SvelteKit code, or when answering questions about runes, routing, load functions, form actions, hooks, adapters, or the @sveltejs/kit API. Prefers the local copy in .agents/skills/svelte-docs/vendor and falls back to the official Svelte MCP server when it is missing.
---

# Svelte and SvelteKit documentation

Ground Svelte and SvelteKit work in the official documentation instead of memory. APIs changed significantly in Svelte 5 (runes) and SvelteKit 3, so verify syntax and behavior before relying on them.

## 1. Use the local copy first

Check whether the local documentation exists:

- `.agents/skills/svelte-docs/vendor/sveltekit-llms.txt`: SvelteKit (routing, `load`, form actions, remote functions, hooks, errors, adapters, `$app/*`, `@sveltejs/kit` reference)
- `.agents/skills/svelte-docs/vendor/svelte-llms.txt`: Svelte 5 (runes such as `$state`, `$derived`, `$effect`, `$props`, template syntax, snippets, components, `svelte/*` reference)

The files are large (about 0.5 MB each), so do not read them whole. Each documentation page starts with a top-level `# Title` heading, so locate what you need and read only that range:

```sh
grep -n '^# ' .agents/skills/svelte-docs/vendor/sveltekit-llms.txt          # list pages with line numbers
grep -n 'export const prerender' .agents/skills/svelte-docs/vendor/sveltekit-llms.txt
```

Then read the relevant section by line offset. Search both files when a topic spans Svelte and SvelteKit.

## 2. Fall back to the Svelte MCP server

If a local file is missing or unreadable, use the official Svelte MCP server (`https://mcp.svelte.dev/mcp`) when your harness has it configured:

1. Call `list-sections` to discover available documentation sections and their use cases.
2. Call `get-documentation` with every section relevant to the task.
3. When writing Svelte components, the server's `svelte-autofixer` tool can check code for issues.

If the MCP server is also unavailable, fetch `https://svelte.dev/docs/kit/llms.txt` or `https://svelte.dev/docs/svelte/llms.txt` directly and tell the user the local copy is missing. Suggest restoring it with `.agents/skills/svelte-docs/vendor/refresh.sh`.

## 3. Check the installed versions

The local copy was downloaded against the versions recorded in `.agents/skills/svelte-docs/vendor/README.md`. Compare them with `frontends/business-svelte/package.json`. If the installed major or minor version is newer, or the docs disagree with the installed type definitions in `node_modules/@sveltejs/kit/types/index.d.ts`, prefer the type definitions and the MCP server. Suggest refreshing the local copy with `.agents/skills/svelte-docs/vendor/refresh.sh`.

## Notes

- Cite the documentation page title when explaining a behavior to the user.
- Do not edit the vendored documentation files by hand. Refresh them with the script and review the diff.
