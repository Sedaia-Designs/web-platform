import { render, type JSX } from '@solidjs/web';
import { describe, expect, it, vi } from 'vitest';
import { Anchor } from './routing/anchor.js';
import { Markdown } from './parsers/markdown.js';
import { Switch } from './switch.js';
import { IconBundle } from './media/icon-bundle.js';
import { ImageModal } from './media/image-modal.js';

function mount(view: () => JSX.Element) {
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

describe('shared components', () => {
    it('adds safe defaults to external links', () => {
        const { container, dispose } = mount(() => (
            <Anchor href="https://example.com">Example</Anchor>
        ));
        const link = container.querySelector('a');
        expect(link?.target).toBe('_blank');
        expect(link?.rel).toBe('noopener noreferrer');
        expect(link?.textContent).toBe('Example');
        dispose();
    });

    it('styles embossed links and keeps internal destinations in the current tab', () => {
        const { container, dispose } = mount(() => (
            <Anchor href="/users" class="route-item" emboss id="users-link">
                Users
            </Anchor>
        ));
        const link = container.querySelector('a');
        expect(link?.getAttribute('href')).toBe('/users');
        expect(link?.className).toBe('route-item button');
        expect(link?.getAttribute('target')).toBeNull();
        expect(link?.id).toBe('users-link');
        expect(link?.hasAttribute('emboss')).toBe(false);
        dispose();
    });

    it('renders markdown through the packaged parser', () => {
        const { container, dispose } = mount(() => (
            <Markdown content={'# Heading\n- **item**'} />
        ));
        expect(container.querySelector('h1')?.textContent).toBe('Heading');
        expect(container.querySelector('li b')?.textContent).toBe('item');
        dispose();
    });

    it('gives the switch an accessible name and forwards changes', () => {
        const onChange = vi.fn();
        const { container, dispose } = mount(() => (
            <Switch id="view" label="Show preview" onChange={onChange} />
        ));
        const input = container.querySelector('input');
        expect(input?.getAttribute('aria-label')).toBe('Show preview');
        input?.dispatchEvent(new Event('change', { bubbles: true }));
        expect(onChange).toHaveBeenCalledOnce();
        dispose();
    });

    it('embeds an icon from the packaged vector assets', () => {
        const { container, dispose } = mount(() => (
            <IconBundle name="github" />
        ));
        expect(container.querySelector('svg')?.innerHTML).toContain('<g');
        expect(container.querySelector('use')).toBeNull();
        dispose();
    });

    it('closes the image modal from the close button', () => {
        const onClose = vi.fn();
        const { dispose } = mount(() => (
            <ImageModal
                show
                src="/preview.png"
                alt="Preview"
                onClose={onClose}
            />
        ));
        expect(
            document.querySelector('[role="dialog"] img')?.getAttribute('alt'),
        ).toBe('Preview');
        (
            document.querySelector(
                '[aria-label="Close image preview"]',
            ) as HTMLButtonElement
        ).click();
        expect(onClose).toHaveBeenCalledOnce();
        dispose();
    });
});
