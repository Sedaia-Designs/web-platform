import { expect, test, vi } from 'vitest';
import { render, fireEvent, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import Navigation from './navigation';

vi.mock('~/router', () => ({
    paths: Object.assign(() => '/', {
        products: () => '/products',
        creations: () => '/creations',
        explore: () => '/explore',
        contact: () => '/contact',
    }),
}));

function setup() {
    const view = render(() => <Navigation />);
    const navigation = view.container.querySelector('#navigation')!;
    const ribbon = within(
        view.container.querySelector<HTMLElement>('.nav-ribbon')!,
    );
    const products = ribbon.getByRole('link', { name: 'Products' });
    return { view, navigation, ribbon, products };
}

test('focusing a ribbon link opens its panel', () => {
    const { view, navigation, ribbon, products } = setup();

    products.focus();
    flush();
    expect(navigation).toHaveAttribute('data-expanded');
    expect(products).toHaveAttribute('aria-expanded', 'true');
    expect(products).toHaveAccessibleDescription(
        'Press the down arrow key to open this menu.',
    );
    expect(ribbon.getByRole('link', { name: 'Contact' })).not.toHaveAttribute(
        'aria-describedby',
    );
    expect(products).toHaveAttribute(
        'aria-controls',
        'expanded-router-panel-0',
    );

    ribbon.getByRole('link', { name: 'Contact' }).focus();
    flush();
    expect(navigation).not.toHaveAttribute('data-expanded');
    expect(products).toHaveAttribute('aria-expanded', 'false');

    view.unmount();
});

test('arrow keys move through the open panel and Escape returns to the ribbon', () => {
    const { view, navigation, products } = setup();

    products.focus();
    fireEvent.keyDown(products, { key: 'ArrowDown' });
    flush();
    const panelLinks = Array.from(
        view.container.querySelectorAll<HTMLAnchorElement>(
            '#expanded-router-panel-0 a',
        ),
    );
    expect(panelLinks.length).toBeGreaterThan(1);
    expect(document.activeElement).toBe(panelLinks[0]);

    fireEvent.keyDown(panelLinks[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(panelLinks[1]);

    fireEvent.keyDown(panelLinks[1], { key: 'End' });
    expect(document.activeElement).toBe(panelLinks.at(-1));

    fireEvent.keyDown(panelLinks.at(-1)!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(panelLinks[0]);

    fireEvent.keyDown(panelLinks[0], { key: 'Escape' });
    flush();
    expect(document.activeElement).toBe(products);
    expect(navigation).not.toHaveAttribute('data-expanded');

    view.unmount();
});

test('moving focus out of the navigation closes the panel', () => {
    const { view, navigation, products } = setup();
    const outside = document.createElement('button');
    document.body.append(outside);

    products.focus();
    flush();
    expect(navigation).toHaveAttribute('data-expanded');

    outside.focus();
    flush();
    expect(navigation).not.toHaveAttribute('data-expanded');

    outside.remove();
    view.unmount();
});
