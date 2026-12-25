// Specs for /v2/admin/releases/projects/{slug}/keys.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '~/app';
import { SESSION_COOKIE_NAME } from '~/v2/admin/constants.ts';
import { ciTarget } from '~/v2/ci/lib/target';
import { useAdminDatabase } from '../../lib/client.ts';
import {
    getSession,
    touchSession,
    transaction,
    writeAudit,
    type AuditEntry,
    type SessionRow,
} from '../../lib/sql.ts';
import { newSessionToken } from '../../lib/tokens.ts';
import { isProjectManager, projectIdBySlug } from '../managers/sql.ts';
import type {
    ApiKeyCreated,
    ApiKeySetup,
    ApiKeySummary,
    CiTarget,
} from '../types.ts';
import {
    getKey,
    insertKey,
    listKeys,
    projectBranchKeys,
    revokeKey,
    type ApiKeyData,
} from './sql.ts';

vi.mock('../../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../../lib/sql.ts')>()),
    getSession: vi.fn(),
    touchSession: vi.fn(),
    transaction: vi.fn(),
    writeAudit: vi.fn(),
}));
vi.mock('../managers/sql.ts');
vi.mock('./sql.ts');
vi.mock('~/v2/ci/lib/target');

const db = { fake: 'client' };
const COOKIE = `__Host-${SESSION_COOKIE_NAME}`;
const ORIGIN = 'http://localhost:3004';
const env = { PUBLIC_API_ORIGIN: 'https://api.example.test/' } as Env;
const USER_ID = '11111111-1111-1111-1111-111111111111';
const PROJECT_ID = '22222222-2222-2222-2222-222222222222';
const KEY_ID = '33333333-3333-4333-8333-333333333333';
const SLUG = 'sakura-character-rig';
const PATH = `/projects/${SLUG}/keys`;
const DAY = 24 * 60 * 60 * 1000;

let token: string;
let role: SessionRow['role'];
let elevated: boolean;
let logged: unknown[][];

beforeEach(async () => {
    vi.resetAllMocks();
    logged = [];
    for (const level of ['error', 'warn', 'log', 'info'] as const) {
        vi.spyOn(console, level).mockImplementation((...args) => {
            logged.push(args);
        });
    }
    role = 'sudoer';
    elevated = true;
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
    vi.mocked(transaction).mockImplementation((_db, work) => work());
    vi.mocked(getSession).mockImplementation(async () => session());
    vi.mocked(touchSession).mockResolvedValue(
        new Date(Date.now() + 15 * 60_000),
    );
    vi.mocked(projectIdBySlug).mockResolvedValue(PROJECT_ID);
    vi.mocked(projectBranchKeys).mockResolvedValue(['release', 'beta']);
    vi.mocked(ciTarget).mockResolvedValue(TARGET);
    ({ token } = await newSessionToken());
});

afterEach(() => {
    vi.restoreAllMocks();
});

function session(): SessionRow {
    return {
        user_id: USER_ID,
        username: 'sakura',
        display_name: 'Sakura',
        avatar_key: null,
        role,
        revoked: false,
        stage: 'authenticated',
        expired: false,
        idle: false,
        disabled: false,
        absolute_expires_at: new Date(Date.now() + 4 * 60 * 60_000),
        idle_expires_at: new Date(Date.now() + 15 * 60_000),
        elevated_until: elevated ? new Date(Date.now() + 5 * 60_000) : null,
        elevated,
    };
}

function send(method: string, path: string, body?: unknown) {
    return createApp().request(
        `/v2/admin/releases${path}`,
        {
            method,
            headers: {
                Origin: ORIGIN,
                Cookie: `${COOKIE}=${token}`,
                ...(body !== undefined && {
                    'Content-Type': 'application/json',
                }),
            },
            ...(body !== undefined && { body: JSON.stringify(body) }),
        },
        env,
    );
}

function audits(): AuditEntry[] {
    return vi.mocked(writeAudit).mock.calls.map(([, entry]) => entry);
}

