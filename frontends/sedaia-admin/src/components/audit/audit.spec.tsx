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
    AdminAuditEntry,
    AdminAuditReview,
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
import AuditPage from '~/pages/private/Audit';

const api = vi.hoisted(() => ({
    list: vi.fn(),
    entry: vi.fn(),
    listUsers: vi.fn(),
    postAuditReview: vi.fn(),
    revokeAuditSession: vi.fn(),
    disableUser: vi.fn(),
    revokeAccountSession: vi.fn(),
    revokeOtherSessions: vi.fn(),
}));

vi.mock('@solidjs/meta', () => ({ Title: () => null }));
vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    ...api,
    // Real queries, so revalidating them reads again
    listAuditEntries: query(
        (filters: unknown, before?: number) => api.list(filters, before),
        'listAuditEntries',
    ),
    getAuditEntry: query((id: number) => api.entry(id), 'getAuditEntry'),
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
    api.listUsers.mockResolvedValue([
        { id: USER_ID, username: 'mika', displayName: 'Mika' },
    ]);
    api.postAuditReview.mockResolvedValue({});
    elevations.mockReset();
    elevations.mockImplementation((action: () => Promise<unknown>) => action());
});

const USER_ID = '0f8e4a1c-2b3d-4e5f-8a9b-0c1d2e3f4a5b';

const click = (el: Element) => (fire.click(el), flush());
const change = (label: string, value: string) => (
    fire.change(screen.getByLabelText(label), { target: { value } }),
    flush()
);

async function settle() {
    for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        flush();
    }
}

/** An entry by the signed-in account (the session fixture's `sakura`), unless overridden. */
function entry(parts: Partial<AdminAuditEntry> = {}): AdminAuditEntry {
    return {
        id: 7,
        occurredAt: '2026-12-25T10:00:00.000Z',
        actor: {
            id: 'u-sakura',
            username: 'sakura',
            displayName: 'Sakura',
            avatarUrl: null,
        },
        username: 'sakura',
        action: 'auth.login',
        result: 'success',
        ip: '203.0.113.7',
        userAgent: 'Mozilla/5.0 (Macintosh) Firefox/130.0',
        sessionId: 'a'.repeat(32),
        apiKeyId: null,
        subject: null,
        details: { method: 'password' },
        review: null,
        ...parts,
    };
}

/** An entry someone else made. */
const theirs = (parts: Partial<AdminAuditEntry> = {}) =>
    entry({
        actor: {
            id: 'u-mika',
            username: 'mika',
            displayName: 'Mika',
            avatarUrl: null,
        },
        username: 'mika',
        ...parts,
    });

/** Serves `entries` as the only page, and each of them by id with `reviews`. */
function serve(entries: AdminAuditEntry[], reviews: AdminAuditReview[] = []) {
    api.list.mockResolvedValue({ entries, nextBefore: null });
    api.entry.mockImplementation((id: number) =>
        Promise.resolve({
            entry: entries.find((item) => item.id === id),
            reviews,
        }),
    );
}

async function mount(role: 'user' | 'sudoer', url = '/dashboard/audit') {
    const history = memoryHistory(url);
    const Router = createRouter({
        history,
        routes: [{ path: '*all', component: AuditPage }],
    });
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
    await screen.findByRole('table');
    await settle();
    return { search: () => new URLSearchParams(history.get().split('?')[1]) };
}

const dialog = () =>
    screen.getByRole('heading', { name: 'Entry details' }).closest('dialog')!;
const inDialog = () => within(dialog());
const button = (name: string) => inDialog().queryByRole('button', { name });

async function open(action = 'Signed in') {
    click(
        within(screen.getByRole('table')).getByRole('button', { name: action }),
    );
    await settle();
}

const headings = () =>
    screen.getAllByRole('columnheader').map((th) => th.textContent);

