import type { ToolRecord } from '~/types';

/** How many recently used tools the navigation shelf lists. */
export const MAX_HISTORY_LENGTH = 3;

/**
 * The localStorage key holding a user's tool history. Keyed per user, so a different admin
 * signing in on the same browser never sees someone else's recent tools.
 */
export function toolHistoryKey(username: string): string {
    return `sedaia-admin:tool-history:${username}`;
}

function isToolRecord(value: unknown): value is ToolRecord {
    if (typeof value !== 'object' || value === null) return false;
    const record = value as Record<string, unknown>;
    return typeof record.name === 'string' && typeof record.path === 'string';
}

/**
 * Reads a stored tool history, newest first. Anything that isn't a list of tool records
 * (a missing entry, malformed JSON, an older format) reads as an empty history.
 */
export function parseToolHistory(raw: string | null): ToolRecord[] {
    if (raw === null) return [];
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isToolRecord).slice(0, MAX_HISTORY_LENGTH);
}

/**
 * Puts `tool` at the front of the history. Re-opening a tool already listed moves it to the
 * front instead of listing it twice, and the oldest entries past the limit drop off.
 */
export function addToolRecord(
    history: readonly ToolRecord[],
    tool: ToolRecord,
): ToolRecord[] {
    return [tool, ...history.filter((t) => t.path !== tool.path)].slice(
        0,
        MAX_HISTORY_LENGTH,
    );
}
