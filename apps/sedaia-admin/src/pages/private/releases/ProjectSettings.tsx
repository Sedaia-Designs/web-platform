import { Title } from '@solidjs/meta';
import {
    revalidate,
    useNavigate,
    type RouteSectionProps,
} from '@solidjs/router';
import { ApiError } from '@sedaia/api';
import { createRequest } from '@sedaia/api/solid';
import { createMemo, createSignal, Show, untrack, useContext } from 'solid-js';
import {
    createProject,
    listReleaseProjects,
    listReleases,
    patchProject,
    releaseErrorMessage,
} from '~/api';
import { createLeaveGuard } from '~/lib/leave-guard';
import {
    canManageProjects,
    pathChanges,
    projectBody,
    projectForm,
    slugify,
    type ProjectForm,
} from '~/lib/releases/settings';
import { createEditable } from '~/lib/renders/editor';
import { SessionContext } from '~/lib/session';
import { isStepUpCancelled, StepUpContext } from '~/lib/step-up';
import { paths } from '~/router';
import type { ReleaseProjectInput, ReleaseProjectResponse } from '~/types';
import UnsavedWarningDialog from '~/components/renders/editor/UnsavedWarningDialog';
import BranchesFieldset from '~/components/releases/settings/BranchesFieldset';
import CiKeysSection from '~/components/releases/settings/CiKeysSection';
import ManagersSection from '~/components/releases/settings/ManagersSection';
import MarketplacesFieldset from '~/components/releases/settings/MarketplacesFieldset';
import ProjectFieldset from '~/components/releases/settings/ProjectFieldset';

/** Whether two forms would save the same project. */
const sameForm = (a: ProjectForm, b: ProjectForm) =>
    JSON.stringify(projectBody(a)) === JSON.stringify(projectBody(b));

/**
 * A release project's settings. /releases/:project/settings edits that project; /releases/create,
 * which has no project, creates one. Editing is for anyone who manages the project (`canManage`);
 * creating is for sudoers and root. Anyone else gets a note in the form's place, as the API would
 * refuse them.
 */
export default function ProjectSettingsPage(props: RouteSectionProps) {
    const session = useContext(SessionContext);
    const creator = () => canManageProjects(session?.session().role);
    const projects = createMemo(() => listReleaseProjects());
    const project = createMemo(() => {
        const slug = props.params.project;
        if (slug === undefined) return undefined;
        const found = projects().find((p) => p.slug === slug);
        if (!found) {
            throw new ApiError('Could not load the project', 404, {
                code: 'not_found',
                message: 'No project has that slug.',
            });
        }
        return found;
    });

    const allowed = () =>
        props.params.project === undefined
            ? creator()
            : project()?.canManage === true;

    return (
        <Show
            when={allowed()}
            fallback={
                <article class={'page page-form page-form-narrow'}>
                    <Title>Project Settings - Sedaia Admin</Title>
                    <p class={'field-note'}>
                        Only sudoers can create projects. Changing a project's
                        settings takes manage access to it.
                    </p>
                </article>
            }
        >
            <ProjectSettings project={project()} projects={projects()} />
        </Show>
    );
}

/**
 * The settings form.
 *
 * @param props.project The project being edited, or none for a new one.
 */