describe('AuditPage for a user', () => {
    it('has no IP column, account or IP filter, or flag option', async () => {
        serve([entry({ ip: null })]);
        await mount('user', `/dashboard/audit?user=${USER_ID}&ip=203.0.113.7`);
        expect(headings()).toEqual([
            'Time',
            'Who',
            'Action',
            'Result',
            'Review',
        ]);
        expect(screen.queryByLabelText('Account')).toBeNull();
        expect(screen.queryByLabelText('IP address')).toBeNull();
        expect(screen.queryByRole('option', { name: 'Flagged' })).toBeNull();
        expect(api.list).toHaveBeenCalledWith({}, undefined);
        expect(api.listUsers).not.toHaveBeenCalled();
    });

    it('shows nothing for what the API masked', async () => {
        serve([theirs({ ip: null, userAgent: null, sessionId: null })]);
        await mount('user');
        await open();
        expect(inDialog().queryByText('IP address')).toBeNull();
        expect(inDialog().queryByText('User agent')).toBeNull();
        expect(inDialog().queryByText('Device')).toBeNull();
        expect(inDialog().queryByText('Session')).toBeNull();
        expect(button('Report')).toBeNull();
    });

    it.each([
        ['an unreported entry of their own', entry(), true],
        ['a reported one', entry({ review: 'reported' }), false],
        ["someone else's", theirs(), false],
    ])('offers Report on %s: %#', async (_, shown, offered) => {
        serve([shown]);
        await mount('user');
        await open();
        expect(button('Report') !== null).toBe(offered);
        expect(button('Flag')).toBeNull();
        expect(button('Sign out this session')).toBeNull();
    });

    it('offers no Report once a later review took over a report', async () => {
        const review = {
            note: null,
            reviewer: null,
            createdAt: '2026-12-25T11:00:00.000Z',
        };
        serve(
            [entry({ review: 'resolved' })],
            [
                { ...review, id: 1, status: 'reported' },
                { ...review, id: 2, status: 'resolved' },
            ],
        );
        await mount('user');
        await open();
        expect(button('Report')).toBeNull();
    });

    it('reports with a note, then offers the remedies', async () => {
        serve([entry()]);
        api.revokeAccountSession.mockResolvedValue(undefined);
        api.revokeOtherSessions.mockResolvedValue({ revoked: 2 });
        await mount('user');
        await open();
        api.list.mockClear();
        api.entry.mockClear();
        fire.input(inDialog().getByLabelText(/Add a note/), {
            target: { value: ' Not me ' },
        });
        flush();
        click(button('Report')!);
        await settle();
        expect(api.postAuditReview).toHaveBeenCalledWith(7, {
            status: 'reported',
            note: 'Not me',
        });
        expect(elevations).not.toHaveBeenCalled();
        expect(api.entry).toHaveBeenCalled();
        expect(api.list).toHaveBeenCalled();

        click(button('Sign out that session')!);
        click(button('Sign out every other session')!);
        await settle();
        expect(api.revokeAccountSession).toHaveBeenCalledWith('a'.repeat(32));
        expect(api.revokeOtherSessions).toHaveBeenCalledTimes(1);
        expect(
            inDialog().getByRole('link', { name: 'Change your password' }),
        ).toHaveAttribute('href', '/dashboard/account');
    });

    it('shows a 409 for a second report as the API words it', async () => {
        serve([entry()]);
        api.postAuditReview.mockRejectedValue(
            new ApiError('Could not save the review', 409, {
                error: 'This entry is already reported',
            }),
        );
        await mount('user');
        await open();
        click(button('Report')!);
        await settle();
        expect(inDialog().getByRole('alert')).toHaveTextContent(
            'This entry is already reported.',
        );
        expect(button('Sign out every other session')).toBeNull();
    });
});

