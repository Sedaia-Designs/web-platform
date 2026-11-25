import { afterEach, describe, expect, it } from 'vitest';
import { createRoot, createSignal, flush } from 'solid-js';
import type { ToolRecord } from '~/types';
import { createToolHistory } from './context';
import { addToolRecord, parseToolHistory, toolHistoryKey } from './history';

const users: ToolRecord = { name: 'Users', path: '/users' };
const renders: ToolRecord = { name: 'Renders', path: '/renders' };
const catalog: ToolRecord = { name: 'Catalog', path: '/catalog' };
const releases: ToolRecord = { name: 'Releases', path: '/releases' };

describe('parseToolHistory', () => {
    it('reads a missing entry as an empty history', () => {
        expect(parseToolHistory(null)).toEqual([]);
    });

    it('reads malformed JSON or a non-list as an empty history', () => {
        expect(parseToolHistory('{not json')).toEqual([]);
        expect(parseToolHistory('{"record":[]}')).toEqual([]);
    });

    it('drops entries that are not tool records', () => {
        expect(
            parseToolHistory(JSON.stringify([users, { name: 1 }, 'x', null])),
        ).toEqual([users]);
    });

    it('keeps no more than the limit', () => {
        expect(
            parseToolHistory(
                JSON.stringify([users, renders, catalog, releases]),
            ),
        ).toEqual([users, renders, catalog]);
    });
});

describe('addToolRecord', () => {
    it('puts the tool first', () => {
        expect(addToolRecord([users], renders)).toEqual([renders, users]);
    });

    it('moves a tool already listed to the front instead of repeating it', () => {
        expect(addToolRecord([renders, users, catalog], users)).toEqual([
            users,
            renders,
            catalog,
        ]);
    });

    it('drops the oldest tool past the limit', () => {
        expect(addToolRecord([catalog, renders, users], releases)).toEqual([
            releases,
            catalog,
            renders,
        ]);
    });
});

describe('createToolHistory', () => {
    afterEach(() => {
        localStorage.clear();
    });

    function setup(username = 'sakura') {
        return createRoot((dispose) => {
            const [user, setUser] = createSignal(username);
            const state = createToolHistory(user, localStorage);
            return { state, setUser, dispose };
        });
    }

    it('starts empty, without storing a placeholder', () => {
        const { state, dispose } = setup();
        expect(state.history()).toEqual([]);
        expect(localStorage.getItem(toolHistoryKey('sakura'))).toBeNull();
        dispose();
    });

    it('records tools newest first and stores them', () => {
        const { state, dispose } = setup();
        state.record(users);
        state.record(renders);
        flush();
        expect(state.history()).toEqual([renders, users]);
        expect(
            parseToolHistory(localStorage.getItem(toolHistoryKey('sakura'))),
        ).toEqual([renders, users]);
        dispose();
    });

    it('keeps recording past the limit', () => {
        const { state, dispose } = setup();
        for (const tool of [users, renders, catalog, releases])
            state.record(tool);
        flush();
        expect(state.history()).toEqual([releases, catalog, renders]);
        dispose();
    });

    it('loads what an earlier visit stored', () => {
        localStorage.setItem(
            toolHistoryKey('sakura'),
            JSON.stringify([catalog]),
        );
        const { state, dispose } = setup();
        expect(state.history()).toEqual([catalog]);
        dispose();
    });

    it('keeps each user’s history separate', () => {
        localStorage.setItem(
            toolHistoryKey('other'),
            JSON.stringify([catalog]),
        );
        const { state, dispose } = setup();
        expect(state.history()).toEqual([]);
        dispose();
    });

    it('clears the stored history', () => {
        const { state, dispose } = setup();
        state.record(users);
        state.clear();
        flush();
        expect(state.history()).toEqual([]);
        expect(localStorage.getItem(toolHistoryKey('sakura'))).toBeNull();
        dispose();
    });
});
