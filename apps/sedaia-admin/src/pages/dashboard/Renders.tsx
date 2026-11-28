import { Title } from '@solidjs/meta';
import { TimeUnit } from '@sedaia/lib';
import { createMemo, createSignal, For, merge, Show } from 'solid-js';
import { listRenders } from '~/api';
import RenderListItem from '~/components/renders/render-list-item';

export default function Renders() {
    const renders = createMemo(() => listRenders());
    const [activeTags, setActiveTags] = createSignal<string[]>([]);
    const [searchName, setSearchName] = createSignal<string>('');

    // Signals compare by reference, so build a new array instead of pushing into the current one
    function addTag(tag: string) {
        setActiveTags((tags) => (tags.includes(tag) ? tags : [...tags, tag]));
    }

    function removeTag(tag: string) {
        setActiveTags((tags) => tags.filter((t) => t !== tag));
    }

    // True when the row has every active tag (or no tags are active)
    function compareTags(rowTags: string[]) {
        const tags = activeTags();
        return tags.every((tag) => rowTags.includes(tag));
    }

    // Fuzzy match: the search letters must appear in order, with anything between them ("ctynt" matches "City at Night")
    function compareName(renderName: string, searchName: string) {
        const term = searchName.replace(/\s+/g, '');
        if (!term) return true;

        const pattern = [...term]
            .map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*');
        return new RegExp(pattern, 'i').test(renderName);
    }

    return (
        <article>
            <Title>Renders - Sedaia Admin</Title>
            <div class={'information'}>
                <h2>Statistics</h2>
                <HistoryGraph
                    name={'Renders'}
                    value={42}
                    valueHistory={[12, 18, 9, 24, 30, 22, 35, 28, 42]}
                />
            </div>
            <div class={'render-list'}>
                <h2>Render List</h2>
                <div class={'active-filters'}>
                    <table>
                        <thead>
                            <tr>
                                <th>Name:</th>
                                <th>Tags:</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr>
                                <td>
                                    <input
                                        name={'name-search'}
                                        type={'text'}
                                        placeholder={'Search Name...'}
                                        onInput={(e) =>
                                            setSearchName(e.currentTarget.value)
                                        }
                                        value={searchName()}
                                    />
                                </td>
                                <td>
                                    <div class={'active-tags'}>
                                        <For each={activeTags()}>
                                            {(tag: string) => (
                                                <button
                                                    class={'tag-pill'}
                                                    type={'button'}
                                                    onClick={() => removeTag(tag)}
                                                >
                                                    {tag} x
                                                </button>
                                            )}
                                        </For>
                                    </div>
                                </td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <div class="render-list-item">
                    <div
                        class={'image-container'}
                        style={{
                            'align-content': 'center',
                            'padding-left': '1rem',
                        }}
                    >
                        Preview
                    </div>
                    <div class={'title'}>Name</div>
                    <div class={'tags'}>Tags</div>
                    <div class={'published-date'}>Published</div>
                    <div class={'updated-date'}>Updated</div>
                    <div class={'actions'}>Actions</div>
                </div>

                <For each={renders()}>
                    {(render) => (
                        <Show
                            when={
                                compareTags(render.tags) &&
                                compareName(render.displayName, searchName())
                            }
                        >
                            <RenderListItem data={render} addTag={addTag} />
                        </Show>
                    )}
                </For>
            </div>
        </article>
    );
}

type GraphCardOptions = {
    name: string;
    value: number;
    valueHistory: number[];
    timeUnit?: TimeUnit;
};

function HistoryGraph(props: GraphCardOptions) {
    const config = merge({ timeUnit: TimeUnit.HOUR }, props);
    return (
        <div class={'graph-card'}>
            <div class={'heading'}>
                <span>{config.name}</span>
                <i>{config.value}</i>
            </div>
            <Polyline values={config.valueHistory} />
        </div>
    );
}

const VIEW_WIDTH = 100;
const VIEW_HEIGHT = 40;
const PADDING = 2;

function Polyline(props: { values: number[] }) {
    const points = createMemo(() => {
        const values = props.values;
        if (values.length < 2) return '';

        const min = Math.min(...values);
        const max = Math.max(...values);
        const range = max - min || 1;
        const stepX = VIEW_WIDTH / (values.length - 1);
        const usableHeight = VIEW_HEIGHT - PADDING * 2;

        return values
            .map((value, i) => {
                const x = i * stepX;
                const y =
                    PADDING +
                    usableHeight -
                    ((value - min) / range) * usableHeight;
                return `${x.toFixed(2)},${y.toFixed(2)}`;
            })
            .join(' ');
    });

    return (
        <svg
            class={'graph'}
            viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
            preserveAspectRatio={'none'}
            role={'img'}
            aria-label={`Trend of ${props.values.length} values`}
        >
            <Show when={points()}>
                <polyline
                    points={points()}
                    vector-effect={'non-scaling-stroke'}
                />
            </Show>
        </svg>
    );
}
