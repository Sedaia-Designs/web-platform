import {
    createMemo,
    createSignal,
    createUniqueId,
    Errored,
    For,
    Loading,
    Show,
} from 'solid-js';
import type { AuditResult } from '@sedaia/types/database';
import { listUsers } from '~/api';
import {
    ACTION_NAMES,
    actionLabel,
    auditSearchParams,
    parseAuditSearch,
    reviewLabel,
    type AuditFilters,
    type AuditReviewFilter,
} from '~/lib/audit';
import { localDate } from '~/lib/dates';

const RESULTS: AuditResult[] = ['success', 'failure', 'denied'];
const REVIEWS: AuditReviewFilter[] = [
    'none',
    'reported',
    'flagged',
    'acknowledged',
    'resolved',
];

/** The actions grouped by their first segment, which is also the prefix that filters them. */
const ACTION_GROUPS = [
    ...Map.groupBy(ACTION_NAMES, (name) => name.slice(0, name.indexOf('.'))),
];

const GROUP_NAMES: Record<string, string> = {
    account: 'Account',
    api_key: 'CI keys',
    audit: 'Audit log',
    auth: 'Sign-in',
    catalog: 'Catalog',
    release: 'Releases',
    release_build: 'Builds',
    release_label: 'Release labels',
    release_listing: 'Marketplace listings',
    release_project: 'Projects',
    render: 'Renders',
    session: 'Sessions',
    storage: 'Storage',
    users: 'User management',
};

/** The ISO time a local calendar day starts, `days` after the `YYYY-MM-DD` of `date`. */
function dayStart(date: string, days = 0): string {
    const [year, month, day] = date.split('-').map(Number);
    return new Date(year!, month! - 1, day! + days).toISOString();
}

/** The last day `to` lets through, as a date input's value; `to` itself is left out. */
function lastDay(to: string): string {
    return localDate(new Date(Date.parse(to) - 1).toISOString());
}

/** The account select, for sudoers. Without the list, the other filters still work. */
function UserFilter(props: {
    id: string;
    value: string | undefined;
    onChange: (value: string) => void;
}) {
    const users = createMemo(() => listUsers());

    return (
        <Errored fallback={<span class={'field-note'}>Unavailable</span>}>
            <Loading fallback={<span class={'field-note'}>Loading…</span>}>
                <select
                    id={props.id}
                    onChange={(e) => props.onChange(e.currentTarget.value)}
                >
                    <option value={''} selected={!props.value}>
                        Every account
                    </option>
                    <For each={users()}>
                        {(user) => (
                            <option
                                value={user.id}
                                selected={user.id === props.value}
                            >
                                {user.displayName} ({user.username})
                            </option>
                        )}
                    </For>
                </select>
            </Loading>
        </Errored>
    );
}

