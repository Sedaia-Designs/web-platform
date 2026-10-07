import { createEffect, createMemo, createSignal, For, onCleanup, Show } from 'solid-js';
import {
    getSacrCatalog,
    sacrDownloadPath,
    type SacrBranch,
    type SacrCatalog,
} from '../../../../util/sakura-character-rig-api';

const branches: { key: SacrBranch; label: string }[] = [
    { key: 'release', label: 'Stable' },
    { key: 'beta', label: 'Beta' },
    { key: 'canary', label: 'Canary' },
];

const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

const buildPriority = (key: string) => {
    switch (key.toLowerCase()) {
        case 'pack': return 0;
        case 'standard':
        case 'default': return 1;
        case 'lite': return 2;
        default: return 3;
    }
};

export default function DownloadAssets() {
    const [catalog, setCatalog] = createSignal<SacrCatalog>();
    const [error, setError] = createSignal('');
    const [loading, setLoading] = createSignal(true);
    const [selectedBranch, setSelectedBranch] = createSignal<SacrBranch>('release');
    const [selectedVersion, setSelectedVersion] = createSignal('');
    const [selectedBuildKey, setSelectedBuildKey] = createSignal('');

    const branch = createMemo(() => catalog()?.branches[selectedBranch()]);
    const release = createMemo(() =>
        branch()?.versions.find((item) => item.version === selectedVersion()) ??
        branch()?.versions[0],
    );
    const builds = createMemo(() =>
        [...(release()?.builds ?? [])].sort(
            (left, right) => buildPriority(left.buildKey) - buildPriority(right.buildKey),
        ),
    );
    const build = createMemo(() =>
        builds().find((item) => item.buildKey === selectedBuildKey()) ?? builds()[0],
    );
    const changelog = createMemo(() => {
        const value = release()?.changelog;
        if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
        return Object.entries(value)
            .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
            .map(([title, summary]) => ({ title, summary }));
    });

    let active = true;
    let inFlight = false;
    let interval: number | undefined;
    async function refreshCatalog() {
        if (inFlight) return;
        inFlight = true;
        try {
            const next = await getSacrCatalog();
            if (active) {
                setCatalog(next);
                setError('');
            }
        } catch {
            if (active) setError('The download catalog could not be loaded. Please try again.');
        } finally {
            if (active) setLoading(false);
            inFlight = false;
        }
    }

    createEffect(() => true, () => {
        if (typeof window === 'undefined') return;
        void refreshCatalog();
        interval = window.setInterval(() => void refreshCatalog(), 60_000);
    });
    onCleanup(() => {
        active = false;
        if (interval !== undefined) window.clearInterval(interval);
    });

    return (
        <div class="download-assets">
            <div class="heading">
                <h2>Download Sakura Character Rig</h2>
                <hr />
            </div>

            <Show when={loading() && !catalog()}>
                <p role="status">Loading releases…</p>
            </Show>
            <Show when={error()}>
                <p role="alert">
                    {error()} <button type="button" onClick={() => void refreshCatalog()}>Retry</button>
                </p>
            </Show>

            <Show when={catalog()}>
                <div class="branch-select" role="group" aria-label="Release channel">
                    <For each={branches}>
                        {({ key, label }) => (
                            <button
                                type="button"
                                class={['branch-tab', { active: selectedBranch() === key }]}
                                aria-pressed={selectedBranch() === key ? 'true' : 'false'}
                                onClick={() => {
                                    setSelectedBranch(key);
                                    setSelectedVersion('');
                                    setSelectedBuildKey('');
                                }}
                            >
                                {label}
                            </button>
                        )}
                    </For>
                </div>
                <p>{branch()?.description}</p>

                <Show when={release()} fallback={<p>No releases are available in this channel yet.</p>}>
                    <div class="download-select">
                        <label for="sacr-version">Version:</label>
                        <select
                            id="sacr-version"
                            value={release()?.version}
                            onChange={(event) => {
                                setSelectedVersion(event.currentTarget.value);
                                setSelectedBuildKey('');
                            }}
                        >
                            <For each={branch()?.versions}>
                                {(item, index) => (
                                    <option value={item.version}>
                                        {item.version}{index() === 0 ? ' (Latest)' : ''}
                                    </option>
                                )}
                            </For>
                        </select>
                    </div>

                    <Show when={builds().length > 1}>
                        <div class="build-select" role="group" aria-label="Build">
                            <For each={builds()}>
                                {(item) => (
                                    <button
                                        type="button"
                                        class={['tab', { active: build()?.buildKey === item.buildKey }]}
                                        aria-pressed={build()?.buildKey === item.buildKey ? 'true' : 'false'}
                                        onClick={() => setSelectedBuildKey(item.buildKey)}
                                    >
                                        {item.label}
                                    </button>
                                )}
                            </For>
                        </div>
                    </Show>

                    <div class={['download-info', { 'no-tabs': builds().length === 1 }]}>
                        <div class="download-link">
                            <Show when={build()?.buildKey} fallback={<p>This build is not available for download yet.</p>}>
                                <a href={sacrDownloadPath(selectedBranch(), release()!.version, build()!.buildKey)}>
                                    Download {release()?.version} {build()?.label}
                                </a>
                            </Show>
                        </div>
                        <table>
                            <thead>
                                <tr>
                                    <th scope="col">Build</th>
                                    <th scope="col">Release date</th>
                                    <th scope="col">File size</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td>{build()?.label ?? '—'}</td>
                                    <td>{release()?.date ?? 'Not listed'}</td>
                                    <td>{build() ? formatSize(build()!.sizeBytes) : '—'}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>

                    <Show when={release()?.blenderVersion}>
                        <div class="compatibility-footnote">
                            <p>Made for Blender {release()?.blenderVersion}</p>
                        </div>
                    </Show>
                    <Show when={build()?.notes || changelog().length > 0}>
                        <div class="download-notes">
                            <h2>Changes summary</h2>
                            <Show when={build()?.notes}><p>{build()?.notes}</p></Show>
                            <For each={changelog()}>
                                {({ title, summary }) => (
                                    <section>
                                        <h3>{title}</h3>
                                        <p>{summary}</p>
                                    </section>
                                )}
                            </For>
                        </div>
                    </Show>
                </Show>
            </Show>
        </div>
    );
}
