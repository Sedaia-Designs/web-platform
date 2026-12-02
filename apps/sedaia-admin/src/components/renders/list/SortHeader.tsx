import { IconBundle } from '@sedaia/icons/solid';
import type { RenderSort, SortColumn } from '~/lib/renders';

interface SortHeaderProps {
    column: SortColumn;
    label: string;
    sort: RenderSort;
    onSort: (column: SortColumn) => void;
}

/**
 * A render list column header that sorts by its column when clicked. Its up and down arrows always
 * show, dimmed until the column is sorted, so sortable columns stand out from the plain ones. The
 * header cell around it carries aria-sort.
 */
export default function SortHeader(props: SortHeaderProps) {
    const direction = () =>
        props.sort?.column === props.column ? props.sort.direction : null;

    return (
        <button
            class={'sort-header'}
            type={'button'}
            data-direction={direction() ?? undefined}
            title={`Sort by ${props.label.toLowerCase()}`}
            onClick={() => props.onSort(props.column)}
        >
            {props.label}
            <span class={'sort-arrows'} aria-hidden={'true'}>
                <IconBundle name={'arrow-down'} class={'sort-arrow asc'} />
                <IconBundle name={'arrow-down'} class={'sort-arrow desc'} />
            </span>
        </button>
    );
}
