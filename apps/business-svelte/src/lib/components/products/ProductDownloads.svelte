<script lang="ts">
    import Anchor from '#lib/components/routing/Anchor.svelte';
    import { onMount } from 'svelte';
    import { browser } from '$app/env';
    import { goto } from '$app/navigation';
    import { page } from '$app/state';
    import { getDownloadCatalog, type DownloadCatalog, type DownloadSource } from '#lib/api/products.ts';
    import ReleaseNotes from './ReleaseNotes.svelte';

    // The section heading is rendered by the parent so it matches the page's other headings.
    let {
        source,
        buildColumn,
    }: {
        source: DownloadSource;
        /** Header of the column naming the selected file; hidden when build tabs name it instead */
        buildColumn: string;
    } = $props();

    const REFRESH_INTERVAL_MS = 360_000;

    // The page is prerendered, so the catalog is fetched in the browser only
    let catalog = $state<DownloadCatalog>();
    let failed = $state(false);
    let buildKey = $state('');

    async function load() {
        try {
            catalog = await getDownloadCatalog(source);
            failed = false;
        } catch {
            // Keep showing a previously loaded catalog when a background refresh fails
            if (!catalog) failed = true;
        }
    }

    onMount(() => {
        void load();
        const interval = window.setInterval(() => void load(), REFRESH_INTERVAL_MS);
        return () => window.clearInterval(interval);
    });

    // The selection lives in `?branch=&version=` so release links can deep-link here.
    // Search params are unavailable while prerendering, so they are read in the browser only.
    const params = $derived(browser ? page.url.searchParams : null);
    const channel = $derived(catalog?.find((item) => item.key === params?.get('branch')) ?? catalog?.[0]);
    const release = $derived(
        channel?.releases.find((item) => item.version === params?.get('version')) ?? channel?.releases[0],
    );
    const build = $derived(release?.builds.find((item) => item.key === buildKey) ?? release?.builds[0]);
    const notes = $derived(build?.notes);
    const tabbed = $derived((release?.builds.length ?? 0) > 1);

    function select(branch: string, version: string | undefined) {
        buildKey = '';
        const url = new URL(page.url.href);
        url.searchParams.set('branch', branch);
        if (version) url.searchParams.set('version', version);
        else url.searchParams.delete('version');
        url.hash = '';
        void goto(url, { replace: true, reset: false });
    }
</script>

