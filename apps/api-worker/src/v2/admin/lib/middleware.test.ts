// Specs for the admin session guards.
import { Hono, type MiddlewareHandler } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '~/env';
import { errorHandler } from '~/lib/error-handler.ts';
import {
    IDLE_TIMEOUT_MINUTES,
    SESSION_COOKIE_NAME,
} from '~/v2/admin/constants.ts';
import { useAdminDatabase } from './client.ts';
import {
    clearChallengeOnFailure,
    requireDangerConfirmed,
    requireElevated,
    requireRole,
    requireSession,
    requireStage,
    requireStepUp,
} from './middleware.ts';
import {
    clearChallenge,
    consumeDanger,
    getSession,
    listPasskeys,
    revokeSession,
    touchSession,
    type AccountRole,
    type SessionRow,
    type Stage,
} from './sql.ts';
import { newSessionToken } from './tokens.ts';

vi.mock('./client.ts', () => ({ useAdminDatabase: vi.fn() }));
vi.mock('./sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('./sql.ts')>()),
    getSession: vi.fn(),
    revokeSession: vi.fn(),
    touchSession: vi.fn(),
    clearChallenge: vi.fn(),
    consumeDanger: vi.fn(),
    listPasskeys: vi.fn(),
}));

const db = { fake: 'client' };
const env = {} as Env;
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;

let token: string;
let hash: Uint8Array;
/** What the route behind the guards saw in `adminSession`, or `null` if it never ran. */
let seen: AppEnv['Variables']['adminSession'] | null;

beforeEach(async () => {
    // Reset, not just clear, so one test's mocked row can't leak into the next.
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(revokeSession).mockResolvedValue(undefined);
    vi.mocked(getSession).mockResolvedValue(null);
    vi.mocked(touchSession).mockResolvedValue(null);
    ({ token, hash } = await newSessionToken());
    seen = null;
});

/** A live, stage 2, non-elevated sudoer session. */
function row(overrides: Partial<SessionRow> = {}): SessionRow {
    return {
        user_id: '11111111-1111-1111-1111-111111111111',
        username: 'sakura',
        display_name: 'Sakura',
        role: 'sudoer',
        avatar_key: null,
        revoked: false,
        stage: 'authenticated',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: new Date(Date.now() + 4 * 60 * 60_000),
        idle_expires_at: new Date(Date.now() + 15 * 60_000),
        elevated_until: null,
        elevated: false,
        ...overrides,
    };
}

/** Makes `getSession` return this row (or no row) for the request. */
function givenSession(session: SessionRow | null) {
    vi.mocked(getSession).mockResolvedValue(session);
}

/** Stands in for a session guard that already ran, for the guards that only read it. */
function preset(session: SessionRow): MiddlewareHandler<AppEnv> {
    return async (c, next) => {
        c.set('adminSession', { hash, session });
        await next();
    };
}

/** An app with `guards` in front of every route, recording what the route saw. */
function appWith(...guards: MiddlewareHandler<AppEnv>[]) {
    const app = new Hono<AppEnv>();
    app.onError(errorHandler);
    // Hono's overloads can't type a spread, so mount each guard in order instead.
    for (const guard of guards) app.use('/x', guard);
    app.all('/x', (c) => {
        seen = c.get('adminSession');
        return c.json({ ok: true });
    });
    return app;
}

function send(
    app: Hono<AppEnv>,
    {
        method = 'GET',
        cookie = token,
    }: { method?: string; cookie?: string | null } = {},
) {
    const headers: Record<string, string> = {};
    if (cookie !== null) headers.Cookie = `${COOKIE}=${cookie}`;
    return app.request('/x', { method, headers }, env);
}

/** True when the response deletes the session cookie. */
function clearsCookie(res: Response): boolean {
    const header = res.headers.get('Set-Cookie') ?? '';
    return header.startsWith(`${COOKIE}=;`) && /Max-Age=0/i.test(header);
}

