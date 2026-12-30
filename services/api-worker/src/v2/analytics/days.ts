/** UTC calendar days as `YYYY-MM-DD` strings, which compare and sort as text. */

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `value` is a real `YYYY-MM-DD` day. */
export function isDay(value: string): boolean {
    if (!DAY_PATTERN.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && toDay(date) === value;
}

/** The UTC day `date` falls on. */
export function toDay(date: Date): string {
    return date.toISOString().slice(0, 10);
}

/** `day` moved by `days`, which may be negative. */
export function addDays(day: string, days: number): string {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return toDay(date);
}

/** How many days `from` to `to` covers, both included. */
export function daySpan(from: string, to: string): number {
    const ms =
        new Date(`${to}T00:00:00Z`).getTime() -
        new Date(`${from}T00:00:00Z`).getTime();
    return Math.round(ms / 86_400_000) + 1;
}

/** Every day from `from` to `to`, both included. */
export function eachDay(from: string, to: string): string[] {
    const days: string[] = [];
    for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
    return days;
}

/** Days from `from` to `to`, both included. */
export interface DayRange {
    from: string;
    to: string;
}

export interface RollupLimits {
    /** How far back the source keeps data, in days, today included. */
    retentionDays: number;
    /** The most days one run rolls up, so a long gap is filled over several runs. */
    maxDaysPerRun: number;
}

/**
 * The days a run rolls up. It starts again at the last day already rolled up, since that day may
 * have been partial, and always covers yesterday, which only ends after midnight. With nothing
 * rolled up yet it starts as far back as the source keeps data. It never reaches past today, or
 * further back than the source keeps data.
 */
export function rollupRange(
    lastDay: string | null,
    today: string,
    { retentionDays, maxDaysPerRun }: RollupLimits,
): DayRange {
    const oldest = addDays(today, -(retentionDays - 1));
    const yesterday = addDays(today, -1);
    let from =
        lastDay === null ? oldest : lastDay < yesterday ? lastDay : yesterday;
    if (from < oldest) from = oldest;
    const last = addDays(from, maxDaysPerRun - 1);
    return { from, to: last < today ? last : today };
}
