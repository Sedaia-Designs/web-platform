import { For } from 'solid-js';
import type {
    SacrBranch,
    SacrRelease,
} from '../../../../util/sakura-character-rig-api';

interface VersionSelectorProps {
    branches: { key: SacrBranch; label: string }[];
    selectedBranch: SacrBranch;
    version: string | undefined;
    versions: SacrRelease[] | undefined;
    onBranchChange: (branch: SacrBranch) => void;
    onVersionChange: (version: string) => void;
}

export default function VersionSelector(props: VersionSelectorProps) {
    return (
        <div class="download-select">
            <div class="select-field">
                <select
                    id="asset-branch"
                    aria-label="Release channel:"
                    value={props.selectedBranch}
                    onChange={(event) =>
                        props.onBranchChange(
                            event.currentTarget.value as SacrBranch,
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
