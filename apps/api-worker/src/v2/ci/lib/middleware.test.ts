// Specs for requireApiKey.
import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '~/env';
import { useAdminDatabase } from '~/v2/admin/lib/client';
import { writeAudit } from '~/v2/admin/lib/sql';
import { hashToken } from '~/v2/admin/lib/tokens';
import { requireApiKey, type ApiKeyScope } from './middleware';
import { findApiKey, touchApiKey, type ApiKeyRow } from './sql';
import { mintApiKey } from './tokens';

vi.mock('~/v2/admin/lib/client', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/v2/admin/lib/client')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('~/v2/admin/lib/sql', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/v2/admin/lib/sql')>()),
    writeAudit: vi.fn(),
}));
vi.mock('./sql', () => ({ findApiKey: vi.fn(), touchApiKey: vi.fn() }));

const db = { fake: 'client' };
const keyLimit = vi.fn();
const failLimit = vi.fn();
const deniedLimit = vi.fn();
const env = {
    CI_KEY_RATE_LIMIT: { limit: keyLimit },
    CI_KEY_FAIL_RATE_LIMIT: { limit: failLimit },
    CI_KEY_DENIED_AUDIT_LIMIT: { limit: deniedLimit },
} as unknown as Env;
const route = vi.fn();
const IP = '203.0.113.7';

let token: string;
let lookup: string;
let row: ApiKeyRow;

beforeEach(async () => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const minted = await mintApiKey();
    token = minted.token;
    lookup = minted.lookup;
    row = {
        id: '11111111-1111-4111-8111-111111111111',
        secretHash: minted.hash,
        projectId: '22222222-2222-4222-8222-222222222222',
        name: 'CI',
        scope: 'draft',
        branches: ['beta'],
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: null,
    };
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(findApiKey).mockImplementation(async (_db, l) =>
        l === lookup ? row : null,
    );
    keyLimit.mockResolvedValue({ success: true });
    failLimit.mockResolvedValue({ success: true });
    deniedLimit.mockResolvedValue({ success: true });
});

