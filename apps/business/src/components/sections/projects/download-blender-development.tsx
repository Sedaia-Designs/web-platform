import {
    createMemo,
    createSignal,
    Errored,
    Loading,
    onSettled,
    Show,
} from 'solid-js';
import { useSearchParams } from '@solidjs/router';
import AssetDownloadLoading from './loading/asset-download-loading';
import VersionSelector from '~/components/ui/downloads/version-selecter';
import {
    blenderDevelopmentDownloadPath,
    getBlenderDevelopmentCatalog,
    type BlenderDevelopmentBranch,
    type BlenderDevelopmentCatalog,
} from '../../../../util/blender-development-api';

const branches: { key: BlenderDevelopmentBranch; label: string }[] = [
    { key: 'beta', label: 'Beta' },
    { key: 'canary', label: 'Canary' },
];

export default function DownloadBlenderDevelopment() {
    const [searchParams, setSearchParams] = useSearchParams<{
        branch: string;
        version: string;
    }>();
    const [refresh, setRefresh] = createSignal(0);
    const catalog = createMemo(
        async (): Promise<BlenderDevelopmentCatalog | undefined> => {
            refresh();
            if (typeof window === 'undefined') return undefined;
            return getBlenderDevelopmentCatalog();
        },
    );
    const selectedBranch = (): BlenderDevelopmentBranch =>
        searchParams.branch === 'canary' ? 'canary' : 'beta';
    const selectedVersion = () => searchParams.version ?? '';
    const versions = createMemo(() =>
        Object.values(catalog()?.branches[selectedBranch()] ?? {})
            .flat()
            .sort((left, right) =>
                right.version.localeCompare(left.version, undefined, {
                    numeric: true,
                }),
            ),
    );
    const artifact = createMemo(
        () =>
            versions().find((item) => item.version === selectedVersion()) ??
            versions()[0],
    );

    onSettled(() => {
        const interval = window.setInterval(
            () => setRefresh((value) => value + 1),
            360_000,
        );
        return () => {
            window.clearInterval(interval);
        };
    });

    return (
        <div class="download-assets">
            <div class="heading">
                <h2>Download Blender Development</h2>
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
                            version={artifact()?.version}
                            versions={versions()}
                            onBranchChange={(branch) => {
                                const first = Object.values(
                                    catalog()?.branches[branch] ?? {},
                                )
                                    .flat()
                                    .sort((left, right) =>
                                        right.version.localeCompare(
                                            left.version,
                                            undefined,
                                            { numeric: true },
                                        ),
                                    )[0];
                                setSearchParams({
                                    branch,
                                    version: first?.version,
                                });
                            }}
                            onVersionChange={(version) => {
                                setSearchParams({
                                    branch: selectedBranch(),
                                    version,
                                });
                            }}
                        />
                        <Show
                            when={artifact()}
                            fallback={
                                <p>
                                    No releases are available in this channel
                                    yet.
                                </p>
                            }
                        >
                            {(download) => (
                                <>
                                    <div class="download-info no-tabs">
                                        <div class="download-link">
                                            <a
                                                class="button"
                                                rel="external"
                                                href={blenderDevelopmentDownloadPath(
                                                    download(),
                                                )}
                                            >
                                                Download {download().version}
                                            </a>
                                        </div>
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th scope="col">File</th>
                                                    <th scope="col">
                                                        Release date
                                                    </th>
                                                    <th scope="col">
                                                        File size
                                                    </th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                <tr>
                                                    <td>
                                                        {download().fileName}
                                                    </td>
                                                    <td>
                                                        {download().date ??
                                                            'Not listed'}
                                                    </td>
                                                    <td>
                                                        {download().size ??
                                                            `${(download().sizeBytes / 1024 / 1024).toFixed(1)} MiB`}
                                                    </td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                    <Show when={download().notes}>
                                        <div class="download-notes">
                                            <h2>Changes summary</h2>
                                            <p>{download().notes}</p>
                                        </div>
                                    </Show>
                                </>
                            )}
                        </Show>
                    </Show>
                </Loading>
            </Errored>
        </div>
    );
}
