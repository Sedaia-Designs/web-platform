<script lang="ts">
    // Use it for every link in the app. The Solid counterpart is src/solid/anchor.tsx; both take their
    // `target` and `rel` defaults from src/href.ts.
    //
    // Styling from a parent: Svelte scopes styles per component, so a class passed here is styled
    // with `:global(.my-class)` under one of the parent's own elements, e.g.
    // `.actions :global(.primary) { … }`. Markup passed as children stays scoped to the parent.
    // The default `.link` and `.button` looks live in #lib/styles/app.scss.
    import type { HTMLAnchorAttributes } from 'svelte/elements';
    import { anchorTargetRel } from '#lib/href.ts';

    type Props = HTMLAnchorAttributes & {
        href: string;
        /** Override whether the destination uses external-link defaults (new tab, `noopener`). */
        external?: boolean;
        /** Render the link with the glass button style. */
        emboss?: boolean;
    };

    let {
        href,
        external,
        emboss = false,
        target,
        rel,
        class: className,
        children,
        ...rest
    }: Props = $props();

    const defaults = $derived(anchorTargetRel({ href, external, target, rel }));
</script>

<!-- No whitespace around the children, so none is added around inline link text -->
<!-- Callers pass the final href (external, hash, or an app route); this only renders it -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
    {...rest}
    {href}
    target={defaults.target}
    rel={defaults.rel}
    class={[className, emboss ? 'button' : 'link']}>{@render children?.()}</a
>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
