import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import { createRouter, memoryHistory } from '@solidjs/router';
import { Errored, flush, Loading } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { project, release } from '~/lib/releases/fixtures';
import { StepUpContext, type StepUpState } from '~/lib/step-up';
import ReleaseList from './ReleaseList';

const data = vi.hoisted(() => ({
    projects: [] as unknown[],
    releases: [] as unknown[],
}));

vi.mock('~/api', async (importOriginal) => {
    const queries = {
        listReleaseProjects: Object.assign(
            () => Promise.resolve(data.projects),
            { key: 'listReleaseProjects' },
        ),
        listReleases: Object.assign(() => Promise.resolve(data.releases), {
            key: 'listReleases',
            keyFor: (slug: string) => `listReleases[${slug}]`,
        }),
    };
    return {
        ...(await importOriginal<typeof import('~/api')>()),
        ...queries,
    };
});

vi.mock('~/router', () => ({
    paths: {
        dashboard: {
            releases: (slug: string) =>
                Object.assign(() => `/dashboard/releases/${slug}`, {
                    create: () => `/dashboard/releases/${slug}/create`,
                    edit: (id: string) => () =>
                        `/dashboard/releases/${slug}/edit/${id}`,
                }),
        },
    },
}));

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);

const click = (el: Element) => (fire.click(el), flush());

const stepUp: StepUpState = {
    withConfirmation: (action) => action(),
    withElevation: (action) => action(),
    withStepUp: (action) => action(),
};

function setup(slug = 'sakura-character-rig') {
    data.projects = [project()];
    data.releases = [
        release({ version: '7.4.1', publishDate: '2026-10-01' }),
        release({ version: '7.10.0', publishDate: '2026-09-01' }),
        release({
            branchKey: 'beta',
            version: '7.5.0',
            state: 'draft',
            publishDate: null,
        }),
    ];
    const Router = createRouter({
        history: memoryHistory(`/${slug}`),
        routes: [{ path: '/:project', component: ReleaseList }],
    });
    render(() => (
        <StepUpContext value={stepUp}>
            <Router>
                {(props) => (
                    <Loading fallback={<p>Loading…</p>}>
                        <Errored
                            fallback={(error) => (
                                <p role={'alert'}>{String(error())}</p>
                            )}
                        >
                            {props.children}
                        </Errored>
                    </Loading>
                )}
            </Router>
        </StepUpContext>
    ));
}

/** The versions shown, top to bottom, with each branch heading's key before its run. */
function shown(): string[] {
    return screen
        .getAllByRole('row')
        .filter((row) => !row.hasAttribute('data-header'))
        .map((row) =>
            row.classList.contains('branch-heading')
                ? `[${within(row).getByRole('rowheader').textContent?.trim()}]`
                : (row.querySelector('.version')?.textContent ?? ''),
        );
}

describe('ReleaseList', () => {
    it("groups releases by the project's branches, highest version first", async () => {
        setup();
        expect(
            await screen.findByRole('heading', {
                name: 'Sakura Character Rig',
            }),
        ).toBeInTheDocument();
        expect(shown()).toEqual([
            '[R release]',
            'R7.10.0',
            'R7.4.1',
            '[B beta]',
            'B7.5.0',
        ]);
    });

    it('narrows to one branch and sorts by date', async () => {
        setup();
        await screen.findByRole('heading', { name: 'Sakura Character Rig' });

        const branch = screen.getByLabelText('Branch', {
            selector: 'select',
        }) as HTMLSelectElement;
        branch.value = 'release';
        fire.change(branch);
        flush();
        click(screen.getByRole('button', { name: 'Published' }));

        expect(shown()).toEqual(['[R release]', 'R7.4.1', 'R7.10.0']);
    });

    it('answers an unknown project as not found', async () => {
        setup('no-such-project');
        expect(await screen.findByRole('alert')).toHaveTextContent('404');
    });
});
