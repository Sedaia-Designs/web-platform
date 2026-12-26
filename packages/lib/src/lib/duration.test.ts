import { describe, expect, test } from 'vitest';
import { Duration, TimeUnit } from './duration.js';

describe('Duration', () => {
    test('converts down to smaller units', () => {
        const day = new Duration(1, TimeUnit.DAY);
        expect(day.toHours()).toBe(24);
        expect(day.toMinute()).toBe(1440);
        expect(day.toSeconds()).toBe(86_400);
        expect(day.toMillis()).toBe(86_400_000);
    });

    test('converts up to larger units', () => {
        expect(new Duration(90, TimeUnit.MINUTE).toHours()).toBe(1.5);
        expect(new Duration(14, TimeUnit.DAY).toWeeks()).toBe(2);
    });

    test('returns the value unchanged in its own unit', () => {
        expect(new Duration(3, TimeUnit.WEEK).toWeeks()).toBe(3);
    });

    test('uses the average Gregorian year for months and years', () => {
        expect(new Duration(1, TimeUnit.YEAR).toDays()).toBeCloseTo(365.2425);
        expect(new Duration(1, TimeUnit.MONTH).toDays()).toBeCloseTo(
            365.2425 / 12,
        );
        expect(new Duration(12, TimeUnit.MONTH).toYears()).toBeCloseTo(1);
    });
});
