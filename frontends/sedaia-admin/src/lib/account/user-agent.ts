// A short, readable name for a session's device from its user agent. Only a hint for the user
// to recognise their own sessions: user agents are easy to change, so nothing relies on it.

/** Browsers, most specific first: Edge and Opera also say Chrome, and Chrome also says Safari. */
const BROWSERS: [RegExp, string][] = [
    [/\bEdg(e|A|iOS)?\//, 'Edge'],
    [/\b(OPR|Opera)\//, 'Opera'],
    [/\b(Firefox|FxiOS)\//, 'Firefox'],
    [/\b(Chrome|CriOS|Chromium)\//, 'Chrome'],
    [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];

/** Systems, most specific first: iPadOS and iOS say "like Mac OS X", Android says Linux. */
const SYSTEMS: [RegExp, string][] = [
    [/\biPad\b/, 'iPadOS'],
    [/\b(iPhone|iPod)\b/, 'iOS'],
    [/\bAndroid\b/, 'Android'],
    [/\bCrOS\b/, 'ChromeOS'],
    [/\bMac OS X\b|\bMacintosh\b/, 'macOS'],
    [/\bWindows\b/, 'Windows'],
    [/\bLinux\b/, 'Linux'],
];

function first(table: [RegExp, string][], userAgent: string) {
    return table.find(([pattern]) => pattern.test(userAgent))?.[1];
}

/**
 * Names a session's browser and system from its user agent, such as "Firefox on macOS". Answers
 * "Unknown device" when the session sent none, and as much as it can tell otherwise.
 */
export function describeUserAgent(userAgent: string | null): string {
    if (userAgent === null || userAgent.trim() === '') return 'Unknown device';
    const browser = first(BROWSERS, userAgent);
    const system = first(SYSTEMS, userAgent);
    if (browser && system) return `${browser} on ${system}`;
    return browser ?? system ?? 'Unknown browser';
}
