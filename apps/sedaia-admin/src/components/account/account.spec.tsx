import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
} from '@solidjs/testing-library';
import type {
    AccountPasskey,
    AccountResponse,
    AccountSession,
} from '@sedaia/types/api/v2/responses';
import { ApiError } from '@sedaia/api';
import { flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    StepUpCancelled,
    StepUpContext,
    type StepUpState,
} from '~/lib/step-up';
import AddPasskeyDialog from './AddPasskeyDialog';
import PasskeysSection from './PasskeysSection';
import PasswordSection from './PasswordSection';
import ProfileSection from './ProfileSection';
import SessionsSection from './SessionsSection';

const api = vi.hoisted(() => ({
    // Queries carry a key, which the sections revalidate
    listAccountPasskeys: Object.assign(vi.fn(), { key: 'listAccountPasskeys' }),
    listAccountSessions: Object.assign(vi.fn(), { key: 'listAccountSessions' }),
    postPasskeyOptions: vi.fn(),
    registerPasskey: vi.fn(),
    removePasskey: vi.fn(),
    renamePasskey: vi.fn(),
    changePassword: vi.fn(),
    changeEmail: vi.fn(),
    cancelEmailChange: vi.fn(),
    revokeAccountSession: vi.fn(),
    revokeOtherSessions: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    ...api,
}));

// jsdom's dialogs may lack showModal; the dialogs only need open to follow it
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false;
};

afterEach(cleanup);
beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
});

// Solid 2 batches updates until a flush; apply each event's before the next assertion
const fireEvent = {
    click: (el: Element) => (fire.click(el), flush()),
    input: (el: HTMLElement, value: string) => {
        (el as HTMLInputElement).value = value;
        fire.input(el);
        flush();
    },
    submit: (el: Element) => (fire.submit(el), flush()),
};

/**
 * A step-up that runs `confirm` first, counting the password confirmations and the
 * either-kind step-ups (`withStepUp`) it was asked for.
 */
function stepUp(confirm: () => Promise<void> = async () => undefined) {
    const confirmations = vi.fn(confirm);
    const stepUps = vi.fn(confirm);
    const state: StepUpState = {
        withConfirmation: async (action) => {
            await confirmations();
            return action();
        },
        withElevation: (action) => action(),
        withStepUp: async (action) => {
            await stepUps();
            return action();
        },
    };
    return { state, confirmations, stepUps };
}

function passkey(overrides: Partial<AccountPasskey> = {}): AccountPasskey {
    return {
        id: 'key-1',
        nickname: null,
        deviceBound: true,
        transports: ['usb'],
        createdAt: '2026-12-01T10:00:00.000Z',
        lastUsedAt: null,
        ...overrides,
    };
}

function accountSession(
    overrides: Partial<AccountSession> = {},
): AccountSession {
    return {
        id: 'this',
        current: true,
        createdAt: '2026-12-24T10:00:00.000Z',
        lastActivityAt: '2026-12-24T10:30:00.000Z',
        ip: '203.0.113.7',
        userAgent:
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:162.0) Gecko/20100101 Firefox/162.0',
        ...overrides,
    };
}

describe('PasskeysSection', () => {
    function setup(keys: AccountPasskey[], role: 'user' | 'sudoer' = 'sudoer') {
        api.listAccountPasskeys.mockResolvedValue(keys);
        const guard = stepUp();
        render(() => (
            <StepUpContext value={guard.state}>
                <PasskeysSection role={role} />
            </StepUpContext>
        ));
        return guard;
    }

    it('lists each passkey by name, or by kind when it has none', async () => {
        setup([
            passkey({ nickname: 'YubiKey' }),
            passkey({ id: 'key-2', deviceBound: false }),
        ]);
        expect(await screen.findByText('YubiKey')).toBeInTheDocument();
        expect(
            screen.getByText('Synced passkey', {
                selector: '.account-row-title',
            }),
        ).toBeInTheDocument();
    });

    it('warns of nothing with two security keys', async () => {
        setup([passkey(), passkey({ id: 'key-2', nickname: 'Backup' })]);
        await screen.findByText('Backup');
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });

    it('warns when the account has only one passkey', async () => {
        setup([passkey()]);
        expect(await screen.findByRole('status')).toHaveTextContent(
            /only one passkey/,
        );
    });

    it('warns a sudoer who has no security key', async () => {
        setup([
            passkey({ deviceBound: false }),
            passkey({ id: 'key-2', deviceBound: false }),
        ]);
        expect(await screen.findByRole('status')).toHaveTextContent(
            /no security key/,
        );
    });

    it('disables Remove on the only passkey and says why', async () => {
        setup([passkey()]);
        const remove = await screen.findByRole('button', {
            name: 'Remove Security key',
        });
        expect(remove).toBeDisabled();
        expect(remove).toHaveAccessibleDescription(/only passkey/);
    });

    it("disables Remove on a sudoer's last security key", async () => {
        setup([passkey(), passkey({ id: 'synced', deviceBound: false })]);
        expect(
            await screen.findByRole('button', { name: 'Remove Security key' }),
        ).toBeDisabled();
        expect(
            screen.getByRole('button', { name: 'Remove Synced passkey' }),
        ).toBeEnabled();
    });

    it('removes a passkey behind the step-up the API asks for', async () => {
        const guard = setup([
            passkey({ nickname: 'Old key' }),
            passkey({ id: 'key-2', nickname: 'New key' }),
        ]);
        api.removePasskey.mockResolvedValue(undefined);

        fireEvent.click(
            await screen.findByRole('button', { name: 'Remove Old key' }),
        );
        const dialog = screen.getByRole('dialog', { name: 'Remove Old key?' });
        fireEvent.submit(dialog.querySelector('form')!);

        await vi.waitFor(() =>
            expect(api.removePasskey).toHaveBeenCalledWith('key-1'),
        );
        expect(guard.stepUps).toHaveBeenCalledOnce();
        expect(guard.confirmations).not.toHaveBeenCalled();
    });
});

