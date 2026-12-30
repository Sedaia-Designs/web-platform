import { beforeEach, describe, expect, it, vi } from 'vitest';
import { releaseDetail } from '../fixtures';
import { uploadBuildFile, type BuildUploadProgress } from './upload';

const api = vi.hoisted(() => ({
    startBuildUpload: vi.fn(),
    putBuildFile: vi.fn(),
    finishBuildUpload: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    ...api,
}));

const upload = {
    id: 'upload-1',
    url: 'https://bucket.example/put',
    method: 'PUT' as const,
    headers: { 'Content-Type': 'application/octet-stream' },
    expiresAt: '2026-12-12T12:15:00Z',
};

/** A hash job that reports half, then all, of the file and answers `sha`. */
function fakeHash(sha = 'f'.repeat(64)) {
    const cancel = vi.fn();
    return {
        cancel,
        hash: (
            file: Blob,
            onProgress: (read: number, total: number) => void,
        ) => {
            onProgress(file.size / 2, file.size);
            onProgress(file.size, file.size);
            return { result: Promise.resolve(sha), cancel };
        },
    };
}

beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
});

describe('uploadBuildFile', () => {
    it('hashes, starts, PUTs and finishes, reporting each stage', async () => {
        const finished = releaseDetail();
        api.startBuildUpload.mockResolvedValue({ upload, release: finished });
        api.putBuildFile.mockImplementation(
            async (_u, file: Blob, progress: (s: number, t: number) => void) =>
                progress(file.size, file.size),
        );
        api.finishBuildUpload.mockResolvedValue(finished);
        const stages: BuildUploadProgress[] = [];
        const file = new File(['12345678'], 'SACR.R7.4.1_Pack.blend');

        const result = await uploadBuildFile('rel', 'build', file, {
            onProgress: (p) => stages.push(p),
            hash: fakeHash().hash,
        });

        expect(result).toBe(finished);
        expect(api.startBuildUpload).toHaveBeenCalledWith('rel', 'build', {
            size: 8,
            contentType: 'application/octet-stream',
            sha256: 'f'.repeat(64),
        });
        expect(api.putBuildFile.mock.calls[0]![0]).toBe(upload);
        expect(api.finishBuildUpload).toHaveBeenCalledWith(
            'rel',
            'build',
            'upload-1',
        );
        expect(stages.map((s) => s.stage)).toEqual(
            expect.arrayContaining(['hashing', 'uploading', 'verifying']),
        );
        expect(
            stages.filter((s) => s.stage === 'hashing').map((s) => s.fraction),
        ).toContain(0.5);
        expect(stages.at(-1)).toEqual({
            stage: 'verifying',
            label: 'Verifying the upload',
            fraction: 1,
        });
    });

    it('refuses an empty file before hashing it', async () => {
        await expect(
            uploadBuildFile('rel', 'build', new File([], 'empty.zip'), {
                onProgress: () => {},
                hash: fakeHash().hash,
            }),
        ).rejects.toThrow('This file is empty.');
        expect(api.startBuildUpload).not.toHaveBeenCalled();
    });

    it('stops the hash when aborted', async () => {
        const controller = new AbortController();
        const cancel = vi.fn();
        const pending = uploadBuildFile(
            'rel',
            'build',
            new File(['x'], 'a.zip'),
            {
                onProgress: () => {},
                signal: controller.signal,
                hash: () => ({ result: new Promise<string>(() => {}), cancel }),
            },
        );
        controller.abort(new Error('Stopped'));
        await expect(pending).rejects.toThrow('Stopped');
        expect(cancel).toHaveBeenCalled();
        expect(api.startBuildUpload).not.toHaveBeenCalled();
    });

    it("doesn't finish when the PUT fails", async () => {
        api.startBuildUpload.mockResolvedValue({
            upload,
            release: releaseDetail(),
        });
        api.putBuildFile.mockRejectedValue(new TypeError('the network failed'));
        await expect(
            uploadBuildFile('rel', 'build', new File(['x'], 'a.zip'), {
                onProgress: () => {},
                hash: fakeHash().hash,
            }),
        ).rejects.toThrow('the network failed');
        expect(api.finishBuildUpload).not.toHaveBeenCalled();
    });
});