/** Specs every guard that loads the session from the cookie must meet. */
function describeSessionLoading(
    guard: () => MiddlewareHandler<AppEnv>,
    validSession: () => SessionRow,
) {
    describe('stage 0: no usable session', () => {
        it('answers 401 without a cookie, before touching the database', async () => {
            const res = await send(appWith(guard()), { cookie: null });
            expect(res.status).toBe(401);
            expect(getSession).not.toHaveBeenCalled();
            expect(seen).toBeNull();
        });

        it('answers 401 for a malformed cookie, before touching the database', async () => {
            const res = await send(appWith(guard()), { cookie: 'not-a-token' });
            expect(res.status).toBe(401);
            expect(getSession).not.toHaveBeenCalled();
        });

        it('looks the session up by the hash of the cookie token', async () => {
            givenSession(validSession());
            await send(appWith(guard()));
            expect(getSession).toHaveBeenCalledWith(
                db,
                hash,
                IDLE_TIMEOUT_MINUTES,
            );
        });

        it('answers 401 when no row has that hash', async () => {
            givenSession(null);
            const res = await send(appWith(guard()));
            expect(res.status).toBe(401);
            expect(seen).toBeNull();
        });

        it.each([
            ['revoked', { revoked: true }],
            ['past its absolute expiry', { expired: true }],
            ['owned by a disabled user', { disabled: true }],
            ['idle', { idle: true }],
        ])(
            'answers 401 and revokes the row when it is %s',
            async (_, flags) => {
                givenSession({ ...validSession(), ...flags });
                const res = await send(appWith(guard()));
                expect(res.status).toBe(401);
                expect(revokeSession).toHaveBeenCalledWith(db, hash);
                expect(seen).toBeNull();
            },
        );

        it("answers 'Timed Out' for an idle session", async () => {
            givenSession({ ...validSession(), idle: true });
            const res = await send(appWith(guard()));
            expect(await res.json()).toEqual({ error: 'Timed Out' });
        });

        it('deletes the cookie when it rejects the session', async () => {
            givenSession({ ...validSession(), revoked: true });
            const res = await send(appWith(guard()));
            expect(clearsCookie(res)).toBe(true);
        });
    });

    it('answers a generic 500, without database details, when the query fails', async () => {
        vi.mocked(getSession).mockRejectedValue(
            new Error('relation "admin.sessions" does not exist'),
        );
        const res = await send(appWith(guard()));
        expect(res.status).toBe(500);
        expect(await res.text()).not.toContain('admin.sessions');
    });

    it('lets errors thrown by the route through instead of answering 401', async () => {
        givenSession(validSession());
        const app = new Hono<AppEnv>();
        app.onError(errorHandler);
        app.get('/x', guard(), () => {
            throw new Error('route failed');
        });
        const res = await app.request(
            '/x',
            { headers: { Cookie: `${COOKIE}=${token}` } },
            env,
        );
        expect(res.status).toBe(500);
    });
}

describe('requireStage', () => {
    const stage1 = () => row({ stage: 'password_verified' });

    describeSessionLoading(() => requireStage('password_verified'), stage1);

    it.each<[Stage, Stage]>([
        ['password_verified', 'authenticated'],
        ['authenticated', 'password_verified'],
    ])(
        "answers 401 for a %s route given a session in '%s', without revoking it",
        async (required, actual) => {
            givenSession(row({ stage: actual }));
            const res = await send(appWith(requireStage(required)));
            expect(res.status).toBe(401);
            expect(revokeSession).not.toHaveBeenCalled();
            expect(clearsCookie(res)).toBe(false);
            expect(seen).toBeNull();
        },
    );

    it('runs the route with the hash and row in adminSession', async () => {
        const session = stage1();
        givenSession(session);
        const res = await send(appWith(requireStage('password_verified')));
        expect(res.status).toBe(200);
        expect(seen).toEqual({ hash, session });
    });

    it.each(['POST', 'PUT', 'DELETE'])(
        'never extends a stage 1 session, even on %s',
        async (method) => {
            givenSession(stage1());
            await send(appWith(requireStage('password_verified')), { method });
            expect(touchSession).not.toHaveBeenCalled();
        },
    );
});

