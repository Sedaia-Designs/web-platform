import { createMemo, For, Loading, Show } from 'solid-js';
import { listPlatforms } from '~/api';
import { platformName } from '~/lib/releases/settings';
import type {
    ListingPlatform,
    ReleaseListingBadge,
    ReleaseProjectResponse,
} from '~/types';
import { paths } from '~/router';
import ListingStateChip from '../settings/ListingStateChip';

/**
 * One project on the Releases page: its name, linking to its release list, and for each branch
 * its Latest release and how many releases are drafts or scheduled.
 */
export default function ProjectCard(props: {
    project: ReleaseProjectResponse;
}) {
    const headingId = () => `release-project-${props.project.slug}`;

    return (
        <section class={'release-project-card'} aria-labelledby={headingId()}>
            <header>
                <h3 id={headingId()}>
                    <a
                        href={String(
                            paths.dashboard.releases(props.project.slug)(),
                        )}
                    >
                        {props.project.name}
                    </a>
                </h3>
                <Show when={props.project.targetSoftware}>
                    {(software) => (
                        <span class={'target-software'}>{software()}</span>
                    )}
                </Show>
            </header>
            <Show when={props.project.listings.length > 0}>
                <Loading
                    fallback={
                        <ListingBadges
                            listings={props.project.listings}
                            platforms={[]}
                        />
                    }
                >
                    <NamedListingBadges listings={props.project.listings} />
                </Loading>
            </Show>
            <table class={'project-branches'}>
                <thead>
                    <tr>
                        <th scope={'col'}>Branch</th>
                        <th scope={'col'}>Latest</th>
                        <th scope={'col'}>Drafts</th>
                        <th scope={'col'}>Scheduled</th>
                    </tr>
                </thead>
                <tbody>
                    <For each={props.project.branches}>
                        {(branch) => (
                            <tr>
                                <th scope={'row'} title={branch.description}>
                                    <span class={'branch-prefix'}>
                                        {branch.prefix}
                                    </span>{' '}
                                    {branch.key}
                                </th>
                                <td class={'latest'}>
                                    <Show
                                        when={branch.latest}
                                        fallback={
                                            <span class={'none'}>None</span>
                                        }
                                    >
                                        {(latest) =>
                                            `${branch.prefix}${latest().version}`
                                        }
                                    </Show>
                                </td>
                                <td
                                    class={'count'}
                                    data-state={'draft'}
                                    data-zero={branch.drafts === 0}
                                >
                                    {branch.drafts}
                                </td>
                                <td
                                    class={'count'}
                                    data-state={'scheduled'}
                                    data-zero={branch.scheduled === 0}
                                >
                                    {branch.scheduled}
                                </td>
                            </tr>
                        )}
                    </For>
                </tbody>
            </table>
        </section>
    );
}

/** The badges, named from the platforms the API lists. */
function NamedListingBadges(props: { listings: ReleaseListingBadge[] }) {
    const platforms = createMemo(() => listPlatforms());
    return <ListingBadges listings={props.listings} platforms={platforms()} />;
}

/** One badge per listing: its platform's name (its key if the registry doesn't name it) and state chip, dimmed with a Hidden mark when the admin hid it. */
function ListingBadges(props: {
    listings: ReleaseListingBadge[];
    platforms: readonly Pick<ListingPlatform, 'key' | 'name'>[];
}) {
    return (
        <ul class={'project-listings'} aria-label={'Marketplaces'}>
            <For each={props.listings}>
                {(listing) => (
                    <li
                        class={'project-listing'}
                        data-hidden={listing.hidden ? '' : undefined}
                    >
                        <span class={'listing-platform'}>
                            {platformName(props.platforms, listing.platform)}
                        </span>
                        <ListingStateChip state={listing.state} />
                        <Show when={listing.hidden}>
                            <span class={'listing-hidden-mark'}>Hidden</span>
                        </Show>
                    </li>
                )}
            </For>
        </ul>
    );
}
