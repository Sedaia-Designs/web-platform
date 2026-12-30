// Dates for display and for date inputs. The en-CA locale formats dates as YYYY-MM-DD, the same
// form as a date input's value and a render's publish date.

/** An ISO time as a local date and time, e.g. "Oct 6, 2026, 6:08 PM". */
export function formatTime(iso: string): string {
    return new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

/**
 * The zone publish dates are counted in. It must match `catalog_today()` in
 * `database/016_admin_panel.sql`, which the API and the public catalog use.
 */
export const PUBLISH_TIME_ZONE = 'America/Chicago';

/** Today's date in {@link PUBLISH_TIME_ZONE}, as YYYY-MM-DD, like a date input's value. */
export function publishToday(): string {
    return new Date().toLocaleDateString('en-CA', {
        timeZone: PUBLISH_TIME_ZONE,
    });
}

/**
 * An ISO timestamp as its local calendar date, in the same YYYY-MM-DD form as a publish date.
 *
 * @param iso The timestamp, such as a render's `updatedAt`.
 */
export function localDate(iso: string): string {
    return new Date(iso).toLocaleDateString('en-CA');
}

/** An ISO timestamp as its local date and time, such as `2026-12-05 13:00`. */
export function localDateTime(iso: string): string {
    const date = new Date(iso);
    const time = date.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
    });
    return `${localDate(iso)} ${time}`;
}
