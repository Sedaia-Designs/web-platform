import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createRoot, createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    changeRenderImage,
    createRender,
    patchRender,
    publishRender,
    uploadRenderImage,
    uploadRenderVariant,
} from '~/api';
import type { RenderFields } from '~/types';
import type { RenderVariants, VariantJob } from '../variants';
import { createImagePicker } from './image-picker';
import { createRenderSave } from './save';

vi.mock('~/api', () => ({
    RENDER_IMAGE_TYPES: ['image/avif', 'image/png', 'image/jpeg', 'image/webp'],
    changeRenderImage: vi.fn(),
    createRender: vi.fn(),
    patchRender: vi.fn(),
    publishRender: vi.fn(),
    uploadRenderImage: vi.fn(),
    uploadRenderVariant: vi.fn(),
}));

// jsdom has no object URLs
beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:picked');
    URL.revokeObjectURL = vi.fn();
    vi.mocked(uploadRenderImage).mockResolvedValue(undefined);
    vi.mocked(uploadRenderVariant).mockResolvedValue(undefined);
});
afterEach(() => vi.resetAllMocks());

const FIELDS: RenderFields = {
    displayName: 'Cave',
    description: 'A cave',
    imageAlt: '',
    tags: ['cave'],
    mature: false,
    hidden: false,
};

const VARIANTS: RenderVariants = {
    preview: new Blob(['preview']),
    thumbnail: new Blob(['thumbnail']),
};

function renderRow(overrides: Partial<RenderResponse> = {}): RenderResponse {
    return {
        id: 'r1',
        slug: 'cave',
        displayName: 'Cave',
        publishDate: null,
        basePath: null,
        originalImage: 'staging/renders/r1/original.png',
        description: 'A cave',
        imageWidth: 1920,
        imageHeight: 1080,
        imageAlt: null,
        tags: ['cave'],
        uploadTimestamp: '2026-12-01T00:00:00.000Z',
        variantsUpdatedAt: null,
        updatedAt: '2026-12-01T00:00:00.000Z',
        hidden: false,
        mature: false,
        deleteAfter: null,
        ...overrides,
    };
}

function png(): File {
    return new File(['png'], 'render.png', { type: 'image/png' });
}

/** Lets pending promise callbacks run, then applies their signal writes. */
async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
}

/**
 * The editor's save, over a picker whose variants are made at once. `setRender` stands in for
 * the editor's refetch of the render after a save or publish.
 */
function setup(initial?: RenderResponse) {
    return createRoot((dispose) => {
        const [render, setRender] = createSignal(initial);
        const picker = createImagePicker({
            render,
            enabled: () => true,
            decode: async () => ({ width: 3840, height: 2160 }),
            makeVariants: (): VariantJob => ({
                result: Promise.resolve(VARIANTS),
                cancel: vi.fn(),
            }),
        });
        const save = createRenderSave({ render, picker });
        /** Applies a refetched render, as the editor's `getRender` does. */
        const reload = async (next: RenderResponse) => {
            setRender(() => next);
            await settle();
        };
        return { render, picker, save, reload, dispose };
    });
}

