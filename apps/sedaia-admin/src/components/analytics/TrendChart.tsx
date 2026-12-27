import {
    createMemo,
    createSignal,
    createUniqueId,
    For,
    onSettled,
    Show,
} from 'solid-js';
import { formatDay, formatDayLong, niceScale } from '~/lib/analytics';

/** One line of a {@link TrendChart}: a value per day, `null` where there is none. */
export interface TrendSeries {
    name: string;
    /** Its categorical colour slot (`--series-1`, `--series-2`), fixed per series, not per rank. */
    slot: 1 | 2;
    values: (number | null)[];
}

const HEIGHT = 220;
const MARGIN = { top: 12, right: 16, bottom: 28, left: 56 };
/** The width drawn before the container has been measured, and in tests. */
const FALLBACK_WIDTH = 640;

/** `values` as SVG path data over `x` and `y`, lifting the pen across `null` gaps. */
function linePath(
    values: (number | null)[],
    x: (index: number) => number,
    y: (value: number) => number,
): string {
    let path = '';
    let drawing = false;
    values.forEach((value, index) => {
        if (value === null) {
            drawing = false;
            return;
        }
        path += `${drawing ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
        drawing = true;
    });
    return path;
}

/**
 * A line chart of daily figures on one zero-based axis. A single series gets a soft area wash;
 * two get a legend. A crosshair snaps to the nearest day under the pointer and the arrow keys
 * move it, with every series' value in the tooltip, and **Show as table** lists every value, so
 * nothing is only reachable by hovering.
 */
export default function TrendChart(props: {
    /** What the chart shows; its accessible name and the table's caption. */
    label: string;
    days: string[];
    series: TrendSeries[];
    format: (value: number) => string;
}) {
    const id = createUniqueId();
    const [width, setWidth] = createSignal(FALLBACK_WIDTH);
    const [active, setActive] = createSignal<number | null>(null);
    let frame: HTMLDivElement | undefined;

    onSettled(() => {
        if (!frame || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(([entry]) => {
            if (entry) setWidth(Math.max(240, entry.contentRect.width));
        });
        observer.observe(frame);
        return () => observer.disconnect();
    });

    const geometry = createMemo(() => {
        const count = props.days.length;
        const scale = niceScale(
            props.series.flatMap((series) => series.values),
        );
        const plotWidth = width() - MARGIN.left - MARGIN.right;
        const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
        const step = count > 1 ? plotWidth / (count - 1) : 0;
        const x = (index: number) =>
            MARGIN.left + (count > 1 ? index * step : plotWidth / 2);
        const y = (value: number) =>
            MARGIN.top + plotHeight - (value / scale.max) * plotHeight;
        return { count, scale, plotWidth, plotHeight, step, x, y };
    });

    /** The day nearest a pointer `clientX` over the chart. */
    const nearest = (clientX: number, svg: SVGSVGElement) => {
        const { count, step } = geometry();
        if (count <= 1) return 0;
        const left = clientX - svg.getBoundingClientRect().left - MARGIN.left;
        return Math.min(count - 1, Math.max(0, Math.round(left / step)));
    };

    const onKeyDown = (event: KeyboardEvent) => {
        const last = geometry().count - 1;
        const current = active() ?? last;
        const next =
            event.key === 'ArrowLeft'
                ? current - 1
                : event.key === 'ArrowRight'
                  ? current + 1
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? last
                      : null;
        if (next === null) return;
        event.preventDefault();
        setActive(Math.min(last, Math.max(0, next)));
    };

    /** Where each series ends, for its end dot. */
    const lastIndex = (values: (number | null)[]) =>
        values.findLastIndex((value) => value !== null);

    const tooltipLeft = () => {
        const index = active();
        if (index === null) return 0;
        // Kept inside the chart: flipped to the left of the crosshair past the middle
        return geometry().x(index);
    };

    return (
        <figure class={'trend-chart'}>
            <div class={'trend-chart-frame'} ref={(el) => (frame = el)}>
                <svg
                    width={width()}
                    height={HEIGHT}
                    role={'img'}
                    tabindex={0}
                    aria-label={`${props.label}. Use the arrow keys to read each day.`}
                    aria-describedby={`${id}-readout`}
                    onPointerMove={(event) =>
                        setActive(nearest(event.clientX, event.currentTarget))
                    }
                    onPointerLeave={() => setActive(null)}
                    onFocus={() => setActive(geometry().count - 1)}
                    onBlur={() => setActive(null)}
                    onKeyDown={onKeyDown}
                >
                    {/* Gridlines and y ticks */}
                    <For each={geometry().scale.ticks}>
                        {(tick) => (
                            <g class={'trend-grid'}>
                                <line
                                    x1={MARGIN.left}
                                    x2={MARGIN.left + geometry().plotWidth}
                                    y1={geometry().y(tick)}
                                    y2={geometry().y(tick)}
                                />
                                <text
                                    x={MARGIN.left - 8}
                                    y={geometry().y(tick)}
                                    text-anchor={'end'}
                                    dominant-baseline={'middle'}
                                >
                                    {props.format(tick)}
                                </text>
                            </g>
                        )}
                    </For>

                    {/* First, middle and last day */}
                    <For
                        each={[
                            ...new Set([
                                0,
                                Math.floor((geometry().count - 1) / 2),
                                geometry().count - 1,
                            ]),
                        ].filter((index) => index >= 0)}
                    >
                        {(index) => (
                            <text
                                class={'trend-axis'}
                                x={geometry().x(index)}
                                y={HEIGHT - 8}
                                text-anchor={
                                    index === 0
                                        ? 'start'
                                        : index === geometry().count - 1
                                          ? 'end'
                                          : 'middle'
                                }
                            >
                                {formatDay(props.days[index] ?? '')}
                            </text>
                        )}
                    </For>

                    <Show when={props.series.length === 1 && props.series[0]}>
                        {(series) => (
                            <path
                                class={`trend-area series-${series().slot}`}
                                d={(() => {
                                    const { x, y, count } = geometry();
                                    const line = linePath(
                                        series().values,
                                        x,
                                        y,
                                    );
                                    const first = series().values.findIndex(
                                        (value) => value !== null,
                                    );
                                    const end = lastIndex(series().values);
                                    if (!line || first < 0 || count < 2)
                                        return '';
                                    // Only under an unbroken line; gaps would close the shape wrongly
                                    if (
                                        series()
                                            .values.slice(first, end + 1)
                                            .includes(null)
                                    )
                                        return '';
                                    const base = y(0).toFixed(1);
                                    return `${line}L${x(end).toFixed(1)},${base}L${x(first).toFixed(1)},${base}Z`;
                                })()}
                            />
                        )}
                    </Show>

                    <For each={props.series}>
                        {(series) => (
                            <g class={`trend-series series-${series.slot}`}>
                                <path
                                    class={'trend-line'}
                                    d={linePath(
                                        series.values,
                                        geometry().x,
                                        geometry().y,
                                    )}
                                />
                                <Show
                                    when={
                                        active() === null &&
                                        lastIndex(series.values) >= 0
                                    }
                                >
                                    <circle
                                        class={'trend-dot'}
                                        cx={geometry().x(
                                            lastIndex(series.values),
                                        )}
                                        cy={geometry().y(
                                            series.values[
                                                lastIndex(series.values)
                                            ] ?? 0,
                                        )}
                                        r={4}
                                    />
                                </Show>
                            </g>
                        )}
                    </For>

                    <Show when={active() !== null}>
                        <line
                            class={'trend-crosshair'}
                            x1={geometry().x(active()!)}
                            x2={geometry().x(active()!)}
                            y1={MARGIN.top}
                            y2={MARGIN.top + geometry().plotHeight}
                        />
                        <For each={props.series}>
                            {(series) => (
                                <Show when={series.values[active()!] != null}>
                                    <circle
                                        class={`trend-dot series-${series.slot}`}
                                        cx={geometry().x(active()!)}
                                        cy={geometry().y(
                                            series.values[active()!]!,
                                        )}
                                        r={4}
                                    />
                                </Show>
                            )}
                        </For>
                    </Show>
                </svg>

                <div
                    id={`${id}-readout`}
                    class={{
                        'trend-tooltip': true,
                        flipped: tooltipLeft() > width() / 2,
                    }}
                    role={'status'}
                    hidden={active() === null}
                    style={{ left: `${tooltipLeft()}px` }}
                >
                    <Show when={active() !== null}>
                        <p class={'trend-tooltip-day'}>
                            {formatDayLong(props.days[active()!] ?? '')}
                        </p>
                        <For each={props.series}>
                            {(series) => (
                                <p class={'trend-tooltip-row'}>
                                    <span
                                        class={`line-key series-${series.slot}`}
                                        aria-hidden={'true'}
                                    />
                                    <strong>
                                        {series.values[active()!] == null
                                            ? 'No data'
                                            : props.format(
                                                  series.values[active()!]!,
                                              )}
                                    </strong>
                                    <span>{series.name}</span>
                                </p>
                            )}
                        </For>
                    </Show>
                </div>
            </div>

            <Show when={props.series.length > 1}>
                <ul class={'trend-legend'}>
                    <For each={props.series}>
                        {(series) => (
                            <li>
                                <span
                                    class={`line-key series-${series.slot}`}
                                    aria-hidden={'true'}
                                />
                                {series.name}
                            </li>
                        )}
                    </For>
                </ul>
            </Show>

            <details class={'chart-table'}>
                <summary>Show as table</summary>
                <div class={'chart-table-scroll'}>
                    <table>
                        <caption>{props.label}</caption>
                        <thead>
                            <tr>
                                <th scope={'col'}>Day</th>
                                <For each={props.series}>
                                    {(series) => (
                                        <th scope={'col'}>{series.name}</th>
                                    )}
                                </For>
                            </tr>
                        </thead>
                        <tbody>
                            <For each={props.days}>
                                {(day, index) => (
                                    <tr>
                                        <th scope={'row'}>
                                            {formatDayLong(day)}
                                        </th>
                                        <For each={props.series}>
                                            {(series) => (
                                                <td>
                                                    {series.values[index()] ==
                                                    null
                                                        ? '–'
                                                        : props.format(
                                                              series.values[
                                                                  index()
                                                              ]!,
                                                          )}
                                                </td>
                                            )}
                                        </For>
                                    </tr>
                                )}
                            </For>
                        </tbody>
                    </table>
                </div>
            </details>
        </figure>
    );
}
