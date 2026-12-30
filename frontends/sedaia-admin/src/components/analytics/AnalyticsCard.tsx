import { Errored, Loading, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { analyticsErrorMessage } from '~/api';
import { localDateTime } from '~/lib/dates';

/**
 * One section of the analytics page. It loads and fails on its own, so a figure that can't be
 * read leaves the others on screen. `refreshing` dims what it holds while a new range loads,
 * instead of swapping it for the loading text.
 */
export default function AnalyticsCard(props: {
    id: string;
    title: string;
    /** A line under the title, such as what the figures count. */
    note?: string;
    children: JSX.Element;
}) {
    return (
        <section class={'page-panel analytics-card'} aria-labelledby={props.id}>
            <hgroup>
                <h2 id={props.id}>{props.title}</h2>
                <Show when={props.note}>{(note) => <p>{note()}</p>}</Show>
            </hgroup>
            <Errored
                fallback={(error, reset) => (
                    <div class={'analytics-error'} role={'alert'}>
                        <p>{analyticsErrorMessage(error())}</p>
                        <button type={'button'} onClick={() => reset()}>
                            Try again
                        </button>
                    </div>
                )}
            >
                <Loading fallback={<p class={'analytics-empty'}>Loading…</p>}>
                    {props.children}
                </Loading>
            </Errored>
        </section>
    );
}

/** When the newest figures shown were rolled up, from a response's `updatedAt`. */
export function UpdatedNote(props: { updatedAt: string | null }) {
    return (
        <p class={'analytics-updated'}>
            {props.updatedAt === null
                ? 'Nothing rolled up for this range yet.'
                : `Updated ${localDateTime(props.updatedAt)}. Figures are rolled up hourly; today's keep growing until midnight UTC.`}
        </p>
    );
}
