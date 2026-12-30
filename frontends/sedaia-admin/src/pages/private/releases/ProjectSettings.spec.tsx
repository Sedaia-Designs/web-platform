import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import { ApiError } from '@sedaia/api';
import type { AccountRole } from '@sedaia/types/database';
import { Errored, flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project, sessionState } from '~/lib/releases/fixtures';
import { SessionContext } from '~/lib/session';
import { StepUpContext, type StepUpState } from '~/lib/step-up';
import type { ReleaseProjectResponse } from '~/types';
import ProjectSettings from './ProjectSettings';

const data = vi.hoisted(() => ({ projects: [] as unknown[] }));

const api = vi.hoisted(() => ({
    createProject: vi.fn(),
    patchProject: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    listReleaseProjects: Object.assign(() => Promise.resolve(data.projects), {
        key: 'listReleaseProjects',
    }),
    listPlatforms: () => Promise.resolve([]),
    listListings: Object.assign(() => Promise.resolve([]), {
        key: 'listListings',
        keyFor: (slug: string) => `listListings[${slug}]`,
    }),
    listKeys: Object.assign(() => Promise.resolve([]), {
        key: 'listKeys',
        keyFor: (slug: string) => `listKeys[${slug}]`,
    }),
    listManagers: Object.assign(() => Promise.resolve([]), {
        key: 'listManagers',
        keyFor: (slug: string) => `listManagers[${slug}]`,
    }),
    listReleases: Object.assign(() => Promise.resolve([]), {
        key: 'listReleases',
        keyFor: (slug: string) => `listReleases[${slug}]`,
    }),
    ...api,
}));

