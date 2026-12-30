import { createRequest } from '@sedaia/api/solid';
import { createSignal, createUniqueId, For, Show } from 'solid-js';
import { createListing } from '~/api';
import {
    listingFields,
    listingForm,
    type ChannelRow,
    type ListingForm,
} from '~/lib/releases/settings';
import type { ListingPlatform, ReleaseListingDetail } from '~/types';
import { RefusalMessage } from '../editor/BuildFile';
import ListingFields from './ListingFields';

/**
 * A listing not yet added: pick a platform, then fill in its fields. **Add listing** creates it,
 * which has the API check the platform first.
 */
export default function NewListingRow(props: {
    slug: string;
    platforms: readonly ListingPlatform[];
    /** The project's saved branch keys, for a JetBrains channel map. */
    branches: readonly string[];
    /** Called with the project's list once the listing is added. */
    onListings: (listings: ReleaseListingDetail[]) => void;
    onCancel: () => void;
}) {
    const id = createUniqueId();
    const formId = `listing-new-${id}`;
    const [key, setKey] = createSignal('');
    const [form, setForm] = createSignal<ListingForm>({ texts: {}, maps: {} });
    const platform = () => props.platforms.find((p) => p.key === key());

    function choose(next: string) {
        setKey(next);
        const chosen = props.platforms.find((p) => p.key === next);
        setForm(
            listingForm(chosen?.fieldSpecs ?? {}, undefined, props.branches),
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

    const add = createRequest(
        (body: { platform: string; fields: Record<string, unknown> }) =>
            createListing(props.slug, body),
    );
    const inputs: HTMLInputElement[] = [];

    async function submit() {
        const chosen = platform();
        if (chosen === undefined || add.pending()) return;
        const invalid = inputs.find(
            (el) => el.isConnected && !el.checkValidity(),
        );
        if (invalid) {
            invalid.reportValidity();
            return;
        }
        const listings = await add.run({
            platform: chosen.key,
            fields: listingFields(chosen.fieldSpecs, form()),
        });
        if (listings) props.onListings(listings);
    }

    return (
        <li class={'listing-row new-listing'}>
            <div class={'listing-row-header'}>
                <h3>New listing</h3>
            </div>
            <div class={'listing-field'}>
                <label for={`${id}-platform`}>Platform</label>
                <select
                    id={`${id}-platform`}
                    form={formId}
                    value={key()}
                    disabled={add.pending()}
                    onChange={(e) => choose(e.currentTarget.value)}
                >
                    <option value={''}>Choose a platform</option>
                    <For each={props.platforms}>
                        {(option) => (
                            <option value={option.key}>{option.name}</option>
                        )}
                    </For>
                </select>
            </div>
            <Show when={platform()}>
                {(chosen) => (
                    <ListingFields
                        form={formId}
                        specs={chosen().fieldSpecs}
                        values={form()}
                        onText={setText}
                        onMap={setMap}
                        onEnter={() => void submit()}
                        disabled={add.pending()}
                        inputRef={(el) => inputs.push(el)}
                    />
                )}
            </Show>
            <p class={'field-note'}>
                The platform is checked when the listing is added.
            </p>
            <Show when={add.error()}>
                {(cause) => <RefusalMessage error={cause()} />}
            </Show>
            <div class={'listing-actions'}>
                <button
                    type={'button'}
                    class={'button'}
                    disabled={platform() === undefined || add.pending()}
                    aria-busy={add.pending() ? 'true' : undefined}
                    onClick={() => void submit()}
                >
                    Add listing
                </button>
                <button
                    type={'button'}
                    class={'button cancel'}
                    disabled={add.pending()}
                    onClick={() => props.onCancel()}
                >
                    Cancel
                </button>
            </div>
        </li>
    );
}
