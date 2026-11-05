<script lang="ts">
    import { parseReleaseNotes, type NoteSpan } from './release-notes.ts';

    let { text }: { text: string } = $props();

    const blocks = $derived(parseReleaseNotes(text));
</script>

{#snippet spans(list: NoteSpan[])}
    {#each list as span, i (i)}{#if span.code}<code>{span.text}</code>{:else}{span.text}{/if}{/each}
{/snippet}

{#each blocks as block, i (i)}
    {#if block.type === 'list'}
        <ul>
            {#each block.items as item, j (j)}
                <li>{@render spans(item)}</li>
            {/each}
        </ul>
    {:else}
        <p>{@render spans(block.spans)}</p>
    {/if}
{/each}

<style lang="scss">
    p,
    ul {
        margin: 0 0 0.75rem;
        color: var(--color-text-1);
    }

    ul {
        padding-inline-start: 1.25rem;

        li::marker {
            color: var(--color-accent-0);
        }

        li + li {
            margin-top: 0.25rem;
        }
    }

    code {
        padding: 0.05rem 0.35rem;
        border-radius: var(--radius-sm);
        font-family: var(--font-mono), monospace;
        font-size: 0.9em;
        color: var(--color-text-0);
        background-color: var(--color-surface-0);
    }
</style>
