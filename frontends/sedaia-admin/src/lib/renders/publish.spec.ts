import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publishDateProblem } from './publish';

describe('publishDateProblem', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        // Midday, so today is 2026-06-15 in every time zone the tests run in
        vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('has no problem when the publish is not scheduled', () => {
        expect(publishDateProblem(false, '')).toBeUndefined();
        expect(publishDateProblem(false, '2020-01-01')).toBeUndefined();
    });

    it('asks for a date when a scheduled publish has none', () => {
        expect(publishDateProblem(true, '')).toBe(
            'Choose a date to schedule the publish for.',
        );
    });

    it('refuses a date in the past', () => {
        expect(publishDateProblem(true, '2026-06-14')).toBe(
            "A scheduled publish date can't be in the past.",
        );
    });

    it('accepts today and later dates', () => {
        expect(publishDateProblem(true, '2026-06-15')).toBeUndefined();
        expect(publishDateProblem(true, '2026-12-01')).toBeUndefined();
    });
});