describe('AuditPage for a sudoer', () => {
    it('shows the IP column, typed usernames and labels', async () => {
        serve([
            entry(),
            entry({
                id: 6,
                actor: null,
                username: 'typed-name',
                result: 'failure',
                review: 'flagged',
            }),
            entry({ id: 5, actor: null, username: null }),
        ]);
        await mount('sudoer');
        expect(headings()).toContain('IP');
        const table = within(screen.getByRole('table'));
        expect(table.getAllByText('203.0.113.7')).toHaveLength(3);
        expect(table.getByText('typed-name')).toBeInTheDocument();
        expect(table.getByText('Unknown')).toBeInTheDocument();
        expect(table.getByText('Flagged')).toBeInTheDocument();
    });

    it('shows every field and the details as JSON', async () => {
        serve([theirs()]);
        await mount('sudoer');
        await open();
        const shown = dialog().textContent;
        expect(shown).toContain('203.0.113.7');
        expect(shown).toContain('Firefox on macOS');
        expect(shown).toContain('Mozilla/5.0 (Macintosh) Firefox/130.0');
        expect(shown).toContain('a'.repeat(32));
        expect(dialog().querySelector('pre')!.textContent).toBe(
            '{\n  "method": "password"\n}',
        );
    });

    it.each([
        ['Flag', 'flagged'],
        ['Acknowledge', 'acknowledged'],
        ['Resolve', 'resolved'],
    ])('posts %s without a step-up', async (name, status) => {
        serve([theirs()]);
        await mount('sudoer');
        await open();
        api.list.mockClear();
        api.entry.mockClear();
        click(button(name)!);
        await settle();
        expect(api.postAuditReview).toHaveBeenCalledWith(7, { status });
        expect(elevations).not.toHaveBeenCalled();
        expect(api.entry).toHaveBeenCalled();
        expect(api.list).toHaveBeenCalled();
        expect(button('Report')).toBeNull();
    });

    it('signs out the session through the step-up and shows a 409', async () => {
        serve([theirs()]);
        api.revokeAuditSession.mockRejectedValue(
            new ApiError('Could not sign out the session', 409, {
                error: 'That session has ended or changed token',
            }),
        );
        await mount('sudoer');
        await open();
        click(button('Sign out this session')!);
        await settle();
        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.revokeAuditSession).toHaveBeenCalledWith(7);
        expect(inDialog().getByRole('alert')).toHaveTextContent(
            'That session has ended or changed token.',
        );
    });

    it('shows nothing for a cancelled step-up', async () => {
        serve([theirs()]);
        elevations.mockRejectedValue(new StepUpCancelled());
        await mount('sudoer');
        await open();
        click(button('Sign out this session')!);
        await settle();
        expect(api.revokeAuditSession).not.toHaveBeenCalled();
        expect(dialog().querySelector('.form-error')).toBeNull();
    });

    it('disables the account behind a confirm and the step-up', async () => {
        serve([theirs()]);
        api.disableUser.mockResolvedValue(undefined);
        await mount('sudoer');
        await open();
        click(button('Disable account')!);
        const confirm = screen
            .getByRole('heading', { name: 'Disable mika?' })
            .closest('dialog')!;
        expect(confirm.open).toBe(true);
        expect(api.disableUser).not.toHaveBeenCalled();
        click(within(confirm).getByRole('button', { name: 'Disable' }));
        await settle();
        expect(elevations).toHaveBeenCalledTimes(1);
        expect(api.disableUser).toHaveBeenCalledWith('u-mika');
        expect(dialog().textContent).toContain('Disabled the account.');
    });

    it('offers no disable of their own account, or a sign-out without a session', async () => {
        serve([entry({ sessionId: null })]);
        await mount('sudoer');
        await open();
        expect(button('Disable account')).toBeNull();
        expect(button('Sign out this session')).toBeNull();
        expect(
            inDialog().queryByRole('link', { name: 'Revoke the CI key' }),
        ).toBeNull();
    });

    it("links a CI key entry to its project's settings", async () => {
        serve([
            entry({
                actor: null,
                apiKeyId: 'k1',
                username: 'ci:sacr/GitHub',
                action: 'release_build.upload',
            }),
        ]);
        await mount('sudoer');
        await open('Uploaded a build file');
        expect(
            inDialog().getByRole('link', { name: 'Revoke the CI key' }),
        ).toHaveAttribute('href', '/dashboard/releases/sacr/settings');
    });
});

