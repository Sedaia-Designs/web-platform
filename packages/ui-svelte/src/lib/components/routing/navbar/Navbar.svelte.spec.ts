import { page, userEvent } from 'vitest/browser';
import { beforeEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import Navbar from './Navbar.svelte';

// Keyboard behavior ported from the SolidJS app's navigation tests.
describe('Navbar.svelte', () => {
    // Desktop width, where the ribbon shows its routes instead of the hamburger menu
    beforeEach(async () => {
        await page.viewport(1280, 800);
    });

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

    it('prefixes the site links with linkOrigin and keeps them in the same tab', async () => {
        const origin = 'https://www.sedaia-designs.org';
        render(Navbar, { linkOrigin: origin });

        const products = ribbonLink('Products');
        await expect
            .element(products)
            .toHaveAttribute('href', `${origin}/products`);
        await expect.element(products).not.toHaveAttribute('target');
        await expect
            .element(page.getByRole('link', { name: 'Sedaia Designs home' }))
            .toHaveAttribute('href', `${origin}/`);

        // Links into the expanded router: a site subroute and an external site
        const panelLink = (name: string) =>
            page.getByRole('link', { name, exact: true, includeHidden: true });
        await expect
            .element(panelLink('Renders'))
            .toHaveAttribute('href', `${origin}/creations/renders`);
        await expect
            .element(panelLink('Renders'))
            .not.toHaveAttribute('target');
        await expect
            .element(panelLink('Documentation ↗'))
            .toHaveAttribute('href', 'https://docs.sedaia-designs.org');
        await expect
            .element(panelLink('Documentation ↗'))
            .toHaveAttribute('target', '_blank');
    });
});

describe('Navbar.svelte on phones', () => {
    beforeEach(async () => {
        await page.viewport(390, 844);
    });

    const menuButton = () => page.getByRole('button', { name: /menu/i });

    it('replaces the ribbon routes with a hamburger menu', async () => {
        render(Navbar);

        await expect
            .element(page.getByRole('link', { name: 'Products', exact: true }))
            .not.toBeInTheDocument();
        await expect
            .element(menuButton())
            .toHaveAttribute('aria-expanded', 'false');

        await menuButton().click();
        await expect
            .element(menuButton())
            .toHaveAttribute('aria-expanded', 'true');
        await expect
            .element(page.getByRole('link', { name: 'Home', exact: true }))
            .toBeVisible();
        await expect
            .element(
                page.getByRole('button', { name: 'Products', exact: true }),
            )
            .toBeVisible();
    });

    it('stays open when blank space in the menu is tapped, and closes on a tap outside', async () => {
        const outside = document.createElement('button');
        outside.textContent = 'Outside';
        document.body.append(outside);
        render(Navbar);
        await menuButton().click();

        (
            document.querySelector('#mobile-nav-menu') as HTMLElement
        ).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
        await expect
            .element(menuButton())
            .toHaveAttribute('aria-expanded', 'true');

        outside.dispatchEvent(
            new PointerEvent('pointerdown', { bubbles: true }),
        );
        await expect
            .element(menuButton())
            .toHaveAttribute('aria-expanded', 'false');
        outside.remove();
    });

    it('expands and collapses subroute links on tap, without the previews', async () => {
        render(Navbar);
        await menuButton().click();

        const products = page.getByRole('button', {
            name: 'Products',
            exact: true,
        });
        await expect
            .element(products)
            .toHaveAttribute('aria-expanded', 'false');
        await expect
            .element(page.getByRole('link', { name: 'Blender Dev' }))
            .not.toBeInTheDocument();

        await products.click();
        await expect.element(products).toHaveAttribute('aria-expanded', 'true');
        const links = page.getByRole('list', { name: 'Products' });
        // The group's own page comes first, as in the desktop subroute
        await expect
            .element(links.getByRole('link', { name: 'Products', exact: true }))
            .toHaveAttribute('href', '/products');
        await expect
            .element(links.getByRole('link', { name: 'Blender Dev' }))
            .toBeVisible();
        await expect
            .element(links.getByRole('link', { name: 'SACR' }))
            .toBeVisible();
        // Other groups stay collapsed
        await expect
            .element(
                page.getByRole('button', { name: 'Creations', exact: true }),
            )
            .toHaveAttribute('aria-expanded', 'false');
        expect(
            document.querySelector('#mobile-nav-menu .subroute-preview'),
        ).toBeNull();

        await products.click();
        await expect
            .element(products)
            .toHaveAttribute('aria-expanded', 'false');
        await expect
            .element(page.getByRole('link', { name: 'Blender Dev' }))
            .not.toBeInTheDocument();
    });

    it('keeps routes without subroutes as plain links', async () => {
        render(Navbar);
        await menuButton().click();

        await expect
            .element(page.getByRole('link', { name: 'Contact', exact: true }))
            .toHaveAttribute('href', '/contact');
    });

    it('closes on Escape and returns focus to the menu button', async () => {
        render(Navbar);
        await menuButton().click();
        await page
            .getByRole('button', { name: 'Products', exact: true })
            .click();
        (
            page
                .getByRole('link', { name: 'Blender Dev' })
                .element() as HTMLElement
        ).focus();

        await userEvent.keyboard('{Escape}');
        await expect.element(menuButton()).toHaveFocus();
        await expect
            .element(menuButton())
            .toHaveAttribute('aria-expanded', 'false');
        await expect
            .element(page.getByRole('link', { name: 'Blender Dev' }))
            .not.toBeInTheDocument();
    });
});
