import { render } from '@solidjs/web';
import { describe, expect, it } from 'vitest';
import { Button } from './button.js';

describe('Button', () => {
    it('renders as a native button and forwards its attributes', () => {
        const container = document.createElement('div');
        const dispose = render(
            () => (
                <Button type="submit" disabled aria-label="Save changes">
                    Save
                </Button>
            ),
            container,
        );

        const button = container.querySelector('button');
        expect(button?.textContent).toBe('Save');
        expect(button?.type).toBe('submit');
        expect(button?.disabled).toBe(true);
        expect(button?.getAttribute('aria-label')).toBe('Save changes');
        dispose();
    });
});
