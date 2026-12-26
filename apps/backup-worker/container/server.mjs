// GET /dump streams `pg_dump --format=custom` of DATABASE_URL. A dump that fails after the first
// byte destroys the socket, so the chunked response is left unterminated and the reader errors.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

import { connectionEnv } from './connection.mjs';

// pg_dump's stderr can echo the host and role, so only one of these fixed labels ever leaves.
// src/failure.rs knows the same list.
function classify(stderr) {
    if (/password authentication failed|no password supplied/i.test(stderr)) {
        return 'authentication failed';
    }
    if (/permission denied/i.test(stderr)) return 'permission denied';
    if (/server version mismatch/i.test(stderr))
        return 'server version mismatch';
    if (
        /could not translate host|could not connect|connection to server|timeout/i.test(
            stderr,
        )
    ) {
        return 'connection failed';
    }
    return 'other error';
}

function fail(res, summary) {
    res.writeHead(500, { 'content-type': 'application/json' }).end(
        JSON.stringify(summary),
    );
}

function dump(res) {
    const started = Date.now();
    const { DATABASE_URL, ...inherited } = process.env;
    let connection;
    try {
        connection = connectionEnv(DATABASE_URL);
    } catch {
        return fail(res, { reason: 'invalid connection string' });
    }
    const child = spawn('pg_dump', ['--format=custom', '--no-password'], {
        env: { ...inherited, ...connection },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    let bytes = 0;
    let spawned = true;
    child.stderr.on('data', (chunk) => {
        stderr = (stderr + chunk).slice(-4000);
    });
    child.stdout.on('data', (chunk) => {
        if (!res.headersSent)
            res.writeHead(200, { 'content-type': 'application/octet-stream' });
        bytes += chunk.length;
        if (!res.write(chunk)) {
            child.stdout.pause();
            res.once('drain', () => child.stdout.resume());
        }
    });
    res.on('close', () => {
        if (!res.writableFinished) child.kill();
    });
    child.on('error', () => {
        spawned = false;
        fail(res, { reason: 'pg_dump did not start' });
    });
    child.on('close', (code, signal) => {
        if (!spawned) return;
        const failed = code !== 0;
        const summary = {
            exit: code,
            signal,
            reason: failed ? classify(stderr) : null,
        };
        console.log(
            JSON.stringify({
                event: 'dump',
                ...summary,
                bytes,
                ms: Date.now() - started,
            }),
        );
        if (!failed && res.headersSent) res.end();
        else if (res.headersSent) res.destroy();
        else fail(res, summary);
    });
}

const server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/dump') return dump(res);
    res.writeHead(req.url === '/health' ? 200 : 404).end();
});
server.listen(Number(process.env.PORT ?? 8080), '0.0.0.0', () => {
    console.log(
        JSON.stringify({ event: 'listening', port: server.address().port }),
    );
});
process.on('SIGTERM', () => process.exit(0));
