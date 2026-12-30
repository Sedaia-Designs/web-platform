import { createMemo, isPending, Show } from 'solid-js';
import { getAnalyticsPages, type AnalyticsRange } from '~/api';
import { eachDay, formatCount } from '~/lib/analytics';
import { UpdatedNote } from './AnalyticsCard';
import RankedList from './RankedList';
import TrendChart from './TrendChart';

/**
 * Page traffic from the zones' own analytics: views and visits per day, and the most-viewed
 * paths. Render it inside an `AnalyticsCard`.
 */
export default function TrafficSection(props: {
    range: AnalyticsRange;
    site?: string;
}) {
    const pages = createMemo(() =>
        getAnalyticsPages(props.range, { site: props.site }),
    );
    const empty = () =>
        pages().updatedAt === null &&
        pages().daily.every((day) => day.views === 0);

    return (
        <div
            class={{
                'analytics-body': true,
                refreshing: isPending(() => pages()),
            }}
        >
            <Show
                when={!empty()}
                fallback={
                    <p class={'analytics-empty'}>
                        No page traffic for this range. Figures appear once a
                        site is served through Cloudflare and the hourly rollup
                        has run.
                    </p>
                }
            >
                <TrendChart
                    label={'Page views and visits per day'}
                    days={eachDay(props.range)}
                    series={[
                        {
                            name: 'Page views',
                            slot: 1,
                            values: pages().daily.map((day) => day.views),
                        },
                        {
                            name: 'Visits',
                            slot: 2,
                            values: pages().daily.map((day) => day.visits),
                        },
                    ]}
                    format={formatCount}
                />
                <h3>Top pages</h3>
                <RankedList
                    label={'Most-viewed pages'}
                    rows={pages().topPaths.map((page) => ({
                        key: `${page.host}${page.path}`,
                        name: page.path,
                        detail: props.site ? undefined : page.host,
                        value: page.views,
                        note: `${formatCount(page.visits)} visits`,
                    }))}
                    format={formatCount}
                    empty={'No pages viewed in this range.'}
                />
            </Show>
            <UpdatedNote updatedAt={pages().updatedAt} />
        </div>
    );
}
