import { createMemo, Errored, Loading } from 'solid-js';
import type { JSX } from '@solidjs/web';
import {
    getAnalyticsEvents,
    getAnalyticsPages,
    getAnalyticsStorage,
    type AnalyticsRange,
} from '~/api';
import {
    eventTotal,
    formatBytes,
    formatCount,
    pageTotals,
    storageSeries,
    storageTotal,
} from '~/lib/analytics';
import StatTile from './StatTile';

/** One tile that loads and fails on its own. */
function Tile(props: { label: string; children: JSX.Element }) {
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
 * The page's headline figures for the range and site: visits, page views, events and storage
 * used, each with its daily trend. They read the same cached calls as the sections below, so
 * the numbers always agree.
 */
export default function OverviewTiles(props: {
    range: AnalyticsRange;
    site?: string;
}) {
    const pages = createMemo(() =>
        getAnalyticsPages(props.range, { site: props.site }),
    );
    const events = createMemo(() =>
        getAnalyticsEvents(props.range, { site: props.site }),
    );
    const storage = createMemo(() => getAnalyticsStorage(props.range));

    return (
        <dl class={'stat-tiles'}>
            <Tile label={'Visits'}>
                <StatTile
                    label={'Visits'}
                    value={formatCount(pageTotals(pages()).visits)}
                    trend={pages().daily.map((day) => day.visits)}
                />
            </Tile>
            <Tile label={'Page views'}>
                <StatTile
                    label={'Page views'}
                    value={formatCount(pageTotals(pages()).views)}
                    trend={pages().daily.map((day) => day.views)}
                />
            </Tile>
            <Tile label={'Events'}>
                <StatTile
                    label={'Events'}
                    value={formatCount(eventTotal(events()))}
                    trend={events().daily.map((day) => day.events)}
                />
            </Tile>
            <Tile label={'Storage used'}>
                <StatTile
                    label={'Storage used'}
                    value={formatBytes(storageTotal(storage()).bytes)}
                    detail={`${formatCount(storageTotal(storage()).objects)} objects, every bucket`}
                    trend={storageSeries(storage(), props.range)}
                />
            </Tile>
        </dl>
    );
}