function ProjectSettings(props: {
    project?: ReleaseProjectResponse;
    projects: ReleaseProjectResponse[];
}) {
    const stepUp = useContext(StepUpContext);
    if (stepUp === undefined) {
        throw new Error('ProjectSettings needs the StepUp provider');
    }
    const navigate = useNavigate();
    const creating = () => props.project === undefined;
    const locked = () => props.project?.published ?? false;

    // The saved form, made once per load so its branch rows keep their ids
    const saved = createMemo(() =>
        props.project === undefined ? undefined : projectForm(props.project),
    );
    const form = createEditable<ProjectForm>(saved, {
        empty: untrack(() => projectForm()),
        equals: sameForm,
    });
    // A new project's slug follows its name until the slug is typed
    const [slugTyped, setSlugTyped] = createSignal(false);
    function change(patch: Partial<ProjectForm>) {
        const next = { ...form.value(), ...patch };
        if ('slug' in patch) setSlugTyped(true);
        else if ('name' in patch && creating() && !slugTyped()) {
            next.slug = slugify(next.name);
        }
        form.set(next);
    }

    const others = () =>
        props.projects.filter((p) => p.id !== props.project?.id);
    const confirming = () =>
        props.project === undefined || locked()
            ? []
            : pathChanges(props.project, form.value());
    const unsaved = () => form.changed();

    const save = createRequest((body: ReleaseProjectInput) => {
        const project = props.project;
        if (project === undefined) return createProject(body);
        return stepUp.withConfirmation(() =>
            patchProject(project.slug, {
                ...body,
                updatedAt: project.updatedAt,
            }),
        );
    });
    // Cancelling the password dialog leaves the form as it was, with no error
    const saveError = () => {
        const cause = save.error();
        return cause === undefined || isStepUpCancelled(cause)
            ? undefined
            : releaseErrorMessage(cause);
    };

    const guard = createLeaveGuard(unsaved);
    let formElement!: HTMLFormElement;

    /** Saves and refreshes the projects; a refusal answers `undefined`, leaving its message. */
    async function saveForm(): Promise<ReleaseProjectResponse | undefined> {
        const oldSlug = props.project?.slug;
        const result = await save.run(projectBody(form.value()));
        if (!result) return undefined;
        const keys = [listReleaseProjects.key];
        if (oldSlug !== undefined) keys.push(listReleases.keyFor(oldSlug));
        revalidate(keys);
        return result;
    }

    const listPath = () =>
        props.project === undefined
            ? paths.dashboard.releases()
            : paths.dashboard.releases(props.project.slug)();

    /**
     * Saves the form. "Save & Exit" then goes to the project's release list; "Save" stays, moving
     * to the settings path under the saved slug when it's new or changed.
     */
    async function submit(e: SubmitEvent) {
        e.preventDefault();
        if (save.pending()) return;
        const exit =
            (e.submitter as HTMLButtonElement | null)?.value === 'exit';
        const oldSlug = props.project?.slug;
        const result = await saveForm();
        if (!result) return;
        const projectPaths = paths.dashboard.releases(result.slug);
        if (exit) guard.leaveSaved(() => navigate(projectPaths()));
        else if (result.slug !== oldSlug) {
            guard.leaveSaved(() =>
                navigate(projectPaths.settings(), { replace: true }),
            );
        }
    }

    /** Saves, then leaves where the held-back navigation was going. */
    async function saveAndLeave() {
        if (!formElement.checkValidity()) {
            guard.stay();
            formElement.reportValidity();
            return;
        }
        if (await saveForm()) guard.leave();
    }

    const heading = () => props.project?.name ?? 'New Project';

    return (
        <article class={'page page-form page-form-narrow'}>
            <Title>{`${creating() ? 'New Project' : `${heading()} Settings`} - Releases - Sedaia Admin`}</Title>

            <header class={'page-header editor-header'}>
                <hgroup>
                    <p>Releases</p>
                    <h1>{creating() ? heading() : `${heading()} Settings`}</h1>
                </hgroup>
            </header>

            <form
                ref={(el) => (formElement = el)}
                class={'render-form release-form project-form'}
                autocomplete={'off'}
                onSubmit={submit}
            >
                <ProjectFieldset
                    form={form.value()}
                    onChange={change}
                    locked={locked()}
                    others={others()}
                />

                <fieldset class={'project-presets'}>
                    <legend>Changelog presets</legend>
                    <label for={'project-presets'}>
                        Headings the changelog editor offers, one per line:
                    </label>
                    <textarea
                        id={'project-presets'}
                        rows={5}
                        value={form.value().changelogPresets}
                        onInput={(e) =>
                            change({ changelogPresets: e.currentTarget.value })
                        }
                    />
                </fieldset>

                <BranchesFieldset
                    branches={form.value().branches}
                    onChange={(branches) => change({ branches })}
                    locked={locked()}
                />

                <Show when={props.project}>
                    {(project) => <MarketplacesFieldset project={project()} />}
                </Show>

                <Show when={saveError()}>
                    {(message) => (
                        <p class={'form-error'} role={'alert'}>
                            {message()}
                        </p>
                    )}
                </Show>

                <div class={'form-actions'}>
                    <div class={'form-notes'}>
                        <p class={'unsaved-note'} role={'status'}>
                            {unsaved() ? 'Not saved' : ''}
                        </p>
                        <Show when={confirming().length > 0}>
                            <p class={'publish-note'}>
                                {`Saving changes ${joinNames(confirming())}, which asks for your password.`}
                            </p>
                        </Show>
                    </div>
                    <button
                        type={'submit'}
                        class={'button'}
                        disabled={save.pending() || !unsaved()}
                        aria-busy={save.pending() ? 'true' : undefined}
                    >
                        {creating() ? 'Create' : 'Save'}
                    </button>
                    <button
                        type={'submit'}
                        class={'button'}
                        value={'exit'}
                        disabled={save.pending() || !unsaved()}
                    >
                        {creating() ? 'Create & Exit' : 'Save & Exit'}
                    </button>
                    <a href={String(listPath())} class={'button cancel'}>
                        Cancel
                    </a>
                </div>
            </form>

            <Show when={props.project}>
                {(project) => (
                    <>
                        <CiKeysSection project={project()} />
                        <ManagersSection project={project()} />
                    </>
                )}
            </Show>

            <UnsavedWarningDialog
                dialogRef={guard.dialogRef}
                pending={save.pending()}
                canSave={true}
                error={saveError()}
                onSave={() => void saveAndLeave()}
                onDiscard={guard.leave}
                onCancel={guard.stay}
            />
        </article>
    );
}

/** `a`, `a and b`, `a, b and c`. */
function joinNames(names: readonly string[]): string {
    if (names.length <= 1) return names.join('');
    return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