vi.mock('~/router', () => ({
    paths: {
        dashboard: {
            releases: Object.assign(
                (slug?: string) =>
                    Object.assign(() => `/dashboard/releases/${slug ?? ''}`, {
                        settings: () => `/dashboard/releases/${slug}/settings`,
                    }),
                { create: () => '/dashboard/releases/create' },
            ),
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

async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
}

const SLUG = 'sakura-character-rig';

/** Opens the page at `path`, as `role`; counts the password confirmations asked for. */
function setup(
    path: string,
    options: {
        role?: AccountRole;
        projects?: ReleaseProjectResponse[];
    } = {},
) {
    data.projects = options.projects ?? [project()];
    const confirmations = vi.fn();
    const stepUp: StepUpState = {
        withConfirmation: (action) => (confirmations(), action()),
        withElevation: (action) => action(),
        withStepUp: (action) => action(),
    };
    const Router = createRouter({
        history: memoryHistory(path),
        routes: [
            { path: '/create', component: ProjectSettings },
            { path: '/:project/settings', component: ProjectSettings },
            {
                path: '/dashboard/releases/:project/settings',
                component: () => <p>Settings page</p>,
            },
            {
                path: '/dashboard/releases/:project',
                component: () => <p>List page</p>,
            },
        ],
    });
    render(() => (
        <SessionContext value={sessionState(options.role ?? 'root')}>
            <StepUpContext value={stepUp}>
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
            </StepUpContext>
        </SessionContext>
    ));
    return { confirmations };
}

const field = (name: string) => screen.getByLabelText(name, { exact: false });

describe('ProjectSettings', () => {
    it('shows a note in place of the form to a user who does not manage the project', async () => {
        setup(`/${SLUG}/settings`, {
            role: 'user',
            projects: [project({ canManage: false })],
        });
        expect(
            await screen.findByText(/Only sudoers can create projects/),
        ).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
        expect(screen.queryByRole('group', { name: 'CI keys' })).toBeNull();
    });

    it('shows the whole page to a manager who is not a sudoer', async () => {
        setup(`/${SLUG}/settings`, {
            role: 'user',
            projects: [project({ canManage: true })],
        });
        await screen.findByRole('heading', {
            name: 'Sakura Character Rig Settings',
        });
        expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
        expect(
            await screen.findByRole('group', { name: 'Marketplaces' }),
        ).toBeInTheDocument();
        expect(
            await screen.findByRole('group', { name: 'CI keys' }),
        ).toBeInTheDocument();
        expect(
            await screen.findByRole('group', { name: 'Managers' }),
        ).toBeInTheDocument();
    });

    it('keeps the create route to sudoers, whatever the user manages', async () => {
        setup('/create', { role: 'user' });
        expect(
            await screen.findByText(/Only sudoers can create projects/),
        ).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Create' })).toBeNull();
    });

    it('places the CI keys and Managers after the form, for an existing project only', async () => {
        setup(`/${SLUG}/settings`);
        await screen.findByRole('heading', {
            name: 'Sakura Character Rig Settings',
        });
        const keys = await screen.findByRole('group', { name: 'CI keys' });
        const managers = await screen.findByRole('group', {
            name: 'Managers',
        });
        const form = document.querySelector('form.project-form')!;
        expect(form.contains(keys)).toBe(false);
        expect(form.contains(managers)).toBe(false);
        expect(
            form.compareDocumentPosition(keys) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
            keys.compareDocumentPosition(managers) &
                Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        cleanup();

        setup('/create');
        await screen.findByRole('heading', { name: 'New Project' });
        expect(screen.queryByRole('group', { name: 'CI keys' })).toBeNull();
        expect(screen.queryByRole('group', { name: 'Managers' })).toBeNull();
    });

    it('creates a project, its slug following the name', async () => {
        api.createProject.mockResolvedValue(
            project({ slug: 'blender-tools', name: 'Blender Tools' }),
        );
        setup('/create');
        await screen.findByRole('heading', { name: 'New Project' });

        type(field('Name:'), 'Blender Tools');
        expect(field('Slug:')).toHaveValue('blender-tools');
        type(field('CDN folder:'), 'blender/blender-tools/');
        click(screen.getByRole('button', { name: 'Create' }));
        await settle();

        expect(api.createProject).toHaveBeenCalledWith(
            expect.objectContaining({
                slug: 'blender-tools',
                name: 'Blender Tools',
                cdnPrefix: 'blender/blender-tools/',
                gitTagFormat: 'v{version}',
                changelogPresets: ['Added', 'Changed', 'Fixed', 'Removed'],
                branches: [{ key: 'release', prefix: 'R', description: '' }],
            }),
        );
        expect(await screen.findByText('Settings page')).toBeInTheDocument();
    });

    it("shows the Marketplaces fieldset for an existing project only, outside the form's Save", async () => {
        setup(`/${SLUG}/settings`);
        await screen.findByRole('heading', {
            name: 'Sakura Character Rig Settings',
        });
        expect(
            await screen.findByRole('group', { name: 'Marketplaces' }),
        ).toBeInTheDocument();
        expect(screen.getByText('This project has no listings.')).toBeTruthy();
        expect(screen.queryByText('Not saved')).toBeNull();
        cleanup();

        setup('/create');
        await screen.findByRole('heading', { name: 'New Project' });
        expect(
            screen.queryByRole('group', { name: 'Marketplaces' }),
        ).toBeNull();
    });

    it('locks the download paths of a published project', async () => {
        setup(`/${SLUG}/settings`);
        await screen.findByRole('heading', {
            name: 'Sakura Character Rig Settings',
        });
        expect(field('Slug:')).toBeDisabled();
        expect(field('CDN folder:')).toBeDisabled();
        expect(
            screen.getByRole('checkbox', { name: /A folder per version/ }),
        ).toBeDisabled();
        expect(screen.getByLabelText('Key of release')).toBeDisabled();
        expect(screen.getByLabelText('Prefix of release')).toBeDisabled();
        expect(screen.getByLabelText('Description of release')).toBeEnabled();

        click(screen.getByRole('button', { name: 'Add branch' }));
        expect(screen.getByLabelText('Key of new branch')).toBeEnabled();
        expect(screen.getByLabelText('Prefix of new branch')).toHaveValue('A');
    });

    it('previews the git tag and file name as they are typed', async () => {
        setup(`/${SLUG}/settings`);
        await screen.findByRole('heading', {
            name: 'Sakura Character Rig Settings',
        });
        type(field('Git tag format:'), '{branch}-{prefix}{version}');
        expect(screen.getByText('release-R1.2.0')).toBeInTheDocument();
        expect(screen.getByText('SACR.R1.2.0_Pack.blend')).toBeInTheDocument();
    });

    it('saves every setting and the branches in their new order, with a confirmation for a path change', async () => {
        const unpublished = project({ published: false });
        api.patchProject.mockResolvedValue(unpublished);
        const { confirmations } = setup(`/${SLUG}/settings`, {
            projects: [unpublished],
        });
        await screen.findByRole('heading', {
            name: 'Sakura Character Rig Settings',
        });

        type(field('CDN folder:'), 'blender/sacr/');
        expect(
            screen.getByText(
                /changes the CDN folder, which asks for your password/,
            ),
        ).toBeInTheDocument();
        click(screen.getByRole('button', { name: 'Move beta up' }));
        click(screen.getByRole('button', { name: 'Remove canary' }));
        click(screen.getByRole('button', { name: 'Save' }));
        await settle();

        expect(confirmations).toHaveBeenCalledTimes(1);
        expect(api.patchProject).toHaveBeenCalledWith(
            SLUG,
            expect.objectContaining({
                cdnPrefix: 'blender/sacr/',
                updatedAt: unpublished.updatedAt,
                branches: [
                    { key: 'beta', prefix: 'B', description: 'beta channel' },
                    {
                        key: 'release',
                        prefix: 'R',
                        description: 'release channel',
                    },
                ],
            }),
        );
    });

    it('holds a repeated branch key back', async () => {
        setup(`/${SLUG}/settings`);
        await screen.findByRole('heading', {
            name: 'Sakura Character Rig Settings',
        });
        click(screen.getByRole('button', { name: 'Add branch' }));
        type(screen.getByLabelText('Key of new branch'), 'beta');
        const rows = screen.getAllByRole('listitem');
        expect(within(rows.at(-1)!).getByRole('alert')).toHaveTextContent(
            'Another branch is called beta.',
        );
        click(screen.getByRole('button', { name: 'Save' }));
        await settle();
        expect(api.patchProject).not.toHaveBeenCalled();
    });

    it("shows the API's refusal", async () => {
        api.patchProject.mockRejectedValue(
            new ApiError('Could not save the project', 409, {
                code: 'conflict',
                message: 'The canary branch has releases.',
            }),
        );
        setup(`/${SLUG}/settings`);
        await screen.findByRole('heading', {
            name: 'Sakura Character Rig Settings',
        });
        click(screen.getByRole('button', { name: 'Remove canary' }));
        click(screen.getByRole('button', { name: 'Save' }));
        await settle();
        expect(
            screen.getByText('The canary branch has releases.', {
                selector: '.form-error',
            }),
        ).toBeInTheDocument();
    });
});