describe('requireSession', () => {
    describeSessionLoading(
        () => requireSession(),
        () => row(),
    );

    it('answers 401 for a stage 1 session, without revoking it', async () => {
        givenSession(row({ stage: 'password_verified' }));
        const res = await send(appWith(requireSession()));
        expect(res.status).toBe(401);
        expect(revokeSession).not.toHaveBeenCalled();
        expect(seen).toBeNull();
    });

    it('runs the route with the hash and row in adminSession', async () => {
        const session = row();
        givenSession(session);
        const res = await send(appWith(requireSession()));
        expect(res.status).toBe(200);
        expect(seen).toEqual({ hash, session });
    });

    it.each(['GET', 'HEAD'])('never records activity on %s', async (method) => {
        givenSession(row());
        await send(appWith(requireSession()), { method });
        expect(touchSession).not.toHaveBeenCalled();
    });

    it.each(['POST', 'PUT', 'DELETE'])(
        'records activity on %s and exposes the new idle expiry',
        async (method) => {
            const renewed = new Date(Date.now() + 15 * 60_000 + 1);
            givenSession(row());
            vi.mocked(touchSession).mockResolvedValue(renewed);
            const res = await send(appWith(requireSession()), { method });
            expect(res.status).toBe(200);
            expect(touchSession).toHaveBeenCalledWith(
                db,
                hash,
                IDLE_TIMEOUT_MINUTES,
            );
            expect(seen?.session.idle_expires_at).toEqual(renewed);
        },
    );

    it('answers 401 when the session is revoked while recording activity', async () => {
        givenSession(row());
        vi.mocked(touchSession).mockResolvedValue(null);
        const res = await send(appWith(requireSession()), { method: 'POST' });
        expect(res.status).toBe(401);
        expect(seen).toBeNull();
    });
});

describe('requireRole', () => {
    it('answers 401 when no session guard ran before it', async () => {
        const res = await send(appWith(requireRole('user')));
        expect(res.status).toBe(401);
        expect(seen).toBeNull();
    });

    it('answers 401 for a stage 1 session, whatever its role', async () => {
        const session = row({ stage: 'password_verified', role: 'root' });
        const res = await send(appWith(preset(session), requireRole('user')));
        expect(res.status).toBe(401);
        expect(seen).toBeNull();
    });

    it.each<[AccountRole, AccountRole]>([
        ['user', 'user'],
        ['sudoer', 'user'],
        ['sudoer', 'sudoer'],
        ['root', 'sudoer'],
        ['root', 'root'],
    ])('lets a %s through a %s route', async (actual, required) => {
        const session = row({ role: actual });
        const res = await send(appWith(preset(session), requireRole(required)));
        expect(res.status).toBe(200);
        expect(seen?.session).toBe(session);
    });

    it.each<[AccountRole, AccountRole]>([
        ['user', 'sudoer'],
        ['user', 'root'],
        ['sudoer', 'root'],
    ])(
        "answers 403 'Forbidden' to a %s on a %s route",
        async (actual, required) => {
            const res = await send(
                appWith(preset(row({ role: actual })), requireRole(required)),
            );
            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({ error: 'Forbidden' });
            expect(seen).toBeNull();
        },
    );

    it('reads the session already loaded instead of querying again', async () => {
        await send(appWith(preset(row()), requireRole('sudoer')));
        expect(getSession).not.toHaveBeenCalled();
    });
});

describe('requireElevated', () => {
    /** The real chain: requireSession loads the row, then requireElevated reads it. */
    const chain = () =>
        appWith(requireSession(), requireRole('sudoer'), requireElevated());

    it('answers 401 when no session guard ran before it', async () => {
        const res = await send(appWith(requireElevated()), { cookie: null });
        expect(res.status).toBe(401);
        expect(seen).toBeNull();
    });

    it('answers 401 for a stage 1 session, even if elevated', async () => {
        const session = row({ stage: 'password_verified', elevated: true });
        const res = await send(appWith(preset(session), requireElevated()));
        expect(res.status).toBe(401);
        expect(seen).toBeNull();
    });

    it('lets an elevated session through', async () => {
        givenSession(row({ elevated: true }));
        const res = await send(chain());
        expect(res.status).toBe(200);
    });

    it("answers 403 'Elevation required' to a session without a step-up", async () => {
        givenSession(row({ elevated: false }));
        const res = await send(chain());
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Elevation required' });
        expect(seen).toBeNull();
    });

    it('does not exempt root from the step-up', async () => {
        givenSession(row({ role: 'root', elevated: false }));
        const res = await send(chain());
        expect(res.status).toBe(403);
    });

    it('keeps the session and cookie when it answers 403', async () => {
        givenSession(row({ elevated: false }));
        const res = await send(chain());
        expect(revokeSession).not.toHaveBeenCalled();
        expect(clearsCookie(res)).toBe(false);
    });

    it("trusts the database's elevated flag over the Worker's clock", async () => {
        givenSession(
            row({
                elevated: true,
                elevated_until: new Date(Date.now() - 60_000),
            }),
        );
        const res = await send(chain());
        expect(res.status).toBe(200);
    });

    it('reads the session already loaded instead of querying again', async () => {
        givenSession(row({ elevated: true }));
        await send(chain());
        expect(getSession).toHaveBeenCalledTimes(1);
    });
});

