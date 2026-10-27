import { expect, test, vi } from 'vitest';
import { render, fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { captureArtifact } from '@solidjs/diagnostics';
import SubRouter from './subrouter';
import ProductsSubrouter from '../../subrouters/products-subrouter';
import OtherSitesSubrouter from '../../subrouters/other-sites-subrouter';
import { socialLinks } from './social-links';

vi.mock('~/router', () => ({ paths: { products: () => '/products' } }));

function BlenderPreview() {
    return (
        <div>
            <h3>Blender Development</h3>
            <p>Explore Blender development projects.</p>
        </div>
    );
}

test('renders component previews on hover and when revisiting a route', async () => {
    const { artifact } = await captureArtifact(
        () => {
            const view = render(() => (
                <SubRouter
                    baseRoute="/projects"
                    onClose={() => {}}
                    hoverPreview={<p>Select a project</p>}
                    routes={{
                        Blender: {
                            href: '/blender',
                            previewPane: <BlenderPreview />,
                        },
                        Sacr: {
                            href: '/sacr',
                            previewPane: <p>Sacr summary</p>,
                        },
                    }}
                />
            ));
            fireEvent.mouseEnter(view.getByText('Blender'));
            flush();
            expect(view.getByText('Blender Development')).toBeInTheDocument();
            expect(
                view
                    .getByText('Blender Development')
                    .closest('.expanded-router__preview'),
            ).toHaveAttribute('aria-hidden', 'false');
            fireEvent.mouseEnter(view.getByText('Sacr'));
            flush();
            expect(view.getByText('Sacr summary')).toBeInTheDocument();
            expect(
                view
                    .getByText('Sacr summary')
                    .closest('.expanded-router__preview'),
            ).toHaveAttribute('aria-hidden', 'false');
            expect(
                view
                    .getByText('Blender Development')
                    .closest('.expanded-router__preview'),
            ).toHaveAttribute('aria-hidden', 'true');
            fireEvent.mouseEnter(view.getByText('Blender'));
            flush();
            expect(view.getByText('Blender Development')).toBeInTheDocument();
            expect(
                view
                    .getByText('Blender Development')
                    .closest('.expanded-router__preview'),
            ).toHaveAttribute('aria-hidden', 'false');
            view.unmount();
        },
        { scenario: 'subrouter-preview-hover' },
    );
    expect(artifact.diagnostics).toEqual([]);
});

test('renders the Projects Blender preview when its route is hovered', async () => {
    const { artifact } = await captureArtifact(
        () => {
            const view = render(() => <ProductsSubrouter onClose={() => {}} />);
            expect(
                view.getByText(/Download tools and assets/),
            ).toBeInTheDocument();
            fireEvent.mouseEnter(view.getByText('Blender Dev'));
            flush();
            expect(
                view.getByRole('img', { name: 'Blender Development' }),
            ).toBeInTheDocument();
            expect(
                view.getByRole('img', {
                    name: 'Blender Development interface preview',
                }),
            ).toBeInTheDocument();
            expect(
                view.getByText('Explore Blender development projects.'),
            ).toBeInTheDocument();
            view.unmount();
        },
        { scenario: 'projects-blender-preview' },
    );
    expect(artifact.diagnostics).toEqual([]);
});

test('renders Explore and links to the documentation site', () => {
    const view = render(() => <OtherSitesSubrouter onClose={() => {}} />);

    expect(view.getByRole('link', { name: 'Explore' })).toHaveAttribute(
        'href',
        '/explore',
    );
    expect(view.getByRole('link', { name: 'Documentation' })).toHaveAttribute(
        'href',
        'https://docs.sedaia-designs.org',
    );
    expect(view.getByText('Explore Sedaia Designs')).toBeInTheDocument();
    for (const social of socialLinks) {
        expect(view.getByRole('link', { name: social.label })).toHaveAttribute(
            'href',
            social.href,
        );
    }
    expect(view.getByText(/Read setup guides/)).toBeInTheDocument();

    view.unmount();
});
