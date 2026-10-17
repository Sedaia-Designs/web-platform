/** Keeps the selected release shareable without changing the project route. */
export function readReleaseSelection<Branch extends string>(
    branches: readonly Branch[],
    fallback: Branch,
): { branch: Branch; version: string } {
    if (typeof window === 'undefined') return { branch: fallback, version: '' };
    const params = new URLSearchParams(window.location.search);
    const requested = params.get('branch');
    return {
        branch: branches.find((branch) => branch === requested) ?? fallback,
        version: params.get('version') ?? '',
    };
}

export function writeReleaseSelection(
    branch: string,
    version: string,
): void {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('branch', branch);
    if (version) url.searchParams.set('version', version);
    else url.searchParams.delete('version');
    if (url.href === window.location.href) return;
    window.history.pushState(null, '', url);
}