<div class="downloads">
    {#if failed}
        <p role="alert">
            The download catalog could not be loaded. Please try again.
            <button
                class="retry"
                type="button"
                onclick={() => {
                    failed = false;
                    void load();
                }}
            >
                Retry
            </button>
        </p>
    {:else if !catalog || !channel}
        <div class="loading" role="status" aria-label="Loading downloads">
            <span class="bar select" aria-hidden="true"></span>
            <div class="panel">
                <span class="bar button" aria-hidden="true"></span>
                <span class="bar line" aria-hidden="true"></span>
                <span class="bar line short" aria-hidden="true"></span>
            </div>
        </div>
    {:else}
        <div class="selectors">
            <select
                aria-label="Release channel:"
                value={channel.key}
                onchange={(event) => {
                    const key = event.currentTarget.value;
                    select(key, catalog?.find((item) => item.key === key)?.releases[0]?.version);
                }}
            >
                {#each catalog as item (item.key)}
                    <option value={item.key}>{item.label}</option>
                {/each}
            </select>
            <select
                aria-label="Version:"
                value={release?.version}
                disabled={!channel.releases.length}
                onchange={(event) => select(channel.key, event.currentTarget.value)}
            >
                {#each channel.releases as item, i (item.version)}
                    <option value={item.version}>{item.version}{i === 0 ? ' (Latest)' : ''}</option>
                {/each}
            </select>
        </div>

        {#if !release}
            <p>No releases are available in this channel yet.</p>
        {:else}
            {#if tabbed}
                <div class="tabs" role="group" aria-label="Build">
                    {#each release.builds as item (item.key)}
                        <button
                            type="button"
                            class="tab"
                            aria-pressed={build?.key === item.key}
                            onclick={() => (buildKey = item.key)}
                        >
                            {item.label}
                        </button>
                    {/each}
                </div>
            {/if}

            <div class="panel" class:tabbed>
                {#if build}
                    <!-- rel="external" makes SvelteKit leave the API redirect to the browser -->
                    <Anchor class="download" href={build.href} rel="external" emboss>
                        Download {release.version}
                        {tabbed ? build.label : ''}
                    </Anchor>
                {:else}
                    <p>This build is not available for download yet.</p>
                {/if}
                <div class="table-scroll">
                    <table>
                        <thead>
                            <tr>
                                {#if !tabbed}
                                    <th scope="col">{buildColumn}</th>
                                {/if}
                                <th scope="col">Release date</th>
                                <th scope="col">File size</th>
                                {#if release.blenderVersion}
                                    <th scope="col">Blender min</th>
                                {/if}
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                {#if !tabbed}
                                    <td>{build?.label ?? '—'}</td>
                                {/if}
                                <td>{release.date ?? 'Not listed'}</td>
                                <td>{build?.size ?? '—'}</td>
                                {#if release.blenderVersion}
                                    <td>{release.blenderVersion}</td>
                                {/if}
                            </tr>
                        </tbody>
                    </table>
                </div>

                {#if notes || release.changelog.length}
                    <div class="notes">
                        <h3>Changes summary</h3>
                        {#if notes}
                            <ReleaseNotes text={notes} />
                        {/if}
                        {#each release.changelog as entry (entry.title)}
                            <h4>{entry.title}</h4>
                            <ReleaseNotes text={entry.summary} />
                        {/each}
                    </div>
                {/if}
            </div>
        {/if}
    {/if}
</div>

<style lang="scss">
    @use 'mixins';

    .selectors {
        display: flex;
        flex-wrap: wrap;
        margin-bottom: 1.5rem;

        select {
            min-height: 2.75rem;
            padding-inline: 1rem;
            border: 0;
            font: inherit;
            color: var(--color-text-0);
            background-color: var(--color-surface-2);
            cursor: pointer;
            @include mixins.glass;

            &:hover:not(:disabled) {
                background-color: hsl(from var(--color-accent-1) h s l / 50%);
            }

            &:focus-visible {
                outline: 0.125rem solid var(--color-accent-0);
                outline-offset: 0.125rem;
            }

            &:first-child {
                border-radius: var(--radius-xl) 0 0 var(--radius-xl);
            }

            &:last-child {
                border-radius: 0 var(--radius-xl) var(--radius-xl) 0;
            }
        }
    }

    .tabs {
        display: flex;
        flex-wrap: wrap;
        width: fit-content;
    }

    .tab {
        min-width: 5rem;
        padding: 0.5rem 1.25rem;
        border: 1px solid var(--color-surface-2);
        border-bottom: 0;
        font: inherit;
        color: var(--color-text-0);
        background-color: var(--color-surface-0);
        cursor: pointer;
        transition-property: background-color, color;

        &:first-child {
            border-top-left-radius: var(--radius-xl);
        }

        &:last-child {
            border-top-right-radius: var(--radius-xl);
        }

        &:hover:not([aria-pressed='true']) {
            background-color: hsl(from var(--color-accent-1) h s l / 15%);
        }

        &[aria-pressed='true'] {
            color: var(--color-surface-0);
            background-color: var(--color-accent-0);
            cursor: default;
        }

        &:focus-visible {
            outline: 0.125rem solid var(--color-accent-0);
            outline-offset: -0.25rem;
        }
    }

    .panel {
        padding: 1.5rem;
        border: 1px solid var(--color-surface-2);
        border-radius: var(--radius-xl);
        background-color: var(--color-surface-1);

        &.tabbed {
            border-top-left-radius: 0;
        }
    }

    .panel :global(.download) {
        margin-bottom: 1.5rem;
        font-weight: var(--font-weight-medium);
    }

    .table-scroll {
        overflow-x: auto;
    }

    table {
        width: 100%;
        min-width: 24rem;
        border-collapse: collapse;
        text-align: start;

        th,
        td {
            padding: 0.5rem 1rem 0.5rem 0;
        }

        td:first-child {
            overflow-wrap: anywhere;
        }

        th {
            border-bottom: 1px solid var(--color-surface-2);
            color: var(--color-text-1);
            font-size: var(--text-sm);
            font-weight: var(--font-weight-semibold);
            letter-spacing: var(--tracking-wider);
            text-transform: uppercase;
        }
    }

    .notes {
        margin-top: 1.5rem;
        padding-top: 1.25rem;
        border-top: 1px solid var(--color-surface-2);

        h3 {
            margin: 0 0 0.75rem;
            font-size: var(--text-xl);
        }

        h4 {
            margin: 1rem 0 0.5rem;
            color: var(--color-accent-0);
        }

        // The last block's bottom margin would add to the panel padding
        > :global(:last-child) {
            margin-bottom: 0;
        }
    }

    .retry {
        @include mixins.glass-button;
        margin-inline-start: 0.5rem;
    }

    .loading {
        display: flex;
        flex-direction: column;
        gap: 1.5rem;

        .panel {
            display: flex;
            flex-direction: column;
            gap: 0.75rem;
        }
    }

    .bar {
        display: block;
        border-radius: 1rem;
        background: linear-gradient(
            90deg,
            var(--color-surface-2) 25%,
            hsl(from var(--color-accent-1) h s l / 40%) 50%,
            var(--color-surface-2) 75%
        );
        background-size: 200% 100%;
        animation: shimmer 1.5s ease-in-out infinite;

        &.select {
            width: 16rem;
            height: 2.75rem;
        }

        &.button {
            width: 12rem;
            height: 2.75rem;
            margin-bottom: 0.75rem;
        }

        &.line {
            width: min(100%, 40rem);
            height: 0.75rem;

            &.short {
                width: min(70%, 28rem);
            }
        }
    }

    @keyframes shimmer {
        to {
            background-position-x: -200%;
        }
    }

    @media (prefers-reduced-motion: reduce) {
        .bar {
            animation: none;
        }
    }

    @media (width < 40rem) {
        .panel {
            padding: 1rem;
        }
    }
</style>