describe('AddPasskeyDialog', () => {
    function setup(guard = stepUp()) {
        const onDone = vi.fn();
        let open = () => {};
        render(() => (
            <StepUpContext value={guard.state}>
                <AddPasskeyDialog
                    bindOpen={(fn) => (open = fn)}
                    onDone={onDone}
                />
            </StepUpContext>
        ));
        open();
        flush();
        return { onDone, guard };
    }

    it('steps up, then registers the passkey with its trimmed name', async () => {
        const options = { challenge: 'abc' };
        api.postPasskeyOptions.mockResolvedValue(options);
        api.registerPasskey.mockResolvedValue(passkey());
        const { onDone, guard } = setup();

        fireEvent.input(screen.getByRole('textbox'), '  YubiKey  ');
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(guard.stepUps).toHaveBeenCalledOnce();
        expect(guard.confirmations).not.toHaveBeenCalled();
        expect(api.registerPasskey).toHaveBeenCalledWith(options, 'YubiKey');
    });

    it('sends no name when the field is blank', async () => {
        api.postPasskeyOptions.mockResolvedValue({});
        api.registerPasskey.mockResolvedValue(passkey());
        const { onDone } = setup();

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await vi.waitFor(() => expect(onDone).toHaveBeenCalledOnce());
        expect(api.registerPasskey).toHaveBeenCalledWith({}, null);
    });

    it('stays open without an error when the step-up is cancelled', async () => {
        const { onDone } = setup(
            stepUp(() => Promise.reject(new StepUpCancelled())),
        );

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        await vi.waitFor(() =>
            expect(
                screen.getByRole('button', { name: 'Continue' }),
            ).toBeEnabled(),
        );
        expect(api.postPasskeyOptions).not.toHaveBeenCalled();
        expect(onDone).not.toHaveBeenCalled();
        expect(screen.getByRole('alert')).toHaveTextContent('');
    });

    it("shows the browser's error when the prompt fails", async () => {
        api.postPasskeyOptions.mockResolvedValue({});
        api.registerPasskey.mockRejectedValue(
            new Error('The passkey prompt was cancelled or timed out.'),
        );
        setup();

        fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
        expect(
            await screen.findByText(/cancelled or timed out/),
        ).toBeInTheDocument();
    });
});

describe('PasswordSection', () => {
    function fill(current: string, next: string, confirm: string) {
        fireEvent.input(screen.getByLabelText('Current password'), current);
        fireEvent.input(screen.getByLabelText('New password'), next);
        fireEvent.input(screen.getByLabelText('Confirm new password'), confirm);
        fireEvent.submit(
            screen
                .getByRole('button', { name: 'Change password' })
                .closest('form')!,
        );
    }

    it("refuses new passwords that don't match, without calling the API", () => {
        render(() => <PasswordSection username={'sakura'} />);
        fill('old password', 'new password', 'other password');
        expect(screen.getByRole('alert')).toHaveTextContent('do not match');
        expect(api.changePassword).not.toHaveBeenCalled();
    });

    it('changes the password and clears the fields', async () => {
        api.changePassword.mockResolvedValue(undefined);
        render(() => <PasswordSection username={'sakura'} />);
        fill('old password', 'new password', 'new password');

        expect(await screen.findByRole('status')).toHaveTextContent(
            'Password changed',
        );
        expect(api.changePassword).toHaveBeenCalledWith(
            'old password',
            'new password',
        );
        expect(screen.getByLabelText('Current password')).toHaveValue('');
    });
});

