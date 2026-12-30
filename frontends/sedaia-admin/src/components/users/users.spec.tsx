import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import { ApiError } from '@sedaia/api';
import { createRouter, memoryHistory, query } from '@solidjs/router';
import type {
    AdminInviteResponse,
    AdminUser,
} from '@sedaia/types/api/v2/responses';
import { flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionState } from '~/lib/releases/fixtures';
import { SessionContext } from '~/lib/session';
import {
    StepUpCancelled,
    StepUpContext,
    type StepUpState,
} from '~/lib/step-up';
import UsersPage from '~/pages/private/Users';

const data = vi.hoisted(() => ({ users: [] as unknown[] }));

const api = vi.hoisted(() => ({
    listUsers: vi.fn(),
    inviteUser: vi.fn(),
    resendInvite: vi.fn(),
    revokeInvite: vi.fn(),
    disableUser: vi.fn(),
    enableUser: vi.fn(),
}));

vi.mock('@solidjs/meta', () => ({ Title: () => null }));
vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    ...api,
    // A real query, so revalidating it reads the list again
    listUsers: query(() => api.listUsers(), 'listUsers'),
}));

// jsdom's dialogs may lack showModal; the dialogs only need open to follow it
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
};

const elevations = vi.fn();
const stepUp: StepUpState = {
    withConfirmation: (action) => action(),
    withElevation: (action) => elevations(action),
    withStepUp: (action) => action(),
};

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);
beforeEach(() => {
    query.clear();
    for (const fn of Object.values(api)) fn.mockReset();
    api.listUsers.mockImplementation(() => Promise.resolve(data.users));
    elevations.mockReset();
    elevations.mockImplementation((action: () => Promise<unknown>) => action());
});

const click = (el: Element) => (fire.click(el), flush());
const type = (label: string, value: string) => (
    fire.input(screen.getByLabelText(label), { target: { value } }),
    flush()
);

async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
}

function user(overrides: Partial<AdminUser> = {}): AdminUser {
    const username = overrides.username ?? 'mika';
    return {
        id: `id-${username}`,
        username,
        displayName: `${username} name`,
        email: `${username}@example.test`,
        role: 'user',
        avatarUrl: null,
        disabled: false,
        createdAt: '2026-12-01T00:00:00.000Z',
        hasPasskey: false,
        invite: { state: 'open', expiresAt: '2026-12-26T00:00:00.000Z' },
        ...overrides,
    };
}

function invited(emailSent: boolean): AdminInviteResponse {
    return { ...user({ username: 'aoi' }), emailSent };
}

async function mount(users: AdminUser[], role: 'user' | 'sudoer' = 'sudoer') {
    data.users = users;
    // The list is a real query, which needs a router
    const Router = createRouter({
        history: memoryHistory('/'),
        routes: [{ path: '*all', component: UsersPage }],
    });
    // The session fixture signs in as sakura
    render(() => (
        <SessionContext value={sessionState(role)}>
            <StepUpContext value={stepUp}>
                <Router>
                    {(props) => (
                        <Loading fallback={<p>Loading…</p>}>
                            {props.children}
                        </Loading>
                    )}
                </Router>
            </StepUpContext>
        </SessionContext>
    ));
    await screen.findByRole('heading', { name: 'Users' });
    if (role === 'sudoer') await screen.findByRole('table');
    await settle();
}

/** The names of a row's buttons, leaving out those of its closed dialogs. */
function actions(username: string) {
    const row = screen.getByText(username).closest('tr')!;
    return Array.from(
        row.querySelectorAll('.users-actions button'),
        (button) => button.textContent,
    );
}

function fillInvite(username: string) {
    click(screen.getByRole('button', { name: 'Invite user' }));
    type('Username', username);
    type('Display name', 'Aoi');
    type('Email', 'aoi@example.test');
}

const send = () => click(screen.getByRole('button', { name: 'Send invite' }));

