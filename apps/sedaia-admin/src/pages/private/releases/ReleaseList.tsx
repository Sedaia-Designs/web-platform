import { Title } from '@solidjs/meta';
import { revalidate, useParams } from '@solidjs/router';
import { createMemo, createSignal, For, Show, useContext } from 'solid-js';
import { ApiError } from '@sedaia/api';
import { IconBundle } from '@sedaia/icons/solid';
import { Anchor } from '@sedaia/ui/solid';
import { listListings, listReleaseProjects, listReleases } from '~/api';
import { marketplaceVersions } from '~/lib/releases/marketplaces';
import { canManageProjects } from '~/lib/releases/settings';
import { SessionContext } from '~/lib/session';
import { paths } from '~/router';
import SortHeader from '~/components/renders/list/SortHeader';
import ReleaseFilters from '~/components/releases/list/ReleaseFilters';
import ReleaseListItem from '~/components/releases/list/ReleaseListItem';
import {
    countReleaseFilters,
    DEFAULT_RELEASE_SORT,
    groupByBranch,
    isHighestOnBranch,
    matchesReleaseFilters,
    nextReleaseSort,
    NO_RELEASE_FILTERS,
    sortReleases,
    type ReleaseFilters as Filters,
    type ReleaseSort,
    type ReleaseSortColumn,
} from '~/lib/releases';

const COLUMNS = 8;

