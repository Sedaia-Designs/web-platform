import { revalidate } from '@solidjs/router';
import { createRequest } from '@sedaia/api/solid';
import {
    createMemo,
    createSignal,
    Errored,
    For,
    Loading,
    Show,
} from 'solid-js';
import {
    listListings,
    listPlatforms,
    listReleaseProjects,
    orderListings,
    releaseErrorMessage,
} from '~/api';
import { moveListing } from '~/lib/releases/settings';
import type { ReleaseListingDetail, ReleaseProjectResponse } from '~/types';
import { RefusalMessage } from '../editor/BuildFile';
import ListingRow from './ListingRow';
import NewListingRow from './NewListingRow';

/**
 * The project's marketplace listings, each saved on its own rather than with the settings form's
 * Save: one row per listing in display order, and **Add listing** below. Every listing write
 * answers the project's whole list, which replaces the rows; the projects page's badges are
 * refreshed after it.
 */
export default function MarketplacesFieldset(props: {
    project: ReleaseProjectResponse;
}) {
    return (
        <fieldset class={'project-marketplaces'}>
            <legend>Marketplaces</legend>
            <Errored
                fallback={(error) => (
                    <p class={'form-error'} role={'alert'}>
                        {releaseErrorMessage(error())}
                    </p>
                )}
            >
                <Loading
                    fallback={<p class={'field-note'}>Loading listings…</p>}
                >
                    <Listings project={props.project} />
                </Loading>
            </Errored>
        </fieldset>
    );
}

function Listings(props: { project: ReleaseProjectResponse }) {
    const platforms = createMemo(() => listPlatforms());
    // The list as the last write answered it
    const [listings, setListings] = createSignal<
        readonly ReleaseListingDetail[]
    >(() => listListings(props.project.slug));
    const [adding, setAdding] = createSignal(false);
    const reorder = createRequest((slug: string, ids: string[]) =>
        orderListings(slug, ids),
    );
    const branches = () => props.project.branches.map((b) => b.key);

    function answered(next: ReleaseListingDetail[]) {
        setListings(next);
        revalidate([listReleaseProjects.key]);
    }
    // A stale save means the list has moved on; fetch it again
    const stale = () => revalidate([listListings.keyFor(props.project.slug)]);

    async function move(index: number, delta: -1 | 1) {
        if (reorder.pending()) return;
        const ids = moveListing(listings(), index, delta);
        if (ids === undefined) return;
        const result = await reorder.run(props.project.slug, ids);
        if (result) answered(result);
    }

    return (
        <>
            <Show when={reorder.error()}>
                {(cause) => <RefusalMessage error={cause()} />}
            </Show>
            <ol class={'listing-rows'}>
                <For each={listings()} keyed={(listing) => listing.id}>
                    {(listing, index) => (
                        <ListingRow
                            slug={props.project.slug}
                            listing={listing()}
                            platform={platforms().find(
                                (p) => p.key === listing().platform,
                            )}
                            branches={branches()}
                            first={index() === 0}
                            last={index() === listings().length - 1}
                            ordering={reorder.pending()}
                            onMove={(delta) => void move(index(), delta)}
                            onListings={answered}
                            onStale={stale}
                        />
                    )}
                </For>
                <Show when={adding()}>
                    <NewListingRow
                        slug={props.project.slug}
                        platforms={platforms()}
                        branches={branches()}
                        onListings={(next) => {
                            setAdding(false);
                            answered(next);
                        }}
                        onCancel={() => setAdding(false)}
                    />
                </Show>
            </ol>
            <Show when={listings().length === 0 && !adding()}>
                <p class={'field-note'}>This project has no listings.</p>
            </Show>
            <Show when={!adding()}>
                <button
                    type={'button'}
                    class={'button add-listing'}
                    onClick={() => setAdding(true)}
                >
                    Add listing
                </button>
            </Show>
        </>
    );
}
