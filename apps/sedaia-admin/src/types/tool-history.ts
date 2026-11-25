/** How many recently used tools the navigation shelf lists. */
export const MAX_HISTORY_LENGTH = 3;

/**
 * The record containing the metadata of the used tool
 */
export type ToolRecord = {
    name: string;
    path: string;
};
