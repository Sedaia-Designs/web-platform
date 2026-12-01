import { createSignal, flush } from 'solid-js';
import { render } from '@solidjs/web';
import { afterEach, describe, expect, it } from 'vitest';
import { Checkbox } from './checkbox.tsx';
import type { JSX } from '@solidjs/web';

let cleanup: (() => void) | undefined;

function mount(view: () => JSX.Element) {
    const container = document.createElement('div');
    document.body.append(container);
    const dispose = render(view, container);
    cleanup = () => {
        dispose();
        container.remove();
    };
    return container;
}

afterEach(() => cleanup?.());

describe('Solid Checkbox', () => {
    it('renders a native checkbox inside its label, passing input attributes through', () => {
        const container = mount(() => (
            <Checkbox
                name="mature"
                id="mature"
                value="yes"
                required
                class="extra"
                aria-describedby="note"
            >
                Mature
            </Checkbox>
        ));

        const label = container.querySelector('label');
        const input = label?.querySelector('input');
        expect(label?.classList.contains('checkbox')).toBe(true);
        expect(label?.classList.contains('extra')).toBe(true);
        expect(label?.textContent).toBe('Mature');
        expect(input?.type).toBe('checkbox');
        expect(input?.classList.contains('checkbox-input')).toBe(true);
        expect(input?.name).toBe('mature');
        expect(input?.id).toBe('mature');
        expect(input?.value).toBe('yes');
        expect(input?.required).toBe(true);
        expect(input?.getAttribute('aria-describedby')).toBe('note');
    });

    it('toggles on a label click and reports it through onChange', () => {
        const seen: boolean[] = [];
        const container = mount(() => (
            <Checkbox onChange={(e) => seen.push(e.currentTarget.checked)}>
                Hidden
            </Checkbox>
        ));

        container.querySelector('label')?.click();
        container.querySelector('label')?.click();

        expect(seen).toEqual([true, false]);
    });

    it('follows a controlled checked value', () => {
        const [checked, setChecked] = createSignal(false);
        const container = mount(() => <Checkbox checked={checked()} />);
        const input = container.querySelector('input');

        expect(input?.checked).toBe(false);
        setChecked(true);
        flush();
        expect(input?.checked).toBe(true);
    });

    it('sets the indeterminate property and hands the input to ref', () => {
        const [mixed, setMixed] = createSignal(true);
        let ref: HTMLInputElement | undefined;
        mount(() => (
            <Checkbox indeterminate={mixed()} ref={(el) => (ref = el)} />
        ));
        flush();

        expect(ref?.indeterminate).toBe(true);
        setMixed(false);
        flush();
        expect(ref?.indeterminate).toBe(false);
    });

    it('submits with its form like a native checkbox', () => {
        const container = mount(() => (
            <form>
                <Checkbox name="hidden" value="on" checked />
            </form>
        ));

        const data = new FormData(container.querySelector('form')!);
        expect(data.get('hidden')).toBe('on');
    });
});
