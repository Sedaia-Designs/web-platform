<script lang="ts">
    // Markdown from the release catalog (changelogs and release notes), rendered by @sedaia/lib as
    // the admin panel's preview renders it. renderMarkdown escapes raw HTML and drops dangerous link
    // protocols, so its output is safe to insert.
    import { renderMarkdown } from '@sedaia/lib';

    let { text }: { text: string } = $props();

    const html = $derived(renderMarkdown(text));
</script>

<div class="markdown">
    <!-- eslint-disable-next-line svelte/no-at-html-tags -- renderMarkdown's output is sanitized -->
    {@html html}
</div>

<style lang="scss">
    .markdown {
        color: var(--color-text-1);

        :global(p),
        :global(ul),
        :global(ol) {
            margin: 0 0 0.75rem;
        }

        :global(ul),
        :global(ol) {
            padding-inline-start: 1.25rem;
        }

        :global(li::marker) {
            color: var(--color-accent-0);
        }

        :global(li + li) {
            margin-top: 0.25rem;
        }

        :global(:is(h1, h2, h3, h4, h5, h6)) {
            margin: 1rem 0 0.5rem;
            color: var(--color-text-0);
            font-size: var(--text-base);
        }

        > :global(:last-child) {
            margin-bottom: 0;
        }
    }
</style>
