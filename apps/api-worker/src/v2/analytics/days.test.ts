import { describe, expect, it } from 'vitest';
import { addDays, daySpan, eachDay, isDay, rollupRange } from './days.ts';

describe('days', () => {
    it('checks real dates only', () => {
        expect(isDay('2026-12-26')).toBe(true);
        expect(isDay('2026-02-30')).toBe(false);
        expect(isDay('2026-1-01')).toBe(false);
        expect(isDay("2026-12-26' OR 1=1")).toBe(false);
    });

    it('moves across months and years', () => {
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
        expect(daySpan('2026-12-01', '2026-12-31')).toBe(31);
        expect(eachDay('2026-12-30', '2027-01-01')).toEqual([
            '2026-12-30',
            '2026-12-31',
            '2027-01-01',
        ]);
    });
});

describe('rollupRange', () => {
    const today = '2026-12-26';
    const limits = { retentionDays: 30, maxDaysPerRun: 7 };

    it('starts as far back as the source keeps with nothing rolled up', () => {
        expect(rollupRange(null, today, limits)).toEqual({
            from: '2026-11-27',
            to: '2026-12-03',
        });
    });

    it('covers yesterday and today once caught up', () => {
        expect(rollupRange(today, today, limits)).toEqual({
            from: '2026-12-25',
            to: today,
        });
        expect(rollupRange('2026-12-25', today, limits)).toEqual({
            from: '2026-12-25',
            to: today,
        });
    });

    it('fills a gap from the last day rolled up, a run at a time', () => {
        expect(rollupRange('2026-12-10', today, limits)).toEqual({
            from: '2026-12-10',
            to: '2026-12-16',
        });
    });

    it('never reaches past what the source keeps', () => {
        expect(rollupRange('2026-01-01', today, limits).from).toBe(
            '2026-11-27',
        );
    });
});