describe('SessionsSection', () => {
    it('offers Sign out on other sessions only, and signs one out', async () => {
        api.listAccountSessions.mockResolvedValue([
            accountSession(),
            accountSession({
                id: 'other',
                current: false,
                userAgent:
                    'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
            }),
        ]);
        api.revokeAccountSession.mockResolvedValue(undefined);
        render(() => <SessionsSection />);

        expect(await screen.findByText('This session')).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Sign out Firefox on macOS' }),
        ).toBeNull();
        fireEvent.click(
            screen.getByRole('button', { name: 'Sign out Safari on iOS' }),
        );
        await vi.waitFor(() =>
            expect(api.revokeAccountSession).toHaveBeenCalledWith('other'),
        );
    });

    it('signs out every other session at once', async () => {
        api.listAccountSessions.mockResolvedValue([
            accountSession(),
            accountSession({ id: 'other', current: false }),
        ]);
        api.revokeOtherSessions.mockResolvedValue({ revoked: 1 });
        render(() => <SessionsSection />);

        fireEvent.click(
            await screen.findByRole('button', {
                name: 'Sign out other sessions',
            }),
        );
        expect(await screen.findByRole('status')).toHaveTextContent(
            'Signed out 1 session.',
        );
    });

    it('hides Sign out other sessions when this is the only one', async () => {
        api.listAccountSessions.mockResolvedValue([accountSession()]);
        render(() => <SessionsSection />);
        await screen.findByText('This session');
        expect(
            screen.queryByRole('button', { name: 'Sign out other sessions' }),
        ).toBeNull();
    });
});

describe('ProfileSection email', () => {
    const account: AccountResponse = {
        username: 'sakura',
        displayName: 'Sakura',
        email: 'sakura@example.test',
        role: 'sudoer',
        avatarUrl: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        pendingEmail: null,
    };
    const pending = {
        email: 'new@example.test',
        expiresAt: '2026-12-02T00:00:00.000Z',
    };
    const field = () => screen.getByLabelText('Email') as HTMLInputElement;
    const saveButton = () =>
        screen.getAllByRole('button', { name: 'Save' })[1]!;

    function setup(value: AccountResponse = account, guard = stepUp()) {
        render(() => (
            <StepUpContext value={guard.state}>
                <ProfileSection account={value} />
            </StepUpContext>
        ));
        return guard;
    }

    it('shows the address in an email field, with Save off until it changes', () => {
        setup();
        expect(field()).toHaveValue('sakura@example.test');
        expect(field()).toHaveAttribute('type', 'email');
        expect(saveButton()).toBeDisabled();

        fireEvent.input(field(), ' SAKURA@example.test ');
        expect(saveButton()).toBeDisabled();
    });

    it('starts empty for an account without one', () => {
        setup({ ...account, email: null });
        expect(field()).toHaveValue('');
        expect(field()).toHaveAttribute('placeholder', 'None');
    });

    it('confirms the password, then asks for the trimmed, lowercased address', async () => {
        api.changeEmail.mockResolvedValue({
            ...account,
            pendingEmail: pending,
            emailSent: true,
        });
        const guard = setup();

        fireEvent.input(field(), '  New@Example.test ');
        fireEvent.click(saveButton());

        expect(
            await screen.findByText(
                'Check the new address for a link to confirm it.',
            ),
        ).toBeInTheDocument();
        expect(guard.confirmations).toHaveBeenCalledOnce();
        expect(api.changeEmail).toHaveBeenCalledWith('new@example.test');
    });

    it("says so when the link couldn't be sent", async () => {
        api.changeEmail.mockResolvedValue({
            ...account,
            pendingEmail: pending,
            emailSent: false,
        });
        setup();

        fireEvent.input(field(), 'new@example.test');
        fireEvent.click(saveButton());

        expect(await screen.findByRole('alert')).toHaveTextContent(
            "The confirmation link couldn't be sent.",
        );
    });

    it('shows a pending address, which Cancel drops', async () => {
        api.cancelEmailChange.mockResolvedValue(account);
        setup({ ...account, pendingEmail: pending });

        expect(field()).toHaveValue('sakura@example.test');
        expect(
            screen.getByText(/Waiting for new@example.test to be confirmed/),
        ).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        await vi.waitFor(() =>
            expect(api.cancelEmailChange).toHaveBeenCalledOnce(),
        );
    });

    it('shows nothing when the password dialog is cancelled', async () => {
        setup(
            account,
            stepUp(() => Promise.reject(new StepUpCancelled())),
        );

        fireEvent.input(field(), 'new@example.test');
        fireEvent.click(saveButton());

        await vi.waitFor(() => expect(saveButton()).toBeEnabled());
        expect(api.changeEmail).not.toHaveBeenCalled();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(
            screen.queryByText(
                'Check the new address for a link to confirm it.',
            ),
        ).toBeNull();
    });

    it("shows the API's refusal", async () => {
        api.changeEmail.mockRejectedValue(
            new ApiError('Could not change your email address', 409, {
                error: 'That email is already taken',
            }),
        );
        setup();

        fireEvent.input(field(), 'taken@example.test');
        fireEvent.click(saveButton());

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'That email is already taken.',
        );
    });
});
