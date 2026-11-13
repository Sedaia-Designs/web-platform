import { render } from '@solidjs/web';
import { describe, expect, it } from 'vitest';
import { Anchor } from './anchor.tsx';

function mount(view: Parameters<typeof render>[0]) {
    const container = document.createElement('div');
    document.body.append(container);
    const dispose = render(view, container);
    return {
        link: container.querySelector('a'),
        dispose: () => {
            dispose();
            container.remove();
        },
    };
}

describe('Solid Anchor', () => {
    it('opens external links in a new tab', () => {
        const { link, dispose } = mount(() => (
            <Anchor href="https://sedaia-designs.org">Site</Anchor>
        ));
        expect(link?.getAttribute('target')).toBe('_blank');
        expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
        expect(link?.className).toBe('link');
        expect(link?.textContent).toBe('Site');
        dispose();
    });

    it('keeps internal links in the tab and passes other attributes through', () => {
        const { link, dispose } = mount(() => (
            <Anchor href="/login" class="primary" emboss aria-label="Sign in">
                Sign in
            </Anchor>
        ));
        expect(link?.hasAttribute('target')).toBe(false);
        expect(link?.hasAttribute('rel')).toBe(false);
        expect(link?.className).toBe('primary button');
        expect(link?.getAttribute('aria-label')).toBe('Sign in');
        dispose();
    });
});
