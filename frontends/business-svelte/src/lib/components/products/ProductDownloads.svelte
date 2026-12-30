<script lang="ts">
    // Download panel of a product page: a release card (channel, version, build, download, facts)
    // beside the changes summary. The selection lives in `?branch=&version=&build=` so release
    // links can deep-link here.
    import { changelogSections } from '@sedaia/lib';
    import { Anchor, MarketplaceListing } from '@sedaia/ui/svelte';
    import { createResource } from '@sedaia/api/svelte';
    import { browser } from '$app/env';
    import { goto } from '$app/navigation';
    import { page } from '$app/state';
    import {
        getDownloadCatalog,
        type DownloadCatalog,
    } from '#lib/api/products.ts';
    import { analytics } from '#lib/analytics.ts';
    import Markdown from './Markdown.svelte';
    import ReleaseNotes from './ReleaseNotes.svelte';
    import type { ProductContent } from '#lib/content/products/index.ts';

    let { downloads }: { downloads: NonNullable<ProductContent['downloads']> } =
        $props();

    const REFRESH_INTERVAL_MS = 360_000;
    /** Releases with more builds than this pick them from a dropdown instead of wrapping pills */
    const MAX_BUILD_PILLS = 3;

    // The page is prerendered, so the catalog is fetched in the browser only. A failed background
    // refresh keeps showing the previously loaded catalog.
    const resource = createResource<DownloadCatalog>(
        () =>
            getDownloadCatalog(downloads.source, {
                prefixedVersions: downloads.prefixedVersions,
            }),
        { refreshInterval: REFRESH_INTERVAL_MS },
    );
    const catalog = $derived(resource.data?.channels);
    const listings = $derived(resource.data?.listings ?? []);
    const targetSoftware = $derived(
        resource.data?.targetSoftware ?? 'Requires',
    );
    const failed = $derived(
        !resource.data && !resource.loading && resource.error !== undefined,
    );

    // Search params are unavailable while prerendering, so they are read in the browser only
    const params = $derived(browser ? page.url.searchParams : null);
    const channel = $derived(
        catalog?.find((item) => item.key === params?.get('branch')) ??
            catalog?.[0],
    );
    // Links may name the version with or without its branch prefix
    const release = $derived(
        channel?.releases.find((item) =>
            [item.version, item.alias].includes(params?.get('version') ?? ''),
        ) ?? channel?.releases[0],
    );
    const latest = $derived(!!release && release === channel?.releases[0]);
    const build = $derived(
        release?.builds.find((item) => item.key === params?.get('build')) ??
            release?.builds[0],
    );
    const notes = $derived(build?.notes);
    const changelog = $derived(changelogSections(release?.changelog ?? ''));
    const hasChanges = $derived(
        !!notes ||
            !!release?.notes ||
            !!changelog.intro ||
            changelog.sections.length > 0,
    );
    const multiBuild = $derived((release?.builds.length ?? 0) > 1);

    const dateFormat = new Intl.DateTimeFormat('en-US', {
        dateStyle: 'medium',
        timeZone: 'UTC',
    });

    /** The catalog publishes `YYYY-MM-DD` dates. */
    function formatDate(value: string | null): string {
        if (!value) return 'Not listed';
        const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
        if (!iso) return value;
        return dateFormat.format(
            Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])),
        );
    }

    /** Marks a scroll container with `data-more` while content remains below, to show the fade. */
    function scrollFade(node: HTMLElement) {
        const update = () =>
            node.toggleAttribute(
                'data-more',
                node.scrollTop + node.clientHeight < node.scrollHeight - 1,
            );
        const observer = new ResizeObserver(update);
        observer.observe(node);
        // The content wrapper grows when another release is selected, without resizing the node
        if (node.firstElementChild) observer.observe(node.firstElementChild);
        node.addEventListener('scroll', update, { passive: true });
        return () => {
            observer.disconnect();
            node.removeEventListener('scroll', update);
        };
    }

    /** Selects a release (and optionally one of its builds) by rewriting the query string. */
    function select(
        branch: string,
        version: string | undefined,
        buildKey?: string,
    ) {
        const url = new URL(page.url.href);
        url.searchParams.set('branch', branch);
        if (version) url.searchParams.set('version', version);
        else url.searchParams.delete('version');
        if (buildKey) url.searchParams.set('build', buildKey);
        else url.searchParams.delete('build');
        url.hash = '';
        // Only the query changes, on a URL built from the current page, so it is already resolved
        // eslint-disable-next-line svelte/no-navigation-without-resolve
        void goto(url, { replace: true, reset: false });
    }
