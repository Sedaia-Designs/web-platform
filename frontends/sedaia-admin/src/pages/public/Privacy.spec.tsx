import { cleanup, render, screen } from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import { flush, Loading, type Component } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Invite from './Invite';
import Login from './Login';
import Privacy from './Privacy';

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    // Signed out, so the login page stays on its form
    getSession: () => Promise.reject(new Error('signed out')),
}));

vi.mock('~/router', () => ({
    paths: {
        dashboard: () => '/dashboard',
        login: () => '/login',
        privacy: () => '/privacy',
    },
}));

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);

function open(path: string, component: Component) {
    const history = memoryHistory(path);
    const Router = createRouter({ history, routes: [{ path, component }] });
    render(() => (
        <Router>
            {(props) => (
                <Loading fallback={<p>Loading…</p>}>{props.children}</Loading>
            )}
        </Router>
    ));
    flush();
}

describe('Privacy', () => {
    it('shows the notice under its headings, with its date', () => {
        open('/privacy', Privacy);

        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
            'Admin Panel Privacy Notice',
        );
        expect(
            screen
                .getAllByRole('heading', { level: 2 })
                .map((heading) => heading.textContent),
        ).toEqual([
            'Who this covers',
            'What we store',
            'Your email address',
            'Service providers',
            'How long we keep it',
            'Changes',
        ]);
        expect(
            screen.getByText('Last updated December 26, 2026'),
        ).toBeInTheDocument();
    });

    it('says what users can see and report in the audit log, and what reviews hold', () => {
        open('/privacy', Privacy);

        expect(
            screen.getByText(
                /On the Activity page you can see your own entries/,
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByText(
                /and you can\s+report an entry you don't recognise/,
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByText(
                /Reviews of audit-log entries: your report of one/,
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByText(
                /Audit-log entries are\s+deleted a year after they were made, together with their\s+reviews/,
            ),
        ).toBeInTheDocument();
    });

    it('says sudoers and root are emailed about a report, with no IP, user agent or details', () => {
        open('/privacy', Privacy);

        expect(
            screen.getByText(/you are also emailed when a user reports/),
        ).toBeInTheDocument();
        expect(
            screen.getByText(/never an IP\s+address, user agent or details/),
        ).toBeInTheDocument();
    });

    it('says the uptime monitor caches sudoer and root addresses for outage emails', () => {
        open('/privacy', Privacy);

        expect(
            screen.getByText(
                /keeps a copy of\s+those email addresses in a Cloudflare Durable Object/,
            ),
        ).toBeInTheDocument();
    });

    it.each([
        ['/login', Login],
        ['/invite', Invite],
    ])('is linked from %s, in a new tab', (path, page) => {
        open(path, page);

        const link = screen.getByRole('link', { name: 'Privacy notice' });
        expect(link).toHaveAttribute('href', '/privacy');
        expect(link).toHaveAttribute('target', '_blank');
    });
});
