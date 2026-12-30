import type { AccountRole } from '@sedaia/types/database';
import { gitTag } from '@sedaia/lib';
import type {
    ReleaseBranch,
    ReleaseProjectInput,
    ReleaseProjectResponse,
} from '~/types';
import { buildFileName } from '../editor/builds';

// Mirrored from the project schemas in services/api-worker/src/v2/admin/releases/schemas.ts; keep in
// step. Each is an `<input pattern>`, matched against the whole value.

/** Lowercase letters, digits and single hyphens. */
export const SLUG_PATTERN = '[a-z0-9]+(-[a-z0-9]+)*';
/** Lowercase folder names, each ending in `/`. */
export const CDN_PREFIX_PATTERN = '([a-z0-9]+(-[a-z0-9]+)*/)+';
/** Lowercase letters only. */
export const BRANCH_KEY_PATTERN = '[a-z]+';
/** One capital letter. */
export const BRANCH_PREFIX_PATTERN = '[A-Z]';
/** An https:// URL. */
export const REPOSITORY_URL_PATTERN = 'https://\\S+';
/** No spaces, and `{version}` somewhere in it. */
export const GIT_TAG_PATTERN = '\\S*\\{version\\}\\S*';

/** Most branches a project can have: one per prefix letter. */
export const BRANCHES_MAX = 26;

/** Who can create projects and change their settings. */
export function canManageProjects(role: AccountRole | undefined): boolean {
    return role === 'root' || role === 'sudoer';
}

/** One branch row as typed. */
export interface BranchRow {
    /** Stable for the row's lifetime, so the list can be keyed while keys are edited. */
    id: string;
    /** The key the branch was saved with, or `null` for a branch added in this edit. */
    savedKey: string | null;
    key: string;
    prefix: string;
    description: string;
}

/** The settings form's fields as typed. Presets are one per line. */
export interface ProjectForm {
    slug: string;
    name: string;
    cdnPrefix: string;
    multiBuild: boolean;
    versionFolders: boolean;
    targetSoftware: string;
    repositoryUrl: string;
    gitTagFormat: string;
    fileNameTemplate: string;
    changelogPresets: string;
    branches: BranchRow[];
}

let rowCount = 0;
const rowId = () => `branch-${++rowCount}`;

/** A row for a branch, saved or new. */
export function branchRow(
    branch: ReleaseBranch = { key: '', prefix: '', description: '' },
    saved = false,
): BranchRow {
    return { id: rowId(), savedKey: saved ? branch.key : null, ...branch };
}

/** The form for a saved project, or a new one's defaults. */
export function projectForm(project?: ReleaseProjectResponse): ProjectForm {
    if (project === undefined) {
        return {
            slug: '',
            name: '',
            cdnPrefix: '',
            multiBuild: false,
            versionFolders: false,
            targetSoftware: '',
            repositoryUrl: '',
            gitTagFormat: 'v{version}',
            fileNameTemplate: '',
            changelogPresets: ['Added', 'Changed', 'Fixed', 'Removed'].join(
                '\n',
            ),
            branches: [
                branchRow({ key: 'release', prefix: 'R', description: '' }),
            ],
        };
    }
    return {
        slug: project.slug,
        name: project.name,
        cdnPrefix: project.cdnPrefix,
        multiBuild: project.multiBuild,
        versionFolders: project.versionFolders,
        targetSoftware: project.targetSoftware ?? '',
        repositoryUrl: project.repositoryUrl ?? '',
        gitTagFormat: project.gitTagFormat,
        fileNameTemplate: project.fileNameTemplate ?? '',
        changelogPresets: project.changelogPresets.join('\n'),
        branches: project.branches.map(({ key, prefix, description }) =>
            branchRow({ key, prefix, description }, true),
        ),
    };
}

/** The presets typed one per line: trimmed, blank lines and repeats left out. */
export function parsePresets(text: string): string[] {
    return [
        ...new Set(
            text
                .split('\n')
                .map((line) => line.trim())
                .filter((line) => line !== ''),
        ),
    ];
}

