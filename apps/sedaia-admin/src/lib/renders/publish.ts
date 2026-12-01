import { localToday } from '~/lib/dates';

/**
 * What the editor's publish confirmation does: publish an unpublished render today, or schedule
 * it for a later date; or for a scheduled one, move it to another date (or today), or unschedule
 * it back to unpublished.
 */
export type PublishAction =
    'publish' | 'schedule' | 'reschedule' | 'unschedule';

/**
 * Why a render can't be published on the chosen schedule, or `undefined` when it can. A scheduled
 * publish needs a date on or after today; the API checks the date against its own today too.
 *
 * @param scheduled Whether the publish is scheduled for a date, rather than going out today.
 * @param date The chosen date, as YYYY-MM-DD, or empty when none is chosen.
 */
export function publishDateProblem(
    scheduled: boolean,
    date: string,
): string | undefined {
    if (!scheduled) return undefined;
    if (date === '') return 'Choose a date to schedule the publish for.';
    if (date < localToday()) {
        return "A scheduled publish date can't be in the past.";
    }
    return undefined;
}

/**
 * Where an edited render stands for publishing, shared by the Publishing fieldset and the publish
 * note in the form actions. Pass the component's props so each value stays reactive.
 */
export function publishState(input: {
    /** The render being edited, or none for a new one. */
    render: { publishDate: string | null } | undefined;
    scheduled: boolean;
    publishDate: string;
}) {
    const creating = () => input.render === undefined;
    const savedDate = () => input.render?.publishDate ?? null;
    const published = () => savedDate() !== null;
    // Until its date comes, a scheduled render's schedule can change. Once it's public, its date
    // is part of its path (/<year>/renders/<slug>/), so it's fixed
    const pendingSchedule = () => published() && savedDate()! > localToday();
    const live = () => published() && !pendingSchedule();
    const sameDate = () => input.scheduled && input.publishDate === savedDate();
    // A schedule for today (or an earlier date, which is turned back) goes out at once
    const later = () => input.scheduled && input.publishDate > localToday();
    return { creating, savedDate, pendingSchedule, live, sameDate, later };
}
