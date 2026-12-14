import { createRequest } from '@sedaia/api/solid';
import { createMemo, createSignal, Show } from 'solid-js';
import {
    deleteListing,
    patchListing,
    releaseErrorCode,
    syncListing,
} from '~/api';
import { localDateTime } from '~/lib/dates';
import {
    listingChanged,
    listingFields,
    listingForm,
    syncedSummary,
    type ChannelRow,
    type ListingForm,
} from '~/lib/releases/settings';
import type {
    ListingPlatform,
    ListingVersionScheme,
    ReleaseListingDetail,
} from '~/types';
import { RefusalMessage } from '../editor/BuildFile';
import ListingFields from './ListingFields';
import ListingStateChip from './ListingStateChip';

/** The empty spec set of a platform the registry no longer has. */
const NO_SPECS: ListingPlatform['fieldSpecs'] = {};

const sameForm = (a: ListingForm, b: ListingForm) =>
    JSON.stringify(a) === JSON.stringify(b);

/**
 * One saved listing: its platform, fields generated from the platform's specs, the name and
 * version the last sync found, its state with the sync error for Missing and Error, and when it
 * last synced. **Save listing** saves the fields against the listing's own `updatedAt`; Hidden and
 * "Versions set on each release" save when toggled, and the version scheme, shown while that is on,
 * when changed; **Check now** syncs, and Remove asks in the row first. Every write answers
 * the project's whole list.
 */
