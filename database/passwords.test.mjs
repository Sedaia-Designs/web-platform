import assert from 'node:assert/strict';
import { scryptSync } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { hashPassword, SCRYPT, temporaryPassword } from './passwords.mjs';

test('scrypt settings match the API', async () => {
    const source = await readFile(
        new URL(
            '../services/api-worker/src/v2/admin/constants.ts',
            import.meta.url,
        ),
        'utf8',
    );
    const constant = (name) => {
        const match = new RegExp(`export const ${name} = ([\\d\\s*]+);`).exec(
            source,
        );
        assert.ok(match, `${name} not found`);
        return match[1]
            .split('*')
            .reduce((product, factor) => product * Number(factor), 1);
    };
    assert.deepEqual(SCRYPT, {
        logN: constant('SCRYPT_LOG_N'),
        r: constant('SCRYPT_R'),
        p: constant('SCRYPT_P'),
        saltLength: constant('SCRYPT_SALT_LENGTH'),
        keyLength: constant('SCRYPT_KEY_LENGTH'),
        maxMemory: constant('SCRYPT_MAX_MEMORY'),
    });
});

test('hashes the NFKC-normalized password with the settings in the hash', async () => {
    const [, scheme, settings, salt, hash] = (await hashPassword('ﬁve')).split(
        '$',
    );
    assert.equal(scheme, 'scrypt');
    assert.equal(settings, 'ln=16,r=8,p=2');
    const key = scryptSync('five', Buffer.from(salt, 'base64'), 64, {
        N: 2 ** 16,
        r: 8,
        p: 2,
        maxmem: SCRYPT.maxMemory,
    });
    assert.equal(hash, key.toString('base64'));
});

test('temporary passwords are random and 24 characters long', () => {
    assert.match(temporaryPassword(), /^[\w-]{24}$/);
    assert.notEqual(temporaryPassword(), temporaryPassword());
});
