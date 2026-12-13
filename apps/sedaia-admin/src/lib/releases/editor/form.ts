import { gitTag } from '@sedaia/lib';
import type {
    ReleaseBranch,
    ReleaseCreate,
    ReleaseEdit,
    ReleaseProject,
    ReleaseRequires,
    ReleaseResponse,
    ReleaseState,
} from '~/types';

/** What the release editor's form holds, as typed. */
export interface ReleaseForm {
    branchKey: string;
    /** May start with the branch's prefix (`R7.4.1`), which is dropped. */
    version: string;
    productName: string;
    requiresVersion: string;
    requiresBasis: ReleaseRequires['basis'];
    license: string;
    changelog: string;
    notes: string;
}

// The version pattern `releases.version` checks, without the branch prefix
const VERSION_PATTERN =
    /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;

/** Longest version the API takes, prefix included. */
export const VERSION_MAX_LENGTH = 64;

/** Largest changelog the API takes, in bytes of UTF-8. */
export const CHANGELOG_MAX_BYTES = 32 * 1024;

/** Largest notes the API takes, in bytes of UTF-8. */
export const NOTES_MAX_BYTES = 16 * 1024;

/** A typed version, read against its branch's prefix. */
export type ParsedVersion =
    | { ok: true; version: string }
    | { ok: false; version: string; message: string | undefined };

/**
 * Reads a typed version as the API will: trimmed, with the branch's prefix dropped. Another
 * letter is refused rather than dropped, since it most likely means the wrong branch was picked.
 * An empty field has no message, since the field's `required` says so.
 *
 * @param input The version as typed.
 * @param prefix The prefix of the branch chosen.
 */
export function parseVersion(input: string, prefix: string): ParsedVersion {
    const typed = input.trim();
    if (typed === '') return { ok: false, version: '', message: undefined };
    const lead = /^[A-Za-z]/.exec(typed)?.[0];
    if (lead !== undefined && lead !== prefix) {
        return {
            ok: false,
            version: typed,
            message: `Versions on this branch start with ${prefix} or a number, not ${lead}.`,
        };
    }
    const version = lead === undefined ? typed : typed.slice(1);
    if (typed.length > VERSION_MAX_LENGTH || !VERSION_PATTERN.test(version)) {
        return {
            ok: false,
            version,
            message:
                'Use a version like 7.4.1 or 1.0.0-beta.3: three numbers without leading zeros, and an optional prerelease.',
        };
    }
    return { ok: true, version };
}

/** The major as shown, with its branch prefix: `R` and `7.4.1` give `R7`; none without a number. */
export function displayMajor(prefix: string, version: string): string {
    const major = /^[0-9]+/.exec(version)?.[0];
    return major === undefined ? '' : `${prefix}${major}`;
}

/** The release's git tag from its project's format, as the catalog derives it. */
export function releaseGitTag(
    project: Pick<ReleaseProject, 'gitTagFormat'>,
    branch: Pick<ReleaseBranch, 'key' | 'prefix'>,
    version: string,
): string {
    return gitTag(project.gitTagFormat, {
        version,
        prefix: branch.prefix,
        branch: branch.key,
    });
}

/**
 * Where a git tag can be seen in the project's repository, or `undefined` without one. The
 * repository is a GitHub URL, whose `/tree/<tag>` shows a tag whether or not it has a release.
 */
export function gitTagUrl(
    repositoryUrl: string | null,
    tag: string,
): string | undefined {
    if (!repositoryUrl || tag === '') return undefined;
    return `${repositoryUrl.replace(/\/+$/, '')}/tree/${encodeURIComponent(tag)}`;
}

/** The size of a Markdown document as the API counts it: its trimmed UTF-8 bytes. */
export function markdownBytes(source: string): number {
    return new TextEncoder().encode(source.trim()).length;
}

/** A form starting from a saved release, or empty on `branchKey` for a new one. */
export function releaseForm(
    release: ReleaseResponse | undefined,
    branchKey: string,
): ReleaseForm {
    return {
        branchKey: release?.branchKey ?? branchKey,
        version: release?.version ?? '',
        productName: release?.productName ?? '',
        requiresVersion: release?.requiresVersion ?? '',
        requiresBasis: release?.requiresVersionBasis ?? 'stated',
        license: release?.license ?? '',
        changelog: release?.changelog ?? '',
        notes: release?.notes ?? '',
    };
}

function optional(text: string): string | null {
    return text.trim() || null;
}

function requires(form: ReleaseForm): ReleaseRequires | null {
    const version = form.requiresVersion.trim();
    return version === '' ? null : { version, basis: form.requiresBasis };
}

/** The body that creates the form's release. The version goes as typed; the API drops a prefix. */
export function releaseCreateBody(form: ReleaseForm): ReleaseCreate {
    return {
        branchKey: form.branchKey,
        version: form.version.trim(),
        productName: optional(form.productName),
        requires: requires(form),
        license: optional(form.license),
        changelog: form.changelog.trim(),
        notes: form.notes.trim(),
    };
}

/** Whether the branch and version can still change: only until it's published or scheduled. */
export function versionEditable(state: ReleaseState | undefined): boolean {
    return state === undefined || state === 'draft';
}

/**
 * What a save would change on `saved`: only the fields the form holds differently, compared as
 * the API stores them (trimmed, empty as none, the version without its prefix). The branch and
 * version are left out once it's published. Empty when nothing would change.
 *
 * @param prefix The prefix of the branch chosen in the form.
 */
export function releaseChanges(
    saved: ReleaseResponse,
    form: ReleaseForm,
    prefix: string,
): ReleaseEdit {
    const edit: ReleaseEdit = {};
    if (versionEditable(saved.state)) {
        if (form.branchKey !== saved.branchKey) edit.branchKey = form.branchKey;
        const parsed = parseVersion(form.version, prefix);
        // A version that doesn't parse is sent as typed, so the API's refusal says why
        const version = parsed.ok ? parsed.version : form.version.trim();
        if (version !== saved.version) edit.version = version;
    }
    const productName = optional(form.productName);
    if (productName !== saved.productName) edit.productName = productName;
    const required = requires(form);
    if (
        required?.version !== (saved.requiresVersion ?? undefined) ||
        (required !== null && required.basis !== saved.requiresVersionBasis)
    ) {
        edit.requires = required;
    }
    const license = optional(form.license);
    if (license !== saved.license) edit.license = license;
    const changelog = form.changelog.trim();
    if (changelog !== saved.changelog) edit.changelog = changelog;
    const notes = form.notes.trim();
    if (notes !== saved.notes) edit.notes = notes;
    return edit;
}
