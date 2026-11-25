export const MAX_HISTORY_LENGTH = 3;

/**
 * Stores a list of the last used tools, stored in reverse order. Latest tool is always the last index.
 */
export type ToolHistory = {
    record: ToolRecord[];
};

/**
 * The record containing the metadata of the used tool
 */
export type ToolRecord = {
    name: string;
    path: string;
};
