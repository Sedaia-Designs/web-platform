import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
} from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import { Errored, flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project, release, releaseDetail } from '~/lib/releases/fixtures';
import type { ReleaseResponse } from '~/types';
import ReleaseEditor from './ReleaseEditor';

const data = vi.hoisted(() => ({
    projects: [] as unknown[],
    releases: [] as unknown[],
    release: undefined as unknown,
}));

const api = vi.hoisted(() => ({
    createRelease: vi.fn(),
    patchRelease: vi.fn(),
    setReleaseLabels: vi.fn(),
    publishRelease: vi.fn(),
    unscheduleRelease: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => {
    const queries = {
        listReleaseProjects: Object.assign(
            () => Promise.resolve(data.projects),
            { key: 'listReleaseProjects' },
        ),
        listReleases: Object.assign(() => Promise.resolve(data.releases), {
            key: 'listReleases',
            keyFor: (slug: string) => `listReleases[${slug}]`,
        }),
        getRelease: Object.assign(() => Promise.resolve(data.release), {
            key: 'getRelease',
            keyFor: (id: string) => `getRelease[${id}]`,
        }),
    };
    return {
        ...(await importOriginal<typeof import('~/api')>()),
        ...queries,
        ...api,
    };
});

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

// jsdom's dialogs may lack showModal; the dialogs only need open to follow it
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
};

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

/** Lets pending promise callbacks run, then applies their signal writes. */
async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
}

/** Opens the editor at `path`, under the routes it has in the app. */
function setup(path: string, loaded?: ReleaseResponse, canManage = true) {
    data.projects = [project({ canManage })];
    data.release = loaded;
    data.releases = [
        release({ version: '7.4.0', labels: ['latest'] }),
        ...(loaded ? [loaded] : []),
    ];
    const Router = createRouter({
        history: memoryHistory(path),
        routes: [
            { path: '/:project/create', component: ReleaseEditor },
            { path: '/:project/edit/:id', component: ReleaseEditor },
            {
                path: '/dashboard/releases/:project/edit/:id',
                component: () => <p>Edit page</p>,
            },
            {
                path: '/dashboard/releases/:project',
                component: () => <p>List page</p>,
            },
        ],
    });
    render(() => (
        <Router>
            {(props) => (
                <Loading fallback={<p>Loading…</p>}>
                    <Errored
                        fallback={(error) => (
                            <p role={'alert'}>{String(error())}</p>
                        )}
                    >
                        {props.children}
                    </Errored>
                </Loading>
            )}
        </Router>
    ));
}

const SLUG = 'sakura-character-rig';

