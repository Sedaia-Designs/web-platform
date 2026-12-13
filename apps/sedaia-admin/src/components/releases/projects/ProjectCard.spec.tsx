import { cleanup, render, screen, within } from '@solidjs/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { branch, project } from '~/lib/releases/fixtures';
import ProjectCard from './ProjectCard';

// The card links through the router's paths; a plain stand-in keeps the router out of the test
vi.mock('~/router', () => ({
    paths: {
        dashboard: {
            releases: (slug: string) => () => `/dashboard/releases/${slug}`,
        },
    },
}));

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);

describe('ProjectCard', () => {
    it("links to the project's release list", () => {
        render(() => <ProjectCard project={project()} />);
        expect(
            screen.getByRole('link', { name: 'Sakura Character Rig' }),
        ).toHaveAttribute('href', '/dashboard/releases/sakura-character-rig');
    });

    it('shows each branch with its Latest, drafts and scheduled', () => {
        render(() => (
            <ProjectCard
                project={project({
                    branches: [
                        branch('release', {
                            latest: { id: 'a', version: '7.4.1' },
                            drafts: 1,
                        }),
                        branch('beta', { scheduled: 2 }),
                    ],
                })}
            />
        ));
        const [, release, beta] = screen.getAllByRole('row');
        expect(
            within(release)
                .getAllByRole('cell')
                .map((cell) => cell.textContent),
        ).toEqual(['R7.4.1', '1', '0']);
        expect(
            within(beta)
                .getAllByRole('cell')
                .map((cell) => cell.textContent),
        ).toEqual(['None', '0', '2']);
    });
});
