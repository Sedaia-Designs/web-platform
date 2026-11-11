import { render } from '@solidjs/web';
import { IconBundle } from './icon-bundle.js';

function mount(view: Parameters<typeof render>[0]) {
    const container = document.createElement('div');
    document.body.append(container);
    const dispose = render(view, container);
    return {
        container,
        dispose: () => {
            dispose();
            container.remove();
        },
    };
}

describe('Solid IconBundle', () => {
    it('inlines the icon artwork inside its own 24×24 svg', () => {
        const { container, dispose } = mount(() => (
            <IconBundle name="github" class="brand" />
        ));
        const svg = container.querySelector('span.icon > svg');

        expect(svg?.getAttribute('viewBox')).toBe('0 0 24 24');
        expect(svg?.getAttribute('class')).toBe('brand');
        // The file's own root <svg> is stripped, so its artwork sits directly inside
        expect(svg?.querySelector('svg')).toBeNull();
        expect(svg?.querySelector('path')).not.toBeNull();
        dispose();
    });

    it('is decorative by default and labelled when given a label', () => {
        const { container, dispose } = mount(() => (
            <>
                <IconBundle name="discord" />
                <IconBundle name="envelope" label="Email" />
            </>
        ));
        const [decorative, labelled] = container.querySelectorAll('svg');

        expect(decorative?.getAttribute('aria-hidden')).toBe('true');
        expect(labelled?.getAttribute('aria-hidden')).toBeNull();
        expect(labelled?.getAttribute('role')).toBe('img');
        expect(labelled?.getAttribute('aria-label')).toBe('Email');
        dispose();
    });
});
