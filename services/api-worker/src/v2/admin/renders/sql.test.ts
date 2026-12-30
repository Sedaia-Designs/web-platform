// Specs for the transaction, savepoint and lock helpers in sql.ts, against a client that records
// the statements it's sent.
import type { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { inSavepoint, inTransaction, lockBasePath, lockRender } from './sql.ts';

/** A client recording each statement's text, answering `rows` to every query. */
function recorder(rows: unknown[] = []) {
    const sent: string[] = [];
    const query = vi.fn(async (statement: string | { text: string }) => {
        sent.push(typeof statement === 'string' ? statement : statement.text);
        return { rows, rowCount: rows.length };
    });
    return { db: { query } as unknown as Client, query, sent };
}

describe('inTransaction', () => {
    it('commits what the work did and answers its result', async () => {
        const { db, sent } = recorder();

        const result = await inTransaction(db, async () => {
            await db.query('SELECT 1');
            return 'done';
        });

        expect(result).toBe('done');
        expect(sent).toEqual([
            'BEGIN',
            `SET LOCAL lock_timeout = '30s'`,
            'SELECT 1',
            'COMMIT',
        ]);
    });

    it('rolls back and rethrows when the work throws', async () => {
        const { db, sent } = recorder();

        await expect(
            inTransaction(db, async () => {
                throw new Error('R2 is down');
            }),
        ).rejects.toThrow('R2 is down');
        expect(sent.at(-1)).toBe('ROLLBACK');
        expect(sent).not.toContain('COMMIT');
    });

    it("still rethrows the work's error when the rollback fails", async () => {
        const { db, query } = recorder();
        vi.spyOn(console, 'error').mockImplementation(() => {});
        query.mockImplementation(async (statement) => {
            if (statement === 'ROLLBACK') throw new Error('Connection lost');
            return { rows: [], rowCount: 0 };
        });

        await expect(
            inTransaction(db, async () => {
                throw new Error('R2 is down');
            }),
        ).rejects.toThrow('R2 is down');
    });
});

describe('inSavepoint', () => {
    it('releases the savepoint once the work succeeds', async () => {
        const { db, sent } = recorder();

        expect(await inSavepoint(db, async () => 'saved')).toBe('saved');
        expect(sent).toEqual([
            'SAVEPOINT render_change',
            'RELEASE SAVEPOINT render_change',
        ]);
    });

    it('rolls back to the savepoint and rethrows when the work throws', async () => {
        const { db, sent } = recorder();

        await expect(
            inSavepoint(db, async () => {
                throw new Error('Neon is down');
            }),
        ).rejects.toThrow('Neon is down');
        expect(sent).toEqual([
            'SAVEPOINT render_change',
            'ROLLBACK TO SAVEPOINT render_change',
        ]);
    });
});

describe('lockRender', () => {
    it("tries the lock keyed on the render's id", async () => {
        const { db, query } = recorder([{ locked: true }]);

        expect(await lockRender(db, 'abc')).toBe(true);
        expect(query).toHaveBeenCalledWith({
            text: expect.stringContaining('pg_try_advisory_xact_lock'),
            values: ['creation_renders:id:abc'],
        });
    });

    it('answers false while another transaction holds it', async () => {
        const { db } = recorder([{ locked: false }]);

        expect(await lockRender(db, 'abc')).toBe(false);
    });
});

describe('lockBasePath', () => {
    it("waits for the lock keyed on the folder's path", async () => {
        const { db, query } = recorder();

        await lockBasePath(db, '/2026/renders/sherese-camping/');

        expect(query).toHaveBeenCalledWith({
            text: expect.stringContaining('pg_advisory_xact_lock'),
            values: ['creation_renders:path:/2026/renders/sherese-camping/'],
        });
    });
});
