import type { AccountRole, AuditResult } from '@sedaia/types/database';
import { canReviewAudit } from './entries';
import type { AuditReviewFilter } from './reviews';

/** What the audit list is narrowed by, as `GET /v2/admin/audit` takes it. */
export interface AuditFilters {
    /** A user id: entries by or about that account. Sudoers and root only. */
    user?: string;
    /** An action's name, or the start of one ending in `.`. */
    action?: string;
    result?: AuditResult;
    /** ISO time with seconds and an offset, such as `2026-12-25T00:00:00Z`. */
    from?: string;
    /** As `from`; the time itself is left out. */
    to?: string;
    /** Sudoers and root only. */
    ip?: string;
    review?: AuditReviewFilter;
}

/** What the page's URL holds: the filters, and the entry whose dialog is open. */
export interface AuditSearch {
    filters: AuditFilters;
    /** The id of the entry to open, as the report email links it. */
    entry?: number;
}

/** A URL query, as `URLSearchParams` or as the router's `useSearchParams` gives it. */
export type SearchInput =
    URLSearchParams | Record<string, string | string[] | undefined>;

const RESULTS: readonly AuditResult[] = ['success', 'failure', 'denied'];
const REVIEWS: readonly AuditReviewFilter[] = [
    'none',
    'reported',
    'flagged',
    'acknowledged',
    'resolved',
];

// The same shapes the API accepts, so a hand-edited URL never makes a request it refuses
const UUID =
    /^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|0{8}-0{4}-0{4}-0{4}-0{12}|f{8}-f{4}-f{4}-f{4}-f{12})$/i;
const ACTION = /^([a-z_]+(\.[a-z_]+)+|([a-z_]+\.)+)$/;
const TIME =
    /^(\d{4})-(\d\d)-(\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;
const IPV4 =
    /^((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

/** Whether `value` is an ISO time on a day that exists. */
function isTime(value: string): boolean {
    const match = TIME.exec(value);
    if (match === null) return false;
    const [year, month, day] = [match[1], match[2], match[3]].map(Number);
    const date = new Date(Date.UTC(2000, month! - 1, day));
    date.setUTCFullYear(year!);
    return date.getUTCMonth() === month! - 1 && date.getUTCDate() === day;
}

function isIp(value: string): boolean {
    if (IPV4.test(value)) return true;
    // The URL parser checks IPv6, once nothing that could end the host is in it
    return /^[0-9a-f:.]+$/i.test(value) && URL.canParse(`http://[${value}]`);
}

/** The first value of `key`, or `undefined` without one. */
function read(input: SearchInput, key: string): string | undefined {
    if (input instanceof URLSearchParams) return input.get(key) ?? undefined;
    const value = input[key];
    return Array.isArray(value) ? value[0] : value;
}

/**
 * The filters and open entry of a URL query. Invalid values are dropped, and so are the
 * filters only a sudoer or root may use when `role` is neither.
 */
export function parseAuditSearch(
    input: SearchInput,
    role: AccountRole | undefined,
): AuditSearch {
    const filters: AuditFilters = {};
    const full = canReviewAudit(role);

    const user = read(input, 'user');
    if (full && user !== undefined && UUID.test(user)) filters.user = user;
    const action = read(input, 'action');
    if (action !== undefined && ACTION.test(action)) filters.action = action;
    const result = RESULTS.find((value) => value === read(input, 'result'));
    if (result) filters.result = result;
    for (const key of ['from', 'to'] as const) {
        const value = read(input, key);
        if (value !== undefined && isTime(value)) filters[key] = value;
    }
    const ip = read(input, 'ip');
    if (full && ip !== undefined && isIp(ip)) filters.ip = ip;
    const review = REVIEWS.find((value) => value === read(input, 'review'));
    if (review) filters.review = review;

    const id = read(input, 'entry');
    const entry =
        id !== undefined && /^[1-9][0-9]*$/.test(id) ? Number(id) : undefined;
    return entry !== undefined && Number.isSafeInteger(entry)
        ? { filters, entry }
        : { filters };
}

/**
 * A search as URL query values. Every key is there, `undefined` when it's off, so passing the
 * result to the router's `setSearchParams` also clears what was set before.
 */
export function auditSearchParams({
    filters,
    entry,
}: AuditSearch): Record<keyof AuditFilters | 'entry', string | undefined> {
    return {
        user: filters.user,
        action: filters.action,
        result: filters.result,
        from: filters.from,
        to: filters.to,
        ip: filters.ip,
        review: filters.review,
        entry: entry === undefined ? undefined : String(entry),
    };
}
