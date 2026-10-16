import { For } from 'solid-js';

interface VersionSelectorProps<Branch extends string> {
    branches: { key: Branch; label: string }[];
    selectedBranch: Branch;
    version: string | undefined;
    versions: { version: string }[] | undefined;
    // Callback parameter names document the values passed by the selects.
    // eslint-disable-next-line no-unused-vars
    onBranchChange: (branch: Branch) => void;
    // eslint-disable-next-line no-unused-vars
    onVersionChange: (version: string) => void;
}

export default function VersionSelector<Branch extends string>(
    props: VersionSelectorProps<Branch>,
) {
    return (
        <div class="download-select">
            <div class="select-field">
                <select
                    id="asset-branch"
                    aria-label="Release channel:"
                    value={props.selectedBranch}
                    onChange={(event) =>
                        props.onBranchChange(
                            event.currentTarget.value as Branch,
                        )
                    }
                >
                    <For each={props.branches}>
                        {({ key, label }) => (
                            <option value={key}>{label}</option>
                        )}
                    </For>
                </select>
                <select
                    id="asset-version"
                    aria-label="Version:"
                    value={props.version}
                    disabled={!props.versions?.length}
                    onChange={(event) =>
                        props.onVersionChange(event.currentTarget.value)
                    }
                >
                    <For each={props.versions}>
                        {(item, index) => (
                            <option value={item.version}>
                                {item.version}
                                {index() === 0 ? ' (Latest)' : ''}
                            </option>
                        )}
                    </For>
                </select>
            </div>
        </div>
    );
}
