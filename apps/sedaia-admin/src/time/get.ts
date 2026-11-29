/** Today's date where the browser is, as YYYY-MM-DD, like a date input's value. */
export function localToday(): string {
    return new Date().toLocaleDateString('en-CA');
}
