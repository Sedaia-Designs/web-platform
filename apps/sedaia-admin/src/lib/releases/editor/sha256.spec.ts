import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { HASH_CHUNK_BYTES, hashBlob, Sha256 } from './sha256';

const node = (data: Uint8Array) =>
    createHash('sha256').update(data).digest('hex');

/** Bytes that differ along their length, so a misplaced part changes the hash. */
function bytes(length: number): Uint8Array<ArrayBuffer> {
    const data = new Uint8Array(length);
    for (let i = 0; i < length; i++) data[i] = (i * 31 + 7) & 0xff;
    return data;
}

describe('Sha256', () => {
    it('hashes the empty input and "abc" as FIPS 180-4 does', () => {
        expect(new Sha256().hex()).toBe(
            'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
        );
        expect(new Sha256().update(new TextEncoder().encode('abc')).hex()).toBe(
            'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        );
    });

    it('matches Node across block and padding boundaries', () => {
        for (const length of [1, 55, 56, 63, 64, 65, 119, 120, 128, 1000]) {
            const data = bytes(length);
            expect(new Sha256().update(data).hex()).toBe(node(data));
        }
    });

    it('gives the same hash however the input is split', () => {
        const data = bytes(5000);
        const hash = new Sha256();
        for (const [start, end] of [
            [0, 3],
            [3, 64],
            [64, 200],
            [200, 4999],
            [4999, 5000],
        ] as const) {
            hash.update(data.subarray(start, end));
        }
        expect(hash.hex()).toBe(node(data));
    });

    it("can't be fed or read once finished", () => {
        const hash = new Sha256();
        hash.hex();
        expect(() => hash.update(new Uint8Array(1))).toThrow();
        expect(() => hash.hex()).toThrow();
    });
});

describe('hashBlob', () => {
    it('hashes a file in parts, reporting each', async () => {
        const data = bytes(HASH_CHUNK_BYTES * 2 + 10);
        const reported: number[] = [];
        const sha = await hashBlob(new Blob([data]), (read) =>
            reported.push(read),
        );
        expect(sha).toBe(node(data));
        expect(reported).toEqual([
            HASH_CHUNK_BYTES,
            HASH_CHUNK_BYTES * 2,
            data.length,
        ]);
    });

    it('stops when aborted', async () => {
        const controller = new AbortController();
        controller.abort(new Error('stopped'));
        await expect(
            hashBlob(new Blob([bytes(10)]), undefined, controller.signal),
        ).rejects.toThrow('stopped');
    });
});
