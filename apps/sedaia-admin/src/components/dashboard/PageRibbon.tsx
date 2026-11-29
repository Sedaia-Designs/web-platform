import { Show } from 'solid-js';
import { IconBundle } from '@sedaia/icons/solid';
import { formatClock } from '~/lib/session';
import Breadcrumbs from '~/components/dashboard/Breadcrumbs';

/** The bar above every dashboard page: the shelf toggle, the breadcrumbs, and the account. */
export default function PageRibbon(props: {
    isNavShelfOpen: boolean;
    onToggleNavShelf: () => void;
    /** When the elevation ends, while the session is elevated. */
    elevatedUntil: number | null;
    displayName: string;
    onSignOut: () => void;
}) {
    return (
        <div class={'page-ribbon'}>
            <div class={'left'}>
                <button
                    type={'button'}
                    onClick={() => props.onToggleNavShelf()}
                    aria-controls={'navigation-shelf'}
                    aria-expanded={props.isNavShelfOpen ? 'true' : 'false'}
                    aria-label={'open-navigation'}
                    title={'open-navigation'}
                >
                    <IconBundle name={'hamburger'} />
                </button>
            </div>
            <div class={'center'}>
                <Breadcrumbs />
            </div>
            <div class={'right'}>
                <Show when={props.elevatedUntil}>
                    {(until) => (
                        <span class={'navbar-elevation'}>
                            Elevated until {formatClock(until())}
                        </span>
                    )}
                </Show>
                <span>{props.displayName}</span>
                <button
                    type={'button'}
                    onClick={() => props.onSignOut()}
                    aria-label={'Sign out'}
                    title={'Sign out'}
                    class={'sign-out'}
                >
                    <IconBundle name={'sign-out'} />
                </button>
            </div>
        </div>
    );
}