/** The list's filters; every change applies at once. Users have no account or IP filter. */
export default function AuditFilterBar(props: {
    filters: AuditFilters;
    /** Whether the reader is a sudoer or root. */
    full: boolean;
    /** Takes the URL values that changed, `undefined` for a filter turned off. */
    onChange: (changed: Record<string, string | undefined>) => void;
}) {
    const id = createUniqueId();
    const fieldId = (name: string) => `audit-${name}-${id}`;
    const [badIp, setBadIp] = createSignal(false);

    const set = (key: keyof AuditFilters, value: string | undefined) =>
        props.onChange({ [key]: value || undefined });

    // An action from a linked URL that the list doesn't offer
    const otherAction = () => {
        const action = props.filters.action;
        return action !== undefined &&
            !ACTION_NAMES.includes(action) &&
            !ACTION_GROUPS.some(([group]) => `${group}.` === action)
            ? action
            : undefined;
    };

    function onIp(value: string) {
        const ip = value.trim();
        const valid =
            ip === '' ||
            parseAuditSearch({ ip }, 'root').filters.ip !== undefined;
        setBadIp(!valid);
        if (valid) set('ip', ip);
    }

    return (
        <form
            class={'audit-filters'}
            role={'search'}
            aria-label={'Filter activity'}
            onSubmit={(e) => e.preventDefault()}
            onReset={(e) => {
                e.preventDefault();
                setBadIp(false);
                props.onChange(auditSearchParams({ filters: {} }));
            }}
        >
            <Show when={props.full}>
                <div class={'audit-filter'}>
                    <label for={fieldId('user')}>Account</label>
                    <UserFilter
                        id={fieldId('user')}
                        value={props.filters.user}
                        onChange={(value) => set('user', value)}
                    />
                </div>
            </Show>
            <div class={'audit-filter'}>
                <label for={fieldId('action')}>Action</label>
                <select
                    id={fieldId('action')}
                    onChange={(e) => set('action', e.currentTarget.value)}
                >
                    <option value={''} selected={!props.filters.action}>
                        Every action
                    </option>
                    <Show when={otherAction()}>
                        {(action) => (
                            <option value={action()} selected>
                                {actionLabel(action())}
                            </option>
                        )}
                    </Show>
                    <For each={ACTION_GROUPS}>
                        {([group, names]) => (
                            <optgroup label={GROUP_NAMES[group] ?? group}>
                                <option
                                    value={`${group}.`}
                                    selected={
                                        props.filters.action === `${group}.`
                                    }
                                >
                                    All: {GROUP_NAMES[group] ?? group}
                                </option>
                                <For each={names}>
                                    {(name) => (
                                        <option
                                            value={name}
                                            selected={
                                                props.filters.action === name
                                            }
                                        >
                                            {actionLabel(name)}
                                        </option>
                                    )}
                                </For>
                            </optgroup>
                        )}
                    </For>
                </select>
            </div>
            <div class={'audit-filter'}>
                <label for={fieldId('result')}>Result</label>
                <select
                    id={fieldId('result')}
                    onChange={(e) => set('result', e.currentTarget.value)}
                >
                    <option value={''} selected={!props.filters.result}>
                        Every result
                    </option>
                    <For each={RESULTS}>
                        {(result) => (
                            <option
                                value={result}
                                selected={props.filters.result === result}
                            >
                                {result}
                            </option>
                        )}
                    </For>
                </select>
            </div>
            <div class={'audit-filter'}>
                <label for={fieldId('review')}>Review</label>
                <select
                    id={fieldId('review')}
                    onChange={(e) => set('review', e.currentTarget.value)}
                >
                    <option value={''} selected={!props.filters.review}>
                        Any review
                    </option>
                    {/* Flags are for sudoers; users never see one */}
                    <For
                        each={REVIEWS.filter(
                            (review) => props.full || review !== 'flagged',
                        )}
                    >
                        {(review) => (
                            <option
                                value={review}
                                selected={props.filters.review === review}
                            >
                                {reviewLabel(review)}
                            </option>
                        )}
                    </For>
                </select>
            </div>
            <div class={'audit-filter'}>
                <label for={fieldId('from')}>From</label>
                <input
                    id={fieldId('from')}
                    type={'date'}
                    value={
                        props.filters.from ? localDate(props.filters.from) : ''
                    }
                    onChange={(e) => {
                        const date = e.currentTarget.value;
                        set('from', date ? dayStart(date) : undefined);
                    }}
                />
            </div>
            <div class={'audit-filter'}>
                <label for={fieldId('to')}>To</label>
                <input
                    id={fieldId('to')}
                    type={'date'}
                    value={props.filters.to ? lastDay(props.filters.to) : ''}
                    onChange={(e) => {
                        const date = e.currentTarget.value;
                        set('to', date ? dayStart(date, 1) : undefined);
                    }}
                />
            </div>
            <Show when={props.full}>
                <div class={'audit-filter'}>
                    <label for={fieldId('ip')}>IP address</label>
                    <input
                        id={fieldId('ip')}
                        type={'text'}
                        autocomplete={'off'}
                        spellcheck={'false'}
                        aria-invalid={badIp() ? 'true' : undefined}
                        value={props.filters.ip ?? ''}
                        onChange={(e) => onIp(e.currentTarget.value)}
                    />
                    <Show when={badIp()}>
                        <span class={'form-error'} role={'alert'}>
                            Enter a whole IP address.
                        </span>
                    </Show>
                </div>
            </Show>
            <button type={'reset'}>Clear filters</button>
        </form>
    );
}
