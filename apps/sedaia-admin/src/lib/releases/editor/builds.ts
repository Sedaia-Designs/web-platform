import type {
    ReleaseBuild,
    ReleaseBuildCreate,
    ReleaseBuildEdit,
    ReleaseState,
} from '~/types';

// Mirrored from services/api-worker/src/v2/admin/constants.ts and the build schemas; keep in step.

/** The key of a single-build project's one build, which the panel doesn't show. */
export const SINGLE_BUILD_KEY = 'bundle';

/** Longest build notes, in characters once trimmed. */
export const BUILD_NOTES_MAX_LENGTH = 2000;

/** Largest file a build can have: 5 GiB, the storage upload limit. */
export const BUILD_FILE_MAX_BYTES = 5 * 1024 * 1024 * 1024;

/** A build key, as `<input pattern>` takes it: letters, digits, `.`, `_` and `-`. */
export const BUILD_KEY_PATTERN = '[A-Za-z0-9][A-Za-z0-9._\\-]*';

/** A file name, as `<input pattern>` takes it: no folders, spaces or other punctuation. */
export const FILE_NAME_PATTERN = '[A-Za-z0-9][A-Za-z0-9._+\\-]*';

/**
 * The content types a build file can be uploaded as. Anything else, and a file the browser gives
 * no type (a `.blend`), goes as `application/octet-stream`.
 */
export const BUILD_CONTENT_TYPES = [
    'application/octet-stream',
    'application/zip',
    'application/x-zip-compressed',
    'application/gzip',
    'application/x-gzip',
    'application/x-tar',
    'application/x-xz',
    'application/zstd',
    'application/x-7z-compressed',
    'application/x-blender',
    'application/java-archive',
    'application/pdf',
    'application/x-msdownload',
    'application/vnd.microsoft.portable-executable',
    'application/x-msi',
    'application/x-apple-diskimage',
    'application/vnd.debian.binary-package',
    'application/x-rpm',
    'application/vnd.appimage',
] as const;

/** The type a file is uploaded as: its own when the API allows it, else `application/octet-stream`. */
export function uploadContentType(file: { type: string }): string {
    const type = file.type.trim().toLowerCase();
    return (BUILD_CONTENT_TYPES as readonly string[]).includes(type)
        ? type
        : 'application/octet-stream';
}

/** Why a file can't be uploaded before anything is sent, or `undefined`. */
export function buildFileProblem(file: { size: number }): string | undefined {
    if (file.size === 0) return 'This file is empty.';
    if (file.size > BUILD_FILE_MAX_BYTES) return 'Files can be at most 5 GB.';
    return undefined;
}

/**
 * A new build's file name from the project's template, replacing `{prefix}`, `{version}` and
 * `{build}` (the key). Empty without a template, or when the template needs a key not yet typed.
 */
export function buildFileName(
    template: string | null,
    values: { prefix: string; version: string; build: string },
): string {
    if (template === null || template.trim() === '') return '';
    if (template.includes('{build}') && values.build.trim() === '') return '';
    return template
        .replaceAll('{prefix}', values.prefix)
        .replaceAll('{version}', values.version)
        .replaceAll('{build}', values.build.trim());
}

/** How a build stands, for its row. */
export type BuildState = 'deleting' | 'published' | 'uploaded' | 'missing';

export function buildState(build: ReleaseBuild): BuildState {
    if (build.deleteAfter !== null) return 'deleting';
    if (build.published) return 'published';
    if (build.uploaded) return 'uploaded';
    return 'missing';
}

export const BUILD_STATE_NAMES: Record<BuildState, string> = {
    deleting: 'Deleting',
    published: 'Published',
    uploaded: 'Uploaded',
    missing: 'No file',
};

/**
 * Whether nothing about a build can change: it or its release is being deleted. Restoring it is
 * still possible from its row.
 */
export function buildFrozen(
    build: ReleaseBuild,
    release: ReleaseState,
): boolean {
    return build.deleteAfter !== null || release === 'deleting';
}

/**
 * Whether a build's key, file name and file are locked: once it's published, or while its release
 * is scheduled, since they form the download URL and hash.
 */
export function buildLocked(
    build: ReleaseBuild,
    release: ReleaseState,
): boolean {
    return (
        buildFrozen(build, release) ||
        build.published ||
        release === 'scheduled'
    );
}

/** Whether builds can be added: not while the release is scheduled or being deleted. */
export function canAddBuild(release: ReleaseState): boolean {
    return release !== 'scheduled' && release !== 'deleting';
}

/** Whether a build gets its own **Publish build**: a draft build in a live release. */
export function canPublishBuild(
    build: ReleaseBuild,
    release: ReleaseState,
): boolean {
    return (
        (release === 'published' || release === 'hidden') &&
        !build.published &&
        build.deleteAfter === null
    );
}

/** Whether a build scheduled for deletion can still be restored at `now`. */
export function canRestoreBuild(build: ReleaseBuild, now: number): boolean {
    return build.deleteAfter !== null && Date.parse(build.deleteAfter) > now;
}

/** A build row's fields as typed. */
export interface BuildForm {
    buildKey: string;
    label: string;
    notes: string;
    fileName: string;
}

/** A row's fields from a saved build. */
export function buildForm(build: ReleaseBuild): BuildForm {
    return {
        buildKey: build.buildKey,
        label: build.label,
        notes: build.notes ?? '',
        fileName: build.fileName,
    };
}

const trimmedOrNull = (value: string) => value.trim() || null;

/** `POST /{id}/builds`'s body; a single-build project's build leaves its key out. */
export function buildCreateBody(
    form: BuildForm,
    multiBuild: boolean,
): ReleaseBuildCreate {
    return {
        ...(multiBuild ? { buildKey: form.buildKey.trim() } : {}),
        label: form.label.trim(),
        notes: trimmedOrNull(form.notes),
        fileName: form.fileName.trim(),
    };
}

/**
 * The fields a save would change, compared as the API stores them (trimmed, empty notes as
 * `null`). The key is left out for a single-build project, and the key and file name while
 * they're locked.
 */
export function buildChanges(
    build: ReleaseBuild,
    form: BuildForm,
    options: { multiBuild: boolean; locked: boolean },
): ReleaseBuildEdit {
    const edit: ReleaseBuildEdit = {};
    const label = form.label.trim();
    if (label !== build.label) edit.label = label;
    const notes = trimmedOrNull(form.notes);
    if (notes !== build.notes) edit.notes = notes;
    if (!options.locked) {
        const key = form.buildKey.trim();
        if (options.multiBuild && key !== build.buildKey) edit.buildKey = key;
        const fileName = form.fileName.trim();
        if (fileName !== build.fileName) edit.fileName = fileName;
    }
    return edit;
}

/**
 * The ids in their new order after moving the one at `index` by `delta` (-1 up, 1 down), or
 * `undefined` when it would leave the list.
 */
export function moveBuild(
    ids: readonly string[],
    index: number,
    delta: -1 | 1,
): string[] | undefined {
    const target = index + delta;
    if (
        index < 0 ||
        index >= ids.length ||
        target < 0 ||
        target >= ids.length
    ) {
        return undefined;
    }
    const moved = [...ids];
    [moved[index], moved[target]] = [moved[target]!, moved[index]!];
    return moved;
}
