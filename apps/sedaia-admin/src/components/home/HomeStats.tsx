import { createMemo, Errored, Loading } from 'solid-js';
import type { JSX } from '@solidjs/web';
import {
    getAnalyticsEvents,
    getAnalyticsPages,
    getAnalyticsStorage,
} from '~/api';
import {
    DEFAULT_RANGE,
    DOWNLOAD_EVENT,
    eventTotal,
    formatBytes,
    formatCount,
    pageTotals,
    presetRange,
    storageTotal,
} from '~/lib/analytics';
import { paths } from '~/router';
import StatTile from '~/components/analytics/StatTile';

/** One figure that loads and fails on its own, so the others stay. */
function Stat(props: { label: string; children: JSX.Element }) {
    return (
        <Errored
            fallback={<StatTile label={props.label} value={'Unavailable'} />}
        >
            <Loading fallback={<StatTile label={props.label} value={'…'} />}>
                {props.children}
            </Loading>
        </Errored>
    );
}

/**
 * The home page's figures for the last {@link DEFAULT_RANGE} days: release downloads, site
 * visits and storage used now, with a link to the analytics page. Its visits and storage use
 * the same calls as that page's default view, so those are cached when it opens.
 */
export default function HomeStats() {
    const range = presetRange(DEFAULT_RANGE);
    const downloads = createMemo(() =>
        getAnalyticsEvents(range, { name: DOWNLOAD_EVENT }),
    );
    const pages = createMemo(() => getAnalyticsPages(range, {}));
    const storage = createMemo(() => getAnalyticsStorage(range));
    const period = `Last ${DEFAULT_RANGE} days`;

    return (
        <>
            <dl class={'stat-tiles'}>
                <Stat label={'Downloads'}>
                    <StatTile
                        label={'Downloads'}
                        value={formatCount(eventTotal(downloads()))}
                        detail={period}
                        trend={downloads().daily.map((day) => day.events)}
                    />
                </Stat>
                <Stat label={'Site visits'}>
                    <StatTile
                        label={'Site visits'}
                        value={formatCount(pageTotals(pages()).visits)}
                        detail={period}
                        trend={pages().daily.map((day) => day.visits)}
                    />
                </Stat>
                <Stat label={'Storage used'}>
                    <StatTile
                        label={'Storage used'}
                        value={formatBytes(storageTotal(storage()).bytes)}
                        detail={'Every bucket, latest reading'}
                    />
                </Stat>
            </dl>
            <p class={'home-note'}>
                <a class={'link'} href={String(paths.dashboard.analytics())}>
                    Open analytics
                </a>
            </p>
        </>
    );
}
