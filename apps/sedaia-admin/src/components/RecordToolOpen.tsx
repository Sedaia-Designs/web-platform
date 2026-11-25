import { createCookie, readCookie } from '@sedaia/cookies';
import { MAX_HISTORY_LENGTH, ToolHistory, ToolRecord } from '~/types';

const COOKIE_NAME = 'toolRecord';

/**
 * Stores the last [MAX_RECORD_LENGTH] tools used and returns the latest
 * @param pageInfo
 * @constructor
 */
export function recordToolOpen(pageInfo: ToolRecord) {
    const history = getToolHistory();

    history.record.push(pageInfo);
    if (history.record.length > MAX_HISTORY_LENGTH) {
        return history.record.slice(1, 3);
    }

    createCookie({ name: COOKIE_NAME, value: JSON.stringify(history.record) });

    return history.record;
}

/**
 * Retrieves the stored tool history from the tool record cookie.
 *
 * @return The parsed tool history, or a default history entry when no tool record cookie is found.
 */
export function getToolHistory(): ToolHistory {
    const toolRecordCookie = readCookie(COOKIE_NAME);

    if (toolRecordCookie === undefined)
        return { record: [{ name: 'No History', path: '' }] };

    return JSON.parse(toolRecordCookie);
}
