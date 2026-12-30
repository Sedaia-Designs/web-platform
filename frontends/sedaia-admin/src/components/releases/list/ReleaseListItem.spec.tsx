import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import { flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { build, release } from '~/lib/releases/fixtures';
import { StepUpContext, type StepUpState } from '~/lib/step-up';
import type { ReleaseSummary } from '~/types';
import type { MarketplaceVersion } from '~/lib/releases/marketplaces';
import ReleaseListItem from './ReleaseListItem';

const api = vi.hoisted(() => ({
    unscheduleRelease: vi.fn(),
    setReleaseHidden: vi.fn(),
    restoreRelease: vi.fn(),
    publishRelease: vi.fn(),
    deleteRelease: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    ...api,
}));

// The row links through the router's paths; a plain stand-in keeps the route tree out of the test
vi.mock('~/router', () => ({
    paths: {
        dashboard: {
            releases: (slug: string) =>
                Object.assign(() => `/dashboard/releases/${slug}`, {
                    create: () => `/dashboard/releases/${slug}/create`,
                    edit: (id: string) => () =>
                        `/dashboard/releases/${slug}/edit/${id}`,
                }),
        },
    },
}));

// jsdom has no popover API; the options menu closes itself with it before running an item
HTMLElement.prototype.hidePopover ??= function () {};

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);
beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
});

const click = (el: Element) => (fire.click(el), flush());

const stepUp: StepUpState = {
    withConfirmation: (action) => action(),
    withElevation: (action) => action(),
    withStepUp: (action) => action(),
};

/** Renders `children` on a router page, as the list's rows are. */
function onPage(children: () => JSX.Element) {
    const Router = createRouter({
        history: memoryHistory('/'),
        routes: [{ path: '/', component: children }],
    });
    render(() => (
        <StepUpContext value={stepUp}>
            <Router />
        </StepUpContext>
    ));
}

function setup(
    data: ReleaseSummary,
    highest = true,
    marketplaces: MarketplaceVersion[] = [],
    canManage = true,
) {
    const onChanged = vi.fn();
    onPage(() => (
        <ReleaseListItem
            release={data}
            highest={highest}
            marketplaces={marketplaces}
            canManage={canManage}
            onChanged={onChanged}
        />
    ));
    return { onChanged, row: screen.getByRole('row') };
}

/** The labels in the row's options menu. */
function menuLabels(): string[] {
    const menu = screen.getByRole('menu', { hidden: true });
    return within(menu)
        .getAllByRole('menuitem', { hidden: true })
        .map((item) => item.textContent ?? '');
}

