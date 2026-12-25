import { createUniqueId, For } from 'solid-js';
import {
    countReleaseFilters,
    NO_RELEASE_FILTERS,
    STATE_NAMES,
    type ReleaseFilters as Filters,
} from '~/lib/releases';
import type { ReleaseBranch, ReleaseState } from '~/types';

const STATES = Object.keys(STATE_NAMES) as ReleaseState[];

/**
 * The release list's filters: branch (all branches show grouped by branch), state and version.
 * Every change applies at once; Clear turns them all off.
 */
export default function ReleaseFilters(props: {
    filters: Filters;
    branches: readonly ReleaseBranch[];
    onChange: (filters: Filters) => void;
}) {
    const id = createUniqueId();
    const fieldId = (name: string) => `release-filter-${name}-${id}`;

    function update(patch: Partial<Filters>) {
        props.onChange({ ...props.filters, ...patch });
    }

    return (
        <form
            class={'filter-pane'}
            role={'search'}
            aria-label={'Filter releases'}
            onSubmit={(e) => e.preventDefault()}
            onReset={(e) => {
                e.preventDefault();
                props.onChange(NO_RELEASE_FILTERS);
            }}
        >
            <div class={'filter-field version'}>
                <label for={fieldId('version')}>Version</label>
                <input
                    id={fieldId('version')}
                    type={'search'}
                    autocomplete={'off'}
                    placeholder={'Search version...'}
                    value={props.filters.version}
                    onInput={(e) => update({ version: e.currentTarget.value })}
                />
            </div>

            <div class={'filter-field branch'}>
                <label for={fieldId('branch')}>Branch</label>
                <select
                    id={fieldId('branch')}
                    value={props.filters.branch}
                    onChange={(e) => update({ branch: e.currentTarget.value })}
                >
                    <option value={''}>All, grouped</option>
                    <For each={props.branches}>
                        {(branch) => (
                            <option value={branch.key}>
                                {branch.prefix} · {branch.key}
                            </option>
                        )}
                    </For>
                </select>
            </div>

            <div class={'filter-field state'}>
                <label for={fieldId('state')}>Status</label>
                <select
                    id={fieldId('state')}
                    value={props.filters.state}
                    onChange={(e) =>
                        update({
                            state: e.currentTarget.value as Filters['state'],
                        })
                    }
                >
                    <option value={'any'}>Any</option>
                    <For each={STATES}>
                        {(state) => (
                            <option value={state}>{STATE_NAMES[state]}</option>
                        )}
                    </For>
                </select>
            </div>

            <div class={'filter-actions'}>
                <button
                    type={'reset'}
                    class={'cancel'}
                    disabled={countReleaseFilters(props.filters) === 0}
                >
                    Clear filters
                </button>
            </div>
        </form>
    );
}
