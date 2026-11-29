/** An ISO time as a local date and time, e.g. "Oct 6, 2026, 6:08 PM". */
export function formatTime(iso: string): string {
    return new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
    });
}