describe('ReleaseListItem', () => {
    it('marks a release sent by CI with its key name', () => {
        const { row } = setup(
            release({
                createdByApiKey: {
                    id: 'k1',
                    name: 'github-actions',
                    scope: 'publish',
                },
            }),
        );
        const badge = within(row).getByText('CI · github-actions');
        expect(badge).toHaveAttribute('title', 'Sent by CI key github-actions');
    });

    it('says a draft from a draft-scope key is awaiting publish', () => {
        const { row } = setup(
            release({
                state: 'draft',
                publishDate: null,
                createdByApiKey: { id: 'k1', name: 'nightly', scope: 'draft' },
            }),
        );
        const badge = within(row).getByText('CI · nightly · awaiting publish');
        expect(badge).toHaveAttribute(
            'title',
            'Draft from CI, awaiting publish',
        );
    });

    it('does not say awaiting publish for a publish-scope draft or a published release', () => {
        const draft = setup(
            release({
                state: 'draft',
                publishDate: null,
                createdByApiKey: { id: 'k1', name: 'full', scope: 'publish' },
            }),
        );
        expect(draft.row).not.toHaveTextContent('awaiting publish');
        cleanup();
        const live = setup(
            release({
                createdByApiKey: { id: 'k2', name: 'nightly', scope: 'draft' },
            }),
        );
        expect(live.row).toHaveTextContent('CI · nightly');
        expect(live.row).not.toHaveTextContent('awaiting publish');
    });

    it('shows no CI badge for a release made in the panel', () => {
        const { row } = setup(release());
        expect(row).not.toHaveTextContent('CI ·');
    });

    it('offers a non-manager only View, with no dialogs', () => {
        for (const state of ['draft', 'published', 'deleting'] as const) {
            const { row } = setup(
                release({
                    state,
                    deleteAfter:
                        state === 'deleting'
                            ? new Date(Date.now() + 86_400_000).toISOString()
                            : null,
                }),
                true,
                [],
                false,
            );
            expect(menuLabels()).toEqual(['View']);
            expect(
                row.querySelector('dialog') ?? document.querySelector('dialog'),
            ).toBeNull();
            cleanup();
        }
    });

    it('shows the version, state, labels, build count and total size', () => {
        const { row } = setup(
            release({
                labels: ['latest', 'lts'],
                builds: [
                    build({ sizeBytes: 1024 * 1024 }),
                    build({ sizeBytes: 512 * 1024 }),
                    build({ sizeBytes: null, uploaded: false }),
                ],
            }),
        );
        expect(row).toHaveAttribute('data-state', 'published');
        expect(within(row).getByText('R7.4.1')).toBeInTheDocument();
        expect(within(row).getByText('Published')).toBeInTheDocument();
        expect(within(row).getByText('Latest')).toBeInTheDocument();
        expect(within(row).getByText('LTS')).toBeInTheDocument();
        expect(within(row).getByText('(1 missing)')).toBeInTheDocument();
        expect(within(row).getByText('1.5 MB')).toBeInTheDocument();
    });

    it('links each marketplace that published the version to its page there', () => {
        const pageUrl =
            'https://plugins.jetbrains.com/plugin/33424-blender-development/versions/dev/1140410';
        const { row } = setup(release(), true, [
            {
                listingId: 'listing-jetbrains',
                name: 'JetBrains Marketplace',
                pageUrl,
                channel: 'dev',
            },
        ]);
        const link = within(
            within(row).getByRole('list', { name: 'Marketplaces' }),
        ).getByRole('link', { name: 'JetBrains Marketplace' });
        expect(link).toHaveAttribute('href', pageUrl);
        expect(link).toHaveAttribute(
            'title',
            'Published on JetBrains Marketplace, dev channel',
        );
    });

    it('shows a draft as unpublished and an undated release as undated', () => {
        setup(release({ state: 'draft', publishDate: null }));
        expect(screen.getByText('Unpublished')).toBeInTheDocument();
        cleanup();
        setup(release({ undated: true }));
        expect(screen.getByText('Undated')).toBeInTheDocument();
    });

    it.each([
        ['draft', ['Edit', 'Publish', 'Delete']],
        ['scheduled', ['Edit', 'Unschedule', 'Delete']],
        ['published', ['Edit', 'Hide', 'Delete']],
        ['hidden', ['Edit', 'Unhide', 'Delete']],
    ] as const)('offers the %s options', (state, labels) => {
        setup(release({ state }));
        expect(menuLabels()).toEqual(labels);
    });

    it('offers Restore and Delete now while a deletion can be undone', () => {
        setup(
            release({
                state: 'deleting',
                deleteAfter: new Date(Date.now() + 86_400_000).toISOString(),
            }),
        );
        expect(menuLabels()).toEqual(['View', 'Restore', 'Delete now']);
    });

    it('drops Restore once the deletion is due', () => {
        setup(
            release({
                state: 'deleting',
                deleteAfter: new Date(Date.now() - 60_000).toISOString(),
            }),
        );
        expect(menuLabels()).toEqual(['View', 'Delete now']);
    });

    it('unschedules from the menu and refreshes the list', async () => {
        const data = release({ state: 'scheduled', publishDate: '2099-01-01' });
        api.unscheduleRelease.mockResolvedValue({ ...data, state: 'draft' });
        const { onChanged } = setup(data);

        click(
            screen.getByRole('menuitem', { name: 'Unschedule', hidden: true }),
        );

        await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
        expect(api.unscheduleRelease).toHaveBeenCalledWith(
            data.id,
            data.updatedAt,
        );
    });

    it('hides a live release with its row version', async () => {
        const data = release();
        api.setReleaseHidden.mockResolvedValue({ ...data, state: 'hidden' });
        const { onChanged } = setup(data);

        click(screen.getByRole('menuitem', { name: 'Hide', hidden: true }));

        await vi.waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
        expect(api.setReleaseHidden).toHaveBeenCalledWith(data.id, {
            updatedAt: data.updatedAt,
            hidden: true,
        });
    });

    it("shows a refusal in the row's date cell", async () => {
        const data = release({ state: 'scheduled', publishDate: '2099-01-01' });
        api.unscheduleRelease.mockRejectedValue(
            new Error('The release changed since it was loaded'),
        );
        const { onChanged } = setup(data);

        click(
            screen.getByRole('menuitem', { name: 'Unschedule', hidden: true }),
        );

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'The release changed since it was loaded',
        );
        expect(onChanged).not.toHaveBeenCalled();
    });
});