/** A project's releases: grouped by branch, or one branch, sorted by version or date. */
export default function ReleaseList() {
    const params = useParams<{ project: string }>();
    const projects = createMemo(() => listReleaseProjects());
    // Project settings are for sudoers and root, as the API allows
    const session = useContext(SessionContext);
    const manager = () => canManageProjects(session?.session().role);
    const project = createMemo(() => {
        const found = projects().find((p) => p.slug === params.project);
        // Answered as the API answers an unknown project, so the page reads as not found
        if (!found) {
            throw new ApiError('Could not load the project', 404, {
                code: 'not_found',
                message: 'No project has that slug.',
            });
        }
        return found;
    });
    const releases = createMemo(() => listReleases(params.project));
    // Only a JetBrains listing records versions per branch (see marketplaceVersions), so the
    // listings are fetched only for a project that has one
    const listings = createMemo(() =>
        project().listings.some((l) => l.platform === 'jetbrains-marketplace')
            ? listListings(params.project)
            : [],
    );

    function refresh() {
        revalidate([
            listReleases.keyFor(params.project),
            listReleaseProjects.key,
        ]);
    }

    const [filters, setFilters] = createSignal<Filters>(NO_RELEASE_FILTERS);
    const activeFilterCount = createMemo(() => countReleaseFilters(filters()));
    const [hideFilters, setHideFilters] = createSignal(true);

    const [sort, setSort] = createSignal<ReleaseSort>(DEFAULT_RELEASE_SORT);
    function sortBy(column: ReleaseSortColumn) {
        setSort((current) => nextReleaseSort(current, column));
    }
    // Screen readers announce the sorted column from its header cell's aria-sort
    function ariaSort(column: ReleaseSortColumn) {
        const current = sort();
        if (current.column !== column) return undefined;
        return current.direction === 'asc' ? 'ascending' : 'descending';
    }

    const visible = createMemo(() =>
        sortReleases(
            releases().filter((r) => matchesReleaseFilters(r, filters())),
            sort(),
        ),
    );
    // Every branch shows grouped, in the project's branch order; a chosen branch is one group
    const groups = createMemo(() =>
        groupByBranch(visible(), project().branches),
    );

    return (
        <article id={'releaseDashboard'}>
            <Title>{`${project().name} - Releases - Sedaia Admin`}</Title>
            <div
                // Shares the render list's frame, header and filter pane
                class={'render-list release-list'}
                style={{
                    // A length, not fr, so the column animates at an even rate
                    'grid-template-columns': `minmax(0, 1fr) ${hideFilters() ? '0rem' : 'var(--filter-pane-width)'}`,
                }}
            >
                <header class={'list-header'}>
                    <div class={'list-title'}>
                        <Anchor
                            class={'back-link'}
                            href={String(paths.dashboard.releases())}
                            title={'Back to all projects'}
                            emboss={true}
                        >
                            <IconBundle name={'arrow-down'} />
                            Projects
                        </Anchor>
                        <h2>{project().name}</h2>
                    </div>
                    <div class={'list-actions'}>
                        <Show when={manager()}>
                            <a
                                class={'button'}
                                href={String(
                                    paths.dashboard
                                        .releases(params.project)
                                        .settings(),
                                )}
                            >
                                Settings
                            </a>
                        </Show>
                        <a
                            class={'create-release-button'}
                            href={String(
                                paths.dashboard
                                    .releases(params.project)
                                    .create(),
                            )}
                            aria-label={'Create release'}
                            title={'Create release'}
                        >
                            +
                        </a>
                        <button
                            type={'button'}
                            aria-expanded={hideFilters() ? 'false' : 'true'}
                            aria-controls={'release-filters'}
                            onClick={() => setHideFilters((hidden) => !hidden)}
                        >
                            Filters
                            <Show when={activeFilterCount()}>
                                {(count) => (
                                    <span class={'filter-count'}>
                                        {count()}
                                    </span>
                                )}
                            </Show>
                        </button>
                    </div>
                </header>
                <aside
                    id={'release-filters'}
                    class={'filterBox'}
                    hidden={hideFilters()}
                >
                    <ReleaseFilters
                        filters={filters()}
                        branches={project().branches}
                        onChange={setFilters}
                    />
                </aside>
                <div
                    class={'list-container'}
                    role={'table'}
                    aria-label={`${project().name} releases`}
                >
                    <div
                        class={'render-list-item release-list-item'}
                        role={'row'}
                        data-header
                    >
                        <div
                            class={'version'}
                            role={'columnheader'}
                            aria-sort={ariaSort('version')}
                        >
                            <SortHeader
                                column={'version'}
                                label={'Version'}
                                sort={sort()}
                                onSort={sortBy}
                            />
                        </div>
                        <div class={'status'} role={'columnheader'}>
                            Status
                        </div>
                        <div class={'builds'} role={'columnheader'}>
                            Builds
                        </div>
                        <div class={'size'} role={'columnheader'}>
                            Size
                        </div>
                        <div
                            class={'published-date'}
                            role={'columnheader'}
                            aria-sort={ariaSort('date')}
                        >
                            <SortHeader
                                column={'date'}
                                label={'Published'}
                                sort={sort()}
                                onSort={sortBy}
                            />
                        </div>
                        <div class={'updated-date'} role={'columnheader'}>
                            Updated
                        </div>
                        <div class={'flags'} role={'columnheader'}>
                            Flags
                        </div>
                        <div class={'actions'} role={'columnheader'}>
                            Actions
                        </div>
                    </div>

                    <For
                        each={groups()}
                        keyed={(group) => group.branch.key}
                        fallback={
                            <div
                                class={'render-list-empty release-list-empty'}
                                role={'row'}
                            >
                                <div role={'cell'} aria-colspan={COLUMNS}>
                                    <h2>No releases found in selection</h2>
                                </div>
                            </div>
                        }
                    >
                        {(group) => (
                            <div role={'rowgroup'} class={'branch-group'}>
                                <div class={'branch-heading'} role={'row'}>
                                    <div
                                        role={'rowheader'}
                                        aria-colspan={COLUMNS}
                                        title={group().branch.description}
                                    >
                                        <span class={'branch-prefix'}>
                                            {group().branch.prefix}
                                        </span>{' '}
                                        {group().branch.key}
                                    </div>
                                </div>
                                <For
                                    each={group().releases}
                                    keyed={(release) => release.id}
                                >
                                    {(release) => (
                                        <ReleaseListItem
                                            release={release()}
                                            highest={isHighestOnBranch(
                                                release(),
                                                releases(),
                                            )}
                                            marketplaces={marketplaceVersions(
                                                listings(),
                                                release(),
                                            )}
                                            onChanged={refresh}
                                        />
                                    )}
                                </For>
                            </div>
                        )}
                    </For>
                </div>
            </div>
        </article>
    );
}
