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
