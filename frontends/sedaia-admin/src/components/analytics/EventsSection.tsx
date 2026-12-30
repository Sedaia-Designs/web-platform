import { createMemo, isPending, Show } from 'solid-js';
import { getAnalyticsEvents, type AnalyticsRange } from '~/api';
import { eachDay, eventTotal, formatCount } from '~/lib/analytics';
import { UpdatedNote } from './AnalyticsCard';
import RankedList from './RankedList';
import TrendChart from './TrendChart';

/**
 * Events the sites send through `@sedaia/analytics`: how many a day, and the largest totals by
 * name and label. Render it inside an `AnalyticsCard`.
 */
export default function EventsSection(props: {
    range: AnalyticsRange;
    site?: string;
}) {
    const events = createMemo(() =>
        getAnalyticsEvents(props.range, { site: props.site }),
    );
    const empty = () =>
        events().updatedAt === null && eventTotal(events()) === 0;

    return (
        <div
            class={{
                'analytics-body': true,
                refreshing: isPending(() => events()),
            }}
        >
            <Show
                when={!empty()}
                fallback={
                    <p class={'analytics-empty'}>
                        No events for this range. They appear once the sites
                        send them through @sedaia/analytics and the hourly
                        rollup has run.
                    </p>
                }
            >
                <TrendChart
                    label={'Events per day'}
                    days={eachDay(props.range)}
                    series={[
                        {
                            name: 'Events',
                            slot: 1,
                            values: events().daily.map((day) => day.events),
                        },
                    ]}
                    format={formatCount}
                />
                <h3>By event</h3>
                <RankedList
                    label={'Events by name and label'}
                    rows={events().totals.map((total) => ({
                        key: `${total.site}\n${total.name}\n${total.label}`,
                        name: total.label
                            ? `${total.name} · ${total.label}`
                            : total.name,
                        detail: props.site ? undefined : total.site,
                        value: total.events,
                    }))}
                    format={formatCount}
                    empty={'No events in this range.'}
                />
            </Show>
            <UpdatedNote updatedAt={events().updatedAt} />
        </div>
    );
}
