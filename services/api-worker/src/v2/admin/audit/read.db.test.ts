// Spec for the scope, masking, filters and paging of GET /v2/admin/audit against a real
// PostgreSQL with every migration applied, run as the role production's Hyperdrive uses.
//
// Runs only with TEST_DATABASE_URL set to a local database, as `npx nx run api-worker:test-db`
// does; `test` skips it. It makes its own users, sessions, entries and reviews, which it
// removes afterwards as the owner, since the API role can't delete entries or reviews.
import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
    AdminAuditEntryResponse,
    AdminAuditListResponse,
} from '@sedaia/types/api/v2/responses';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { newSessionToken } from '../lib/tokens.ts';

// region Setup
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1', '[::1]'];

const PREFIX = `e2e-read-${randomBytes(4).toString('hex')}`;
/** Starts every action here, so a sudoer's lists hold only this run's entries. */
const NS = `e_read_${Array.from(randomBytes(8), (byte) =>
    String.fromCharCode(97 + (byte % 26)),
).join('')}`;

const ACTOR_IP = '198.51.100.20';
const SESSION_ID = '0123456789abcdef0123456789abcdef';

type Who = 'sudoer' | 'me' | 'other';

let owner: Client;
let admin: Client;
let env: Env;
const ids = {} as Record<Who, string>;
const cookies = {} as Record<Who, string>;
/** Entry ids by name, in the order they were made. */
const entries = {} as Record<string, number>;

function asAdminApi(url: string): string {
    const adminUrl = new URL(url);
    adminUrl.searchParams.set('options', '-c role=sedaia_admin_api');
    return adminUrl.toString();
}

