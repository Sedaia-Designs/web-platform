import { createRoot, createSignal, flush } from 'solid-js';
import { describe, expect, it } from 'vitest';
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
});
