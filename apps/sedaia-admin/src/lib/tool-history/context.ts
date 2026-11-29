import {
    createContext,
    createMemo,
    createSignal,
    onSettled,
    useContext,
} from 'solid-js';
import type { ToolRecord } from '~/types';
import { addToolRecord, parseToolHistory, toolHistoryKey } from './history';

/** The signed-in user's recently used tools, shared with the navigation shelf. */
export interface ToolHistoryState {
    /** The recent tools, newest first. Empty until a tool is opened. */
    history: () => ToolRecord[];
    /** Puts a tool at the front of the history. Call it from an event handler or `onSettled`. */
    record(tool: ToolRecord): void;
    /** Forgets the history, in this tab and every other one. */
    clear(): void;
}

/** localStorage, or `undefined` where it is missing or blocked (some private browsing modes). */
function defaultStorage(): Storage | undefined {
    try {
        return typeof localStorage === 'undefined' ? undefined : localStorage;
    } catch {
        return undefined;
    }
}

/**
 * Creates the tool history for the protected layout, kept in localStorage under the user's key.
 * Storage is the source of truth: each change reads it first, so tabs writing in turn don't
 * overwrite each other, and other tabs' changes arrive through the `storage` event.
 *
 * @param username The signed-in user, whose history this is.
 * @param storage Where the history is kept; replaced in specs.
 */
export function createToolHistory(
    username: () => string,
    storage: Storage | undefined = defaultStorage(),
): ToolHistoryState {
    const key = createMemo(() => toolHistoryKey(username()));

    function read(): ToolRecord[] {
        try {
            return parseToolHistory(storage?.getItem(key()) ?? null);
        } catch {
            return [];
        }
    }

    const [history, setHistory] = createSignal<ToolRecord[]>(() => read());

    onSettled(() => {
        function onStorage(event: StorageEvent) {
            // A null key means another tab cleared the whole storage area
            if (event.key === key() || event.key === null) {
                setHistory(() => read());
            }
        }
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    });

    return {
        history,
        record(tool) {
            const next = addToolRecord(read(), tool);
            try {
                storage?.setItem(key(), JSON.stringify(next));
            } catch {
                // Storage full or blocked: keep the history for this tab only
            }
            setHistory(() => next);
        },
        clear() {
            try {
                storage?.removeItem(key());
            } catch {
                // Nothing stored to forget
            }
            setHistory(() => []);
        },
    };
}

/** Provided by the protected layout, so it is only available to signed-in pages. */
export const ToolHistoryContext = createContext<ToolHistoryState>();

/** Records the current page as a used tool once it has rendered. */
export function useRecordTool(tool: ToolRecord): void {
    const toolHistory = useContext(ToolHistoryContext);
    onSettled(() => toolHistory.record(tool));
}