describe('AuditPage URL', () => {
    it('opens the entry the URL names, and clears it on close', async () => {
        serve([entry()]);
        const { search } = await mount(
            'sudoer',
            '/dashboard/audit?entry=7&result=success',
        );
        expect(api.entry).toHaveBeenCalledWith(7);
        expect(dialog().open).toBe(true);
        api.list.mockClear();
        // Found first, as a closed dialog's content has no roles
        const opened = dialog();
        click(button('Close')!);
        await settle();
        expect(opened.open).toBe(false);
        expect(search().has('entry')).toBe(false);
        expect(search().get('result')).toBe('success');
        expect(api.list).not.toHaveBeenCalled();
    });

    it('says when the entry is not there', async () => {
        serve([]);
        api.entry.mockRejectedValue(
            new ApiError('Could not load the entry', 404, {
                error: 'Not found',
            }),
        );
        await mount('user', '/dashboard/audit?entry=9');
        expect(inDialog().getByRole('alert')).toHaveTextContent('Not found.');
    });

    it('writes the filters to the URL and reads the list with them', async () => {
        serve([entry()]);
        const { search } = await mount('sudoer');
        change('Account', USER_ID);
        await settle();
        change('Action', 'auth.');
        change('Result', 'denied');
        change('From', '2026-12-01');
        change('To', '2026-12-03');
        change('IP address', '203.0.113.7');
        await settle();
        const filters = {
            user: USER_ID,
            action: 'auth.',
            result: 'denied',
            from: new Date(2026, 11, 1).toISOString(),
            // `to` is left out, so it is the start of the next day
            to: new Date(2026, 11, 4).toISOString(),
            ip: '203.0.113.7',
        };
        expect(Object.fromEntries(search())).toEqual(filters);
        expect(api.list).toHaveBeenLastCalledWith(filters, undefined);
        expect(screen.getByLabelText('To')).toHaveValue('2026-12-03');

        click(screen.getByRole('button', { name: 'Clear filters' }));
        await settle();
        expect([...search()]).toEqual([]);
    });

    it("says an IP isn't whole instead of filtering by it", async () => {
        serve([entry()]);
        const { search } = await mount('sudoer');
        change('IP address', '203.0.113');
        await settle();
        expect(screen.getByRole('alert')).toHaveTextContent(
            'Enter a whole IP address.',
        );
        expect(search().has('ip')).toBe(false);
    });

    it('recovers from a failed list once the filters change', async () => {
        api.list.mockImplementation((filters: { result?: string }) =>
            filters.result === 'denied'
                ? Promise.reject(
                      new ApiError('Could not load the activity', 500),
                  )
                : Promise.resolve({ entries: [entry()], nextBefore: null }),
        );
        await mount('user');
        change('Result', 'denied');
        await settle();
        expect(screen.getByRole('alert')).toHaveTextContent(
            'Could not load the activity: 500',
        );
        change('Result', 'success');
        await settle();
        expect(screen.getByRole('table')).toBeInTheDocument();
        expect(screen.queryByRole('alert')).toBeNull();
    });

    it('appends the next page, and starts over when a filter changes', async () => {
        api.list.mockImplementation((_, before?: number) =>
            Promise.resolve(
                before === 20
                    ? {
                          entries: [entry({ id: 19, action: 'auth.verify' })],
                          nextBefore: null,
                      }
                    : { entries: [entry({ id: 20 })], nextBefore: 20 },
            ),
        );
        await mount('user');
        const rows = () =>
            within(screen.getByRole('table')).getAllByRole('button').length;
        expect(rows()).toBe(1);
        click(screen.getByRole('button', { name: 'Load more' }));
        await settle();
        expect(api.list).toHaveBeenCalledWith({}, 20);
        expect(rows()).toBe(2);
        expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();

        change('Result', 'success');
        await settle();
        expect(rows()).toBe(1);
        expect(api.list).toHaveBeenLastCalledWith(
            { result: 'success' },
            undefined,
        );
    });
});
