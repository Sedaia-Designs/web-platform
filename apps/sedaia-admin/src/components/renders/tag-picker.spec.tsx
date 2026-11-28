import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
} from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { afterEach, describe, expect, it } from 'vitest';
import TagPicker from './tag-picker';

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);

// Solid 2 batches updates until a flush; apply each event's before the next assertion
const fireEvent = {
    focus: (el: Element) => (fire.focus(el), flush()),
    input: (el: Element) => (fire.input(el), flush()),
    click: (el: Element) => (fire.click(el), flush()),
    keyDown: (el: Element, init: KeyboardEventInit) => (
        fire.keyDown(el, init),
        flush()
    ),
};

const KNOWN = ['camping', 'cave', 'songs_of_war', 'taiga'];

function setup(initial: string[] = []) {
    const [tags, setTags] = createSignal(initial);
    render(() => (
        <TagPicker
            id={'tags'}
            name={'tags'}
            tags={tags()}
            knownTags={KNOWN}
            onChange={setTags}
        />
    ));
    const input = screen.getByRole('combobox') as HTMLInputElement;
    return { tags, input };
}

function type(input: HTMLInputElement, text: string) {
    fireEvent.focus(input);
    input.value = text;
    fireEvent.input(input);
}

describe('TagPicker', () => {
    it('adds the best existing match on Enter', () => {
        const { tags, input } = setup();

        type(input, 'songs war');
        fireEvent.keyDown(input, { key: 'Enter' });

        expect(tags()).toEqual(['songs_of_war']);
        expect(input.value).toBe('');
    });

    it('offers to create a tag the catalog does not have', () => {
        const { tags, input } = setup();

        type(input, 'Night Sky');
        expect(screen.getByRole('option').textContent).toContain('night_sky');
        fireEvent.keyDown(input, { key: 'Enter' });

        expect(tags()).toEqual(['night_sky']);
    });

    it('moves through the suggestions with the arrow keys', () => {
        const { tags, input } = setup();

        type(input, 'ca');
        fireEvent.keyDown(input, { key: 'ArrowDown' });
        fireEvent.keyDown(input, { key: 'Enter' });

        // camping and cave both start with "ca"; the second is cave
        expect(tags()).toEqual(['cave']);
    });

    it('adds a clicked suggestion and leaves assigned tags out of the list', () => {
        const { tags, input } = setup(['taiga']);

        fireEvent.focus(input);
        const options = screen.getAllByRole('option').map((o) => o.textContent);
        expect(options).toEqual(['camping', 'cave', 'songs_of_war']);

        fireEvent.click(screen.getByRole('option', { name: 'cave' }));
        expect(tags()).toEqual(['taiga', 'cave']);
    });

    it('removes tags by their pill or with Backspace in an empty input', () => {
        const { tags, input } = setup(['taiga', 'cave', 'camping']);

        fireEvent.click(
            screen.getByRole('button', { name: 'Remove the cave tag' }),
        );
        expect(tags()).toEqual(['taiga', 'camping']);

        fireEvent.keyDown(input, { key: 'Backspace' });
        expect(tags()).toEqual(['taiga']);
    });

    it('submits each tag as a hidden form field', () => {
        setup(['taiga', 'cave']);

        const fields = document.querySelectorAll<HTMLInputElement>(
            'input[type="hidden"][name="tags"]',
        );
        expect([...fields].map((f) => f.value)).toEqual(['taiga', 'cave']);
    });
});
