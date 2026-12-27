import type { Client } from 'pg';
import { transaction } from '~/v2/admin/lib/sql.ts';
import type { DayRange } from './days.ts';
import type {
    EventDayRow,
    HostDayRow,
    PageDayRow,
    StorageDayRow,
} from './sources.ts';

/** The rollup tables in `016_admin_panel.sql`. */
export type RollupTable =
    | 'analytics_events_daily'
    | 'analytics_hosts_daily'
    | 'analytics_pages_daily'
    | 'analytics_storage_daily';

/** The newest day `table` has rows for, or `null` when it has none. */
export async function lastRolledDay(
    db: Client,
    table: RollupTable,
): Promise<string | null> {
    // A fixed table name from the union above, never from a request
    const { rows } = await db.query<{ day: string | null }>(
        `SELECT max(day)::text AS day FROM admin.${table}`,
    );
    return rows[0]?.day ?? null;
}

/** Replaces the event totals of every day in `range` with `rows`. */
export async function replaceEventDays(
    db: Client,
    { from, to }: DayRange,
    rows: EventDayRow[],
): Promise<void> {
    await transaction(db, async () => {
        await db.query({
            text: 'DELETE FROM admin.analytics_events_daily WHERE day BETWEEN $1 AND $2',
            values: [from, to],
        });
        if (rows.length === 0) return;
        await db.query({
            text: `INSERT INTO admin.analytics_events_daily (day, site, name, label, events, value)
                   SELECT * FROM unnest($1::date[], $2::text[], $3::text[], $4::text[],
                                        $5::bigint[], $6::float8[])`,
            values: [
                rows.map((row) => row.day),
                rows.map((row) => row.site),
                rows.map((row) => row.name),
                rows.map((row) => row.label),
                rows.map((row) => row.events),
                rows.map((row) => row.value),
            ],
        });
    });
}

/** Replaces one day's host and path traffic. */
export async function replacePageDay(
    db: Client,
    day: string,
    { hosts, pages }: { hosts: HostDayRow[]; pages: PageDayRow[] },
): Promise<void> {
    await transaction(db, async () => {
        await db.query({
            text: 'DELETE FROM admin.analytics_hosts_daily WHERE day = $1',
            values: [day],
        });
        await db.query({
            text: 'DELETE FROM admin.analytics_pages_daily WHERE day = $1',
            values: [day],
        });
        if (hosts.length > 0)
            await db.query({
                text: `INSERT INTO admin.analytics_hosts_daily (day, host, views, visits)
                       SELECT * FROM unnest($1::date[], $2::text[], $3::bigint[], $4::bigint[])`,
                values: [
                    hosts.map((row) => row.day),
                    hosts.map((row) => row.host),
                    hosts.map((row) => row.views),
                    hosts.map((row) => row.visits),
                ],
            });
        if (pages.length > 0)
            await db.query({
                text: `INSERT INTO admin.analytics_pages_daily (day, host, path, views, visits)
                       SELECT * FROM unnest($1::date[], $2::text[], $3::text[], $4::bigint[],
                                            $5::bigint[])`,
                values: [
                    pages.map((row) => row.day),
                    pages.map((row) => row.host),
                    pages.map((row) => row.path),
                    pages.map((row) => row.views),
                    pages.map((row) => row.visits),
                ],
            });
    });
}

/**
 * Stores each bucket's reading for its day, replacing an earlier one. Days without a reading
 * keep what they had, since R2's figures can arrive late.
 */
export async function upsertStorageDays(
    db: Client,
    rows: StorageDayRow[],
): Promise<void> {
    if (rows.length === 0) return;
    await db.query({
        text: `INSERT INTO admin.analytics_storage_daily
                   (day, bucket, payload_bytes, metadata_bytes, objects)
               SELECT * FROM unnest($1::date[], $2::text[], $3::bigint[], $4::bigint[],
                                    $5::bigint[])
               ON CONFLICT (day, bucket) DO UPDATE
                   SET payload_bytes = excluded.payload_bytes,
                       metadata_bytes = excluded.metadata_bytes,
                       objects = excluded.objects,
                       updated_at = now()`,
        values: [
            rows.map((row) => row.day),
            rows.map((row) => row.bucket),
            rows.map((row) => row.payloadBytes),
            rows.map((row) => row.metadataBytes),
            rows.map((row) => row.objects),
        ],
    });
}
