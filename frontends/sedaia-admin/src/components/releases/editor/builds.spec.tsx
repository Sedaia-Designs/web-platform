import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import { ApiError } from '@sedaia/api';
import { flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fullBuild, project, releaseDetail } from '~/lib/releases/fixtures';
import type { ReleaseBuild, ReleaseResponse } from '~/types';
import BuildsFieldset from './BuildsFieldset';

const api = vi.hoisted(() => ({
    createBuild: vi.fn(),
    patchBuild: vi.fn(),
    orderBuilds: vi.fn(),
    publishBuild: vi.fn(),
    deleteBuild: vi.fn(),
    restoreBuild: vi.fn(),
}));

vi.mock('~/api', async (importOriginal) => ({
    ...(await importOriginal<typeof import('~/api')>()),
    ...api,
}));

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);
beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
});

const click = (el: Element) => (fire.click(el), flush());
const type = (el: Element, value: string) => (
    fire.input(el, { target: { value } }),
    flush()
);

/** Lets pending promise callbacks run, then applies their signal writes. */
async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
}

const draftBuild = (overrides: Partial<ReleaseBuild> = {}) =>
    fullBuild({
        published: false,
        publishedAt: null,
        cdnPath: null,
        ...overrides,
    });

function setup(
    release: ReleaseResponse | undefined,
    options: { multiBuild?: boolean } = {},
) {
    const onRelease = vi.fn();
    render(() => (
        <BuildsFieldset
            project={project({
                multiBuild: options.multiBuild ?? true,
                fileNameTemplate:
                    options.multiBuild === false
                        ? 'Bundle-{version}.zip'
                        : 'SACR.{prefix}{version}_{build}.blend',
            })}
            release={release}
            builds={release?.builds ?? []}
            onRelease={onRelease}
        />
    ));
    return { onRelease, rows: () => screen.getAllByRole('listitem') };
}

