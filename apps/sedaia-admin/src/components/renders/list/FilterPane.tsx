import { createUniqueId, For } from 'solid-js';
import TagPicker from '~/components/renders/editor/TagPicker';
import {
    countActiveFilters,
    NO_FILTERS,
    type RenderFilters,
    type Tristate,
} from '~/lib/renders';

interface FilterPaneProps {
    filters: RenderFilters;
    onChange: (filters: RenderFilters) => void;
    /** Every tag the listed renders use, offered as suggestions. */
    knownTags: string[];
}

type TristateField = 'published' | 'hidden' | 'mature';

const TRISTATE_FIELDS: {
    field: TristateField;
    label: string;
    yes: string;
    no: string;
}[] = [
    {
        field: 'published',
        label: 'Status',
        yes: 'Published',
        no: 'Unpublished',
    },
    { field: 'hidden', label: 'Visibility', yes: 'Hidden', no: 'Visible' },
    { field: 'mature', label: 'Mature', yes: 'Mature', no: 'Not mature' },
];

/**
 * The render list's filters: name, tags, status, visibility, mature content, and a publish date
 * range. Every change applies at once; Clear turns them all off.
 */
export default function FilterPane(props: FilterPaneProps) {
    const id = createUniqueId();
    const fieldId = (name: string) => `filter-${name}-${id}`;

    function update(patch: Partial<RenderFilters>) {
        props.onChange({ ...props.filters, ...patch });
    }

    return (
        <form
            class={'filter-pane'}
            role={'search'}
            aria-label={'Filter renders'}
            onSubmit={(e) => e.preventDefault()}
            onReset={(e) => {
                e.preventDefault();
                props.onChange(NO_FILTERS);
            }}
        >
            <div class={'filter-field name'}>
                <label for={fieldId('name')}>Name</label>
                <input
                    id={fieldId('name')}
                    type={'search'}
                    autocomplete={'off'}
                    placeholder={'Search name...'}
                    value={props.filters.name}
                    onInput={(e) => update({ name: e.currentTarget.value })}
                />
            </div>

            <div class={'filter-field tags'}>
                <label for={fieldId('tags')}>Tags</label>
                <TagPicker
                    id={fieldId('tags')}
                    name={'tags'}
                    tags={props.filters.tags}
                    knownTags={props.knownTags}
                    allowNew={false}
                    placeholder={'Filter by tag...'}
                    onChange={(tags) => update({ tags })}
                />
            </div>

            <For each={TRISTATE_FIELDS}>
                {(option) => (
                    <div class={`filter-field ${option.field}`}>
                        <label for={fieldId(option.field)}>
                            {option.label}
                        </label>
                        <select
                            id={fieldId(option.field)}
                            value={props.filters[option.field]}
                            onChange={(e) =>
                                update({
                                    [option.field]: e.currentTarget
                                        .value as Tristate,
                                })
                            }
                        >
                            <option value={'any'}>Any</option>
                            <option value={'yes'}>{option.yes}</option>
                            <option value={'no'}>{option.no}</option>
                        </select>
                    </div>
                )}
            </For>

            <fieldset class={'filter-field published-range'}>
                <legend>Published between</legend>
                <div class={'range-ends'}>
                    <div class={'range-end'}>
                        <label for={fieldId('from')}>From</label>
                        <input
                            id={fieldId('from')}
                            type={'date'}
                            value={props.filters.publishedFrom}
                            max={props.filters.publishedTo || undefined}
                            onInput={(e) =>
                                update({ publishedFrom: e.currentTarget.value })
                            }
                        />
                    </div>
                    <div class={'range-end'}>
                        <label for={fieldId('to')}>To</label>
                        <input
                            id={fieldId('to')}
                            type={'date'}
                            value={props.filters.publishedTo}
                            min={props.filters.publishedFrom || undefined}
                            onInput={(e) =>
                                update({ publishedTo: e.currentTarget.value })
                            }
                        />
                    </div>
                </div>
            </fieldset>

            <div class={'filter-actions'}>
                <button
                    type={'reset'}
                    class={'cancel'}
                    disabled={countActiveFilters(props.filters) === 0}
                >
                    Clear filters
                </button>
            </div>
        </form>
    );
}
