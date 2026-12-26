import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
} from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import { flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConfirmEmail from './ConfirmEmail';

vi.mock('~/router', () => ({
    paths: {
        login: () => '/login',
        privacy: () => '/privacy',
    },
}));

const INVALID =
    'This link is invalid or has expired. Enter the address again on your account page to get a new one.';

const fetchMock = vi.fn();

beforeEach(() => {
    fetchMock.mockReset();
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
    const Router = createRouter({
        history: memoryHistory('/confirm-email'),
        routes: [{ path: '/confirm-email', component: ConfirmEmail }],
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

const confirmButton = () =>
    screen.getByRole('button', { name: 'Confirm this address' });

describe('ConfirmEmail', () => {
    it('sends nothing until the button is pressed, and drops the token from the address bar', () => {
        open('/confirm-email#the-token');

        expect(confirmButton()).toBeInTheDocument();
        expect(fetchMock).not.toHaveBeenCalled();
        expect(window.location.hash).toBe('');
    });

    it('confirms with the token and says so', async () => {
        fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
        open('/confirm-email#the-token');

        fire.click(confirmButton());
        flush();

        expect(
            await screen.findByText(/Your email address is confirmed/),
        ).toBeInTheDocument();
        const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
        expect(url).toMatch(/\/v2\/admin\/login\/email$/);
        expect(JSON.parse(init.body as string)).toEqual({
            token: 'the-token',
        });
    });

    it('says the link is invalid without a token', () => {
        open('/confirm-email');

        expect(screen.getByRole('alert')).toHaveTextContent(INVALID);
    });

    it('says the link is invalid once the API refuses it', async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json({ error: 'Invalid attempt' }, { status: 401 }),
        );
        open('/confirm-email#the-token');

        fire.click(confirmButton());
        flush();

        expect(await screen.findByRole('alert')).toHaveTextContent(INVALID);
        expect(
            screen.queryByRole('button', { name: 'Confirm this address' }),
        ).toBeNull();
    });

    it("shows the API's message when another account took the address", async () => {
        fetchMock.mockResolvedValueOnce(
            Response.json(
                { error: 'Another account has this address now.' },
                { status: 409 },
            ),
        );
        open('/confirm-email#the-token');

        fire.click(confirmButton());
        flush();

        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Another account has this address now.',
        );
        expect(confirmButton()).toBeEnabled();
    });
});
