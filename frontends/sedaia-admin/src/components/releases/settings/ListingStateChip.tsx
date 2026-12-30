import type { ListingState } from '@sedaia/types/api/v2/responses';
import { listingStateName } from '~/lib/releases/settings';

/** A listing's state as a chip: Live, Pending approval, Unavailable, Missing, Error or Not synced. */
export default function ListingStateChip(props: {
    state: ListingState | null;
}) {
    return (
        <span class={'listing-state'} data-state={props.state ?? 'none'}>
            {listingStateName(props.state)}
        </span>
    );
}