const TARGET: CiTarget = {
    project: SLUG,
    branches: [
        { key: 'release', prefix: 'R' },
        { key: 'beta', prefix: 'B' },
    ],
    fileNameTemplate: '{build}.{version}.zip',
    builds: [{ name: 'rig', label: 'Rig', fileName: 'rig.zip' }],
};

function keyData(overrides: Partial<ApiKeyData> = {}): ApiKeyData {
    return {
        id: KEY_ID,
        name: 'Forgejo',
        scope: 'draft',
        branches: [],
        createdBy: 'sakura',
        createdAt: new Date(Date.now() - DAY).toISOString(),
        expiresAt: new Date(Date.now() + 90 * DAY).toISOString(),
        lastUsedAt: new Date(Date.now() - 3600_000).toISOString(),
        lastUsedIp: '127.0.0.1',
        revokedAt: null,
        revokedBy: null,
        ...overrides,
    };
}

describe('GET /projects/{slug}/keys', () => {
    it('lists the keys with their status and no secret fields', async () => {
        vi.mocked(listKeys).mockResolvedValue([
            keyData({ id: 'a', name: 'Active' }),
            keyData({ id: 'b', name: 'Unused', lastUsedAt: null }),
            keyData({
                id: 'c',
                name: 'Soon',
                expiresAt: new Date(Date.now() + 13 * DAY).toISOString(),
            }),
            keyData({
                id: 'd',
                name: 'Gone',
                expiresAt: new Date(Date.now() - 1000).toISOString(),
            }),
            keyData({
                id: 'e',
                name: 'Revoked',
                revokedAt: new Date().toISOString(),
                revokedBy: 'sakura',
            }),
        ]);

        const res = await send('GET', PATH);

        expect(res.status).toBe(200);
        const keys = (await res.json()) as ApiKeySummary[];
        expect(keys.map((key) => [key.name, key.status])).toEqual([
            ['Active', 'active'],
            ['Unused', 'unused'],
            ['Soon', 'expiring'],
            ['Gone', 'expired'],
            ['Revoked', 'revoked'],
        ]);
        for (const key of keys) {
            expect(Object.keys(key)).not.toContain('secretHash');
            expect(Object.keys(key)).not.toContain('hash');
            expect(Object.keys(key)).not.toContain('lookup');
        }
        expect(listKeys).toHaveBeenCalledWith(db, PROJECT_ID);
    });

    it('lists them for a user who manages the project', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(true);
        vi.mocked(listKeys).mockResolvedValue([]);

        const res = await send('GET', PATH);

        expect(res.status).toBe(200);
        expect(isProjectManager).toHaveBeenCalledWith(db, USER_ID, PROJECT_ID);
    });

    it('answers 403 to a user who does not manage it, unaudited', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(false);

        const res = await send('GET', PATH);

        expect(res.status).toBe(403);
        expect(listKeys).not.toHaveBeenCalled();
        expect(audits()).toEqual([]);
    });

    it('answers 404 for an unknown project, even to a user', async () => {
        role = 'user';
        vi.mocked(projectIdBySlug).mockResolvedValue(null);

        const res = await send('GET', PATH);

        expect(res.status).toBe(404);
    });
});

