import { Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import type { RenderSort, SortColumn } from '~/lib/renders';

interface SortHeaderProps {
    column: SortColumn;
    label: string;
    sort: RenderSort;
    onSort: (column: SortColumn) => void;
}

/** A render list column header that sorts by its column when clicked. */
export default function SortHeader(props: SortHeaderProps) {
    const direction = () =>
        props.sort?.column === props.column ? props.sort.direction : null;
    const directionLabel = () =>
        direction() === 'asc'
            ? ', sorted ascending'
            : direction() === 'desc'
              ? ', sorted descending'
              : '';

    return (
        <button
            class={'sort-header'}
            type={'button'}
            data-direction={direction() ?? undefined}
            aria-label={`${props.label}${directionLabel()}`}
            onClick={() => props.onSort(props.column)}
        >
            {props.label}
            <Show when={direction()}>
                <IconBundle name={'arrow-down'} class={'sort-arrow'} />
            </Show>
        </button>
    );
}
