import { createEffect, For, Show } from 'solid-js';
import {
    BRANCH_KEY_PATTERN,
    BRANCH_PREFIX_PATTERN,
    branchProblem,
    branchRow,
    BRANCHES_MAX,
    freePrefix,
    moveRow,
    type BranchRow,
} from '~/lib/releases/settings';

/**
 * A project's branches in display order: each with its key, prefix and description, up and down
 * buttons and Remove, and **Add branch** below. Once the project has a published release, the
 * keys and prefixes of its saved branches lock. A removed branch that has releases is refused
 * when saving.
 */
export default function BranchesFieldset(props: {
    branches: readonly BranchRow[];
    onChange: (branches: BranchRow[]) => void;
    /** Whether a release has been published or scheduled, which locks saved branches' paths. */
    locked: boolean;
}) {
    const update = (id: string, patch: Partial<BranchRow>) =>
        props.onChange(
            props.branches.map((row) =>
                row.id === id ? { ...row, ...patch } : row,
            ),
        );
    function move(index: number, delta: -1 | 1) {
        const moved = moveRow(props.branches, index, delta);
        if (moved) props.onChange(moved);
    }
    function add() {
        props.onChange([
            ...props.branches,
            branchRow({
                key: '',
                prefix: freePrefix(props.branches),
                description: '',
            }),
        ]);
    }

    return (
        <fieldset class={'project-branches-field'}>
            <legend>Branches</legend>
            <ol class={'branch-rows'}>
                <For each={props.branches} keyed={(row) => row.id}>
                    {(row, index) => (
                        <BranchRowFields
                            row={row()}
                            problem={branchProblem(props.branches, row())}
                            pathLocked={props.locked && row().savedKey !== null}
                            first={index() === 0}
                            last={index() === props.branches.length - 1}
                            only={props.branches.length === 1}
                            onChange={(patch) => update(row().id, patch)}
                            onMove={(delta) => move(index(), delta)}
                            onRemove={() =>
                                props.onChange(
                                    props.branches.filter(
                                        (other) => other.id !== row().id,
                                    ),
                                )
                            }
                        />
                    )}
                </For>
            </ol>
            <Show when={props.branches.length < BRANCHES_MAX}>
                <button type={'button'} class={'button'} onClick={add}>
                    Add branch
                </button>
            </Show>
            <p class={'field-note'}>
                The first branch is listed first, and fills the previews. A
                branch with releases can't be removed.
            </p>
        </fieldset>
    );
}

function BranchRowFields(props: {
    row: BranchRow;
    problem: string | undefined;
    pathLocked: boolean;
    first: boolean;
    last: boolean;
    only: boolean;
    onChange: (patch: Partial<BranchRow>) => void;
    onMove: (delta: -1 | 1) => void;
    onRemove: () => void;
}) {
    const name = () => props.row.key.trim() || 'new branch';
    let keyInput!: HTMLInputElement;
    // A repeated key or prefix holds the submit back, as any invalid field does
    createEffect(
        () => props.problem ?? '',
        (message) => keyInput.setCustomValidity(message),
    );

    return (
        <li class={'branch-row'}>
            <input
                ref={(el) => (keyInput = el)}
                type={'text'}
                aria-label={`Key of ${name()}`}
                spellcheck={'false'}
                required
                maxlength={32}
                pattern={BRANCH_KEY_PATTERN}
                title={'Lowercase letters only'}
                placeholder={'release'}
                disabled={props.pathLocked}
                value={props.row.key}
                onInput={(e) => props.onChange({ key: e.currentTarget.value })}
            />
            <input
                type={'text'}
                class={'branch-prefix-input'}
                aria-label={`Prefix of ${name()}`}
                required
                maxlength={1}
                pattern={BRANCH_PREFIX_PATTERN}
                title={'One capital letter'}
                disabled={props.pathLocked}
                value={props.row.prefix}
                onInput={(e) =>
                    props.onChange({
                        prefix: e.currentTarget.value.toUpperCase(),
                    })
                }
            />
            <input
                type={'text'}
                aria-label={`Description of ${name()}`}
                maxlength={500}
                placeholder={'Description'}
                value={props.row.description}
                onInput={(e) =>
                    props.onChange({ description: e.currentTarget.value })
                }
            />
            <div class={'branch-row-actions'}>
                <button
                    type={'button'}
                    class={'button icon'}
                    aria-label={`Move ${name()} up`}
                    disabled={props.first}
                    onClick={() => props.onMove(-1)}
                >
                    ↑
                </button>
                <button
                    type={'button'}
                    class={'button icon'}
                    aria-label={`Move ${name()} down`}
                    disabled={props.last}
                    onClick={() => props.onMove(1)}
                >
                    ↓
                </button>
                <button
                    type={'button'}
                    class={'button danger'}
                    aria-label={`Remove ${name()}`}
                    disabled={props.only}
                    onClick={() => props.onRemove()}
                >
                    Remove
                </button>
            </div>
            <Show when={props.problem}>
                {(message) => (
                    <p class={'field-error'} role={'alert'}>
                        {message()}
                    </p>
                )}
            </Show>
        </li>
    );
}
