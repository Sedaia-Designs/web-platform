import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
} from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import { flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Invite from './Invite';

const enrollPasskey = vi.hoisted(() => vi.fn());

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    postEnrollPasskey: enrollPasskey,
}));

vi.mock('~/router', () => ({
    paths: {
        dashboard: () => '/dashboard',
        login: () => '/login',
        privacy: () => '/privacy',
    },
}));

const INVALID =
    'This invite link is invalid or has expired. Ask the person who invited you to send a new one.';

const fetchMock = vi.fn();

beforeEach(() => {
    fetchMock.mockReset();
    enrollPasskey.mockReset();
    vi.stubGlobal('fetch', fetchMock);
});

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

/** Opens the page as a browser would at `address`. */
function open(address: string) {
    window.history.replaceState(null, '', address);
    const history = memoryHistory('/invite');
    const Router = createRouter({
        history,
        routes: [
            { path: '/invite', component: Invite },
            { path: '/dashboard', component: () => <p>Dashboard page</p> },
        ],
    });
    render(() => (
        <Router>
            {(props) => (
                <Loading fallback={<p>Loading…</p>}>{props.children}</Loading>
            )}
        </Router>
    ));
    flush();
}

// Solid 2 batches updates until a flush
const click = (name: string) => (
    fire.click(screen.getByRole('button', { name })),
    flush()
);

const type = (label: string, value: string) => {
    const input = screen.getByLabelText(label) as HTMLInputElement;
    input.value = value;
    fire.input(input);
    flush();
};

const accepted = () =>
    Response.json({ next: 'password-reset', username: 'mika' });

async function reachPasswordStep() {
    fetchMock.mockResolvedValueOnce(accepted());
    open('/invite#the-token');
    click('Set up your account');
    await screen.findByRole('button', { name: 'Change password' });
}

async function choosePassword() {
    fetchMock.mockResolvedValueOnce(Response.json({ next: 'enroll-passkey' }));
    type('New password:', 'a new passphrase');
    type('Confirm password:', 'a new passphrase');
    click('Change password');
    await screen.findByRole('button', { name: 'Create passkey' });
}

describe('Invite', () => {
    it('says the link is invalid when it holds no token', () => {
        open('/invite');

        expect(screen.getByRole('alert')).toHaveTextContent(INVALID);
        expect(
            screen.queryByRole('button', { name: 'Set up your account' }),
        ).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('takes the token out of the address and sends nothing on load', () => {
        open('/invite#the-token');

        expect(window.location.pathname).toBe('/invite');
        expect(window.location.hash).toBe('');
        expect(
            screen.getByRole('button', { name: 'Set up your account' }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('sends the token on the click and moves to the password step', async () => {
        await reachPasswordStep();

        expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
            '/v2/admin/login/invite',
            expect.objectContaining({
                method: 'POST',
                body: JSON.stringify({ token: 'the-token' }),
            }),
        );
        expect(
            screen.getByText(
                'Choose a password of 8 to 64 characters for your account, mika.',
            ),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Set up your account' }),
        ).toBeNull();
    });

    it('says the link is invalid on a 401, with no retry', async () => {
        fetchMock.mockResolvedValue(
            Response.json({ error: 'Invalid attempt' }, { status: 401 }),
        );
        open('/invite#the-token');
        click('Set up your account');

        expect(await screen.findByRole('alert')).toHaveTextContent(INVALID);
        expect(
            screen.queryByRole('button', { name: 'Set up your account' }),
        ).toBeNull();
    });

    it('can be retried after too many attempts', async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json({ error: 'Too many' }, { status: 429 }),
        );
        open('/invite#the-token');
        click('Set up your account');
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Too many sign-in attempts. Wait a minute, then try again.',
        );

        fetchMock.mockResolvedValueOnce(accepted());
        click('Set up your account');

        expect(
            await screen.findByRole('button', { name: 'Change password' }),
        ).toBeInTheDocument();
    });

    it('enrolls a passkey after the password, then opens the dashboard', async () => {
        enrollPasskey.mockResolvedValue({ username: 'mika' });
        await reachPasswordStep();
        await choosePassword();

        click('Create passkey');

        expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    });

    it('asks for a new invite or a sign-in on "Start over"', async () => {
        await reachPasswordStep();

        click('Start over');

        expect(
            screen.getByText(/This invite link can't be used again/),
        ).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'sign in' })).toHaveAttribute(
            'href',
            '/login',
        );
        expect(
            screen.queryByRole('button', { name: 'Change password' }),
        ).toBeNull();
    });
});