describe('POST /projects/{slug}/keys', () => {
    beforeEach(() => {
        vi.mocked(insertKey).mockResolvedValue(KEY_ID);
        vi.mocked(getKey).mockResolvedValue(keyData({ lastUsedAt: null }));
    });

    it('needs a passkey step-up', async () => {
        elevated = false;

        const res = await send('POST', PATH, { name: 'x', scope: 'draft' });

        expect(res.status).toBe(403);
        expect(insertKey).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown project, before 403', async () => {
        role = 'user';
        vi.mocked(projectIdBySlug).mockResolvedValue(null);

        const res = await send('POST', PATH, { name: 'x', scope: 'draft' });

        expect(res.status).toBe(404);
        expect(audits()).toEqual([]);
    });

    it('answers 403 to a user who does not manage it, audited as denied', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(false);

        const res = await send('POST', PATH, { name: 'x', scope: 'draft' });

        expect(res.status).toBe(403);
        expect(insertKey).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'api_key.create',
                result: 'denied',
                details: { reason: 'forbidden' },
            },
        ]);
    });

    it('lets a user who manages the project create a key', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(true);

        const res = await send('POST', PATH, {
            name: 'Forgejo',
            scope: 'draft',
        });

        expect(res.status).toBe(201);
    });

    it('creates a key, answering the token once with the setup', async () => {
        const res = await send('POST', PATH, {
            name: '  Forgejo  ',
            scope: 'publish',
            branches: ['beta', 'release', 'beta'],
            expiresInDays: 30,
        });

        expect(res.status).toBe(201);
        const body = (await res.json()) as ApiKeyCreated;
        expect(body.token).toMatch(
            /^sedaia_ci_[a-z2-7]{12}_[A-Za-z0-9_-]{43}$/,
        );
        expect(body.key).toMatchObject({
            id: KEY_ID,
            name: 'Forgejo',
            status: 'unused',
        });
        expect(Object.keys(body).sort()).toEqual(['key', 'setup', 'token']);

        const input = vi.mocked(insertKey).mock.calls[0]![1];
        expect(input).toMatchObject({
            projectId: PROJECT_ID,
            name: 'Forgejo',
            scope: 'publish',
            branches: ['beta', 'release'],
            expiresInDays: 30,
            createdBy: USER_ID,
        });
        expect(body.token).toContain(`_${input.lookup}_`);
        expect(input.hash).toHaveLength(32);
        expect(ciTarget).toHaveBeenCalledWith(db, PROJECT_ID, [
            'beta',
            'release',
        ]);
        expect(body.setup).toEqual<ApiKeySetup>({
            secret: { name: 'SEDAIA_CI_KEY' },
            variables: {
                SEDAIA_API_URL: 'https://api.example.test',
                SEDAIA_PROJECT: SLUG,
            },
            target: TARGET,
            manifest: {
                branch: 'release',
                version: '',
                changelog: '',
                builds: [
                    {
                        name: 'rig',
                        fileName: 'rig.zip',
                        size: 0,
                        contentType: '',
                        sha256: '',
                    },
                ],
            },
        });
    });

    it('never puts the token, its secret or the hash in the audit or the logs', async () => {
        const res = await send('POST', PATH, {
            name: 'Forgejo',
            scope: 'draft',
        });
        const body = (await res.json()) as ApiKeyCreated;
        const input = vi.mocked(insertKey).mock.calls[0]![1];
        const secret = body.token.slice(`sedaia_ci_${input.lookup}_`.length);
        const hex = Buffer.from(input.hash).toString('hex');
        const b64 = Buffer.from(input.hash).toString('base64');

        const seen = JSON.stringify([audits(), logged]);
        expect(audits()).toMatchObject([
            {
                action: 'api_key.create',
                result: 'success',
                details: {
                    project: SLUG,
                    keyId: KEY_ID,
                    name: 'Forgejo',
                    scope: 'draft',
                    branches: [],
                },
            },
        ]);
        expect(audits()[0]!.details).toHaveProperty('expiresAt');
        for (const forbidden of [body.token, secret, hex, b64]) {
            expect(seen).not.toContain(forbidden);
        }
    });

    it('defaults to 90 days and every branch', async () => {
        await send('POST', PATH, { name: 'Forgejo', scope: 'draft' });

        expect(vi.mocked(insertKey).mock.calls[0]![1]).toMatchObject({
            expiresInDays: 90,
            branches: [],
        });
    });

    it.each([1, 365])('accepts %i days', async (days) => {
        const res = await send('POST', PATH, {
            name: 'Forgejo',
            scope: 'draft',
            expiresInDays: days,
        });

        expect(res.status).toBe(201);
    });

    it.each([
        ['an empty name', { name: '   ', scope: 'draft' }],
        ['a name over 64 characters', { name: 'x'.repeat(65), scope: 'draft' }],
        ['a missing name', { scope: 'draft' }],
        ['an unknown scope', { name: 'x', scope: 'admin' }],
        ['a missing scope', { name: 'x' }],
        ['0 days', { name: 'x', scope: 'draft', expiresInDays: 0 }],
        ['366 days', { name: 'x', scope: 'draft', expiresInDays: 366 }],
        [
            'a fractional expiry',
            { name: 'x', scope: 'draft', expiresInDays: 1.5 },
        ],
        ['a text expiry', { name: 'x', scope: 'draft', expiresInDays: '30' }],
        [
            'branches that are not a list',
            { name: 'x', scope: 'draft', branches: 'beta' },
        ],
    ])('answers 400 for %s', async (_what, body) => {
        const res = await send('POST', PATH, body);

        expect(res.status).toBe(400);
        expect(insertKey).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            {
                action: 'api_key.create',
                result: 'failure',
                details: { reason: 'invalid_request' },
            },
        ]);
    });

    it('answers 400 for a body that is not JSON', async () => {
        const res = await createApp().request(
            `/v2/admin/releases${PATH}`,
            {
                method: 'POST',
                headers: {
                    Origin: ORIGIN,
                    Cookie: `${COOKIE}=${token}`,
                    'Content-Type': 'application/json',
                },
                body: '{nope',
            },
            env,
        );

        expect(res.status).toBe(400);
    });

    it('answers 400 naming the unknown branches', async () => {
        const res = await send('POST', PATH, {
            name: 'x',
            scope: 'draft',
            branches: ['beta', 'nightly', 'edge'],
        });

        expect(res.status).toBe(400);
        const body = (await res.json()) as { code: string; message: string };
        expect(body.code).toBe('invalid_request');
        expect(body.message).toContain('nightly');
        expect(body.message).toContain('edge');
        expect(body.message).not.toContain('beta,');
        expect(insertKey).not.toHaveBeenCalled();
    });

    it('answers 409 name_taken for a duplicate name, audited as a failure', async () => {
        vi.mocked(insertKey).mockResolvedValue(null);

        const res = await send('POST', PATH, {
            name: 'Forgejo',
            scope: 'draft',
        });

        expect(res.status).toBe(409);
        expect(await res.json()).toMatchObject({ code: 'name_taken' });
        expect(audits()).toMatchObject([
            {
                action: 'api_key.create',
                result: 'failure',
                details: { reason: 'name_taken', name: 'Forgejo' },
            },
        ]);
    });
});

