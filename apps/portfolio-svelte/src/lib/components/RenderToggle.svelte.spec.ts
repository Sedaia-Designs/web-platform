import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import RenderToggle from './RenderToggle.svelte';

describe('RenderToggle', () => {
    it('is a labelled switch, off by default', async () => {
        render(RenderToggle);

        const toggle = page.getByRole('switch', { name: 'Show renders' });
        await expect.element(toggle).not.toBeChecked();
    });

    it('turns on when its label is clicked', async () => {
        render(RenderToggle);

        await page.getByText('Show renders').click();

        await expect
            .element(page.getByRole('switch', { name: 'Show renders' }))
            .toBeChecked();
    });
});