/** The body `POST /projects` and `PATCH /projects/{slug}` take, as the API stores it. */
export function projectBody(form: ProjectForm): ReleaseProjectInput {
    const optional = (value: string) => value.trim() || null;
    return {
        slug: form.slug.trim(),
        name: form.name.trim(),
        cdnPrefix: form.cdnPrefix.trim(),
        multiBuild: form.multiBuild,
        versionFolders: form.versionFolders,
        targetSoftware: optional(form.targetSoftware),
        repositoryUrl: optional(form.repositoryUrl),
        gitTagFormat: form.gitTagFormat.trim(),
        fileNameTemplate: optional(form.fileNameTemplate),
        changelogPresets: parsePresets(form.changelogPresets),
        branches: form.branches.map((b) => ({
            key: b.key.trim(),
            prefix: b.prefix.trim(),
            description: b.description.trim(),
        })),
    };
}

/** Whether saving the form would change the project, compared as the API stores it. */
export function projectChanged(
    project: ReleaseProjectResponse,
    form: ProjectForm,
): boolean {
    return (
        JSON.stringify(projectBody(form)) !==
        JSON.stringify(projectBody(projectForm(project)))
    );
}

/**
 * What a save changes that forms download URLs, as the API judges it: the CDN folder, version
 * folders, and the prefix of a branch whose key is kept. Before anything is published these need
 * a password confirmation; after, they're locked. Each is named for the confirmation note.
 */
export function pathChanges(
    project: ReleaseProjectResponse,
    form: ProjectForm,
): string[] {
    const after = projectBody(form);
    const changes: string[] = [];
    if (after.cdnPrefix !== project.cdnPrefix) changes.push('the CDN folder');
    if (after.versionFolders !== project.versionFolders) {
        changes.push('version folders');
    }
    for (const branch of after.branches) {
        const old = project.branches.find((b) => b.key === branch.key);
        if (old && old.prefix !== branch.prefix) {
            changes.push(`the ${branch.key} prefix`);
        }
    }
    return changes;
}

/** Why a branch row can't be saved as typed (a repeated key or prefix), or `undefined`. */
export function branchProblem(
    rows: readonly BranchRow[],
    row: BranchRow,
): string | undefined {
    const others = rows.filter((other) => other.id !== row.id);
    const key = row.key.trim();
    const prefix = row.prefix.trim();
    if (key !== '' && others.some((o) => o.key.trim() === key)) {
        return `Another branch is called ${key}.`;
    }
    if (prefix !== '' && others.some((o) => o.prefix.trim() === prefix)) {
        return `Another branch uses ${prefix}.`;
    }
    return undefined;
}

/** The rows with the one at `index` moved by `delta`, or `undefined` past either end. */
export function moveRow<T>(
    rows: readonly T[],
    index: number,
    delta: -1 | 1,
): T[] | undefined {
    const target = index + delta;
    if (index < 0 || index >= rows.length) return undefined;
    if (target < 0 || target >= rows.length) return undefined;
    const moved = [...rows];
    [moved[index], moved[target]] = [moved[target]!, moved[index]!];
    return moved;
}

/** The first capital letter no row uses yet, for a new branch, or `''` when all are taken. */
export function freePrefix(rows: readonly BranchRow[]): string {
    const taken = new Set(rows.map((r) => r.prefix.trim()));
    for (let code = 65; code <= 90; code++) {
        const letter = String.fromCharCode(code);
        if (!taken.has(letter)) return letter;
    }
    return '';
}

/** A slug from a project name, as the create form suggests it: `Sakura Character Rig` → `sakura-character-rig`. */
export function slugify(name: string): string {
    return name
        .normalize('NFKD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64)
        .replace(/-+$/, '');
}

/** An example version for the previews. */
export const PREVIEW_VERSION = '1.2.0';

/**
 * What the git tag format and file name template give for the first branch's example version,
 * for the live previews. The file name uses `Pack` as the build key in a multi-build project.
 */
export function settingsPreview(form: ProjectForm): {
    gitTag: string;
    fileName: string;
} {
    const first = form.branches[0];
    const values = {
        version: PREVIEW_VERSION,
        prefix: first?.prefix.trim() ?? '',
        branch: first?.key.trim() ?? '',
    };
    return {
        gitTag: gitTag(form.gitTagFormat.trim(), values),
        fileName: buildFileName(form.fileNameTemplate.trim() || null, {
            ...values,
            build: form.multiBuild ? 'Pack' : '',
        }),
    };
}