describe('clearChallengeOnFailure', () => {
    /** An app whose route answers `status`, or throws when `status` is `'throw'`. */
    function appAnswering(
        status: 200 | 204 | 401 | 413 | 'throw',
        ...guards: MiddlewareHandler<AppEnv>[]
    ) {
        const app = new Hono<AppEnv>();
        app.onError(errorHandler);
        app.use('/x', clearChallengeOnFailure('authenticated'));
        for (const guard of guards) app.use('/x', guard);
        app.post('/x', (c) => {
            if (status === 'throw') throw new Error('route failed');
            if (status === 204) return c.body(null, 204);
            return c.json({}, status);
        });
        return app;
    }

    beforeEach(() => {
        vi.mocked(clearChallenge).mockResolvedValue(undefined);
    });

    it.each([401, 413] as const)(
        "clears the cookie's session's challenge after a %i",
        async (status) => {
            const res = await send(appAnswering(status), { method: 'POST' });
            expect(res.status).toBe(status);
            expect(clearChallenge).toHaveBeenCalledWith(
                db,
                hash,
                'authenticated',
            );
        },
    );

    it('clears the challenge after the route throws', async () => {
        const res = await send(appAnswering('throw'), { method: 'POST' });
        expect(res.status).toBe(500);
        expect(clearChallenge).toHaveBeenCalledWith(db, hash, 'authenticated');
    });

    it.each([200, 204] as const)(
        'leaves the challenge alone after a %i',
        async (status) => {
            const res = await send(appAnswering(status), { method: 'POST' });
            expect(res.status).toBe(status);
            expect(clearChallenge).not.toHaveBeenCalled();
        },
    );

    it('prefers the hash a session guard already loaded', async () => {
        const other = (await newSessionToken()).hash;
        const app = appAnswering(401, async (c, next) => {
            c.set('adminSession', { hash: other, session: row() });
            await next();
        });
        await send(app, { method: 'POST' });
        expect(clearChallenge).toHaveBeenCalledWith(db, other, 'authenticated');
    });

    it('does nothing without a session cookie', async () => {
        const res = await send(appAnswering(401), {
            method: 'POST',
            cookie: null,
        });
        expect(res.status).toBe(401);
        expect(clearChallenge).not.toHaveBeenCalled();
    });

    it("keeps the route's answer when clearing fails", async () => {
        vi.mocked(clearChallenge).mockRejectedValue(
            new Error('connection lost'),
        );
        const res = await send(appAnswering(401), { method: 'POST' });
        expect(res.status).toBe(401);
        expect(console.error).toHaveBeenCalled();
    });
});