describe('createRenderSave', () => {
    it('creates a new render with its image, then uploads the image and variants', async () => {
        const created = renderRow();
        vi.mocked(createRender).mockResolvedValue(created);
        const { picker, save, dispose } = setup();
        const file = png();
        await picker.pick(file);
        flush();

        const result = await save.request.run(FIELDS, '');
        flush();

        expect(result).toBe(created);
        expect(createRender).toHaveBeenCalledWith({
            ...FIELDS,
            image: { contentType: 'image/png', width: 3840, height: 2160 },
        });
        expect(patchRender).not.toHaveBeenCalled();
        expect(uploadRenderImage).toHaveBeenCalledWith(
            'r1',
            file,
            expect.any(Function),
        );
        expect(uploadRenderVariant).toHaveBeenCalledWith(
            'r1',
            'preview',
            VARIANTS.preview,
            expect.any(Function),
        );
        expect(uploadRenderVariant).toHaveBeenCalledWith(
            'r1',
            'thumbnail',
            VARIANTS.thumbnail,
            expect.any(Function),
        );
        expect(save.uploadProgress()).toBeUndefined();
        dispose();
    });

    it('refuses a new render without an image', async () => {
        const { save, dispose } = setup();
        const result = await save.request.run(FIELDS, '');
        flush();

        expect(result).toBeUndefined();
        expect(save.request.error()).toEqual(
            new Error('Choose an image first.'),
        );
        expect(createRender).not.toHaveBeenCalled();
        dispose();
    });

    it('saves only the fields of a render when no image was picked', async () => {
        const loaded = renderRow();
        const patched = renderRow({
            displayName: 'Caves',
            updatedAt: '2026-12-02T00:00:00.000Z',
        });
        vi.mocked(patchRender).mockResolvedValue(patched);
        const { save, dispose } = setup(loaded);

        const fields = { ...FIELDS, displayName: 'Caves' };
        const result = await save.request.run(fields, loaded.updatedAt);

        expect(result).toBe(patched);
        expect(patchRender).toHaveBeenCalledWith('r1', {
            ...fields,
            updatedAt: loaded.updatedAt,
        });
        expect(changeRenderImage).not.toHaveBeenCalled();
        expect(uploadRenderImage).not.toHaveBeenCalled();
        expect(uploadRenderVariant).not.toHaveBeenCalled();
        dispose();
    });

    it("changes a saved render's image with the patched updatedAt, then uploads it", async () => {
        const loaded = renderRow();
        const patched = renderRow({ updatedAt: '2026-12-02T00:00:00.000Z' });
        const changed = renderRow({
            updatedAt: '2026-12-02T00:00:01.000Z',
            uploadTimestamp: '2026-12-02T00:00:01.000Z',
        });
        vi.mocked(patchRender).mockResolvedValue(patched);
        vi.mocked(changeRenderImage).mockResolvedValue(changed);
        const { picker, save, dispose } = setup(loaded);
        const file = png();
        await picker.pick(file);
        flush();

        const result = await save.request.run(FIELDS, loaded.updatedAt);

        expect(result).toBe(changed);
        expect(changeRenderImage).toHaveBeenCalledWith('r1', {
            updatedAt: patched.updatedAt,
            image: { contentType: 'image/png', width: 3840, height: 2160 },
        });
        expect(uploadRenderImage).toHaveBeenCalledWith(
            'r1',
            file,
            expect.any(Function),
        );
        expect(uploadRenderVariant).toHaveBeenCalledTimes(2);
        dispose();
    });

    it('reports a failed upload, and a retry patches the created render instead of creating another', async () => {
        const created = renderRow();
        const patched = renderRow({ updatedAt: '2026-12-02T00:00:00.000Z' });
        const changed = renderRow({ updatedAt: '2026-12-02T00:00:01.000Z' });
        vi.mocked(createRender).mockResolvedValue(created);
        vi.mocked(patchRender).mockResolvedValue(patched);
        vi.mocked(changeRenderImage).mockResolvedValue(changed);
        vi.mocked(uploadRenderVariant).mockRejectedValueOnce(
            new Error('Network down.'),
        );
        const { picker, save, dispose } = setup();
        await picker.pick(png());
        flush();

        expect(await save.request.run(FIELDS, '')).toBeUndefined();
        flush();
        expect((save.request.error() as Error).message).toBe(
            "The render was saved, but its images didn't upload: Network down. Save again to retry the upload.",
        );
        expect(save.uploadProgress()).toBeUndefined();
        expect(picker.image()).toBeDefined();

        const result = await save.request.run(FIELDS, '');

        expect(result).toBe(changed);
        expect(createRender).toHaveBeenCalledTimes(1);
        expect(patchRender).toHaveBeenCalledWith('r1', {
            ...FIELDS,
            updatedAt: created.updatedAt,
        });
        expect(changeRenderImage).toHaveBeenCalledWith('r1', {
            updatedAt: patched.updatedAt,
            image: { contentType: 'image/png', width: 3840, height: 2160 },
        });
        expect(uploadRenderImage).toHaveBeenCalledTimes(2);
        dispose();
    });

    it('retries a failed image change from the patched render', async () => {
        const loaded = renderRow();
        const patched = renderRow({ updatedAt: '2026-12-02T00:00:00.000Z' });
        const repatched = renderRow({ updatedAt: '2026-12-02T00:00:02.000Z' });
        vi.mocked(patchRender)
            .mockResolvedValueOnce(patched)
            .mockResolvedValueOnce(repatched);
        vi.mocked(changeRenderImage)
            .mockRejectedValueOnce(new Error('Server error.'))
            .mockResolvedValueOnce(renderRow());
        const { picker, save, dispose } = setup(loaded);
        await picker.pick(png());
        flush();

        expect(
            await save.request.run(FIELDS, loaded.updatedAt),
        ).toBeUndefined();
        await save.request.run(FIELDS, loaded.updatedAt);

        // The form still holds the loaded updatedAt, which the first patch made stale
        expect(patchRender).toHaveBeenLastCalledWith('r1', {
            ...FIELDS,
            updatedAt: patched.updatedAt,
        });
        expect(changeRenderImage).toHaveBeenLastCalledWith('r1', {
            updatedAt: repatched.updatedAt,
            image: { contentType: 'image/png', width: 3840, height: 2160 },
        });
        dispose();
    });
});

