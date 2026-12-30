import { createRoot, createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
import { sameTags } from '~/lib/renders/tags';
import { createEditable } from './editable';

function setup(initial: string | undefined) {
    return createRoot((dispose) => {
        const [saved, setSaved] = createSignal(initial);
        const field = createEditable(saved);
        return { field, setSaved, dispose };
    });
}

describe('createEditable', () => {
    it('starts from the saved value, unmodified', () => {
        const { field, dispose } = setup('Cave');
        flush();
        expect(field.value()).toBe('Cave');
        expect(field.modified()).toBe(false);
        dispose();
    });

    it('is modified while its value differs from the saved one', () => {
        const { field, dispose } = setup('Cave');
        field.set('Caves');
        flush();
        expect(field.value()).toBe('Caves');
        expect(field.modified()).toBe(true);

        field.set('Cave');
        flush();
        expect(field.modified()).toBe(false);
        dispose();
    });

    it('resets to the saved value', () => {
        const { field, dispose } = setup('Cave');
        field.set('Caves');
        flush();
        field.reset();
        flush();
        expect(field.value()).toBe('Cave');
        expect(field.modified()).toBe(false);
        dispose();
    });

    it('starts empty and is never modified with nothing saved', () => {
        const { field, dispose } = setup(undefined);
        flush();
        expect(field.value()).toBe('');
        field.set('New');
        flush();
        expect(field.modified()).toBe(false);
        dispose();
    });

    it('follows a new saved value, dropping the edit', () => {
        const { field, setSaved, dispose } = setup('Cave');
        field.set('Caves');
        flush();
        setSaved('Taiga');
        flush();
        expect(field.value()).toBe('Taiga');
        expect(field.modified()).toBe(false);
        dispose();
    });

    it('is changed while its value differs from the saved one', () => {
        const { field, dispose } = setup('Cave');
        flush();
        expect(field.changed()).toBe(false);
        field.set('Caves');
        flush();
        expect(field.changed()).toBe(true);
        dispose();
    });

    it('is changed with nothing saved once it is no longer empty', () => {
        const { field, dispose } = setup(undefined);
        flush();
        expect(field.changed()).toBe(false);
        field.set('New');
        flush();
        expect(field.changed()).toBe(true);
        field.set('');
        flush();
        expect(field.changed()).toBe(false);
        dispose();
    });
});

describe('createEditable with options', () => {
    it('tracks a flag against its saved value', () => {
        const { field, dispose } = createRoot((dispose) => ({
            field: createEditable(() => true, { empty: false }),
            dispose,
        }));
        flush();
        expect(field.value()).toBe(true);
        field.set(false);
        flush();
        expect(field.modified()).toBe(true);
        expect(field.changed()).toBe(true);
        field.reset();
        flush();
        expect(field.value()).toBe(true);
        expect(field.modified()).toBe(false);
        dispose();
    });

    it('starts from the empty value with nothing saved', () => {
        const { field, dispose } = createRoot((dispose) => ({
            field: createEditable<boolean>(() => undefined, { empty: false }),
            dispose,
        }));
        flush();
        expect(field.value()).toBe(false);
        field.set(true);
        flush();
        expect(field.modified()).toBe(false);
        expect(field.changed()).toBe(true);
        dispose();
    });

    it('compares with the given equality', () => {
        const { field, dispose } = createRoot((dispose) => ({
            field: createEditable(() => ['cave', 'night'], {
                empty: [],
                equals: sameTags,
            }),
            dispose,
        }));
        field.set(['night', 'cave']);
        flush();
        expect(field.modified()).toBe(false);
        field.set(['night']);
        flush();
        expect(field.modified()).toBe(true);
        dispose();
    });
});
