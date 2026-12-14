// Specs for minting and parsing CI API keys.
import { describe, expect, it } from 'vitest';
import { hashToken } from '~/v2/admin/lib/tokens';
import { mintApiKey, parseApiKey } from './tokens';

/** The fixed dev tokens from database/dev/seed-admin.mjs. */
const SEEDED = [
    [
        'devunused222',
        'sedaia_ci_devunused222_E-7seNBTsjBKnqfgWoAzk2FtYENxF7AkHdCCUV0NwMQ',
    ],
    [
        'devusedkey22',
        'sedaia_ci_devusedkey22_RLeDw59zayhMGzKqKVmRkiwPRiwNMgMC4EJeRPxjErs',
    ],
    [
        'devrevoked22',
        'sedaia_ci_devrevoked22_RmCK_jAanpupHqlYJPUW0XpEkfMcaUYcw673VBMCeLg',
    ],
] as const;

const SECRET = 'E-7seNBTsjBKnqfgWoAzk2FtYENxF7AkHdCCUV0NwMQ';

describe('parseApiKey', () => {
    it.each(SEEDED)(
        'accepts the seeded token with lookup %s',
        (lookup, token) => {
            expect(parseApiKey(token)).toEqual({ token, lookup });
        },
    );

    it.each([
        ['an empty string', ''],
        ['a wrong prefix', `sedaia_ck_devunused222_${SECRET}`],
        ['no prefix', `devunused222_${SECRET}`],
        ['a short lookup', `sedaia_ci_devunused22_${SECRET}`],
        ['a long lookup', `sedaia_ci_devunused2222_${SECRET}`],
        [
            'a lookup character outside a-z2-7 (digit 1)',
            `sedaia_ci_devunused221_${SECRET}`,
        ],
        [
            'a lookup character outside a-z2-7 (digit 8)',
            `sedaia_ci_devunused228_${SECRET}`,
        ],
        ['an uppercase lookup', `sedaia_ci_DEVUNUSED222_${SECRET}`],
        ['a short secret', `sedaia_ci_devunused222_${SECRET.slice(1)}`],
        ['a long secret', `sedaia_ci_devunused222_${SECRET}A`],
        ['a secret with padding', `sedaia_ci_devunused222_${SECRET.slice(1)}=`],
        [
            'a secret with a + character',
            `sedaia_ci_devunused222_${SECRET.slice(1)}+`,
        ],
        ['an extra part', `sedaia_ci_devunused222_${SECRET}_extra`],
        ['leading whitespace', ` sedaia_ci_devunused222_${SECRET}`],
        ['trailing whitespace', `sedaia_ci_devunused222_${SECRET} `],
        ['a trailing newline', `sedaia_ci_devunused222_${SECRET}\n`],
    ])('rejects %s', (_name, token) => {
        expect(parseApiKey(token)).toBeNull();
    });
});

describe('mintApiKey', () => {
    it('makes a token the parser accepts, with the same lookup', async () => {
        const { token, lookup } = await mintApiKey();
        expect(token).toMatch(/^sedaia_ci_[a-z2-7]{12}_[A-Za-z0-9_-]{43}$/);
        expect(parseApiKey(token)).toEqual({ token, lookup });
        expect(token.startsWith(`sedaia_ci_${lookup}_`)).toBe(true);
    });

    it('hashes the whole token with SHA-256', async () => {
        const { token, hash } = await mintApiKey();
        expect(hash).toHaveLength(32);
        expect(hash).toEqual(await hashToken(token));
    });

    it('makes a different key every time', async () => {
        const keys = await Promise.all(Array.from({ length: 20 }, mintApiKey));
        expect(new Set(keys.map((k) => k.token)).size).toBe(20);
        expect(new Set(keys.map((k) => k.lookup)).size).toBe(20);
    });

    it('draws lookup characters from the whole base32 alphabet', async () => {
        const seen = new Set<string>();
        for (let i = 0; i < 100; i++) {
            for (const char of (await mintApiKey()).lookup) seen.add(char);
        }
        expect([...seen].every((c) => /[a-z2-7]/.test(c))).toBe(true);
        expect(seen.size).toBe(32);
    });
});
