import { render } from '@solidjs/web';
import { describe, expect, it } from 'vitest';
import { Tooltip } from './tooltip.tsx';

describe('Solid Tooltip', () => {
    it('renders the text beside its children in a focusable container', () => {
        const container = document.createElement('div');
        document.body.append(container);
        const dispose = render(
            () => (
                <Tooltip text="Scheduled">
                    <svg class="icon" />
                </Tooltip>
            ),
            container,
        );

        const wrapper = container.querySelector('.tooltip-container');
        expect(wrapper?.getAttribute('tabindex')).toBe('0');
        expect(wrapper?.querySelector('.tooltip')?.textContent).toBe(
            'Scheduled',
        );
        expect(wrapper?.querySelector('.icon')).not.toBeNull();

        dispose();
        container.remove();
    });
});
