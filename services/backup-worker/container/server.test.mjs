// Runs the server with a shell script standing in for pg_dump.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
    chmodSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

const SERVER = new URL('server.mjs', import.meta.url).pathname;
const URL_ = 'postgresql://backup:hunter2@db.example.test/content';
const directory = mkdtempSync(join(tmpdir(), 'backup-server-'));
after(() => rmSync(directory, { recursive: true, force: true }));

/** Starts the server with `script` as pg_dump, and returns its base URL and log. */
async function serve(t, script) {
    const bin = mkdtempSync(join(directory, 'bin-'));
    writeFileSync(join(bin, 'pg_dump'), `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, 'pg_dump'), 0o755);
    const server = spawn(process.execPath, [SERVER], {
        env: { PATH: `${bin}:/usr/bin:/bin`, PORT: '0', DATABASE_URL: URL_ },
        stdio: ['ignore', 'pipe', 'inherit'],
    });
    t.after(() => server.kill('SIGKILL'));
    const log = [];
    const port = await new Promise((resolve) => {
        server.stdout.on('data', (chunk) => {
            log.push(String(chunk));
            const listening = /"port":(\d+)/.exec(log.join(''));
            if (listening) resolve(listening[1]);
        });
    });
    return { origin: `http://127.0.0.1:${port}`, log };
}

test('streams the dump, with the connection in the environment and not argv', async (t) => {
    const seen = join(directory, 'seen');
    const { origin } = await serve(
        t,
        `{ echo "$@"; echo "$PGHOST $PGUSER $PGPASSWORD $PGDATABASE [$DATABASE_URL]"; } > '${seen}'\nprintf PGDMP`,
    );
    const response = await fetch(`${origin}/dump`);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'PGDMP');
    assert.equal(
        readFileSync(seen, 'utf8'),
        '--format=custom --no-password\ndb.example.test backup hunter2 content []\n',
    );
});

test('answers a fixed label, never stderr, when nothing was dumped', async (t) => {
    const { origin, log } = await serve(
        t,
        'echo "password authentication failed for user backup at db.example.test" >&2\nexit 1',
    );
    const response = await fetch(`${origin}/dump`);
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), {
        exit: 1,
        signal: null,
        reason: 'authentication failed',
    });
    assert.doesNotMatch(log.join(''), /example|hunter2|for user/);
});

test('cuts the response off when the dump fails after its first byte', async (t) => {
    const { origin } = await serve(t, 'printf PGDMP\nsleep 0.2\nexit 1');
    const response = await fetch(`${origin}/dump`);
    assert.equal(response.status, 200);
    await assert.rejects(response.arrayBuffer());
});
