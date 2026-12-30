// Specs for the key-backed release audit.
import type { Context } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppEnv } from '~/env.ts';
import type { VerifiedApiKey } from '~/v2/ci/lib';
import { useAdminDatabase } from '../lib/client.ts';
import { writeAudit } from '../lib/sql.ts';
import { keyReleaseAudit, requestAudits } from './audit';

vi.mock('../lib/client.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/client.ts')>()),
    useAdminDatabase: vi.fn(),
}));
vi.mock('../lib/sql.ts', async (importOriginal) => ({
    ...(await importOriginal<typeof import('../lib/sql.ts')>()),
    writeAudit: vi.fn(),
}));

const db = { fake: 'client' };
const KEY_ID = '99999999-9999-4999-8999-999999999999';
const key = { id: KEY_ID, name: 'Main CI' } as VerifiedApiKey;

function context(): Context<AppEnv> {
    const headers: Record<string, string> = {
        'CF-Connecting-IP': '203.0.113.7',
        'User-Agent': 'ci-agent/1',
    };
    return { req: { header: (name: string) => headers[name] } } as never;
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(useAdminDatabase).mockResolvedValue(db as never);
});

describe('keyReleaseAudit', () => {
    it('records under the key, with no user and the ci: username', async () => {
        const c = context();
        const audit = await keyReleaseAudit(
            c,
            'release.create',
            key,
            'sakura-character-rig',
        );
        await audit.success({ id: 'r' });

        expect(writeAudit).toHaveBeenCalledWith(db, {
            userId: null,
            apiKeyId: KEY_ID,
            username: 'ci:sakura-character-rig/Main CI',
            action: 'release.create',
            result: 'success',
            ip: '203.0.113.7',
            userAgent: 'ci-agent/1',
            details: { id: 'r' },
        });
        expect(requestAudits.get(c)).toBe(audit);
    });

    it('cuts a long username', async () => {
        const audit = await keyReleaseAudit(
            context(),
            'release.create',
            { ...key, name: 'k'.repeat(300) },
            'slug',
        );
        await audit.record('failure');
        const entry = vi.mocked(writeAudit).mock.calls[0]![1];
        expect(entry.username!.startsWith('ci:slug/kkk')).toBe(true);
        expect(entry.username!.length).toBeLessThan(300);
    });
});