export default function ListingRow(props: {
    slug: string;
    listing: ReleaseListingDetail;
    platform: ListingPlatform | undefined;
    /** The project's saved branch keys, for a JetBrains channel map. */
    branches: readonly string[];
    first: boolean;
    last: boolean;
    /** Whether a reorder is running; the arrows hold still meanwhile. */
    ordering: boolean;
    onMove: (delta: -1 | 1) => void;
    /** Called with the list each write answers. */
    onListings: (listings: ReleaseListingDetail[]) => void;
    /** Called when a save was refused because the listing changed since it was loaded. */
    onStale: () => void;
}) {
    const formId = () => `listing-${props.listing.id}`;
    const specs = () => props.platform?.fieldSpecs ?? NO_SPECS;
    const name = () =>
        props.platform?.name ?? props.listing.name ?? props.listing.platform;
    // The saved fields, notifying only when one of them changes, so a refresh caused by another
    // row doesn't reset this one's edits
    const saved = createMemo(
        () => listingForm(specs(), props.listing.fields, props.branches),
        { equals: sameForm },
    );
    const [form, setForm] = createSignal<ListingForm>(() => saved());
    const modified = () => listingChanged(specs(), saved(), form());

    const action = createRequest(
        async (run: () => Promise<ReleaseListingDetail[]>) => {
            try {
                return await run();
            } catch (cause) {
                if (releaseErrorCode(cause) === 'stale_row') props.onStale();
                throw cause;
            }
        },
    );
    const [confirming, setConfirming] = createSignal(false);
    const busy = () => action.pending();
    const inputs: HTMLInputElement[] = [];

    async function run(call: () => Promise<ReleaseListingDetail[]>) {
        setConfirming(false);
        const listings = await action.run(call);
        if (listings) props.onListings(listings);
    }

    function save() {
        if (busy() || !modified()) return;
        const invalid = inputs.find(
            (el) => el.isConnected && !el.checkValidity(),
        );
        if (invalid) {
            invalid.reportValidity();
            return;
        }
        const fields = listingFields(specs(), form());
        void run(() =>
            patchListing(props.slug, props.listing.id, {
                updatedAt: props.listing.updatedAt,
                fields,
            }),
        );
    }

    const setText = (field: string, value: string) =>
        setForm((current) => ({
            ...current,
            texts: { ...current.texts, [field]: value },
        }));
    const setMap = (field: string, rows: ChannelRow[]) =>
        setForm((current) => ({
            ...current,
            maps: { ...current.maps, [field]: rows },
        }));

    const summary = () => syncedSummary(props.listing);
    const failed = () =>
        props.listing.state === 'missing' || props.listing.state === 'error';

    return (
        <li
            class={'listing-row'}
            data-state={props.listing.state ?? 'none'}
            data-hidden={props.listing.hidden ? '' : undefined}
        >
            <div class={'listing-row-header'}>
                <h3>{name()}</h3>
                <ListingStateChip state={props.listing.state} />
                <label class={'listing-hidden'}>
                    <input
                        type={'checkbox'}
                        form={formId()}
                        checked={props.listing.hidden}
                        disabled={busy()}
                        onChange={(e) => {
                            const hidden = e.currentTarget.checked;
                            void run(() =>
                                patchListing(props.slug, props.listing.id, {
                                    updatedAt: props.listing.updatedAt,
                                    hidden,
                                }),
                            );
                        }}
                    />
                    Hidden
                </label>
                <label class={'listing-per-release'}>
                    <input
                        type={'checkbox'}
                        form={formId()}
                        checked={props.listing.perReleaseVersions}
                        disabled={busy()}
                        onChange={(e) => {
                            const perReleaseVersions = e.currentTarget.checked;
                            void run(() =>
                                patchListing(props.slug, props.listing.id, {
                                    updatedAt: props.listing.updatedAt,
                                    perReleaseVersions,
                                }),
                            );
                        }}
                    />
                    Versions set on each release
                </label>
                <Show when={props.listing.perReleaseVersions}>
                    <select
                        class={'listing-version-scheme'}
                        form={formId()}
                        aria-label={'Version scheme'}
                        value={props.listing.versionScheme}
                        disabled={busy()}
                        onChange={(e) => {
                            const versionScheme = e.currentTarget
                                .value as ListingVersionScheme;
                            void run(() =>
                                patchListing(props.slug, props.listing.id, {
                                    updatedAt: props.listing.updatedAt,
                                    versionScheme,
                                }),
                            );
                        }}
                    >
                        <option value={'semver'}>Semver</option>
                        <option value={'free'}>Free text</option>
                    </select>
                </Show>
                <div class={'listing-order'}>
                    <button
                        type={'button'}
                        class={'button icon'}
                        aria-label={`Move ${name()} up`}
                        disabled={props.first || props.ordering || busy()}
                        onClick={() => props.onMove(-1)}
                    >
                        ↑
                    </button>
                    <button
                        type={'button'}
                        class={'button icon'}
                        aria-label={`Move ${name()} down`}
                        disabled={props.last || props.ordering || busy()}
                        onClick={() => props.onMove(1)}
                    >
                        ↓
                    </button>
                </div>
            </div>

            <Show when={summary()}>
                {(synced) => (
                    <p class={'listing-synced'}>
                        <span class={'listing-synced-name'}>
                            {synced().name}
                        </span>
                        <Show when={synced().version}>
                            {(version) => <> · {version()}</>}
                        </Show>
                    </p>
                )}
            </Show>
            <Show when={failed() && props.listing.syncError}>
                {(message) => <p class={'listing-sync-error'}>{message()}</p>}
            </Show>
            <p class={'field-note'}>
                {props.listing.syncedAt === null
                    ? 'Not synced yet.'
                    : `Last synced ${localDateTime(props.listing.syncedAt)}.`}
            </p>

            <ListingFields
                form={formId()}
                specs={specs()}
                values={form()}
                onText={setText}
                onMap={setMap}
                onEnter={save}
                disabled={busy()}
                inputRef={(el) => inputs.push(el)}
            />

            <Show when={action.error()}>
                {(cause) => <RefusalMessage error={cause()} />}
            </Show>

            <Show
                when={confirming()}
                fallback={
                    <div class={'listing-actions'}>
                        <button
                            type={'button'}
                            class={'button'}
                            disabled={!modified() || busy()}
                            aria-busy={action.pending() ? 'true' : undefined}
                            onClick={save}
                        >
                            Save listing
                        </button>
                        <Show when={modified()}>
                            <button
                                type={'button'}
                                class={'button cancel'}
                                disabled={busy()}
                                onClick={() => setForm(saved())}
                            >
                                Reset
                            </button>
                        </Show>
                        <button
                            type={'button'}
                            class={'button'}
                            disabled={busy()}
                            onClick={() =>
                                void run(() =>
                                    syncListing(props.slug, props.listing.id),
                                )
                            }
                        >
                            Check now
                        </button>
                        <button
                            type={'button'}
                            class={'button danger'}
                            aria-label={`Remove ${name()}`}
                            disabled={busy()}
                            onClick={() => setConfirming(true)}
                        >
                            Remove
                        </button>
                    </div>
                }
            >
                <div class={'listing-confirm'} role={'group'}>
                    <p>{`Remove the ${name()} listing? This can't be undone.`}</p>
                    <button
                        type={'button'}
                        class={'button danger'}
                        disabled={busy()}
                        onClick={() =>
                            void run(() =>
                                deleteListing(props.slug, props.listing.id),
                            )
                        }
                    >
                        Remove
                    </button>
                    <button
                        type={'button'}
                        class={'button cancel'}
                        onClick={() => setConfirming(false)}
                    >
                        Cancel
                    </button>
                </div>
            </Show>
        </li>
    );
}
