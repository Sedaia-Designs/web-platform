import { render } from '@solidjs/web';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './button.js';

describe('Button', () => {
    it('forwards native attributes, children, and click handlers', () => {
        const onClick = vi.fn();
        const container = document.createElement('div');
        const dispose = render(
            () => (
                <Button
                    type="submit"
                    name="save"
                    value="draft"
                    disabled={false}
                    aria-label="Save changes"
                    class="custom"
                    emboss
                    onClick={onClick}
                >
                    Save
                </Button>
            ),
            container,
        );

        const button = container.querySelector('button')!;
        expect(button.textContent).toBe('Save');
        expect(button.type).toBe('submit');
        expect(button.name).toBe('save');
        expect(button.value).toBe('draft');
        expect(button.getAttribute('aria-label')).toBe('Save changes');
        expect(button.classList.contains('custom')).toBe(true);
        expect(button.classList.contains('button')).toBe(true);
        expect(button.hasAttribute('emboss')).toBe(false);
        button.click();
        expect(onClick).toHaveBeenCalledOnce();
        dispose();
    });
});
