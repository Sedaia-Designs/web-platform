import assert from 'node:assert/strict';
import { test } from 'node:test';

import { connectionEnv } from './connection.mjs';

test('splits a URL into libpq variables', () => {
    assert.deepEqual(
        connectionEnv(
            'postgresql://backup:p%40ss%3Aword@db.example.test:6543/content?sslmode=require&channel_binding=require',
        ),
        {
            PGHOST: 'db.example.test',
            PGPORT: '6543',
            PGUSER: 'backup',
            PGPASSWORD: 'p@ss:word',
            PGDATABASE: 'content',
            PGSSLMODE: 'require',
            PGCHANNELBINDING: 'require',
            PGCONNECT_TIMEOUT: '30',
        },
    );
});

test('leaves the port to libpq and takes the URL timeout', () => {
    const env = connectionEnv(
        'postgres://backup@[::1]/content?connect_timeout=5',
    );
    assert.equal(env.PGHOST, '::1');
    assert.equal(env.PGPORT, undefined);
    assert.equal(env.PGPASSWORD, undefined);
    assert.equal(env.PGCONNECT_TIMEOUT, '5');
});

test('refuses what it cannot carry over, without quoting the URL', () => {
    for (const url of [
        undefined,
        '',
        'not a url with secret',
        'https://u:secret@host/db',
        'postgresql://u:secret@host',
        'postgresql://u:secret%zz@host/db',
        'postgresql://u:secret@host/db?sslcert=client.pem',
        'postgresql://u:secret@host/db?constructor=x',
    ]) {
        assert.throws(() => connectionEnv(url), {
            message: 'invalid connection string',
        });
    }
});
