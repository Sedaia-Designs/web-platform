import { describe, expect, it } from 'vitest';
import type { AnalyticsStorageResponse } from '@sedaia/types/api/v2/responses';
import { storageSeries, storageTotal } from './figures';
import { formatBytes, formatCount, formatDay } from './format';
import {
    analyticsSearchParams,
    eachDay,
    parseAnalyticsSearch,
    presetRange,
} from './range';
import { niceScale } from './scale';

describe('range', () => {
    const now = new Date('2026-12-26T23:30:00Z');

    it('ends a preset today, in UTC', () => {
        expect(presetRange(7, now)).toEqual({
            from: '2026-12-20',
            to: '2026-12-26',
        });
        expect(eachDay(presetRange(7, now))).toHaveLength(7);
    });

    it('reads the URL, ignoring values the page does not offer', () => {
        expect(parseAnalyticsSearch({})).toEqual({
            range: 30,
            site: undefined,
        });
        expect(parseAnalyticsSearch({ range: '90', site: 'docs' })).toEqual({
            range: 90,
            site: 'docs',
        });
        expect(
            parseAnalyticsSearch({ range: '12', site: 'Not A Site' }),
        ).toEqual({
            range: 30,
            site: undefined,
        });
    });

    it('leaves the defaults out of the URL', () => {
        expect(analyticsSearchParams({ range: 30 })).toEqual({
            range: undefined,
            site: undefined,
        });
        expect(analyticsSearchParams({ range: 365, site: 'business' })).toEqual(
            {
                range: '365',
                site: 'business',
            },
        );
    });
});

describe('format', () => {
    it('writes counts in full below 10,000 and compact above', () => {
        expect(formatCount(1284)).toBe('1,284');
        expect(formatCount(12_900)).toBe('12.9K');
        expect(formatCount(4_200_000)).toBe('4.2M');
    });

    it('writes sizes in decimal units', () => {
        expect(formatBytes(512)).toBe('512 B');
        expect(formatBytes(3_400_000)).toBe('3.4 MB');
        expect(formatBytes(12_000_000_000)).toBe('12 GB');
    });

    it('writes UTC days without a time zone shift', () => {
        expect(formatDay('2026-12-26')).toBe('Dec 26');
    });
});

describe('niceScale', () => {
    it('rounds the axis up to clean steps from zero', () => {
        expect(niceScale([3, 17, 9])).toEqual({
            max: 20,
            ticks: [0, 5, 10, 15, 20],
        });
        expect(niceScale([1200])).toEqual({
            max: 1500,
            ticks: [0, 500, 1000, 1500],
        });
    });

    it('gives an empty chart an axis', () => {
        expect(niceScale([null, 0])).toEqual({ max: 1, ticks: [0, 1] });
    });

    it('keeps float ticks clean', () => {
        expect(niceScale([0.3]).ticks).toEqual([0, 0.1, 0.2, 0.3]);
    });
});

describe('storage', () => {
    const reading = (day: string, bucket: string, bytes: number) => ({
        day,
        bucket,
        payloadBytes: bytes,
        metadataBytes: 0,
        objects: 1,
    });
    const storage: AnalyticsStorageResponse = {
        from: '2026-12-24',
        to: '2026-12-27',
        updatedAt: null,
        daily: [
            reading('2026-12-24', 'assets', 100),
            reading('2026-12-24', 'backups', 50),
            // backups has no reading on the 26th
            reading('2026-12-26', 'assets', 120),
        ],
        latest: [
            reading('2026-12-26', 'assets', 120),
            reading('2026-12-24', 'backups', 50),
        ],
    };

    it('adds buckets up per day, carrying a missing bucket forward', () => {
        expect(
            storageSeries(storage, { from: '2026-12-24', to: '2026-12-27' }),
        ).toEqual([150, null, 170, null]);
    });

    it('totals the latest readings', () => {
        expect(storageTotal(storage)).toEqual({ bytes: 170, objects: 2 });
    });
});