describe('save → publish → reload', () => {
    it('creates, publishes and edits a render, each step from the reloaded render', async () => {
        const created = renderRow();
        const published = renderRow({
            publishDate: '2026-12-03',
            basePath: '/2026/renders/cave/',
            updatedAt: '2026-12-03T00:00:00.000Z',
        });
        const edited = renderRow({
            ...published,
            displayName: 'Caves',
            updatedAt: '2026-12-03T00:00:05.000Z',
        });
        vi.mocked(createRender).mockResolvedValue(created);
        vi.mocked(publishRender).mockResolvedValue(published);
        vi.mocked(patchRender).mockResolvedValue(edited);
        const { render, picker, save, reload, dispose } = setup();

        // Save the new render with its image
        await picker.pick(png());
        flush();
        const saved = await save.request.run(FIELDS, '');
        expect(saved).toBe(created);
        expect(uploadRenderImage).toHaveBeenCalledTimes(1);
        expect(uploadRenderVariant).toHaveBeenCalledTimes(2);

        // The editor refetches it: the picked image is now the saved one
        await reload(saved!);
        expect(picker.image()).toBeUndefined();

        // Publish the saved render, as the editor's confirmation does, then refetch it
        const done = await publishRender(render()!.id, {
            updatedAt: render()!.updatedAt,
            publishDate: null,
        });
        expect(publishRender).toHaveBeenCalledWith('r1', {
            updatedAt: created.updatedAt,
            publishDate: null,
        });
        await reload(done);

        // An edit after the publish sends the published updatedAt, not the one the create left
        const fields = { ...FIELDS, displayName: 'Caves' };
        const result = await save.request.run(fields, render()!.updatedAt);

        expect(result).toBe(edited);
        expect(createRender).toHaveBeenCalledTimes(1);
        expect(patchRender).toHaveBeenCalledWith('r1', {
            ...fields,
            updatedAt: published.updatedAt,
        });
        expect(changeRenderImage).not.toHaveBeenCalled();
        expect(uploadRenderImage).toHaveBeenCalledTimes(1);
        dispose();
    });

    it("drops a failed save's leftover state once the render reloads", async () => {
        const created = renderRow();
        const published = renderRow({
            publishDate: '2026-12-03',
            basePath: '/2026/renders/cave/',
            updatedAt: '2026-12-03T00:00:00.000Z',
        });
        vi.mocked(createRender).mockResolvedValue(created);
        vi.mocked(uploadRenderImage).mockRejectedValueOnce(
            new Error('Network down.'),
        );
        vi.mocked(patchRender).mockResolvedValue(published);
        const { render, picker, save, reload, dispose } = setup();

        await picker.pick(png());
        flush();
        expect(await save.request.run(FIELDS, '')).toBeUndefined();

        // Someone else publishes it meanwhile, and the editor reloads that
        await reload(published);
        picker.clear();
        flush();

        await save.request.run(FIELDS, render()!.updatedAt);
        expect(patchRender).toHaveBeenCalledWith('r1', {
            ...FIELDS,
            updatedAt: published.updatedAt,
        });
        dispose();
    });
});
