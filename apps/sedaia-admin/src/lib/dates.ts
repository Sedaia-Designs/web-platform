// Dates for display and for date inputs. The en-CA locale formats dates as YYYY-MM-DD, the same
// form as a date input's value and a render's publish date.

/** An ISO time as a local date and time, e.g. "Oct 6, 2026, 6:08 PM". */
export function formatTime(iso: string): string {
    return new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}

/** Today's date where the browser is, as YYYY-MM-DD, like a date input's value. */
export function localToday(): string {
    return new Date().toLocaleDateString('en-CA');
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
