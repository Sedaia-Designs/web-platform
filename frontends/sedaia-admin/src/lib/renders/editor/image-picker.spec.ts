import type { RenderResponse } from '@sedaia/types/api/v2/responses';
import { createRoot, createSignal, flush } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RenderVariants, VariantJob } from '../variants';
import { createImagePicker } from './image-picker';

// jsdom has no object URLs
beforeEach(() => {
    let next = 0;
    URL.createObjectURL = vi.fn(() => `blob:picked-${++next}`);
    URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.restoreAllMocks());

function png(name = 'render.png'): File {
    return new File(['png'], name, { type: 'image/png' });
}

/** A promise with its settle functions, to resolve a step when a test is ready. */
function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (cause: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

/** Lets pending promise callbacks run, then applies their signal writes. */
async function settle() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    flush();
}

function setup(decode = vi.fn(async () => ({ width: 1920, height: 1080 }))) {
    const jobs: (VariantJob & {
        done: ReturnType<typeof deferred<RenderVariants>>;
    })[] = [];
    const makeVariants = vi.fn(() => {
        const done = deferred<RenderVariants>();
        const job = { result: done.promise, cancel: vi.fn(), done };
        jobs.push(job);
        return job;
    });
    return createRoot((dispose) => {
        const [enabled, setEnabled] = createSignal(true);
        const picker = createImagePicker({
            render: (): RenderResponse | undefined => undefined,
            enabled,
            decode,
            makeVariants,
        });
        return { picker, jobs, decode, makeVariants, setEnabled, dispose };
    });
}

function dropEvent(files: File[]): DragEvent {
    return {
        dataTransfer: { types: ['Files'], files, dropEffect: 'none' },
        preventDefault: vi.fn(),
    } as unknown as DragEvent;
}

describe('createImagePicker', () => {
    it('picks an image, previews it and makes its variants', async () => {
        const { picker, jobs, dispose } = setup();
        const file = png();
        await picker.pick(file);
        flush();

        expect(picker.image()).toEqual({
            file,
            contentType: 'image/png',
            width: 1920,
            height: 1080,
            url: 'blob:picked-1',
        });
        expect(picker.error()).toBeUndefined();
        expect(picker.variantsReady()).toBe(false);
        expect(picker.variants()).toBe(jobs[0]!.result);

        jobs[0]!.done.resolve({} as RenderVariants);
        await settle();
        expect(picker.variantsReady()).toBe(true);
        dispose();
    });

    it('replaces an image with a later pick', async () => {
        const { picker, jobs, dispose } = setup();
        await picker.pick(png('first.png'));
        const second = png('second.png');
        await picker.pick(second);
        flush();

        expect(picker.image()?.file).toBe(second);
        expect(jobs[0]!.cancel).toHaveBeenCalled();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picked-1');
        expect(picker.variants()).toBe(jobs[1]!.result);
        dispose();
    });

    it('drops a slow pick that a later one replaced', async () => {
        const slow = deferred<{ width: number; height: number }>();
        const decode = vi
            .fn()
            .mockReturnValueOnce(slow.promise)
            .mockResolvedValue({ width: 800, height: 600 });
        const { picker, dispose } = setup(decode);
        const first = picker.pick(png('slow.png'));
        const second = png('fast.png');
        await picker.pick(second);
        slow.resolve({ width: 1, height: 1 });
        await first;
        flush();

        expect(picker.image()?.file).toBe(second);
        expect(picker.image()?.width).toBe(800);
        dispose();
    });

    it('refuses a type renders cannot have, keeping the image there was', async () => {
        const { picker, makeVariants, dispose } = setup();
        const kept = png();
        await picker.pick(kept);
        await picker.pick(new File(['gif'], 'a.gif', { type: 'image/gif' }));
        flush();

        expect(picker.error()).toBe('Choose an AVIF, PNG, JPEG or WebP image.');
        expect(picker.image()?.file).toBe(kept);
        expect(makeVariants).toHaveBeenCalledTimes(1);
        dispose();
    });

    it('refuses a file it cannot read', async () => {
        const decode = vi.fn().mockRejectedValue(new Error('bad'));
        const { picker, makeVariants, dispose } = setup(decode);
        await picker.pick(png());
        flush();

        expect(picker.error()).toBe("This image couldn't be read.");
        expect(picker.image()).toBeUndefined();
        expect(makeVariants).not.toHaveBeenCalled();
        dispose();
    });

    it('clears the picked image, its variants and its error', async () => {
        const { picker, jobs, dispose } = setup();
        await picker.pick(png());
        picker.clear();
        flush();

        expect(picker.image()).toBeUndefined();
        expect(picker.variants()).toBeUndefined();
        expect(picker.variantProgress()).toBeUndefined();
        expect(picker.error()).toBeUndefined();
        expect(jobs[0]!.cancel).toHaveBeenCalled();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picked-1');
        dispose();
    });

    it('shows why making the variants failed, dropping the image', async () => {
        const { picker, jobs, dispose } = setup();
        await picker.pick(png());
        jobs[0]!.done.reject(new Error('The image is too large.'));
        await settle();

        expect(picker.image()).toBeUndefined();
        expect(picker.error()).toBe('The image is too large.');
        dispose();
    });

    it('takes a dropped image while enabled', async () => {
        const { picker, decode, dispose } = setup();
        const file = png();
        const event = dropEvent([file]);
        picker.drop(event);
        await settle();

        expect(event.preventDefault).toHaveBeenCalled();
        expect(decode).toHaveBeenCalledWith(file);
        expect(picker.image()?.file).toBe(file);
        dispose();
    });

    it('refuses a drop while disabled', async () => {
        const { picker, decode, setEnabled, dispose } = setup();
        setEnabled(false);
        flush();
        const event = dropEvent([png()]);
        picker.drop(event);
        await settle();

        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(decode).not.toHaveBeenCalled();
        expect(picker.image()).toBeUndefined();
        dispose();
    });

    it('asks for one image when several are dropped', () => {
        const { picker, decode, dispose } = setup();
        picker.drop(dropEvent([png('a.png'), png('b.png')]));
        flush();

        expect(picker.error()).toBe('Drop one image.');
        expect(decode).not.toHaveBeenCalled();
        dispose();
    });
});
