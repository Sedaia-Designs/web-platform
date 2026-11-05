<script lang="ts">
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import type { RichText } from '#lib/content/products/index.ts';

    // Renders inline content only; the caller supplies the `<p>` or `<li>` around it.
    let { text }: { text: RichText } = $props();

    const runs = $derived(typeof text === 'string' ? [text] : text);
</script>

{#each runs as run, i (i)}
    {#if typeof run === 'string'}
        {run}
    {:else if run.href}
        <Anchor href={run.href}
            >{#if run.strong}<strong>{run.text}</strong
                >{:else}{run.text}{/if}</Anchor
        >
    {:else if run.strong}
        <strong>{run.text}</strong>
    {:else}
        {run.text}
    {/if}
{/each}
