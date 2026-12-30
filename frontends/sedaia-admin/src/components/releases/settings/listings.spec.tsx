import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import { ApiError } from '@sedaia/api';
import { flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { branch, project } from '~/lib/releases/fixtures';
import type { ListingPlatform, ReleaseListingDetail } from '~/types';
import MarketplacesFieldset from './MarketplacesFieldset';

const data = vi.hoisted(() => ({
    platforms: [] as unknown[],
    listings: [] as unknown[],
}));

const api = vi.hoisted(() => ({
    createListing: vi.fn(),
    patchListing: vi.fn(),
    orderListings: vi.fn(),
    syncListing: vi.fn(),
    deleteListing: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    listPlatforms: () => Promise.resolve(data.platforms),
    listListings: Object.assign(() => Promise.resolve(data.listings), {
        key: 'listListings',
        keyFor: (slug: string) => `listListings[${slug}]`,
    }),
    listReleaseProjects: Object.assign(() => Promise.resolve([]), {
        key: 'listReleaseProjects',
    }),
    ...api,
}));

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);
beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
});

const click = (el: Element) => (fire.click(el), flush());
const type = (el: Element, value: string) => (
    fire.input(el, { target: { value } }),
    flush()
);

async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
}

const platforms: ListingPlatform[] = [
    {
        key: 'jetbrains-marketplace',
        name: 'JetBrains Marketplace',
        domain: 'https://plugins.jetbrains.com/',
        fieldSpecs: {
            pluginId: {
                label: 'Plugin id',
                kind: 'text',
                required: true,
            },
            channels: {
                label: 'Channels',
                kind: 'branch-map',
                required: false,
            },
        },
    },
    {
        key: 'blender-extensions',
        name: 'Blender Extensions',
        domain: 'https://extensions.blender.org/',
        fieldSpecs: {
            extensionId: {
                label: 'Extension id',
                kind: 'text',
                required: true,
            },
        },
    },
];

function listing(
    overrides: Partial<ReleaseListingDetail> = {},
): ReleaseListingDetail {
    return {
        id: crypto.randomUUID(),
        platform: 'jetbrains-marketplace',
        fields: { pluginId: '33424', channels: { beta: 'dev' } },
        identity: '33424',
        snapshot: {
            name: 'Blender Development',
            updates: [{ version: '1.4.0', channel: 'dev' }],
        },
        pageUrl: null,
        state: 'live',
        syncedAt: '2026-12-10T12:00:00.000Z',
        syncError: null,
        hidden: false,
        perReleaseVersions: false,
        versionScheme: 'semver',
        displayOrder: 0,
        updatedAt: '2026-12-10T12:00:00.000Z',
        name: 'JetBrains Marketplace',
        domain: 'https://plugins.jetbrains.com/',
        ...overrides,
    };
}

const SLUG = 'sakura-character-rig';

async function setup(listings: ReleaseListingDetail[]) {
    data.platforms = platforms;
    data.listings = listings;
    render(() => (
        <MarketplacesFieldset
            project={project({
                branches: [branch('release'), branch('beta')],
            })}
        />
    ));
    await screen.findByRole('button', { name: 'Add listing' });
}

const rows = () => screen.getAllByRole('listitem');

