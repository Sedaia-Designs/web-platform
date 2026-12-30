import { createMemo, isPending, Show } from 'solid-js';
import { getAnalyticsStorage, type AnalyticsRange } from '~/api';
import {
    eachDay,
    formatBytes,
    formatCount,
    formatDay,
    storageSeries,
    storedBytes,
} from '~/lib/analytics';
import { UpdatedNote } from './AnalyticsCard';
import RankedList from './RankedList';
import TrendChart from './TrendChart';

/**
 * R2 storage from Cloudflare's own figures: every bucket's size added up per day, and each
 * bucket's latest reading. Storage isn't per site, so the site filter leaves it alone. Render it
 * inside an `AnalyticsCard`.
 */
export default function StorageSection(props: { range: AnalyticsRange }) {
    const storage = createMemo(() => getAnalyticsStorage(props.range));
    const largestFirst = () =>
        [...storage().latest].sort((a, b) => storedBytes(b) - storedBytes(a));

    return (
        <div
            class={{
                'analytics-body': true,
                refreshing: isPending(() => storage()),
            }}
        >
            <Show
                when={storage().daily.length > 0}
                fallback={
                    <p class={'analytics-empty'}>
                        No storage readings for this range yet. They appear
                        after the hourly rollup has run.
                    </p>
                }
            >
                <TrendChart
                    label={'Storage used per day, every bucket'}
                    days={eachDay(props.range)}
                    series={[
                        {
                            name: 'Storage used',
                            slot: 1,
                            values: storageSeries(storage(), props.range),
                        },
                    ]}
                    format={formatBytes}
                />
                <h3>By bucket</h3>
                <RankedList
                    label={'Storage by bucket'}
                    rows={largestFirst().map((row) => ({
                        key: row.bucket,
                        name: row.bucket,
                        detail: `as of ${formatDay(row.day)}`,
                        value: storedBytes(row),
                        note: `${formatCount(row.objects)} objects`,
                    }))}
                    format={formatBytes}
                    empty={'No buckets.'}
                />
            </Show>
            <UpdatedNote updatedAt={storage().updatedAt} />
        </div>
    );
}
