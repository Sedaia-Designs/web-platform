// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { actionLabel } from './actions';

const WORKER_SOURCES = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../../services/api-worker/src',
);

/** Quoted dotted names in the worker that aren't actions: file names, tables and columns. */
const NOT_AN_ACTION =
    /^(admin|c|audit_log|releases|release_builds|storage_grants)\.|\.(ts|webp|jsonc|patch)$/;

/**
 * Every quoted string shaped like an action in the worker's non-test sources, comments left
 * out. Reading all of them, not only known call sites, also catches names passed through
 * ternaries, union types and job settings. No action name is built from a template.
 */
function writtenActions(): string[] {
    const names = new Set<string>();
    const files = readdirSync(WORKER_SOURCES, {
        recursive: true,
        encoding: 'utf8',
    }).filter(
        (file) =>
            file.endsWith('.ts') &&
            !/\.(test|spec)\.ts$/.test(file) &&
            !/^test[/\\]/.test(file),
    );
    for (const file of files) {
        const code = readFileSync(join(WORKER_SOURCES, file), 'utf8').replace(
            /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm,
            '',
        );
        for (const [, , name] of code.matchAll(
            /(['"`])([a-z_]+(?:\.[a-z_]+)+)\1/g,
        )) {
            if (!NOT_AN_ACTION.test(name!)) names.add(name!);
        }
    }
    return [...names].sort();
}

describe('actionLabel', () => {
    it('labels a known action', () => {
        expect(actionLabel('auth.login')).toBe('Signed in');
        expect(actionLabel('account.password.change')).toBe('Changed password');
    });

    it('falls back to the name, also for names of object members', () => {
        expect(actionLabel('nothing.here')).toBe('nothing.here');
        expect(actionLabel('constructor')).toBe('constructor');
    });

    it('labels every action the worker writes', () => {
        const names = writtenActions();
        // One from each way of writing a name, so a broken scan can't pass
        expect(names).toEqual(
            expect.arrayContaining([
                'auth.login',
                'storage.overwrite',
                'users.enable',
                'release.purge',
                'render.purge',
            ]),
        );
        expect(names.filter((name) => actionLabel(name) === name)).toEqual([]);
    });
});