describe('MarketplacesFieldset', () => {
    it('shows a row per listing with its chip, synced name and version, and fields', async () => {
        await setup([listing()]);
        const [row] = rows();
        expect(
            within(row!).getByRole('heading', {
                name: 'JetBrains Marketplace',
            }),
        ).toBeInTheDocument();
        expect(within(row!).getByText('Live')).toBeInTheDocument();
        expect(
            within(row!).getByText('Blender Development'),
        ).toBeInTheDocument();
        expect(row).toHaveTextContent('1.4.0 (dev)');
        expect(within(row!).getByLabelText('Plugin id')).toHaveValue('33424');
        expect(
            within(row!).getByRole('checkbox', { name: 'Publish beta' }),
        ).toBeChecked();
        expect(
            within(row!).getByRole('checkbox', { name: 'Publish release' }),
        ).not.toBeChecked();
        expect(within(row!).getByLabelText('Channel of beta')).toHaveValue(
            'dev',
        );
        expect(
            within(row!).getByLabelText('Channel of release'),
        ).toBeDisabled();
        expect(row).toHaveTextContent('Last synced 2026-12-10');
    });

    it('shows the sync error under a Missing or Error chip only', async () => {
        await setup([
            listing({ state: 'missing', syncError: 'No such plugin.' }),
            listing({ state: 'unavailable', syncError: 'Leftover.' }),
        ]);
        const [missing, unavailable] = rows();
        expect(
            within(missing!).getByText('No such plugin.'),
        ).toBeInTheDocument();
        expect(within(missing!).getByText('Missing')).toBeInTheDocument();
        expect(
            within(unavailable!).getByText('Unavailable'),
        ).toBeInTheDocument();
        expect(within(unavailable!).queryByText('Leftover.')).toBeNull();
    });

    it('says Not synced for a listing with no state', async () => {
        await setup([listing({ state: null, snapshot: null, syncedAt: null })]);
        expect(within(rows()[0]!).getByText('Not synced')).toBeInTheDocument();
    });

    it('notes the default channel while no branch is checked', async () => {
        await setup([listing({ fields: { pluginId: '1' } })]);
        expect(
            within(rows()[0]!).getByText(
                /first branch publishes to the default/,
            ),
        ).toBeInTheDocument();
    });

    it("saves a row's fields on their own, with a blank channel as the default one", async () => {
        const before = listing();
        const after = listing({ id: before.id, updatedAt: 'later' });
        api.patchListing.mockResolvedValue([after]);
        await setup([before]);
        const row = rows()[0]!;
        const save = within(row).getByRole('button', { name: 'Save listing' });
        expect(save).toBeDisabled();

        click(within(row).getByRole('checkbox', { name: 'Publish release' }));
        type(within(row).getByLabelText('Channel of beta'), '');
        expect(save).toBeEnabled();
        click(save);
        await settle();

        expect(api.patchListing).toHaveBeenCalledWith(SLUG, before.id, {
            updatedAt: before.updatedAt,
            fields: {
                pluginId: '33424',
                channels: { release: '', beta: '' },
            },
        });
    });

    it('shows a refusal in the row, with the stale-row message', async () => {
        api.patchListing.mockRejectedValue(
            new Error('Changed since you loaded it.', {
                cause: new ApiError('x', 409, {
                    code: 'stale_row',
                    message: 'Changed since you loaded it.',
                }),
            }),
        );
        await setup([listing()]);
        const row = rows()[0]!;
        type(within(row).getByLabelText('Plugin id'), '99');
        click(within(row).getByRole('button', { name: 'Save listing' }));
        await settle();
        expect(await within(row).findByRole('alert')).toHaveTextContent(
            'Changed since you loaded it.',
        );
    });

    it('hides a listing when its checkbox is toggled, sending only hidden', async () => {
        const before = listing();
        api.patchListing.mockResolvedValue([{ ...before, hidden: true }]);
        await setup([before]);
        click(within(rows()[0]!).getByRole('checkbox', { name: 'Hidden' }));
        await settle();
        expect(api.patchListing).toHaveBeenCalledWith(SLUG, before.id, {
            updatedAt: before.updatedAt,
            hidden: true,
        });
        expect(
            within(rows()[0]!).getByRole('checkbox', { name: 'Hidden' }),
        ).toBeChecked();
    });

    it('switches on versions set on each release, then picks the scheme', async () => {
        const before = listing();
        const on = { ...before, perReleaseVersions: true };
        api.patchListing.mockResolvedValue([on]);
        await setup([before]);
        const row = rows()[0]!;
        expect(within(row).queryByLabelText('Version scheme')).toBeNull();
        click(
            within(row).getByRole('checkbox', {
                name: 'Versions set on each release',
            }),
        );
        await settle();
        expect(api.patchListing).toHaveBeenCalledWith(SLUG, before.id, {
            updatedAt: before.updatedAt,
            perReleaseVersions: true,
        });
        const scheme = within(rows()[0]!).getByLabelText(
            'Version scheme',
        ) as HTMLSelectElement;
        expect(scheme.value).toBe('semver');
        expect(
            within(scheme)
                .getAllByRole('option')
                .map((o) => o.textContent),
        ).toEqual(['Semver', 'Free text']);

        api.patchListing.mockResolvedValue([{ ...on, versionScheme: 'free' }]);
        fire.change(scheme, { target: { value: 'free' } });
        flush();
        await settle();
        expect(api.patchListing).toHaveBeenLastCalledWith(SLUG, before.id, {
            updatedAt: before.updatedAt,
            versionScheme: 'free',
        });
        expect(
            (
                within(rows()[0]!).getByLabelText(
                    'Version scheme',
                ) as HTMLSelectElement
            ).value,
        ).toBe('free');
    });

    it('hides the scheme while the switch is off', async () => {
        await setup([listing({ perReleaseVersions: false })]);
        expect(
            within(rows()[0]!).queryByLabelText('Version scheme'),
        ).toBeNull();
    });

    it('checks now, and replaces the row from the answer', async () => {
        const before = listing({ state: 'pending' });
        api.syncListing.mockResolvedValue([{ ...before, state: 'live' }]);
        await setup([before]);
        click(within(rows()[0]!).getByRole('button', { name: 'Check now' }));
        await settle();
        expect(api.syncListing).toHaveBeenCalledWith(SLUG, before.id);
        expect(within(rows()[0]!).getByText('Live')).toBeInTheDocument();
    });

    it('moves a listing down and takes the answered order', async () => {
        const a = listing({ platform: 'jetbrains-marketplace' });
        const b = listing({
            platform: 'blender-extensions',
            fields: { extensionId: 'Rig' },
            snapshot: null,
            state: null,
        });
        api.orderListings.mockResolvedValue([b, a]);
        await setup([a, b]);
        click(
            screen.getByRole('button', { name: 'Move Blender Extensions up' }),
        );
        await settle();
        expect(api.orderListings).toHaveBeenCalledWith(SLUG, [b.id, a.id]);
        const [first] = rows();
        expect(
            within(first!).getByRole('heading', { name: 'Blender Extensions' }),
        ).toBeInTheDocument();
    });

    it('removes a listing after confirming in the row', async () => {
        const only = listing();
        api.deleteListing.mockResolvedValue([]);
        await setup([only]);
        click(
            screen.getByRole('button', {
                name: 'Remove JetBrains Marketplace',
            }),
        );
        expect(api.deleteListing).not.toHaveBeenCalled();
        click(
            within(
                screen.getByText(/Remove the JetBrains Marketplace listing/)
                    .parentElement!,
            ).getByRole('button', { name: 'Remove' }),
        );
        await settle();
        expect(api.deleteListing).toHaveBeenCalledWith(SLUG, only.id);
        expect(
            screen.getByText('This project has no listings.'),
        ).toBeInTheDocument();
    });

    it("adds a listing: pick a platform, fill in its fields, and the platform's answer is shown", async () => {
        const added = listing({
            platform: 'blender-extensions',
            fields: { extensionId: 'Sakura_Rig_GUI' },
            name: 'Blender Extensions',
            snapshot: null,
        });
        api.createListing.mockResolvedValue([added]);
        await setup([]);
        click(screen.getByRole('button', { name: 'Add listing' }));
        const row = rows()[0]!;
        expect(
            within(row).getByRole('button', { name: 'Add listing' }),
        ).toBeDisabled();

        fire.change(within(row).getByLabelText('Platform'), {
            target: { value: 'blender-extensions' },
        });
        flush();
        type(within(row).getByLabelText('Extension id'), ' Sakura_Rig_GUI ');
        click(within(row).getByRole('button', { name: 'Add listing' }));
        await settle();

        expect(api.createListing).toHaveBeenCalledWith(SLUG, {
            platform: 'blender-extensions',
            fields: { extensionId: 'Sakura_Rig_GUI' },
        });
        expect(
            await screen.findByRole('heading', { name: 'Blender Extensions' }),
        ).toBeInTheDocument();
        expect(screen.queryByText('New listing')).toBeNull();
    });
});