describe('BuildsFieldset', () => {
    it('waits for the release to be saved', () => {
        setup(undefined);
        expect(
            screen.getByText('Builds can be added once the release is saved.'),
        ).toBeInTheDocument();
    });

    it('shows each build with its verified size and SHA-256', () => {
        setup(releaseDetail({ builds: [fullBuild({ sizeBytes: 2048 })] }));
        const row = screen.getAllByRole('listitem')[0]!;
        expect(within(row).getByText('Published')).toBeInTheDocument();
        expect(row).toHaveTextContent('2 KB');
        expect(row).toHaveTextContent('2,048 bytes');
        expect(row).toHaveTextContent('a'.repeat(64));
    });

    it('locks the key, file name and file of a published build', () => {
        setup(releaseDetail());
        expect(screen.getByLabelText('Key')).toBeDisabled();
        expect(screen.getByLabelText('File name')).toBeDisabled();
        expect(screen.getByLabelText('Label')).not.toBeDisabled();
        expect(screen.getByText(/can't be replaced/)).toBeInTheDocument();
    });

    it('locks them while the release is scheduled', () => {
        setup(
            releaseDetail({
                state: 'scheduled',
                builds: [draftBuild()],
            }),
        );
        expect(screen.getByLabelText('File name')).toBeDisabled();
        expect(
            screen.getByText('Unschedule the release to replace its files.'),
        ).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Add build' })).toBeNull();
    });

    it("saves a build's changed fields with its own updatedAt", async () => {
        const build = draftBuild({ updatedAt: '2026-12-01T00:00:00.000Z' });
        const release = releaseDetail({ state: 'draft', builds: [build] });
        const answer = releaseDetail({ ...release });
        api.patchBuild.mockResolvedValue(answer);
        const { onRelease } = setup(release);

        type(screen.getByLabelText('Label'), 'Pack (full)');
        click(screen.getByRole('button', { name: 'Save build' }));
        await settle();

        expect(api.patchBuild).toHaveBeenCalledWith(release.id, build.id, {
            label: 'Pack (full)',
            updatedAt: '2026-12-01T00:00:00.000Z',
        });
        expect(onRelease).toHaveBeenCalledWith(answer);
    });

    it('holds the file until a new file name is saved', () => {
        setup(releaseDetail({ state: 'draft', builds: [draftBuild()] }));
        expect(screen.getByText(/Drop a file here/)).toBeInTheDocument();
        type(screen.getByLabelText('File name'), 'Other.blend');
        expect(
            screen.getByText('Save the key and file name before uploading.'),
        ).toBeInTheDocument();
    });

    it('adds a build with its file name from the template', async () => {
        const release = releaseDetail({
            state: 'draft',
            branchKey: 'beta',
            version: '7.5.0',
            builds: [draftBuild()],
        });
        api.createBuild.mockResolvedValue(release);
        const { onRelease } = setup(release);

        click(screen.getByRole('button', { name: 'Add build' }));
        const row = screen.getAllByRole('listitem')[1]!;
        type(within(row).getByLabelText('Key'), 'RC5');
        type(within(row).getByLabelText('Label'), 'RC5');
        expect(within(row).getByLabelText('File name')).toHaveValue(
            'SACR.B7.5.0_RC5.blend',
        );
        click(within(row).getByRole('button', { name: 'Add build' }));
        await settle();

        expect(api.createBuild).toHaveBeenCalledWith(release.id, {
            buildKey: 'RC5',
            label: 'RC5',
            notes: null,
            fileName: 'SACR.B7.5.0_RC5.blend',
        });
        expect(onRelease).toHaveBeenCalledWith(release);
    });

    it('offers the one build of a single-build release without a key', async () => {
        const release = releaseDetail({
            state: 'draft',
            version: '1.0.0',
            builds: [],
        });
        api.createBuild.mockResolvedValue(release);
        setup(release, { multiBuild: false });

        expect(screen.queryByLabelText('Key')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
        type(screen.getByLabelText('Label'), 'Bundle');
        expect(screen.getByLabelText('File name')).toHaveValue(
            'Bundle-1.0.0.zip',
        );
        click(screen.getByRole('button', { name: 'Add build' }));
        await settle();
        expect(api.createBuild).toHaveBeenCalledWith(release.id, {
            label: 'Bundle',
            notes: null,
            fileName: 'Bundle-1.0.0.zip',
        });
    });

    it('moves a build, sending every id in the new order', async () => {
        const first = draftBuild({ label: 'Pack' });
        const second = draftBuild({ label: 'Lite', buildKey: 'Lite' });
        const release = releaseDetail({
            state: 'draft',
            builds: [first, second],
        });
        api.orderBuilds.mockResolvedValue(release);
        setup(release);

        expect(
            screen.getByRole('button', { name: 'Move Pack up' }),
        ).toBeDisabled();
        click(screen.getByRole('button', { name: 'Move Lite up' }));
        await settle();
        expect(api.orderBuilds).toHaveBeenCalledWith(release.id, [
            second.id,
            first.id,
        ]);
    });

    it('publishes a draft build in a live release after confirming', async () => {
        const build = draftBuild();
        const release = releaseDetail({ builds: [fullBuild(), build] });
        api.publishBuild.mockResolvedValue(release);
        setup(release);

        const row = screen.getAllByRole('listitem')[1]!;
        click(within(row).getByRole('button', { name: 'Publish build' }));
        expect(row).toHaveTextContent(/copied to the CDN/);
        click(within(row).getByRole('button', { name: 'Publish' }));
        await settle();
        expect(api.publishBuild).toHaveBeenCalledWith(
            release.id,
            build.id,
            build.updatedAt,
        );
        // A published build has no Publish build
        expect(
            within(screen.getAllByRole('listitem')[0]!).queryByRole('button', {
                name: 'Publish build',
            }),
        ).toBeNull();
    });

    it("shows a refusal's object_exists paths", async () => {
        const build = draftBuild();
        const release = releaseDetail({ builds: [fullBuild(), build] });
        api.publishBuild.mockRejectedValue(
            new ApiError('Could not publish the build', 409, {
                code: 'object_exists',
                message: 'A file is already at the target path',
                paths: ['blender/x/R7/7.4.1/a.blend'],
            }),
        );
        setup(release);
        const row = screen.getAllByRole('listitem')[1]!;
        click(within(row).getByRole('button', { name: 'Publish build' }));
        click(within(row).getByRole('button', { name: 'Publish' }));
        await settle();
        const alert = within(row).getByRole('alert');
        expect(alert).toHaveTextContent('A file is already at the target path');
        expect(alert).toHaveTextContent(
            'Already on the CDN: blender/x/R7/7.4.1/a.blend',
        );
    });

    it('deletes a build after confirming, and restores one being deleted', async () => {
        const build = draftBuild();
        const deleting = fullBuild({
            label: 'Lite',
            buildKey: 'Lite',
            deleteAfter: '2999-01-01T00:00:00.000Z',
        });
        const release = releaseDetail({ builds: [build, deleting] });
        api.deleteBuild.mockResolvedValue(release);
        api.restoreBuild.mockResolvedValue(release);
        setup(release);

        const [first, second] = screen.getAllByRole('listitem');
        click(within(first!).getByRole('button', { name: 'Delete' }));
        expect(first).toHaveTextContent(/and its file now/);
        click(within(first!).getByRole('button', { name: 'Delete' }));
        await settle();
        expect(api.deleteBuild).toHaveBeenCalledWith(
            release.id,
            build.id,
            build.updatedAt,
        );

        expect(within(second!).getByLabelText('Label')).toBeDisabled();
        click(within(second!).getByRole('button', { name: 'Restore' }));
        await settle();
        expect(api.restoreBuild).toHaveBeenCalledWith(
            release.id,
            deleting.id,
            deleting.updatedAt,
        );
    });
});
