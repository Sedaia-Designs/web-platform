import {
    createEffect,
    createMemo,
    createSignal,
    Errored,
    For,
    Loading,
    onCleanup,
    Show,
} from 'solid-js';
import AssetDownloadLoading from '~/components/sections/projects/loading/asset-download-loading';
import {
    getSacrCatalog,
    sacrDownloadPath,
    type SacrBranch,
    type SacrCatalog,
} from '../../../../util/sakura-character-rig-api';
import VersionSelector from '~/components/ui/downloads/version-selecter';
import { readReleaseSelection, writeReleaseSelection } from './version-url';

const branches: { key: SacrBranch; label: string }[] = [
    { key: 'release', label: 'Stable' },
    { key: 'beta', label: 'Beta' },
    { key: 'canary', label: 'Canary' },
];

const formatSize = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;

const buildPriority = (key: string) => {
    switch (key.toLowerCase()) {
        case 'pack':
            return 0;
        case 'standard':
        case 'default':
            return 1;
        case 'lite':
            return 2;
        default:
            return 3;
    }
};

export default function DownloadAssets() {
    const initial = readReleaseSelection<SacrBranch>(
        ['release', 'beta', 'canary'],
        'release',
    );
    const [refresh, setRefresh] = createSignal(0);
    const catalog = createMemo(async (): Promise<SacrCatalog | undefined> => {
        refresh();
        if (typeof window === 'undefined') return undefined;
        return getSacrCatalog();
    });
    const [selectedBranch, setSelectedBranch] = createSignal<SacrBranch>(
        initial.branch,
    );
    const [selectedVersion, setSelectedVersion] = createSignal(initial.version);
    const [selectedBuildKey, setSelectedBuildKey] = createSignal('');

    const branch = createMemo(() => catalog()?.branches[selectedBranch()]);
    const release = createMemo(
        () =>
            branch()?.versions.find(
                (item) => item.version === selectedVersion(),
            ) ?? branch()?.versions[0],
    );
    const builds = createMemo(() =>
        [...(release()?.builds ?? [])].sort(
            (left, right) =>
                buildPriority(left.buildKey) - buildPriority(right.buildKey),
        ),
    );
    const build = createMemo(
        () =>
            builds().find((item) => item.buildKey === selectedBuildKey()) ??
            builds()[0],
    );
    const changelog = createMemo(() => {
        const value = release()?.changelog;
        if (!value || typeof value !== 'object' || Array.isArray(value))
            return [];
        return Object.entries(value)
            .filter(
                (entry): entry is [string, string] =>
                    typeof entry[1] === 'string',
            )
            .map(([title, summary]) => ({ title, summary }));
    });

    let interval: number | undefined;
    createEffect(
        () => true,
        () => {
            if (typeof window === 'undefined') return;
            interval = window.setInterval(
                () => setRefresh((value) => value + 1),
                360_000,
            );
            const restore = () => {
                const selection = readReleaseSelection<SacrBranch>(
                    ['release', 'beta', 'canary'],
                    'release',
                );
                setSelectedBranch(selection.branch);
                setSelectedVersion(selection.version);
                setSelectedBuildKey('');
            };
            restore();
            window.addEventListener('popstate', restore);
            onCleanup(() => window.removeEventListener('popstate', restore));
        },
    );
    onCleanup(() => {
        if (interval !== undefined) window.clearInterval(interval);
    });

    return (
        <div class="download-assets">
            <div class="heading">
                <h2>Download Sakura Character Rig</h2>
                <hr />
            </div>

            <Errored
                fallback={(_error, reset) => (
                    <p role="alert">
                        The download catalog could not be loaded. Please try
                        again.{' '}
                        <button
                            type="button"
                            onClick={() => {
                                reset();
                                setRefresh((value) => value + 1);
                            }}
                        >
                            Retry
                        </button>
                    </p>
                )}
            >
                <Loading fallback={<AssetDownloadLoading />}>
                    <Show when={catalog()}>
                        <VersionSelector
                            branches={branches}
                            selectedBranch={selectedBranch()}
                            version={release()?.version}
                            versions={branch()?.versions}
                            onBranchChange={(key) => {
                                setSelectedBranch(key);
                                setSelectedVersion('');
                                setSelectedBuildKey('');
                                writeReleaseSelection(
                                    key,
                                    catalog()?.branches[key]?.versions[0]
                                        ?.version ?? '',
                                );
                            }}
                            onVersionChange={(version) => {
                                setSelectedVersion(version);
                                setSelectedBuildKey('');
                                writeReleaseSelection(
                                    selectedBranch(),
                                    version,
                                );
                            }}
                        />

                        <Show
                            when={release()}
                            fallback={
                                <p>
                                    No releases are available in this channel
                                    yet.
                                </p>
                            }
                        >
                            <Show when={builds().length > 1}>
                                <div
                                    class="build-select"
                                    role="group"
                                    aria-label="Build"
                                >
                                    <For each={builds()}>
                                        {(item) => (
                                            <button
                                                type="button"
                                                class={[
                                                    'tab',
                                                    {
                                                        active:
                                                            build()
                                                                ?.buildKey ===
                                                            item.buildKey,
                                                    },
                                                ]}
                                                aria-pressed={
                                                    build()?.buildKey ===
                                                    item.buildKey
                                                        ? 'true'
                                                        : 'false'
                                                }
                                                onClick={() =>
                                                    setSelectedBuildKey(
                                                        item.buildKey,
                                                    )
                                                }
                                            >
                                                {item.label}
                                            </button>
                                        )}
                                    </For>
                                </div>
                            </Show>

                            <div
                                class={[
                                    'download-info',
                                    { 'no-tabs': builds().length === 1 },
                                ]}
                            >
                                <div class="download-link">
                                    <Show
                                        when={build()?.buildKey}
                                        fallback={
                                            <p>
                                                This build is not available for
                                                download yet.
                                            </p>
                                        }
                                    >
                                        <a
                                            href={sacrDownloadPath(
                                                selectedBranch(),
                                                release()!.version,
                                                build()!.buildKey,
                                            )}
                                            rel="external"
                                            class={'button'}
                                        >
                                            Download {release()?.version}{' '}
                                            {build()?.label}
                                        </a>
                                    </Show>
                                </div>
                                <table>
                                    <thead>
                                        <tr>
                                            <th scope="col">Build</th>
                                            <th scope="col">Release date</th>
                                            <th scope="col">File size</th>

                                            <Show
                                                when={release()?.blenderVersion}
                                            >
                                                <th>Blender Min</th>
                                            </Show>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        <tr>
                                            <td>{build()?.label ?? '—'}</td>
                                            <td>
                                                {release()?.date ??
                                                    'Not listed'}
                                            </td>
                                            <td>
                                                {build()
                                                    ? formatSize(
                                                          build()!.sizeBytes,
                                                      )
                                                    : '—'}
                                            </td>

                                            <Show
                                                when={release()?.blenderVersion}
                                            >
                                                <td>
                                                    {release()?.blenderVersion}
                                                </td>
                                            </Show>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>

                            <Show
                                when={build()?.notes || changelog().length > 0}
                            >
                                <div class="download-notes">
                                    <h2>Changes summary</h2>
                                    <Show when={build()?.notes}>
                                        <p>{build()?.notes}</p>
                                    </Show>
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
                </Loading>
            </Errored>
        </div>
    );
}
