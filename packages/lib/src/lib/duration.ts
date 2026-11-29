/* eslint-disable no-unused-vars -- the core rule counts enum members as unused variables */
export enum TimeUnit {
    MILLISECOND,
    SECOND,
    MINUTE,
    HOUR,
    DAY,
    WEEK,
    MONTH,
    YEAR,
}
/* eslint-enable no-unused-vars */

const DAYS_PER_YEAR = 365.2425;
const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;

/**
 * Represents a duration as a numeric value paired with a time unit.
 *
 * Provides conversion operations for expressing the duration in milliseconds,
 * seconds, minutes, hours, days, weeks, months, or years. Conversions use fixed
 * unit multipliers, including the configured average number of days per month.
 *
 * @param value The numeric duration amount.
 * @param unit The unit in which the duration amount is expressed.
 */
export class Duration {
    private value: number;
    private unit: TimeUnit;
    private modifiers = [1000, 60, 60, 24, 7, DAYS_PER_MONTH / 7, 12];

    constructor(value: number, unit: TimeUnit) {
        this.value = value;
        this.unit = unit;
    }

    private convert(outputUnit: TimeUnit) {
        let newValue = this.value;
        for (let i = outputUnit; i < this.unit; i++)
            newValue *= this.modifiers[i];
        for (let i = this.unit; i < outputUnit; i++)
            newValue /= this.modifiers[i];
        return newValue;
    }

    toMillis() {
        return this.convert(TimeUnit.MILLISECOND);
    }

    toSeconds() {
        return this.convert(TimeUnit.SECOND);
    }

    toMinute() {
        return this.convert(TimeUnit.MINUTE);
    }

    toHours() {
        return this.convert(TimeUnit.HOUR);
    }

    toDays() {
        return this.convert(TimeUnit.DAY);
    }

    toWeeks() {
        return this.convert(TimeUnit.WEEK);
    }

    toMonths() {
        return this.convert(TimeUnit.MONTH);
    }

    toYears() {
        return this.convert(TimeUnit.YEAR);
    }
}