describe('GET /projects/{slug}/keys/{id}/setup', () => {
    it('answers the setup for the key, built from its branches, without a token', async () => {
        vi.mocked(getKey).mockResolvedValue(keyData({ branches: ['beta'] }));

        const res = await send('GET', `${PATH}/${KEY_ID}/setup`);

        expect(res.status).toBe(200);
        const body = (await res.json()) as ApiKeySetup;
        expect(body.variables).toEqual({
            SEDAIA_API_URL: 'https://api.example.test',
            SEDAIA_PROJECT: SLUG,
        });
        expect(body.target).toEqual(TARGET);
        expect(JSON.stringify(body)).not.toContain('sedaia_ci_');
        expect(getKey).toHaveBeenCalledWith(db, PROJECT_ID, KEY_ID);
        expect(ciTarget).toHaveBeenCalledWith(db, PROJECT_ID, ['beta']);
    });

    it('leaves the manifest branch empty when the target has no branches', async () => {
        vi.mocked(getKey).mockResolvedValue(keyData());
        vi.mocked(ciTarget).mockResolvedValue({
            ...TARGET,
            branches: [],
            builds: [],
        });

        const res = await send('GET', `${PATH}/${KEY_ID}/setup`);

        expect(((await res.json()) as ApiKeySetup).manifest).toEqual({
            branch: '',
            version: '',
            changelog: '',
            builds: [],
        });
    });

    it('answers 404 for a key of another project or an unknown one', async () => {
        vi.mocked(getKey).mockResolvedValue(null);

        const res = await send('GET', `${PATH}/${KEY_ID}/setup`);

        expect(res.status).toBe(404);
    });

    it('answers 404 for a malformed id', async () => {
        const res = await send('GET', `${PATH}/nope/setup`);

        expect(res.status).toBe(404);
        expect(getKey).not.toHaveBeenCalled();
    });

    it('answers 403 to a user who does not manage the project', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(false);

        const res = await send('GET', `${PATH}/${KEY_ID}/setup`);

        expect(res.status).toBe(403);
        expect(getKey).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown project', async () => {
        vi.mocked(projectIdBySlug).mockResolvedValue(null);

        const res = await send('GET', `${PATH}/${KEY_ID}/setup`);

        expect(res.status).toBe(404);
    });
});

