import { localToday } from '~/lib/dates';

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
