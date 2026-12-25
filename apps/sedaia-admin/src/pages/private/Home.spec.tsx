import { cleanup, render, screen, within } from '@solidjs/testing-library';
import type { AccountRole } from '@sedaia/types/database';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project, sessionState } from '~/lib/releases/fixtures';
import { SessionContext } from '~/lib/session';
import type { ReleaseProjectResponse } from '~/types';
import Home from './Home';

const api = vi.hoisted(() => ({ listReleaseProjects: vi.fn() }));

vi.mock('@solidjs/meta', () => ({ Title: () => null }));
vi.mock('~/api', () => ({
    listReleaseProjects: api.listReleaseProjects,
    releaseErrorMessage: (error: Error) => error.message,
}));
// A plain stand-in keeps the router out of the test
vi.mock('~/router', () => ({
    paths: {
        dashboard: Object.assign(() => '/dashboard', {
            renders: () => '/dashboard/renders',
            users: () => '/dashboard/users',
            audit: () => '/dashboard/audit',
            releases: (slug?: string) =>
                slug
                    ? () => `/dashboard/releases/${slug}`
                    : '/dashboard/releases',
        }),
    },
}));

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);
// Braces, since Vitest calls a function a hook returns, and mockReset() returns the mock
beforeEach(() => {
    api.listReleaseProjects.mockReset();
});

function renderHome(
    projects: Promise<ReleaseProjectResponse[]>,
    role: AccountRole = 'sudoer',
) {
    api.listReleaseProjects.mockReturnValue(projects);
    render(() => (
        <SessionContext value={sessionState(role)}>
            <Home />
        </SessionContext>
    ));
}

const region = (name: string) => within(screen.getByRole('region', { name }));

describe('Home', () => {
    it("shows the user's account and the tools", async () => {
        renderHome(Promise.resolve([]));
        await screen.findByText("You don't manage any projects yet.");
        expect(region('Your account').getByText('sakura')).toBeVisible();
        expect(region('Your account').getByText('Sudoer')).toBeVisible();
        expect(
            region('Applications')
                .getAllByRole('link')
                .map((link) => link.getAttribute('href')),
        ).toEqual([
            '/dashboard/renders',
            '/dashboard/releases',
            '/dashboard/users',
            '/dashboard/audit',
        ]);
    });

    it.each([
        ['root', true],
        ['sudoer', true],
        ['user', false],
    ] as const)(
        'offers the Users and Audit log cards to %s: %s',
        async (role, shown) => {
            renderHome(Promise.resolve([]), role);
            await screen.findByText("You don't manage any projects yet.");
            expect(
                region('Applications').queryByRole('link', {
                    name: /Users/,
                }) !== null,
            ).toBe(shown);
            expect(
                region('Applications').queryByRole('link', {
                    name: /Audit log/,
                }) !== null,
            ).toBe(shown);
        },
    );

    it.each([
        ['root', false],
        ['sudoer', false],
        ['user', true],
    ] as const)(
        'offers the Activity card to %s only: %s',
        async (role, shown) => {
            renderHome(Promise.resolve([]), role);
            await screen.findByText("You don't manage any projects yet.");
            const activity = region('Applications').queryByRole('link', {
                name: /^Activity/,
            });
            expect(activity !== null).toBe(shown);
            if (activity) {
                expect(activity).toHaveAttribute('href', '/dashboard/audit');
            }
        },
    );

    it('lists only the projects the user can manage', async () => {
        renderHome(
            Promise.resolve([
                project(),
                project({ slug: 'other', name: 'Other', canManage: false }),
            ]),
        );
        expect(
            await screen.findByRole('link', { name: /Sakura Character Rig/ }),
        ).toHaveAttribute('href', '/dashboard/releases/sakura-character-rig');
        expect(screen.queryByText('Other')).toBeNull();
    });

    it("keeps the rest of the page when the projects don't load", async () => {
        renderHome(Promise.reject(new Error('No connection')));
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'No connection',
        );
        expect(region('Applications').getAllByRole('link')).toHaveLength(4);
    });
});
