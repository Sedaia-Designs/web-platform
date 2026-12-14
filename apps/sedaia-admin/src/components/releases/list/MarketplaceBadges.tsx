import { Errored, For, Loading } from 'solid-js';
import type { MarketplaceVersion } from '~/lib/releases/marketplaces';

/**
 * A badge per marketplace that has published the release's version, linking to the version's
 * page there. The listings load beside the release list, so the badges wait for them on their
 * own, and a failed load shows none rather than failing the row.
 */
export default function MarketplaceBadges(props: {
    versions: readonly MarketplaceVersion[];
}) {
    return (
        <Errored fallback={null}>
            <Loading fallback={null}>
                <ul class={'release-labels'} aria-label={'Marketplaces'}>
                    <For each={props.versions}>
                        {(version) => (
                            <li
                                class={'release-label'}
                                data-label={'marketplace'}
                            >
                                <a
                                    href={version.pageUrl}
                                    target={'_blank'}
                                    rel={'noopener noreferrer'}
                                    title={
                                        version.channel === ''
                                            ? `Published on ${version.name}`
                                            : `Published on ${version.name}, ${version.channel} channel`
                                    }
                                >
                                    {version.name}
                                </a>
                            </li>
                        )}
                    </For>
                </ul>
            </Loading>
        </Errored>
    );
}
