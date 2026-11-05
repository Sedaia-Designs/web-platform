import { page, userEvent } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Navbar from './Navbar.svelte';

// Keyboard behavior ported from the SolidJS app's navigation tests.
describe('Navbar.svelte', () => {
    const ribbonLink = (name: string) =>
        page.getByRole('link', { name, exact: true }).first();

    it('opens a subroute when its ribbon link is focused', async () => {
        render(Navbar);
        const products = ribbonLink('Products');

        await expect
            .element(products)
            .toHaveAttribute('aria-expanded', 'false');
        (products.element() as HTMLElement).focus();
        await expect.element(products).toHaveAttribute('aria-expanded', 'true');
        await expect
            .element(page.getByRole('link', { name: 'Blender Dev' }))
            .toBeVisible();
    });

    it('moves through the open subroute with arrow keys and returns to the ribbon on Escape', async () => {
        render(Navbar);
        const products = ribbonLink('Products');
        (products.element() as HTMLElement).focus();

        await userEvent.keyboard('{ArrowDown}');
        // The group's own index link comes first
        const panelIndex = page
            .getByRole('link', { name: 'Products', exact: true })
            .nth(1);
        await expect.element(panelIndex).toHaveFocus();

        await userEvent.keyboard('{ArrowDown}');
        await expect
            .element(page.getByRole('link', { name: 'Blender Dev' }))
            .toHaveFocus();

        await userEvent.keyboard('{End}');
        await expect
            .element(page.getByRole('link', { name: 'SACR' }))
            .toHaveFocus();

        await userEvent.keyboard('{ArrowDown}');
        await expect.element(panelIndex).toHaveFocus();

        await userEvent.keyboard('{Escape}');
        await expect.element(products).toHaveFocus();
        await expect
            .element(products)
            .toHaveAttribute('aria-expanded', 'false');
    });

    it('keeps closed subroutes out of the tab order', async () => {
        render(Navbar);
        (ribbonLink('Products').element() as HTMLElement).focus();

        await expect
            .element(page.getByRole('link', { name: 'Blender Dev' }))
            .toBeVisible();
        // Inert links are left out of the accessibility tree, so query the closed one directly
        const renders = document.querySelector('a[href="/creations/renders"]');
        expect(renders).not.toBeNull();
        expect(renders!.closest('[inert]')).not.toBeNull();
        expect(getComputedStyle(renders!).visibility).toBe('hidden');
    });

    it('closes the subroute when focus leaves the navigation', async () => {
        const outside = document.createElement('button');
        outside.textContent = 'Outside';
        document.body.append(outside);
        render(Navbar);
        const products = ribbonLink('Products');
        (products.element() as HTMLElement).focus();
        await expect.element(products).toHaveAttribute('aria-expanded', 'true');

        outside.focus();
        await expect
            .element(products)
            .toHaveAttribute('aria-expanded', 'false');
        outside.remove();
    });
});
