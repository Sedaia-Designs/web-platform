import { expect, test, vi } from 'vitest';
import { render, fireEvent } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { captureArtifact } from '@solidjs/diagnostics';
import SubRouter from './subrouter';
import ProjectsSubRouter from '../../subrouters/projects-subrouter';

vi.mock('~/router', () => ({ paths: { projects: () => '/projects' } }));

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
            const view = render(() => <ProjectsSubRouter onClose={() => {}} />);
            expect(
                view.getByText('Select a project to see its summary.'),
            ).toBeInTheDocument();
            fireEvent.mouseEnter(view.getByText('Blender Dev'));
            flush();
            expect(view.getByText('Blender Development')).toBeInTheDocument();
            expect(
                view.getByText('Explore Blender development projects.'),
            ).toBeInTheDocument();
            view.unmount();
        },
        { scenario: 'projects-blender-preview' },
    );
    expect(artifact.diagnostics).toEqual([]);
});
