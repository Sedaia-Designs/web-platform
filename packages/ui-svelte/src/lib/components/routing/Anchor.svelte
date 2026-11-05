<script lang="ts" module>
    const externalUrlPattern = /^(?:https?:)?\/\//i;

    /** Whether an href points to another origin (`https://…`, `http://…`, or protocol-relative `//…`). */
    export const isExternalHref = (href: string) =>
        externalUrlPattern.test(href);
</script>

<script lang="ts">
    // Port of packages/ui/src/lib/routing/anchor.tsx. Use it for every link in the app.
    //
    // Styling from a parent: Svelte scopes styles per component, so a class passed here is styled
    // with `:global(.my-class)` under one of the parent's own elements, e.g.
    // `.actions :global(.primary) { … }`. Markup passed as children stays scoped to the parent.
    // The default `.link` and `.button` looks live in #lib/styles/app.scss.
    import type { HTMLAnchorAttributes } from 'svelte/elements';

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

    const isExternal = $derived(external ?? isExternalHref(href));
    const resolvedTarget = $derived(
        target ?? (isExternal ? '_blank' : undefined),
    );
    const resolvedRel = $derived(
        rel ??
            (resolvedTarget === '_blank' ? 'noopener noreferrer' : undefined),
    );
</script>

<!-- No whitespace around the children, so none is added around inline link text -->
<!-- Callers pass the final href (external, hash, or an app route); this only renders it -->
<!-- eslint-disable svelte/no-navigation-without-resolve -->
<a
    {...rest}
    {href}
    target={resolvedTarget}
    rel={resolvedRel}
    class={[className, emboss ? 'button' : 'link']}>{@render children?.()}</a
>
<!-- eslint-enable svelte/no-navigation-without-resolve -->