</script>

<section id="downloads" class="downloads" aria-labelledby="downloads-title">
    <h2 id="downloads-title">{downloads.heading}</h2>

    {#snippet channelPicker()}
        {#if catalog && catalog.length > 1}
            <div class="field">
                <span class="field-label" id="channel-label">Channel</span>
                <div class="pills" role="group" aria-labelledby="channel-label">
                    {#each catalog as item (item.key)}
                        <button
                            type="button"
                            class="pill small"
                            aria-pressed={channel?.key === item.key}
                            onclick={() =>
                                select(item.key, item.releases[0]?.version)}
                        >
                            {item.label}
                        </button>
                    {/each}
                </div>
            </div>
        {/if}
    {/snippet}

    {#if failed}
        <p class="message" role="alert">
            The download catalog could not be loaded.
            <button
                class="pill"
                type="button"
                onclick={() => void resource.refresh()}
            >
                Retry
            </button>
        </p>
    {:else if !catalog || !channel}
        <div class="body" role="status" aria-label="Loading downloads">
            <div class="release">
                <span class="skeleton bar wide" aria-hidden="true"></span>
                <span class="skeleton bar tall" aria-hidden="true"></span>
                <span class="skeleton bar" aria-hidden="true"></span>
            </div>
            <div class="notes">
                <span class="skeleton bar" aria-hidden="true"></span>
                <span class="skeleton bar short" aria-hidden="true"></span>
            </div>
        </div>
    {:else if !release}
        <div class="release empty">
            {@render channelPicker()}
            <p class="message">
                No releases are available in the {channel.label} channel yet.
            </p>
        </div>
    {:else}
        <div class="body">
            <div class="release">
                {@render channelPicker()}

                <label class="field">
                    <span class="field-label">Version</span>
                    <select
                        value={release.version}
                        onchange={(event) =>
                            select(channel.key, event.currentTarget.value)}
                    >
                        {#each channel.releases as item (item.version)}
                            <option value={item.version}>{item.version}</option>
                        {/each}
                    </select>
                </label>

                <p class="version">
                    {release.version}
                    {#if latest}<span class="badge">Latest</span>{/if}
                </p>

                {#if release.builds.length > MAX_BUILD_PILLS}
                    <label class="field">
                        <span class="field-label">Build</span>
                        <select
                            value={build?.key}
                            onchange={(event) =>
                                select(
                                    channel.key,
                                    release.version,
                                    event.currentTarget.value,
                                )}
                        >
                            {#each release.builds as item (item.key)}
                                <option value={item.key}>{item.label}</option>
                            {/each}
                        </select>
                    </label>
                {:else if multiBuild}
                    <div class="pills builds" role="group" aria-label="Build">
                        {#each release.builds as item (item.key)}
                            <button
                                type="button"
                                class="pill small"
                                aria-pressed={build?.key === item.key}
                                onclick={() =>
                                    select(
                                        channel.key,
                                        release.version,
                                        item.key,
                                    )}
                            >
                                {item.label}
                            </button>
                        {/each}
                    </div>
                {/if}

                {#if build}
                    <!-- rel="external" makes SvelteKit leave the API redirect to the browser -->
                    <Anchor
                        class="download"
                        href={build.href}
                        rel="external"
                        onclick={() =>
                            analytics.track('release.download', {
                                label: `${downloads.source}@${release.version}`,
                            })}
                    >
                        <span aria-hidden="true">↓</span>
                        Download {multiBuild ? build.label : release.version}
                    </Anchor>
                {:else}
                    <p class="message">
                        This build is not available for download yet.
                    </p>
                {/if}

                <dl class="meta">
                    {#if !multiBuild}
                        <div class="full">
                            <dt>{downloads.buildColumn}</dt>
                            <dd>{build?.label ?? '—'}</dd>
                        </div>
                    {/if}
                    <div>
                        <dt>Released</dt>
                        <dd>
                            <time datetime={release.date ?? undefined}
                                >{formatDate(release.date)}</time
                            >
                        </dd>
                    </div>
                    <div>
                        <dt>Size</dt>
                        <dd>{build?.size ?? '—'}</dd>
                    </div>
                    {#if release.requiresVersion}
                        <div>
                            <dt>{targetSoftware}</dt>
                            <dd>{release.requiresVersion}+</dd>
                        </div>
                    {/if}
                    {#each release.listingVersions as item (`${item.platform}:${item.identity}`)}
                        <div class="full">
                            <dt>{item.name}</dt>
                            <dd>
                                {#if item.pageUrl}
                                    <Anchor href={item.pageUrl}
                                        >{item.version}</Anchor
                                    >
                                {:else}
                                    {item.version}
                                {/if}
                            </dd>
                        </div>
                    {/each}
                </dl>
            </div>

            <!-- Focusable so keyboard users can scroll a long changelog -->
            <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
            <div
                class="notes"
                tabindex="0"
                role="region"
                aria-label="What's changed"
                {@attach scrollFade}
            >
                <div>
                    <h3>What's changed</h3>
                    {#if hasChanges}
                        {#if notes}
                            <ReleaseNotes text={notes} />
                        {/if}
                        {#if release.notes}
                            <Markdown text={release.notes} />
                        {/if}
                        {#if changelog.intro}
                            <Markdown text={changelog.intro} />
                        {/if}
                        <!-- Section titles may repeat, so they are keyed by position -->
                        {#each changelog.sections as section, i (i)}
                            <h4>{section.title}</h4>
                            <Markdown text={section.body} />
                        {/each}
                    {:else}
                        <p class="message">
                            No change notes were published for this release.
                        </p>
                    {/if}
                </div>
            </div>
        </div>
    {/if}

    {#if listings.length}
        <div class="listings">
            <h3>Also available on</h3>
            <ul>
                {#each listings as listing (`${listing.platform}:${listing.pageUrl ?? listing.name}`)}
                    <li><MarketplaceListing {listing} /></li>
                {/each}
            </ul>
        </div>
    {/if}
</section>

<style lang="scss">
    @use 'mixins';

    .downloads {
        @include mixins.glass-panel;

        margin-block: 1.5rem;
        scroll-margin-top: 5rem;
    }

    h2 {
        @include mixins.section-heading;

        margin-bottom: 2rem;
    }

    .pills {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
    }

    .pill {
        @include mixins.glass-button;

        &.small {
            min-height: 2.25rem;
            padding-inline: 1rem;
            font-size: var(--text-sm);
        }

        &[aria-pressed='true'] {
            color: var(--color-surface-0);
            font-weight: var(--font-weight-semibold);
            background-color: var(--color-accent-0);
            cursor: default;
        }
    }

    .body {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: 2rem;
    }

    // Release card: picker, version, build choice, download, facts
    .release {
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
        padding: 1.5rem;
        border-radius: var(--radius-xl);
        background-color: hsl(from var(--color-surface-0) h s l / 60%);
        box-shadow: 0 0 0 1px inset hsl(from var(--color-accent-0) h s l / 15%);
    }

    .release.empty {
        max-width: 20rem;
    }

    // Labelled control in the release card (channel pills, version select)
    .field {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;

        select {
            min-height: 2.75rem;
            padding-inline: 1rem;
            border: 0;
            border-radius: var(--radius-lg);
            font: inherit;
            color: var(--color-text-0);
            background-color: var(--color-surface-1);
            cursor: pointer;
            box-shadow: 0 0 0 1px inset
                hsl(from var(--color-accent-0) h s l / 25%);
            transition-property: box-shadow;

            &:hover {
                box-shadow: 0 0 0 1px inset
                    hsl(from var(--color-accent-0) h s l / 60%);
            }
        }
    }

    .field-label {
        color: var(--color-text-1);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: var(--tracking-wider);
        text-transform: uppercase;
    }

    .version {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.75rem;
        margin: 0;
        font-size: var(--text-4xl);
        font-weight: var(--font-weight-extrabold);
        font-variant-numeric: tabular-nums;
        line-height: 1;
        letter-spacing: var(--tracking-tight);
    }

    .badge {
        padding: 0.2rem 0.6rem;
        border-radius: 1rem;
        color: var(--color-accent-0);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-bold);
        letter-spacing: var(--tracking-wider);
        text-transform: uppercase;
        background-color: hsl(from var(--color-accent-1) h s l / 20%);
        box-shadow: 0 0 0 1px inset hsl(from var(--color-accent-0) h s l / 40%);
    }

    .release :global(.download) {
        @include mixins.accent-button;

        width: 100%;
    }

    .meta {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(6rem, 1fr));
        gap: 1rem;
        margin: 0;
        padding-top: 1.25rem;
        border-top: 1px solid hsl(from var(--color-accent-0) h s l / 15%);

        .full {
            grid-column: 1 / -1;
        }

        dt {
            color: var(--color-text-1);
            font-size: var(--text-xs);
            font-weight: var(--font-weight-semibold);
            letter-spacing: var(--tracking-wider);
            text-transform: uppercase;
        }

        dd {
            margin: 0.25rem 0 0;
            overflow-wrap: anywhere;
            font-weight: var(--font-weight-medium);
        }
    }

    // Changes summary. On wide screens long changelogs scroll beside the release card, and the
    // bottom edge fades while more remains (`data-more`, set by the scrollFade attachment).
    .notes {
        padding-top: 1.5rem;
        border-top: 1px solid hsl(from var(--color-accent-0) h s l / 15%);

        &:focus-visible {
            outline-offset: 0.25rem;
        }

        &:global([data-more]) {
            mask-image: linear-gradient(
                to bottom,
                #000 calc(100% - 4rem),
                transparent
            );
        }

        h3 {
            margin: 0 0 1rem;
            font-size: var(--text-xl);
        }

        h4 {
            margin: 1.25rem 0 0.5rem;
            color: var(--color-accent-0);
        }

        > div > :global(:last-child) {
            margin-bottom: 0;
        }
    }

    .listings {
        margin-top: 2rem;
        padding-top: 1.5rem;
        border-top: 1px solid hsl(from var(--color-accent-0) h s l / 15%);

        h3 {
            margin: 0 0 1rem;
            font-size: var(--text-xl);
        }

        ul {
            @include mixins.list-reset;

            display: flex;
            flex-direction: column;
            gap: 1rem;
        }
    }

    .message {
        margin: 0;
        color: var(--color-text-1);

        .pill {
            margin-inline-start: 0.75rem;
        }
    }

    // Bar sizes; the shimmer and reduced-motion handling come from .skeleton in app.scss
    .skeleton.bar {
        display: block;
        width: min(100%, 24rem);
        height: 0.75rem;
        margin-bottom: 0.75rem;

        &.wide {
            height: 2.75rem;
        }

        &.tall {
            width: 8rem;
            height: 2.5rem;
        }

        &.short {
            width: min(70%, 16rem);
        }
    }

    @media (width >= 48rem) {
        .body {
            grid-template-columns: minmax(0, 20rem) minmax(0, 1fr);
            align-items: start;
            gap: 2.5rem;
        }

        .notes {
            max-height: 30rem;
            overflow-y: auto;
            padding-top: 0;
            border-top: 0;
        }
    }

    @media (width < 40rem) {
        .release {
            padding: 1.25rem;
        }

        .version {
            font-size: var(--text-3xl);
        }
    }
</style>