/** Adds an account and a signed-in session for it. */
async function addAccount(who: Who, role: 'user' | 'sudoer'): Promise<void> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.users
             (username, display_name, password_hash, role, webauthn_user_handle,
              password_reset_required)
         VALUES ($1, $2, 'x', $3, $4, FALSE)
         RETURNING id`,
        [`${PREFIX}-${who}`, `Name ${who}`, role, randomBytes(64)],
    );
    ids[who] = rows[0]!.id;

    const { token, hash } = await newSessionToken();
    await admin.query(
        `INSERT INTO admin.sessions (token_hash, user_id, stage, absolute_expires_at)
         VALUES ($1, $2, 'authenticated', now() + interval '1 hour')`,
        [hash, ids[who]],
    );
    cookies[who] = token;
}

/** An entry under this run's username, which is how the cleanup finds it. */
async function addEntry(
    name: string,
    action: string,
    {
        by = null as Who | null,
        about = null as Who | null,
        result = 'success',
        ip = ACTOR_IP,
        at = '2026-06-01T12:00:00Z',
    } = {},
): Promise<void> {
    const { rows } = await admin.query<{ id: string }>(
        `INSERT INTO admin.audit_log
             (user_id, username, action, result, ip, user_agent, session_id,
              subject_user_id, occurred_at, details)
         VALUES ($1, $2, $3, $4, $5, 'actor agent', $6, $7, $8, '{"reason":"kept"}')
         RETURNING id`,
        [
            by && ids[by],
            PREFIX,
            `${NS}.${action}`,
            result,
            ip,
            SESSION_ID,
            about && ids[about],
            at,
        ],
    );
    entries[name] = Number(rows[0]!.id);
}

async function addReview(
    entry: string,
    status: string,
    reviewer: Who,
    note: string | null = null,
): Promise<void> {
    await admin.query(
        `INSERT INTO admin.audit_reviews (entry_id, status, note, reviewer_id)
         VALUES ($1, $2, $3, $4)`,
        [entries[entry], status, note, ids[reviewer]],
    );
}

beforeAll(async () => {
    if (!DATABASE_URL) return;
    if (!LOCAL_HOSTS.includes(new URL(DATABASE_URL).hostname)) {
        throw new Error('TEST_DATABASE_URL must point at a local database');
    }
    owner = new Client({ connectionString: DATABASE_URL });
    await owner.connect();
    admin = new Client({ connectionString: asAdminApi(DATABASE_URL) });
    await admin.connect();
    env = {
        WEBAUTHN_RP_ID: 'localhost',
        WEBAUTHN_ORIGIN: 'http://localhost:3004',
        ASSETS_ORIGIN: 'https://assets.sedaia-designs.org',
        HYPERDRIVE_ADMIN: { connectionString: asAdminApi(DATABASE_URL) },
    } as unknown as Env;

    await addAccount('sudoer', 'sudoer');
    await addAccount('me', 'user');
    await addAccount('other', 'user');

    // Made in this order, so ids rise down the list
    await addEntry('mine', 'auth.login', {
        by: 'me',
        at: '2026-06-01T00:00:00Z',
    });
    await addEntry('mineFailed', 'auth.login', {
        by: 'me',
        result: 'failure',
        ip: '2001:db8::5',
        at: '2026-06-02T00:00:00Z',
    });
    await addEntry('mineDenied', 'api_key.create', {
        by: 'me',
        result: 'denied',
        at: '2026-06-03T00:00:00Z',
    });
    await addEntry('aboutMe', 'users.enable', {
        by: 'sudoer',
        about: 'me',
        at: '2026-06-04T00:00:00Z',
    });
    await addEntry('aboutMeFailed', 'users.disable', {
        by: 'other',
        about: 'me',
        result: 'failure',
    });
    await addEntry('aboutMeDenied', 'users.disable', {
        by: 'other',
        about: 'me',
        result: 'denied',
    });
    await addEntry('theirs', 'auth.login', { by: 'other' });
    await addEntry('aboutThem', 'users.enable', {
        by: 'sudoer',
        about: 'other',
    });
    // The typed username is this run's, never an account's
    await addEntry('nobody', 'apikey.create');

    // Reported by me, then handled
    await addReview('mine', 'reported', 'me', 'Not me');
    await addReview('mine', 'flagged', 'sudoer', 'secret flag');
    await addReview('mine', 'resolved', 'sudoer', 'Signed out');
    // Reported, and only flagged since
    await addReview('mineFailed', 'reported', 'me');
    await addReview('mineFailed', 'flagged', 'sudoer');
    // Never reported by me
    await addReview('mineDenied', 'acknowledged', 'sudoer', 'internal');
    await addReview('aboutMe', 'flagged', 'sudoer');
    await addReview('theirs', 'reported', 'other');
});

afterAll(async () => {
    if (!owner) return;
    await owner.query(
        `DELETE FROM admin.audit_reviews
         WHERE entry_id IN (SELECT id FROM admin.audit_log WHERE username = $1)`,
        [PREFIX],
    );
    await owner.query('DELETE FROM admin.audit_log WHERE username = $1', [
        PREFIX,
    ]);
    await owner.query('DELETE FROM admin.users WHERE username LIKE $1', [
        `${PREFIX}-%`,
    ]);
    await admin.end();
    await owner.end();
});

function call(who: Who, path: string) {
    return createApp().request(
        `/v2/admin/audit${path}`,
        {
            headers: {
                Origin: 'http://localhost:3004',
                Cookie: `__Host-${SESSION_COOKIE_NAME}=${cookies[who]}`,
            },
        },
        env,
    );
}

async function list(who: Who, query = ''): Promise<AdminAuditListResponse> {
    const res = await call(who, `?${query}`);
    expect(res.status).toBe(200);
    return res.json() as Promise<AdminAuditListResponse>;
}

/** The names of the listed entries, oldest first. */
async function listed(who: Who, query = ''): Promise<string[]> {
    const found = (await list(who, query)).entries.map(({ id }) => id);
    // Newest first
    expect(found).toEqual([...found].sort((a, b) => b - a));
    const names = Object.entries(entries);
    return found
        .reverse()
        .map((id) => names.find(([, other]) => other === id)![0]);
}

/** A sudoer's list, narrowed to this run. */
const all = (query = '') => listed('sudoer', `action=${NS}.&${query}`);

async function read(who: Who, entry: string): Promise<AdminAuditEntryResponse> {
    const res = await call(who, `/${entries[entry]}`);
    expect(res.status).toBe(200);
    return res.json() as Promise<AdminAuditEntryResponse>;
}

const EVERY_ENTRY = [
    'mine',
    'mineFailed',
    'mineDenied',
    'aboutMe',
    'aboutMeFailed',
    'aboutMeDenied',
    'theirs',
    'aboutThem',
    'nobody',
];
const MY_ENTRIES = ['mine', 'mineFailed', 'mineDenied', 'aboutMe'];
// endregion

describe.skipIf(!DATABASE_URL)('GET /v2/admin/audit', () => {
    describe('scope', () => {
        it('gives a user their entries and the successes about them', async () => {
            expect(await listed('me')).toEqual(MY_ENTRIES);
        });

        it('gives a sudoer every entry', async () => {
            expect(await all()).toEqual(EVERY_ENTRY);
        });

        it.each([
            'theirs',
            'aboutThem',
            'nobody',
            'aboutMeFailed',
            'aboutMeDenied',
        ])('answers a user %s exactly as a missing entry', async (entry) => {
            const hidden = await call('me', `/${entries[entry]}`);
            const missing = await call('me', '/9007199254740991');

            expect(hidden.status).toBe(404);
            expect(missing.status).toBe(404);
            expect(await hidden.text()).toBe(await missing.text());
            expect((await read('sudoer', entry)).entry.id).toBe(entries[entry]);
        });

        it("hides the actor's IP, user agent and session on an entry about a user", async () => {
            const hidden = {
                ip: null,
                userAgent: null,
                sessionId: null,
                details: { reason: 'kept' },
                actor: { id: ids.sudoer, displayName: 'Name sudoer' },
                subject: { id: ids.me, username: `${PREFIX}-me` },
            };

            expect((await read('me', 'aboutMe')).entry).toMatchObject(hidden);
            const inList = (await list('me')).entries.find(
                ({ id }) => id === entries.aboutMe,
            );
            expect(inList).toMatchObject(hidden);
        });

        it.each([
            ['me', 'mine'],
            ['sudoer', 'aboutMe'],
            ['sudoer', 'mine'],
        ] as const)('shows %s the IP on %s', async (who, entry) => {
            expect((await read(who, entry)).entry).toMatchObject({
                ip: ACTOR_IP,
                userAgent: 'actor agent',
                sessionId: SESSION_ID,
            });
        });
    });

    describe('reviews', () => {
        it('shows a user all but the flags on an entry they reported', async () => {
            const { entry, reviews } = await read('me', 'mine');

            expect(entry.review).toBe('resolved');
            expect(reviews.map(({ status, note }) => [status, note])).toEqual([
                ['reported', 'Not me'],
                ['resolved', 'Signed out'],
            ]);
            expect(reviews[1]!.reviewer).toEqual({
                id: ids.sudoer,
                username: `${PREFIX}-sudoer`,
                displayName: 'Name sudoer',
            });
        });

        it('keeps a flagged entry reading as reported to its user', async () => {
            expect((await read('me', 'mineFailed')).entry.review).toBe(
                'reported',
            );
            expect((await read('sudoer', 'mineFailed')).entry.review).toBe(
                'flagged',
            );
        });

        it.each(['mineDenied', 'aboutMe'])(
            'shows a user no review on %s, which they did not report',
            async (name) => {
                const { entry, reviews } = await read('me', name);

                expect(entry.review).toBeNull();
                expect(reviews).toEqual([]);
            },
        );

        it('shows a sudoer every review', async () => {
            const { reviews } = await read('sudoer', 'mine');

            expect(reviews.map(({ status }) => status)).toEqual([
                'reported',
                'flagged',
                'resolved',
            ]);
        });

        it.each([
            ['none', ['mineDenied', 'aboutMe']],
            ['reported', ['mineFailed']],
            ['resolved', ['mine']],
            ['flagged', []],
            ['acknowledged', []],
        ])("filters a user's entries by review=%s", async (review, names) => {
            expect(await listed('me', `review=${review}`)).toEqual(names);
        });

        it.each([
            ['none', ['aboutMeFailed', 'aboutMeDenied', 'aboutThem', 'nobody']],
            ['reported', ['theirs']],
            ['flagged', ['mineFailed', 'aboutMe']],
            ['acknowledged', ['mineDenied']],
            ['resolved', ['mine']],
        ])("filters a sudoer's entries by review=%s", async (review, names) => {
            expect(await all(`review=${review}`)).toEqual(names);
        });
    });

    describe('filters', () => {
        it('finds what an account did and what was done to it', async () => {
            expect(await all(`user=${ids.me}`)).toEqual([
                'mine',
                'mineFailed',
                'mineDenied',
                'aboutMe',
                'aboutMeFailed',
                'aboutMeDenied',
            ]);
        });

        it('matches an action by name or prefix, with a literal _', async () => {
            expect(await listed('me', `action=${NS}.auth.login`)).toEqual([
                'mine',
                'mineFailed',
            ]);
            // `apikey.` would match `api_key.` if `_` were a wildcard, and the reverse
            expect(await listed('sudoer', `action=${NS}.api_key.`)).toEqual([
                'mineDenied',
            ]);
            expect(await listed('sudoer', `action=${NS}.apikey.`)).toEqual([
                'nobody',
            ]);
            // A name without the dot is not a prefix
            expect(await listed('sudoer', `action=${NS}.auth`)).toEqual([]);
        });

        it('never widens a user scope', async () => {
            expect(await listed('me', `action=${NS}.users.`)).toEqual([
                'aboutMe',
            ]);
            expect(await listed('me', 'result=failure')).toEqual([
                'mineFailed',
            ]);
        });

        it('matches the result', async () => {
            expect(await all('result=denied')).toEqual([
                'mineDenied',
                'aboutMeDenied',
            ]);
        });

        it('takes entries from `from` up to, not including, `to`', async () => {
            expect(
                await listed(
                    'me',
                    'from=2026-06-02T00:00:00Z&to=2026-06-04T00:00:00Z',
                ),
            ).toEqual(['mineFailed', 'mineDenied']);
        });

        it('matches an IP exactly', async () => {
            expect(await all('ip=2001:db8:0:0::5')).toEqual(['mineFailed']);
            expect(await all('ip=198.51.100.2')).toEqual([]);
        });
    });

    describe('paging', () => {
        it('walks every entry once, newest first', async () => {
            const pages: number[][] = [];
            let before = '';
            for (;;) {
                const page = await list('me', `limit=3${before}`);
                pages.push(page.entries.map(({ id }) => id));
                if (page.nextBefore === null) break;
                before = `&before=${page.nextBefore}`;
            }

            expect(pages).toEqual([
                [entries.aboutMe, entries.mineDenied, entries.mineFailed],
                [entries.mine],
            ]);
        });

        it('has no next page when the last one is exactly full', async () => {
            const page = await list('me', 'limit=4');

            expect(page.entries).toHaveLength(4);
            expect(page.nextBefore).toBeNull();
        });
    });
});