describe('POST /projects/{slug}/keys/{id}/revoke', () => {
    const URL = `${PATH}/${KEY_ID}/revoke`;
    const REVOKED = keyData({
        revokedAt: '2026-12-13T10:00:00.000000+00:00',
        revokedBy: 'sakura',
    });

    it('needs a passkey step-up', async () => {
        elevated = false;

        const res = await send('POST', URL);

        expect(res.status).toBe(403);
        expect(revokeKey).not.toHaveBeenCalled();
    });

    it('revokes a live key, answers it and audits it', async () => {
        vi.mocked(getKey)
            .mockResolvedValueOnce(keyData())
            .mockResolvedValueOnce(REVOKED);
        vi.mocked(revokeKey).mockResolvedValue(true);

        const res = await send('POST', URL);

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
            id: KEY_ID,
            status: 'revoked',
            revokedBy: 'sakura',
        });
        expect(revokeKey).toHaveBeenCalledWith(db, PROJECT_ID, KEY_ID, USER_ID);
        expect(audits()).toMatchObject([
            {
                action: 'api_key.revoke',
                result: 'success',
                details: { project: SLUG, keyId: KEY_ID, name: 'Forgejo' },
            },
        ]);
        expect(audits()[0]!.details).not.toHaveProperty('alreadyRevoked');
    });

    it('revokes an expired key', async () => {
        const expired = keyData({
            expiresAt: new Date(Date.now() - DAY).toISOString(),
        });
        vi.mocked(getKey)
            .mockResolvedValueOnce(expired)
            .mockResolvedValueOnce({
                ...expired,
                revokedAt: 'x',
                revokedBy: 'sakura',
            });
        vi.mocked(revokeKey).mockResolvedValue(true);

        const res = await send('POST', URL);

        expect(res.status).toBe(200);
        expect(revokeKey).toHaveBeenCalled();
    });

    it('answers 200 with the row unchanged for a revoked key, audited alreadyRevoked', async () => {
        vi.mocked(getKey).mockResolvedValue(REVOKED);
        vi.mocked(revokeKey).mockResolvedValue(false);

        const res = await send('POST', URL);

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
            status: 'revoked',
            revokedAt: REVOKED.revokedAt,
            revokedBy: 'sakura',
        });
        expect(audits()).toMatchObject([
            {
                action: 'api_key.revoke',
                result: 'success',
                details: { keyId: KEY_ID, alreadyRevoked: true },
            },
        ]);
    });

    it('answers 404 for a key of another project or an unknown one, unrevoked', async () => {
        vi.mocked(getKey).mockResolvedValue(null);

        const res = await send('POST', URL);

        expect(res.status).toBe(404);
        expect(getKey).toHaveBeenCalledWith(db, PROJECT_ID, KEY_ID);
        expect(revokeKey).not.toHaveBeenCalled();
    });

    it('answers 404 for a malformed id', async () => {
        const res = await send('POST', `${PATH}/nope/revoke`);

        expect(res.status).toBe(404);
        expect(getKey).not.toHaveBeenCalled();
        expect(revokeKey).not.toHaveBeenCalled();
    });

    it('answers 404 for an unknown project, before 403', async () => {
        role = 'user';
        vi.mocked(projectIdBySlug).mockResolvedValue(null);

        const res = await send('POST', URL);

        expect(res.status).toBe(404);
    });

    it('answers 403 to a user who does not manage the project, audited as denied', async () => {
        role = 'user';
        vi.mocked(isProjectManager).mockResolvedValue(false);

        const res = await send('POST', URL);

        expect(res.status).toBe(403);
        expect(revokeKey).not.toHaveBeenCalled();
        expect(audits()).toMatchObject([
            { action: 'api_key.revoke', result: 'denied' },
        ]);
    });
});
