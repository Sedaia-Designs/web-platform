import { ApiError } from '@sedaia/api';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReleaseProjectInput } from '~/types';
import { createProject, patchProject } from './projects';

const input: ReleaseProjectInput = {
    slug: 'sakura-character-rig',
    name: 'Sakura Character Rig',
    cdnPrefix: 'blender/sakura-character-rig/',
    multiBuild: true,
    versionFolders: true,
    targetSoftware: 'Blender',
    repositoryUrl: null,
    gitTagFormat: 'v{version}',
    fileNameTemplate: null,
    changelogPresets: ['Added'],
    branches: [{ key: 'release', prefix: 'R', description: '' }],
};

function answer(status: number, body: unknown) {
    const fetch = vi.fn(() =>
        Promise.resolve(
            new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
            }),
        ),
    );
    vi.stubGlobal('fetch', fetch);
    return fetch;
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('project calls', () => {
    it('creates a project with POST', async () => {
        const fetch = answer(201, { ...input, id: 'p' });
        await expect(createProject(input)).resolves.toMatchObject({ id: 'p' });
        const [url, init] = fetch.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(url).toMatch(/\/v2\/admin\/releases\/projects$/);
        expect(init.method).toBe('POST');
        expect(JSON.parse(init.body as string)).toEqual(input);
    });

    it('saves a project with PATCH under its slug', async () => {
        const fetch = answer(200, input);
        await patchProject('sakura-character-rig', {
            ...input,
            updatedAt: '2026-12-01T00:00:00.000Z',
        });
        const [url, init] = fetch.mock.calls[0] as unknown as [
            string,
            RequestInit,
        ];
        expect(url).toMatch(/\/releases\/projects\/sakura-character-rig$/);
        expect(init.method).toBe('PATCH');
    });

    it('leaves a refusal as the ApiError, so a step-up wrapper can read it', async () => {
        answer(403, { error: 'Confirmation required' });
        const failure = await patchProject('x', {
            ...input,
            updatedAt: '2026-12-01T00:00:00.000Z',
        }).catch((error: unknown) => error);
        expect(failure).toBeInstanceOf(ApiError);
        expect((failure as ApiError).body).toEqual({
            error: 'Confirmation required',
        });
    });
});
