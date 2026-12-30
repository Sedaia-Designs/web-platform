import { createRoot, createSignal, flush } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRelease, patchRelease, setReleaseLabels } from '~/api';
import type { ReleaseListingDetail, ReleaseResponse } from '~/types';
import { listingDetail, releaseDetail } from '../fixtures';
import { releaseForm } from './form';
import { createReleaseSave } from './save';

vi.mock('~/api', () => ({
    createRelease: vi.fn(),
    patchRelease: vi.fn(),
    setReleaseLabels: vi.fn(),
}));

afterEach(() => vi.resetAllMocks());

/** Lets pending promise callbacks run, then applies their signal writes. */
async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
}

/** The editor's save; `reload` stands in for its refetch of the release after a save. */
function setup(
    initial?: ReleaseResponse,
    listings: ReleaseListingDetail[] = [],
) {
    return createRoot((dispose) => {
        const [release, setRelease] = createSignal(initial);
        const save = createReleaseSave({
            project: () => 'sakura-character-rig',
            release,
            listings: () => listings,
        });
        const reload = async (next: ReleaseResponse) => {
            setRelease(() => next);
            await settle();
        };
        return { save, reload, dispose };
    });
}

describe('createReleaseSave', () => {
    it('creates a new release as a draft, without labels', async () => {
        const created = releaseDetail({ state: 'draft', publishDate: null });
        vi.mocked(createRelease).mockResolvedValue(created);
        const { save, dispose } = setup();
        const form = { ...releaseForm(undefined, 'beta'), version: 'B7.5.0' };

        const result = await save.request.run(form, ['latest'], 'B');

        expect(result).toBe(created);
        expect(createRelease).toHaveBeenCalledWith(
            'sakura-character-rig',
            expect.objectContaining({ branchKey: 'beta', version: 'B7.5.0' }),
        );
        expect(patchRelease).not.toHaveBeenCalled();
        expect(setReleaseLabels).not.toHaveBeenCalled();
        dispose();
    });

    it('creates with the switched-on listings versions', async () => {
        vi.mocked(createRelease).mockResolvedValue(releaseDetail());
        const on = listingDetail({ id: 'on' });
        const off = listingDetail({ id: 'off', perReleaseVersions: false });
        const { save, dispose } = setup(undefined, [on, off]);
        const form = {
            ...releaseForm(undefined, 'beta', [on, off]),
            version: 'B7.5.0',
            listingVersions: { on: '3.2.0' },
        };

        await save.request.run(form, [], 'B');

        expect(createRelease).toHaveBeenCalledWith(
            'sakura-character-rig',
            expect.objectContaining({
                listingVersions: [{ listingId: 'on', version: '3.2.0' }],
            }),
        );
        dispose();
    });

    it('patches a changed listing version alone, a blank one as empty, never a switched-off listing', async () => {
        const on = listingDetail({ id: 'on' });
        const off = listingDetail({ id: 'off', perReleaseVersions: false });
        const saved = releaseDetail({
            listingVersions: [
                { listingId: 'on', version: '3.1.0' },
                { listingId: 'off', version: '1.0.0' },
            ],
        });
        vi.mocked(patchRelease).mockResolvedValue(saved);
        const { save, dispose } = setup(saved, [on, off]);
        const form = {
            ...releaseForm(saved, '', [on, off]),
            listingVersions: { on: '  ' },
        };

        await save.request.run(form, [], 'R');

        expect(patchRelease).toHaveBeenCalledWith(saved.id, {
            listingVersions: [{ listingId: 'on', version: '' }],
            updatedAt: saved.updatedAt,
        });
        dispose();
    });

    it('sends only the changed fields with the loaded updatedAt', async () => {
        const saved = releaseDetail();
        const patched = releaseDetail({
            license: 'GPL-3.0',
            updatedAt: 'later',
        });
        vi.mocked(patchRelease).mockResolvedValue(patched);
        const { save, dispose } = setup(saved);

        const result = await save.request.run(
            { ...releaseForm(saved, ''), license: 'GPL-3.0' },
            [],
            'R',
        );

        expect(result).toBe(patched);
        expect(patchRelease).toHaveBeenCalledWith(saved.id, {
            license: 'GPL-3.0',
            updatedAt: saved.updatedAt,
        });
        expect(setReleaseLabels).not.toHaveBeenCalled();
        dispose();
    });

    it('sets the labels alone when only they changed', async () => {
        const saved = releaseDetail({ labels: ['lts'] });
        const labelled = releaseDetail({ labels: ['latest', 'lts'] });
        vi.mocked(setReleaseLabels).mockResolvedValue(labelled);
        const { save, dispose } = setup(saved);

        const result = await save.request.run(
            releaseForm(saved, ''),
            ['latest', 'lts'],
            'R',
        );

        expect(result).toBe(labelled);
        expect(patchRelease).not.toHaveBeenCalled();
        expect(setReleaseLabels).toHaveBeenCalledWith(saved.id, [
            'latest',
            'lts',
        ]);
        dispose();
    });

    it('never sends labels for a draft', async () => {
        const saved = releaseDetail({ state: 'draft', publishDate: null });
        const { save, dispose } = setup(saved);

        await save.request.run(releaseForm(saved, ''), ['latest'], 'R');

        expect(patchRelease).not.toHaveBeenCalled();
        expect(setReleaseLabels).not.toHaveBeenCalled();
        dispose();
    });

    it('carries on from a save that failed at the labels, until the refetch', async () => {
        const saved = releaseDetail();
        const patched = releaseDetail({
            license: 'GPL-3.0',
            updatedAt: 'later',
        });
        vi.mocked(patchRelease).mockResolvedValue(patched);
        vi.mocked(setReleaseLabels).mockRejectedValueOnce(new Error('refused'));
        const { save, reload, dispose } = setup(saved);
        const form = { ...releaseForm(saved, ''), license: 'GPL-3.0' };

        expect(await save.request.run(form, ['latest'], 'R')).toBeUndefined();
        flush();
        vi.mocked(setReleaseLabels).mockResolvedValue(patched);
        await save.request.run(form, ['latest'], 'R');

        // The fields went once; the retry only sends the labels
        expect(patchRelease).toHaveBeenCalledTimes(1);
        expect(setReleaseLabels).toHaveBeenCalledTimes(2);

        // Once the release is refetched, a save starts from it again
        const refetched = releaseDetail({
            license: 'GPL-3.0',
            updatedAt: 'latest',
        });
        await reload(refetched);
        await save.request.run({ ...form, license: 'MIT' }, [], 'R');
        expect(patchRelease).toHaveBeenLastCalledWith(refetched.id, {
            license: 'MIT',
            updatedAt: 'latest',
        });
        dispose();
    });
});
