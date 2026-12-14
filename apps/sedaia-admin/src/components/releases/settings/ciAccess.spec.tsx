import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import { ApiError } from '@sedaia/api';
import { Errored, flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project, sessionState } from '~/lib/releases/fixtures';
import { SessionContext } from '~/lib/session';
import { StepUpContext, type StepUpState } from '~/lib/step-up';
import type {
    ApiKeySetup,
    ApiKeySummary,
    ReleaseProjectManager,
} from '~/types';
import CiKeysSection from './CiKeysSection';
import ManagersSection from './ManagersSection';

const data = vi.hoisted(() => ({
    keys: [] as unknown[],
    managers: [] as unknown[],
}));

const api = vi.hoisted(() => ({
    createKey: vi.fn(),
    getKeySetup: vi.fn(),
    revokeKey: vi.fn(),
    addManager: vi.fn(),
    removeManager: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    listKeys: Object.assign(() => Promise.resolve(data.keys), {
        key: 'listKeys',
        keyFor: (slug: string) => `listKeys[${slug}]`,
    }),
    listManagers: Object.assign(() => Promise.resolve(data.managers), {
        key: 'listManagers',
        keyFor: (slug: string) => `listManagers[${slug}]`,
    }),
    ...api,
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
    elevations.mockReset();
    elevations.mockImplementation((action: () => Promise<unknown>) => action());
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

const elevations = vi.fn();
const stepUp: StepUpState = {
    withConfirmation: (action) => action(),
    withElevation: (action) => elevations(action),
    withStepUp: (action) => action(),
};

function mount(children: () => unknown) {
    render(() => (
        <SessionContext value={sessionState('user')}>
            <StepUpContext value={stepUp}>
                <Loading fallback={<p>Loading…</p>}>
                    <Errored
                        fallback={(error) => (
                            <p role={'alert'}>{String(error())}</p>
                        )}
                    >
                        {children() as never}
                    </Errored>
                </Loading>
            </StepUpContext>
        </SessionContext>
    ));
}

const TOKEN = 'sedaia_ci_ABCDEFGHJKMN_dGVzdC1zZWNyZXQ';

function summary(overrides: Partial<ApiKeySummary> = {}): ApiKeySummary {
    return {
        id: crypto.randomUUID(),
        name: 'forgejo-main',
        scope: 'draft',
        branches: [],
        status: 'active',
        createdBy: 'sakura',
        createdAt: '2026-12-01T00:00:00.000Z',
        expiresAt: '2027-03-01T00:00:00.000Z',
        lastUsedAt: null,
        lastUsedIp: null,
        revokedAt: null,
        revokedBy: null,
        ...overrides,
    };
}

const setup: ApiKeySetup = {
    secret: { name: 'SEDAIA_CI_KEY' },
    variables: {
        SEDAIA_API_URL: 'https://api.example.test',
        SEDAIA_PROJECT: 'sakura-character-rig',
    },
    target: {
        project: 'sakura-character-rig',
        branches: [{ key: 'release', prefix: 'R' }],
        fileNameTemplate: null,
        builds: [],
    },
    manifest: {
        branch: 'release',
        version: '',
        changelog: '',
        builds: [],
    },
};

describe('CiKeysSection', () => {
    it('lists keys, dimming revoked and expired ones without a Revoke action', async () => {
        data.keys = [
            summary({ name: 'live-key' }),
            summary({ name: 'soon-key', status: 'expiring' }),
            summary({ name: 'old-key', status: 'revoked' }),
            summary({ name: 'lapsed-key', status: 'expired' }),
            summary({
                name: 'scoped-key',
                branches: ['beta'],
                lastUsedAt: '2026-12-10T00:00:00.000Z',
            }),
        ];
        mount(() => <CiKeysSection project={project()} />);
        await screen.findByText('live-key');

        const row = (name: string) =>
            screen.getByText(name).closest('tr') as HTMLElement;
        expect(row('live-key')).toHaveTextContent('All branches');
        expect(row('live-key')).toHaveTextContent('Never');
        expect(row('scoped-key')).toHaveTextContent('beta');
        expect(row('soon-key')).toHaveTextContent('Expiring soon');
        for (const name of ['old-key', 'lapsed-key']) {
            expect(row(name)).toHaveAttribute('data-status');
            expect(
                within(row(name)).queryByRole('button', { name: /^Revoke/ }),
            ).toBeNull();
            expect(
                within(row(name)).getByRole('button', { name: /^Setup/ }),
            ).toBeTruthy();
        }
        expect(
            within(row('live-key')).getByRole('button', {
                name: 'Revoke live-key',
            }),
        ).toBeTruthy();
    });

    it('creates a key through the elevation wrapper, shows the token once and drops it on reopening', async () => {
        data.keys = [];
        api.createKey.mockResolvedValue({
            key: summary({ name: 'ci' }),
            setup,
            token: TOKEN,
        });
        mount(() => <CiKeysSection project={project()} />);
        await screen.findByText('This project has no CI keys.');

        click(screen.getByRole('button', { name: 'New key' }));
        type(screen.getByLabelText('Name'), 'ci');
        click(screen.getByRole('checkbox', { name: 'beta' }));
        type(screen.getByLabelText('Expires in (days)'), '30');
        click(screen.getByRole('radio', { name: 'Publish' }));
        click(screen.getByRole('button', { name: 'Create key' }));
        await settle();

        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.createKey).toHaveBeenCalledWith('sakura-character-rig', {
            name: 'ci',
            scope: 'publish',
            branches: ['beta'],
            expiresInDays: 30,
        });
        expect(screen.getByLabelText('CI key token')).toHaveValue(TOKEN);
        expect(screen.getByText(/shown only this once/)).toBeTruthy();
        expect(screen.getByText('SEDAIA_CI_KEY')).toBeTruthy();
        expect(
            screen.getByText('SEDAIA_PROJECT = sakura-character-rig'),
        ).toBeTruthy();
        expect(
            screen.getByRole('button', { name: 'Copy manifest template' }),
        ).toBeTruthy();

        // Closing, by the close event as Escape fires it, then opening again
        const dialog = screen
            .getByLabelText('CI key token')
            .closest('dialog') as HTMLDialogElement;
        dialog.close();
        fire(dialog, new Event('close'));
        flush();
        click(screen.getByRole('button', { name: 'New key' }));
        expect(screen.queryByLabelText('CI key token')).toBeNull();
        expect(document.body.innerHTML).not.toContain(TOKEN);
        expect(screen.getByLabelText('Name')).toHaveValue('');
    });

    it('defaults to every branch and 90 days', async () => {
        data.keys = [];
        api.createKey.mockResolvedValue({
            key: summary(),
            setup,
            token: TOKEN,
        });
        mount(() => <CiKeysSection project={project()} />);
        await screen.findByText('This project has no CI keys.');
        click(screen.getByRole('button', { name: 'New key' }));
        expect(
            screen.getByText(/None checked means every branch/),
        ).toBeTruthy();
        type(screen.getByLabelText('Name'), 'ci');
        click(screen.getByRole('button', { name: 'Create key' }));
        await settle();
        expect(api.createKey).toHaveBeenCalledWith('sakura-character-rig', {
            name: 'ci',
            scope: 'draft',
            branches: [],
            expiresInDays: 90,
        });
    });

    it('shows no error when the step-up is cancelled, and the API refusal otherwise', async () => {
        data.keys = [];
        mount(() => <CiKeysSection project={project()} />);
        await screen.findByText('This project has no CI keys.');
        click(screen.getByRole('button', { name: 'New key' }));
        type(screen.getByLabelText('Name'), 'ci');

        const { StepUpCancelled } = await import('~/lib/step-up');
        elevations.mockRejectedValueOnce(new StepUpCancelled());
        click(screen.getByRole('button', { name: 'Create key' }));
        await settle();
        expect(api.createKey).not.toHaveBeenCalled();
        const dialog = screen.getByLabelText('Name').closest('dialog')!;
        expect(within(dialog).getByRole('alert')).toHaveTextContent('');

        api.createKey.mockRejectedValue(
            new ApiError('Could not create the CI key', 409, {
                code: 'name_taken',
                message: 'The project already has a key by that name.',
            }),
        );
        click(screen.getByRole('button', { name: 'Create key' }));
        await settle();
        expect(within(dialog).getByRole('alert')).toHaveTextContent(
            'The project already has a key by that name.',
        );
    });

    it('confirms a revoke by naming the key, then revokes it through elevation', async () => {
        const key = summary({ name: 'forgejo-main' });
        data.keys = [key];
        api.revokeKey.mockResolvedValue({ ...key, status: 'revoked' });
        mount(() => <CiKeysSection project={project()} />);
        await screen.findByText('forgejo-main');

        click(screen.getByRole('button', { name: 'Revoke forgejo-main' }));
        expect(
            screen.getByRole('heading', { name: 'Revoke forgejo-main?' }),
        ).toBeTruthy();
        expect(
            screen.getByText('CI using it stops working at once.'),
        ).toBeTruthy();
        expect(api.revokeKey).not.toHaveBeenCalled();
        const dialog = screen
            .getByRole('heading', { name: 'Revoke forgejo-main?' })
            .closest('dialog')!;
        click(within(dialog).getByRole('button', { name: 'Revoke' }));
        await settle();
        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.revokeKey).toHaveBeenCalledWith(
            'sakura-character-rig',
            key.id,
        );
    });

    it('loads a key setup on open, with no token', async () => {
        const key = summary({ name: 'forgejo-main' });
        data.keys = [key];
        api.getKeySetup.mockResolvedValue(setup);
        mount(() => <CiKeysSection project={project()} />);
        await screen.findByText('forgejo-main');
        expect(api.getKeySetup).not.toHaveBeenCalled();

        click(screen.getByRole('button', { name: 'Setup for forgejo-main' }));
        await settle();
        expect(api.getKeySetup).toHaveBeenCalledWith(
            'sakura-character-rig',
            key.id,
        );
        const dialog = screen
            .getByRole('heading', { name: 'Setup for forgejo-main' })
            .closest('dialog')!;
        expect(within(dialog).getByText('SEDAIA_CI_KEY')).toBeTruthy();
        expect(
            within(dialog).getByRole('button', { name: 'Copy secret name' }),
        ).toBeTruthy();
        expect(within(dialog).queryByLabelText('CI key token')).toBeNull();
        expect(dialog.innerHTML).not.toContain('sedaia_ci_');
    });
});

function manager(
    username: string,
    overrides: Partial<ReleaseProjectManager> = {},
): ReleaseProjectManager {
    return {
        username,
        displayName: username,
        role: 'user',
        grantedAt: '2026-12-01T00:00:00.000Z',
        grantedBy: 'root-user',
        ...overrides,
    };
}

describe('ManagersSection', () => {
    it("lists managers, leaving the signed-in user's own row without Remove", async () => {
        // The session fixture signs in as sakura
        data.managers = [manager('sakura'), manager('mika')];
        mount(() => <ManagersSection project={project()} />);
        await screen.findByText('mika');
        expect(screen.getAllByText(/granted by root-user/)).toHaveLength(2);
        expect(
            screen.getByRole('button', { name: 'Remove mika' }),
        ).toBeTruthy();
        expect(
            screen.queryByRole('button', { name: 'Remove sakura' }),
        ).toBeNull();
    });

    it('adds and removes through the elevation wrapper', async () => {
        data.managers = [manager('mika')];
        api.addManager.mockResolvedValue(manager('aoi'));
        api.removeManager.mockResolvedValue([]);
        mount(() => <ManagersSection project={project()} />);
        await screen.findByText('mika');

        type(screen.getByLabelText('Add a manager'), ' aoi ');
        click(screen.getByRole('button', { name: 'Add' }));
        await settle();
        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.addManager).toHaveBeenCalledWith(
            'sakura-character-rig',
            'aoi',
        );
        expect(screen.getByLabelText('Add a manager')).toHaveValue('');

        click(screen.getByRole('button', { name: 'Remove mika' }));
        await settle();
        expect(elevations).toHaveBeenCalledTimes(2);
        expect(api.removeManager).toHaveBeenCalledWith(
            'sakura-character-rig',
            'mika',
        );
    });

    it("shows the API's refusal and nothing for a cancelled step-up", async () => {
        data.managers = [];
        api.addManager.mockRejectedValue(
            new ApiError('Could not add the manager', 404, {
                code: 'not_found',
                message: 'No user has that username.',
            }),
        );
        mount(() => <ManagersSection project={project()} />);
        await screen.findByText(/No one has been granted manage/);
        type(screen.getByLabelText('Add a manager'), 'nobody');
        click(screen.getByRole('button', { name: 'Add' }));
        await settle();
        expect(screen.getByRole('alert')).toHaveTextContent(
            'No user has that username.',
        );

        const { StepUpCancelled } = await import('~/lib/step-up');
        elevations.mockRejectedValueOnce(new StepUpCancelled());
        click(screen.getByRole('button', { name: 'Add' }));
        await settle();
        expect(screen.queryByRole('alert')).toBeNull();
    });
});