describe('requireDangerConfirmed', () => {
    /** The real chain: requireSession loads the row, then the confirmation is used. */
    const chain = () => appWith(requireSession(), requireDangerConfirmed());

    beforeEach(() => {
        vi.mocked(touchSession).mockResolvedValue(
            new Date(Date.now() + 15 * 60_000),
        );
    });

    it('answers 401 when no session guard ran before it', async () => {
        const res = await send(appWith(requireDangerConfirmed()), {
            cookie: null,
        });
        expect(res.status).toBe(401);
        expect(consumeDanger).not.toHaveBeenCalled();
        expect(seen).toBeNull();
    });

    it('answers 401 for a stage 1 session, without using anything up', async () => {
        const session = row({ stage: 'password_verified' });
        const res = await send(
            appWith(preset(session), requireDangerConfirmed()),
        );
        expect(res.status).toBe(401);
        expect(consumeDanger).not.toHaveBeenCalled();
        expect(seen).toBeNull();
    });

    it('uses up the confirmation and lets the action through', async () => {
        givenSession(row());
        vi.mocked(consumeDanger).mockResolvedValue(true);
        const res = await send(chain(), { method: 'DELETE' });
        expect(res.status).toBe(200);
        expect(consumeDanger).toHaveBeenCalledWith(db, hash);
    });

    it('uses it up before the route runs', async () => {
        givenSession(row());
        vi.mocked(consumeDanger).mockImplementation(async () => {
            expect(seen).toBeNull();
            return true;
        });
        await send(chain(), { method: 'DELETE' });
        expect(seen).not.toBeNull();
    });

    it("answers 403 'Confirmation required' when there is none to use", async () => {
        givenSession(row());
        vi.mocked(consumeDanger).mockResolvedValue(false);
        const res = await send(chain(), { method: 'DELETE' });
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ error: 'Confirmation required' });
        expect(seen).toBeNull();
    });

    it('keeps the session and cookie when it answers 403', async () => {
        givenSession(row());
        vi.mocked(consumeDanger).mockResolvedValue(false);
        const res = await send(chain(), { method: 'DELETE' });
        expect(revokeSession).not.toHaveBeenCalled();
        expect(clearsCookie(res)).toBe(false);
    });

    it('lets only one of two requests through on one confirmation', async () => {
        givenSession(row());
        vi.mocked(consumeDanger)
            .mockResolvedValueOnce(true)
            .mockResolvedValueOnce(false);
        const app = chain();
        const statuses = (
            await Promise.all([
                send(app, { method: 'DELETE' }),
                send(app, { method: 'DELETE' }),
            ])
        ).map((res) => res.status);
        expect(statuses.sort()).toEqual([200, 403]);
    });
});

describe('requireStepUp', () => {
    /** The real chain: requireSession loads the row, then the step-up is checked. */
    const chain = () => appWith(requireSession(), requireStepUp());
    const securityKey = { credential_id: 'key', transports: ['usb'] };

    beforeEach(() => {
        vi.mocked(touchSession).mockResolvedValue(
            new Date(Date.now() + 15 * 60_000),
        );
        vi.mocked(listPasskeys).mockResolvedValue([]);
    });

    it('answers 401 when no session guard ran before it', async () => {
        const res = await send(appWith(requireStepUp()), { cookie: null });
        expect(res.status).toBe(401);
        expect(seen).toBeNull();
    });

    it('answers 401 for a stage 1 session, without using anything up', async () => {
        const session = row({ stage: 'password_verified', elevated: true });
        const res = await send(appWith(preset(session), requireStepUp()));
        expect(res.status).toBe(401);
        expect(consumeDanger).not.toHaveBeenCalled();
        expect(seen).toBeNull();
    });

    it("checks only the session user's device-bound passkeys", async () => {
        givenSession(row({ elevated: true }));
        vi.mocked(listPasskeys).mockResolvedValue([securityKey]);
        await send(chain());
        expect(listPasskeys).toHaveBeenCalledWith(db, row().user_id, true);
    });

    describe('with a security key', () => {
        beforeEach(() => {
            vi.mocked(listPasskeys).mockResolvedValue([securityKey]);
        });

        it('lets an elevated session through without using a confirmation', async () => {
            givenSession(row({ elevated: true }));
            const res = await send(chain());
            expect(res.status).toBe(200);
            expect(consumeDanger).not.toHaveBeenCalled();
        });

        it("answers 403 'Elevation required' even with a password confirmation", async () => {
            givenSession(row({ elevated: false }));
            vi.mocked(consumeDanger).mockResolvedValue(true);
            const res = await send(chain());
            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({ error: 'Elevation required' });
            expect(consumeDanger).not.toHaveBeenCalled();
            expect(seen).toBeNull();
        });

        it('keeps the session and cookie when it answers 403', async () => {
            givenSession(row({ elevated: false }));
            const res = await send(chain());
            expect(revokeSession).not.toHaveBeenCalled();
            expect(clearsCookie(res)).toBe(false);
        });
    });

    describe('with only synced passkeys', () => {
        it('uses up a password confirmation and lets the action through', async () => {
            givenSession(row());
            vi.mocked(consumeDanger).mockResolvedValue(true);
            const res = await send(chain());
            expect(res.status).toBe(200);
            expect(consumeDanger).toHaveBeenCalledWith(db, hash);
        });

        it("answers 403 'Confirmation required' when there is none to use", async () => {
            givenSession(row());
            vi.mocked(consumeDanger).mockResolvedValue(false);
            const res = await send(chain());
            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({
                error: 'Confirmation required',
            });
            expect(seen).toBeNull();
        });
    });
});