function send(
    scope: ApiKeyScope,
    headers: Record<string, string> = {},
): Response | Promise<Response> {
    const app = new Hono<AppEnv>();
    app.use('/x', requireApiKey(scope));
    app.get('/x', (c) => {
        route(c.get('apiKey'));
        return c.json({ ok: true });
    });
    return app.request(
        '/x',
        { headers: { 'CF-Connecting-IP': IP, ...headers } },
        env,
    );
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

/** Status, headers and body of a response, to compare refusals byte for byte. */
async function snapshot(res: Response) {
    return {
        status: res.status,
        headers: [...res.headers.entries()],
        body: await res.text(),
    };
}

describe('requireApiKey: success', () => {
    it('sets apiKey without the hash and runs the route', async () => {
        const res = await send('draft', bearer(token));
        expect(res.status).toBe(200);
        expect(route).toHaveBeenCalledWith({
            id: row.id,
            projectId: row.projectId,
            name: 'CI',
            scope: 'draft',
            branches: ['beta'],
            expiresAt: row.expiresAt,
        });
        expect(JSON.stringify(route.mock.calls[0])).not.toContain('secretHash');
    });

    it('accepts the Bearer scheme in any case', async () => {
        expect(
            (await send('draft', { Authorization: `bearer ${token}` })).status,
        ).toBe(200);
        expect(
            (await send('draft', { Authorization: `BEARER ${token}` })).status,
        ).toBe(200);
    });

    it('looks the key up by its parsed lookup', async () => {
        await send('draft', bearer(token));
        expect(findApiKey).toHaveBeenCalledWith(db, lookup);
    });

    it('lets a publish key through a draft route and a publish route', async () => {
        row.scope = 'publish';
        expect((await send('draft', bearer(token))).status).toBe(200);
        expect((await send('publish', bearer(token))).status).toBe(200);
    });

    it('refuses a draft key on a publish route', async () => {
        const res = await send('publish', bearer(token));
        expect(res.status).toBe(401);
        expect(route).not.toHaveBeenCalled();
    });

    it('records the use with the client IP', async () => {
        await send('draft', bearer(token));
        expect(touchApiKey).toHaveBeenCalledWith(db, row.id, IP);
    });

    it('records a missing IP as null', async () => {
        const app = new Hono<AppEnv>();
        app.use('/x', requireApiKey('draft'));
        app.get('/x', (c) => c.json({}));
        await app.request('/x', { headers: bearer(token) }, env);
        expect(touchApiKey).toHaveBeenCalledWith(db, row.id, null);
    });

    it('still answers when recording the use fails', async () => {
        vi.mocked(touchApiKey).mockRejectedValue(new Error('db down'));
        expect((await send('draft', bearer(token))).status).toBe(200);
    });

    it('does not touch the failure limiters', async () => {
        await send('draft', bearer(token));
        expect(failLimit).not.toHaveBeenCalled();
        expect(deniedLimit).not.toHaveBeenCalled();
    });
});

describe('requireApiKey: refusals', () => {
    async function refusals() {
        const other = await mintApiKey();
        const wrongSecret = `sedaia_ci_${lookup}_${other.token.slice(-43)}`;
        return {
            'no header': {},
            'a non-Bearer scheme': { Authorization: `Basic ${token}` },
            'a Bearer with no token': { Authorization: 'Bearer ' },
            'a malformed token': bearer('sedaia_ci_nope'),
            'an unknown lookup': bearer(other.token),
            'a wrong secret': bearer(wrongSecret),
        } as Record<string, Record<string, string>>;
    }

    it('answers 401 invalid_key with no extra headers or body for every kind of refusal', async () => {
        const cases = await refusals();
        const revoked = { ...row, revokedAt: new Date() };
        const expired = { ...row, expiresAt: new Date(Date.now() - 1000) };

        const results: Record<
            string,
            Awaited<ReturnType<typeof snapshot>>
        > = {};
        for (const [name, headers] of Object.entries(cases)) {
            results[name] = await snapshot(await send('draft', headers));
        }
        vi.mocked(findApiKey).mockResolvedValue(revoked);
        results['revoked'] = await snapshot(await send('draft', bearer(token)));
        vi.mocked(findApiKey).mockResolvedValue(expired);
        results['expired'] = await snapshot(await send('draft', bearer(token)));
        vi.mocked(findApiKey).mockResolvedValue(row);
        results['low scope'] = await snapshot(
            await send('publish', bearer(token)),
        );

        const [first, ...rest] = Object.values(results);
        expect(first!.status).toBe(401);
        expect(JSON.parse(first!.body)).toEqual({ error: 'invalid_key' });
        expect(Object.keys(results)).toHaveLength(9);
        for (const result of rest) expect(result).toEqual(first);
        expect(route).not.toHaveBeenCalled();
        expect(touchApiKey).not.toHaveBeenCalled();
    });

    it('refuses a key expiring exactly now', async () => {
        vi.useFakeTimers();
        try {
            row.expiresAt = new Date();
            const res = await send('draft', bearer(token));
            expect(res.status).toBe(401);
        } finally {
            vi.useRealTimers();
        }
    });

    it('does not query for an unparseable token', async () => {
        await send('draft', bearer('sedaia_ci_nope'));
        await send('draft');
        expect(findApiKey).not.toHaveBeenCalled();
    });

    it('still compares against a dummy hash when no row exists', async () => {
        const other = await mintApiKey();
        const res = await send('draft', bearer(other.token));
        expect(res.status).toBe(401);
        expect(findApiKey).toHaveBeenCalledWith(db, other.lookup);
    });

    it('counts each refusal against the client IP, and only refusals', async () => {
        await send('draft');
        expect(failLimit).toHaveBeenCalledTimes(1);
        expect(failLimit).toHaveBeenCalledWith({ key: `ci-key-fail:${IP}` });
        expect(keyLimit).not.toHaveBeenCalled();
    });

    it('puts requests without a client IP in one shared bucket', async () => {
        const app = new Hono<AppEnv>();
        app.use('/x', requireApiKey('draft'));
        app.get('/x', (c) => c.json({}));
        await app.request('/x', {}, env);
        expect(failLimit).toHaveBeenCalledWith({ key: 'ci-key-fail:unknown' });
    });

    it('does not write an audit entry while under the failure limit', async () => {
        await send('draft');
        expect(deniedLimit).not.toHaveBeenCalled();
        expect(writeAudit).not.toHaveBeenCalled();
    });
});

describe('requireApiKey: rate limits', () => {
    it('answers 429 with Retry-After when the key is over its limit', async () => {
        keyLimit.mockResolvedValue({ success: false });
        const res = await send('draft', bearer(token));
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('60');
        expect(await res.json()).toEqual({
            error: 'Too many requests, try again later',
        });
        expect(keyLimit).toHaveBeenCalledWith({ key: `ci-key:${row.id}` });
        expect(route).not.toHaveBeenCalled();
        expect(failLimit).not.toHaveBeenCalled();
    });

    it('answers 429 instead of 401 once the IP is over the failure limit', async () => {
        failLimit.mockResolvedValue({ success: false });
        const res = await send('draft', bearer('sedaia_ci_nope'));
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('60');
        expect(await res.json()).toEqual({
            error: 'Too many requests, try again later',
        });
    });

    it('writes one api_key.denied entry when over the failure limit and not throttled', async () => {
        failLimit.mockResolvedValue({ success: false });
        const secret = token.slice(-43);
        await send('draft', {
            ...bearer(token),
            Authorization: `Bearer sedaia_ci_${lookup}_${'A'.repeat(43)}`,
            'User-Agent': 'curl/8',
        });

        expect(deniedLimit).toHaveBeenCalledWith({
            key: `ci-key-denied:${IP}`,
        });
        expect(writeAudit).toHaveBeenCalledTimes(1);
        const [auditDb, entry] = vi.mocked(writeAudit).mock.calls[0]!;
        expect(auditDb).toBe(db);
        expect(entry).toEqual({
            userId: null,
            username: null,
            action: 'api_key.denied',
            result: 'denied',
            ip: IP,
            userAgent: 'curl/8',
            details: { reason: 'wrong_secret', lookup },
        });
        const text = JSON.stringify(entry);
        expect(text).not.toContain(token);
        expect(text).not.toContain(secret);
        expect(text).not.toContain('Bearer');
    });

    it('omits the lookup when the token did not parse', async () => {
        failLimit.mockResolvedValue({ success: false });
        await send('draft', bearer('sedaia_ci_nope'));
        expect(vi.mocked(writeAudit).mock.calls[0]![1].details).toEqual({
            reason: 'malformed',
        });
    });

    it('records the reason for a missing header', async () => {
        failLimit.mockResolvedValue({ success: false });
        await send('draft');
        expect(vi.mocked(writeAudit).mock.calls[0]![1].details).toEqual({
            reason: 'missing_header',
        });
    });

    it('records the reason for a revoked key, an expired key and a low scope', async () => {
        failLimit.mockResolvedValue({ success: false });
        vi.mocked(findApiKey).mockResolvedValue({
            ...row,
            revokedAt: new Date(),
        });
        await send('draft', bearer(token));
        vi.mocked(findApiKey).mockResolvedValue({
            ...row,
            expiresAt: new Date(0),
        });
        await send('draft', bearer(token));
        vi.mocked(findApiKey).mockResolvedValue(row);
        await send('publish', bearer(token));
        expect(
            vi.mocked(writeAudit).mock.calls.map((c) => c[1].details),
        ).toEqual([
            { reason: 'revoked', lookup },
            { reason: 'expired', lookup },
            { reason: 'insufficient_scope', lookup },
        ]);
    });

    it('writes no entry when the audit throttle refuses, but still answers 429', async () => {
        failLimit.mockResolvedValue({ success: false });
        deniedLimit.mockResolvedValue({ success: false });
        const res = await send('draft');
        expect(res.status).toBe(429);
        expect(writeAudit).not.toHaveBeenCalled();
    });

    it('still answers 429 when the audit write fails', async () => {
        failLimit.mockResolvedValue({ success: false });
        vi.mocked(writeAudit).mockRejectedValue(new Error('db down'));
        const res = await send('draft');
        expect(res.status).toBe(429);
    });
});

describe('requireApiKey: hash check', () => {
    it('matches the stored hash of the whole token', async () => {
        expect(row.secretHash).toEqual(await hashToken(token));
    });
});