describe('UsersPage', () => {
    it('tells a user they may not, without asking for the list', async () => {
        await mount([], 'user');
        expect(screen.getByRole('alert')).toHaveTextContent(
            "You aren't allowed to manage users.",
        );
        expect(api.listUsers).not.toHaveBeenCalled();
        expect(
            screen.queryByRole('button', { name: 'Invite user' }),
        ).toBeNull();
    });

    it('lists each account with its invite state and offers what applies to it', async () => {
        const expiry = '2026-12-26T00:00:00.000Z';
        await mount([
            user({ username: 'open-one' }),
            user({
                username: 'expired-one',
                invite: { state: 'expired', expiresAt: expiry },
            }),
            user({
                username: 'revoked-one',
                invite: { state: 'revoked', expiresAt: expiry },
            }),
            user({
                username: 'used-one',
                hasPasskey: true,
                invite: { state: 'used', expiresAt: expiry },
            }),
            user({
                username: 'abandoned-one',
                invite: { state: 'used', expiresAt: expiry },
            }),
            user({
                username: 'off-one',
                disabled: true,
                invite: { state: 'revoked', expiresAt: expiry },
            }),
            user({
                username: 'root-one',
                role: 'root',
                email: null,
                hasPasskey: true,
                invite: { state: 'none', expiresAt: null },
            }),
            user({ username: 'sakura', role: 'sudoer', hasPasskey: true }),
        ]);

        const row = (name: string) => screen.getByText(name).closest('tr')!;
        expect(row('open-one')).toHaveTextContent('Open');
        expect(row('open-one')).toHaveTextContent('2026');
        expect(row('expired-one')).toHaveTextContent('Expired');
        expect(row('off-one')).toHaveTextContent('Disabled');
        expect(row('root-one')).toHaveTextContent('None');

        expect(actions('open-one')).toEqual([
            'Resend',
            'Revoke invite',
            'Disable',
        ]);
        expect(actions('expired-one')).toEqual(['Resend', 'Disable']);
        expect(actions('revoked-one')).toEqual(['Resend', 'Disable']);
        expect(actions('used-one')).toEqual(['Disable']);
        expect(actions('abandoned-one')).toEqual(['Resend', 'Disable']);
        expect(actions('off-one')).toEqual(['Enable']);
        expect(actions('root-one')).toEqual([]);
        expect(actions('sakura')).toEqual([]);
    });

    it("links each row to that account's activity", async () => {
        await mount([user()]);
        expect(
            screen.getByRole('link', { name: 'Activity of mika' }),
        ).toHaveAttribute('href', '/dashboard/audit?user=id-mika');
    });

    it.each([
        ['has a dot', 'aoi.example'],
        ['has a capital', 'Aoi'],
        ['has a space', 'a oi'],
        ['is empty', ''],
        ['is too long', 'a'.repeat(65)],
    ])('refuses a username that %s before asking the API', async (_, name) => {
        await mount([]);
        fillInvite(name);
        send();
        await settle();
        const dialog = screen.getByLabelText('Username').closest('dialog')!;
        expect(within(dialog).getByRole('alert')).toHaveTextContent(
            'lowercase letters, digits, - and _',
        );
        expect(elevations).not.toHaveBeenCalled();
        expect(api.inviteUser).not.toHaveBeenCalled();
    });

    it('invites behind the step-up and says where the email went', async () => {
        await mount([]);
        api.inviteUser.mockResolvedValue(invited(true));
        fillInvite(' a_o-1 ');
        click(screen.getByRole('radio', { name: 'Sudoer' }));
        send();
        await settle();
        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.inviteUser).toHaveBeenCalledWith({
            username: 'a_o-1',
            displayName: 'Aoi',
            email: 'aoi@example.test',
            role: 'sudoer',
        });
        expect(screen.getByRole('status')).toHaveTextContent(
            'Invite emailed to aoi@example.test.',
        );
    });

    it("says the email couldn't be sent and resends it", async () => {
        await mount([]);
        api.inviteUser.mockResolvedValue(invited(false));
        api.resendInvite.mockResolvedValue(invited(true));
        fillInvite('aoi');
        send();
        await settle();
        expect(
            screen.getByText(
                "The account was created but the email couldn't be sent.",
            ),
        ).toBeInTheDocument();

        click(screen.getByRole('button', { name: 'Resend the invite to aoi' }));
        await settle();
        expect(api.resendInvite).toHaveBeenCalledWith('id-aoi');
        expect(elevations).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('status')).toHaveTextContent('Invite emailed');
    });

    it('confirms a disable by naming the account, then steps up', async () => {
        await mount([user()]);
        api.disableUser.mockResolvedValue(undefined);
        click(screen.getByRole('button', { name: 'Disable mika' }));
        const dialog = screen
            .getByRole('heading', { name: 'Disable mika?' })
            .closest('dialog')!;
        expect(dialog.open).toBe(true);
        expect(elevations).not.toHaveBeenCalled();

        api.listUsers.mockClear();
        click(within(dialog).getByRole('button', { name: 'Disable' }));
        await settle();
        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.disableUser).toHaveBeenCalledWith('id-mika');
        expect(dialog.open).toBe(false);
        expect(api.listUsers).toHaveBeenCalled();
    });

    it('confirms a revoke before revoking', async () => {
        await mount([user()]);
        api.revokeInvite.mockResolvedValue(undefined);
        click(
            screen.getByRole('button', { name: 'Revoke the invite to mika' }),
        );
        const dialog = screen
            .getByRole('heading', { name: 'Revoke the invite to mika?' })
            .closest('dialog')!;
        expect(api.revokeInvite).not.toHaveBeenCalled();
        click(within(dialog).getByRole('button', { name: 'Revoke invite' }));
        await settle();
        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.revokeInvite).toHaveBeenCalledWith('id-mika');
    });

    it('enables without a confirm dialog', async () => {
        await mount([user({ disabled: true })]);
        api.enableUser.mockResolvedValue(undefined);
        api.listUsers.mockClear();
        click(screen.getByRole('button', { name: 'Enable mika' }));
        await settle();
        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.enableUser).toHaveBeenCalledWith('id-mika');
        expect(api.listUsers).toHaveBeenCalled();
    });

    it('shows nothing for a cancelled step-up and the refusal otherwise', async () => {
        await mount([user()]);
        elevations.mockRejectedValueOnce(new StepUpCancelled());
        const resend = screen.getByRole('button', {
            name: 'Resend the invite to mika',
        });
        click(resend);
        await settle();
        expect(api.resendInvite).not.toHaveBeenCalled();
        expect(screen.queryByText(/already set up/)).toBeNull();
        const row = screen.getByText('mika').closest('tr')!;
        expect(row.querySelector('.form-error')).toBeNull();

        api.resendInvite.mockRejectedValue(
            new ApiError('Could not resend the invite', 409, {
                error: 'This account is already set up',
            }),
        );
        click(resend);
        await settle();
        expect(row.querySelector('.form-error')).toHaveTextContent(
            'This account is already set up.',
        );
    });
});
