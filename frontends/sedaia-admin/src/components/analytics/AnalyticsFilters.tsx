import { createMemo, createUniqueId, Errored, For, Loading } from 'solid-js';
import { listAnalyticsSites } from '~/api';
import { RANGE_PRESETS, type AnalyticsSearch } from '~/lib/analytics';

const RANGE_NAMES: Record<number, string> = {
    7: '7 days',
    30: '30 days',
    90: '90 days',
    365: '12 months',
};

/** The site select. Without the list of sites, the range still works. */
function SiteFilter(props: {
    id: string;
    value: string | undefined;
    onChange: (site: string | undefined) => void;
}) {
    const sites = createMemo(() => listAnalyticsSites());

    return (
        <Errored fallback={<span class={'field-note'}>Unavailable</span>}>
            <Loading fallback={<span class={'field-note'}>Loading…</span>}>
                <select
                    id={props.id}
                    onChange={(event) =>
                        props.onChange(event.currentTarget.value || undefined)
                    }
                >
                    <option value={''} selected={!props.value}>
                        Every site
                    </option>
                    <For each={sites()}>
                        {(site) => (
                            <option
                                value={site.id}
                                selected={site.id === props.value}
                            >
                                {site.hosts[0] ?? site.id}
                            </option>
                        )}
                    </For>
                </select>
            </Loading>
        </Errored>
    );
}

/**
 * The page's filters, in one row above everything they scope: the range first, then the site.
 * Every change applies at once.
 */
export default function AnalyticsFilters(props: {
    search: AnalyticsSearch;
    onChange: (search: AnalyticsSearch) => void;
}) {
    const id = createUniqueId();

    return (
        <div class={'analytics-filters'}>
            <div
                class={'analytics-range'}
                role={'group'}
                aria-label={'Date range'}
            >
                <For each={RANGE_PRESETS}>
                    {(days) => (
                        <button
                            type={'button'}
                            aria-pressed={
                                props.search.range === days ? 'true' : 'false'
                            }
                            onClick={() =>
                                props.onChange({ ...props.search, range: days })
                            }
                        >
                            {RANGE_NAMES[days]}
                        </button>
                    )}
                </For>
            </div>
            <label class={'analytics-filter'} for={`analytics-site-${id}`}>
                Site
                <SiteFilter
                    id={`analytics-site-${id}`}
                    value={props.search.site}
                    onChange={(site) =>
                        props.onChange({ ...props.search, site })
                    }
                />
            </label>
        </div>
    );
}
