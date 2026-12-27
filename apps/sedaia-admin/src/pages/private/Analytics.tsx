import { Title } from '@solidjs/meta';
import { useSearchParams } from '@solidjs/router';
import { createMemo, latest } from 'solid-js';
import {
    analyticsSearchParams,
    parseAnalyticsSearch,
    presetRange,
    type AnalyticsSearch,
} from '~/lib/analytics';
import AnalyticsCard from '~/components/analytics/AnalyticsCard';
import AnalyticsFilters from '~/components/analytics/AnalyticsFilters';
import EventsSection from '~/components/analytics/EventsSection';
import OverviewTiles from '~/components/analytics/OverviewTiles';
import StorageSection from '~/components/analytics/StorageSection';
import TrafficSection from '~/components/analytics/TrafficSection';

/**
 * Analytics, for every role: page traffic and storage from Cloudflare's own figures, and the
 * events the sites send. The range and site live in the URL, so a view can be linked, and every
 * figure below the filters follows them.
 */
export default function AnalyticsPage() {
    const [params, setParams] = useSearchParams();
    // Compared by value, so an unrelated URL change doesn't read everything again
    const search = createMemo(() => parseAnalyticsSearch(params), {
        equals: (a, b) => a.range === b.range && a.site === b.site,
    });
    const range = createMemo(() => presetRange(search().range));
    const site = () => search().site;

    const write = (next: AnalyticsSearch) =>
        setParams(analyticsSearchParams(next), { replace: true });

    return (
        <article class={'page page-wide page-panels'}>
            <Title>Analytics - Sedaia Admin</Title>

            <header class={'page-header'}>
                <hgroup>
                    <h1>Analytics</h1>
                    <p>
                        Traffic, events and storage across the Sedaia sites, by
                        UTC day.
                    </p>
                </hgroup>
            </header>

            <AnalyticsFilters
                // What was last chosen, also while its figures still load
                search={latest(() => search())}
                onChange={write}
            />

            <section class={'analytics-overview'} aria-label={'Overview'}>
                <OverviewTiles range={range()} site={site()} />
            </section>

            <AnalyticsCard
                id={'analytics-traffic'}
                title={'Page traffic'}
                note={
                    "Visitors' page loads, from Cloudflare's analytics of the sites it serves. A visit is a page load that came from another site or none."
                }
            >
                <TrafficSection range={range()} site={site()} />
            </AnalyticsCard>

            <AnalyticsCard
                id={'analytics-events'}
                title={'Events'}
                note={'Downloads and other actions the sites report.'}
            >
                <EventsSection range={range()} site={site()} />
            </AnalyticsCard>

            <AnalyticsCard
                id={'analytics-storage'}
                title={'Storage'}
                note={
                    "Every R2 bucket's size, from Cloudflare. Not filtered by site."
                }
            >
                <StorageSection range={range()} />
            </AnalyticsCard>
        </article>
    );
}
