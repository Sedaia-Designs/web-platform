// The y-axis of the analytics charts: a clean maximum and round ticks from zero.

export interface Scale {
    /** The top of the axis, at or above the data's largest value. */
    max: number;
    /** The tick values from 0 to `max`. */
    ticks: number[];
}

/**
 * A zero-based axis over `values` with about `count` round steps (1, 2 or 5 × a power of ten).
 * With nothing above zero it answers 0 to 1, so an empty chart still has an axis.
 */
export function niceScale(values: (number | null)[], count = 4): Scale {
    const largest = Math.max(0, ...values.map((value) => value ?? 0));
    if (largest === 0) return { max: 1, ticks: [0, 1] };

    const rough = largest / count;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const step =
        [1, 2, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ??
        10 * magnitude;
    const max = Math.ceil(largest / step) * step;
    const ticks: number[] = [];
    // Rounded, so float steps such as 0.1 don't print as 0.30000000000000004
    for (let tick = 0; tick <= max + step / 2; tick += step)
        ticks.push(Number(tick.toPrecision(12)));
    return { max, ticks };
}
