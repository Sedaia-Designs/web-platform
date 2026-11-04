#!/usr/bin/env sh
# Re-download the official LLM-friendly Svelte and SvelteKit docs into this directory.
set -eu
cd "$(dirname "$0")"
curl -fsSL -o sveltekit-llms.txt https://svelte.dev/docs/kit/llms.txt
curl -fsSL -o svelte-llms.txt https://svelte.dev/docs/svelte/llms.txt
curl -fsSL -o LICENSE-sveltekit.md https://raw.githubusercontent.com/sveltejs/kit/main/LICENSE
curl -fsSL -o LICENSE-svelte.md https://raw.githubusercontent.com/sveltejs/svelte/main/LICENSE.md
echo "Svelte docs refreshed on $(date +%Y-%m-%d)"
