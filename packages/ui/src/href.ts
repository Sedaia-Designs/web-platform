// Link helpers shared by the Svelte and Solid `Anchor` components.

const externalUrlPattern = /^(?:https?:)?\/\//i;

/** Whether an href points to another origin (`https://…`, `http://…`, or protocol-relative `//…`). */
export function isExternalHref(href: string): boolean {
    return externalUrlPattern.test(href);
}

/**
 * The `target` and `rel` both `Anchor` components give a link: external links open in a new tab, and
 * links that open in a new tab get `noopener noreferrer`. Explicit `target` and `rel` values always
 * win, so the types stay whatever each framework's attribute types allow.
 */
export function anchorTargetRel<Target, Rel>(options: {
    href: string;
    /** Override whether the destination uses external-link defaults. */
    external?: boolean;
    target?: Target;
    rel?: Rel;
}): {
    target: Target | '_blank' | undefined;
    rel: Rel | 'noopener noreferrer' | undefined;
} {
    const external = options.external ?? isExternalHref(options.href);
    const target = options.target ?? (external ? '_blank' : undefined);
    const rel =
        options.rel ??
        (target === '_blank' ? 'noopener noreferrer' : undefined);
    return { target, rel };
}
