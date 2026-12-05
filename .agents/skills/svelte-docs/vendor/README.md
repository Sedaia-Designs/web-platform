# Svelte and SvelteKit documentation (local copy)

Offline copies of the official LLM-friendly documentation published by the Svelte team, used by the `svelte-docs` agent skill.

| File                 | Source                                    | Covers                                                                                  |
| -------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------- |
| `sveltekit-llms.txt` | <https://svelte.dev/docs/kit/llms.txt>    | SvelteKit (routing, load, form actions, hooks, adapters, `@sveltejs/kit` API reference) |
| `svelte-llms.txt`    | <https://svelte.dev/docs/svelte/llms.txt> | Svelte 5 (runes, template syntax, components, `svelte/*` API reference)                 |

- Last downloaded: 2026-11-04 (installed versions at the time: `@sveltejs/kit` 3.1.1, `svelte` ^5.57.2).
- Refresh with `.agents/skills/svelte-docs/vendor/refresh.sh`, then review the diff before committing.
- When these files are missing, agents fall back to the official Svelte MCP server (`svelte`, `https://mcp.svelte.dev/mcp`) configured in `.mcp.json`.

## License

The documentation is authored by the Svelte and SvelteKit contributors and distributed under the MIT License. See `LICENSE-sveltekit.md` (from [sveltejs/kit](https://github.com/sveltejs/kit)) and `LICENSE-svelte.md` (from [sveltejs/svelte](https://github.com/sveltejs/svelte)).