describe('ReleaseEditor', () => {
    it('creates a draft on the first branch, then moves to its edit page', async () => {
        const created = releaseDetail({
            state: 'draft',
            publishDate: null,
            version: '7.5.0',
        });
        api.createRelease.mockResolvedValue(created);
        setup(`/${SLUG}/create`);
        expect(
            await screen.findByRole('heading', { name: 'New Release' }),
        ).toBeInTheDocument();

        type(screen.getByLabelText('Version:'), 'R7.5.0');
        expect(screen.getByText('Not saved')).toBeInTheDocument();
        // Nothing to publish until it's saved
        expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
        click(screen.getByRole('button', { name: 'Save' }));
        await settle();

        expect(api.createRelease).toHaveBeenCalledWith(SLUG, {
            branchKey: 'release',
            version: 'R7.5.0',
            productName: null,
            requires: null,
            license: null,
            changelog: '',
            notes: '',
        });
        expect(await screen.findByText('Edit page')).toBeInTheDocument();
    });

    it("won't save a version the branch already has", async () => {
        setup(`/${SLUG}/create`);
        type(await screen.findByLabelText('Version:'), '7.4.0');
        expect(
            screen.getByText('R7.4.0 already exists on this branch.'),
        ).toBeInTheDocument();
        click(screen.getByRole('button', { name: 'Save' }));
        await settle();
        expect(api.createRelease).not.toHaveBeenCalled();
    });

    it('edits a published release with its branch and version locked', async () => {
        const loaded = releaseDetail({ version: '7.4.1' });
        api.patchRelease.mockResolvedValue({ ...loaded, license: 'GPL-3.0' });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded);
        expect(
            await screen.findByRole('heading', { name: 'R7.4.1' }),
        ).toBeInTheDocument();

        expect(screen.getByLabelText('Version:')).toBeDisabled();
        expect(screen.getByLabelText('Branch:')).toBeDisabled();
        expect(screen.queryByText('Not saved')).toBeNull();

        type(screen.getByLabelText('License:'), 'GPL-3.0');
        click(screen.getByRole('button', { name: 'Save' }));
        await settle();
        expect(api.patchRelease).toHaveBeenCalledWith(loaded.id, {
            license: 'GPL-3.0',
            updatedAt: loaded.updatedAt,
        });
    });

    it('saves labels with Save, saying where Latest moves from', async () => {
        const loaded = releaseDetail({ version: '7.4.1' });
        api.setReleaseLabels.mockResolvedValue({
            ...loaded,
            labels: ['latest'],
        });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded);
        click(await screen.findByRole('button', { name: 'Latest' }));
        expect(
            screen.getByText('Moves Latest from R7.4.0'),
        ).toBeInTheDocument();
        expect(screen.getByText('Not saved')).toBeInTheDocument();

        click(screen.getByRole('button', { name: 'Save & Exit' }));
        await settle();
        expect(api.patchRelease).not.toHaveBeenCalled();
        expect(api.setReleaseLabels).toHaveBeenCalledWith(loaded.id, [
            'latest',
        ]);
        expect(await screen.findByText('List page')).toBeInTheDocument();
    });

    it('publishes a saved draft from the publish dialog, offering Latest', async () => {
        const loaded = releaseDetail({
            state: 'draft',
            publishDate: null,
            version: '7.5.0',
        });
        api.publishRelease.mockResolvedValue({
            ...loaded,
            state: 'published',
        });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded);
        // A draft takes no labels here
        expect(
            await screen.findByRole('button', { name: 'Latest' }),
        ).toBeDisabled();

        click(screen.getByRole('button', { name: 'Publish' }));
        const latest = screen.getByRole('checkbox', {
            name: 'Mark as Latest',
        });
        // The highest version on its branch
        expect(latest).toBeChecked();
        // The dialog's button, after the form's
        click(screen.getAllByRole('button', { name: 'Publish' }).at(-1)!);
        await settle();
        expect(api.publishRelease).toHaveBeenCalledWith(loaded.id, {
            updatedAt: loaded.updatedAt,
            date: null,
            labels: ['latest'],
        });
    });

    it('holds Publish back while there are unsaved changes', async () => {
        const loaded = releaseDetail({ state: 'draft', publishDate: null });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded);
        type(await screen.findByLabelText('License:'), 'GPL-3.0');
        expect(screen.getByRole('button', { name: 'Publish' })).toBeDisabled();
        expect(screen.getByText('Save before publishing.')).toBeInTheDocument();
    });

    it('unschedules a scheduled release after confirming', async () => {
        const loaded = releaseDetail({
            state: 'scheduled',
            publishDate: '2099-01-01',
        });
        api.unscheduleRelease.mockResolvedValue({
            ...loaded,
            state: 'draft',
            publishDate: null,
        });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded);
        click(await screen.findByRole('button', { name: 'Unschedule' }));
        expect(
            screen.getByRole('heading', { name: /Unschedule R7.4.1/ }),
        ).toBeInTheDocument();
        click(screen.getAllByRole('button', { name: 'Unschedule' }).at(-1)!);
        await settle();
        expect(api.unscheduleRelease).toHaveBeenCalledWith(
            loaded.id,
            loaded.updatedAt,
        );
    });

    it('opens a release scheduled for deletion read-only', async () => {
        const loaded = releaseDetail({
            state: 'deleting',
            deleteAfter: new Date(Date.now() + 86_400_000).toISOString(),
        });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded);
        expect(
            await screen.findByText(/scheduled for deletion on/),
        ).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'Details' })).toBeDisabled();
        expect(
            screen.getByRole('textbox', { name: 'Changelog' }),
        ).toHaveAttribute('readonly');
        expect(screen.getByRole('button', { name: 'LTS' })).toBeDisabled();
        expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('opens a release read-only, without write controls, for a non-manager', async () => {
        const loaded = releaseDetail({ state: 'draft', publishDate: null });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded, false);
        expect(
            await screen.findByText(
                "You don't manage this project, so this release is read-only.",
            ),
        ).toBeInTheDocument();
        expect(screen.getByRole('group', { name: 'Details' })).toBeDisabled();
        expect(
            screen.getByRole('textbox', { name: 'Changelog' }),
        ).toHaveAttribute('readonly');
        for (const name of [
            'Save',
            'Save & Exit',
            'Publish',
            'Unschedule',
            'Add build',
            'Save build',
            'Delete',
        ]) {
            expect(
                screen.queryByRole('button', { name }),
            ).not.toBeInTheDocument();
        }
        expect(screen.getByRole('link', { name: 'Back' })).toBeInTheDocument();
    });

    it('gives a deleted release the same non-manager note', async () => {
        const loaded = releaseDetail({
            state: 'deleting',
            deleteAfter: new Date(Date.now() + 86_400_000).toISOString(),
        });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded, false);
        expect(
            await screen.findByText(/so this release is read-only/),
        ).toBeInTheDocument();
        expect(
            screen.queryByText(/scheduled for deletion on/),
        ).not.toBeInTheDocument();
    });

    it('shows a note instead of the form when a non-manager opens the create route', async () => {
        setup(`/${SLUG}/create`, undefined, false);
        expect(
            await screen.findByText(/so you can't create releases for it/),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Save' }),
        ).not.toBeInTheDocument();
    });

    it('says which CI key sent a release', async () => {
        const loaded = releaseDetail({
            createdByApiKey: {
                id: 'k1',
                name: 'github-actions',
                scope: 'draft',
            },
        });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded);
        expect(
            await screen.findByText('Sent by CI key github-actions'),
        ).toBeInTheDocument();
    });

    it("answers another project's release as not found", async () => {
        const loaded = releaseDetail({ projectSlug: 'blender-development' });
        setup(`/${SLUG}/edit/${loaded.id}`, loaded);
        expect(await screen.findByRole('alert')).toHaveTextContent('404');
    });
});
