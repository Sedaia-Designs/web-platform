import {
    cleanup,
    fireEvent as fire,
    render,
    screen,
    within,
} from '@solidjs/testing-library';
import type { ReleaseStatusLabel } from '@sedaia/types/api/v2/responses';
import { createSignal, flush } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    sameListingVersions,
    savedListingVersions,
} from '~/lib/releases/editor';
import {
    listingDetail,
    project,
    release,
    releaseDetail,
} from '~/lib/releases/fixtures';
import { createEditable, type Editable } from '~/lib/renders/editor';
import type {
    ReleaseListingDetail,
    ReleaseRequires,
    ReleaseSummary,
} from '~/types';
import MarkdownEditor from './MarkdownEditor';
import ReleaseDetailsFieldset from './ReleaseDetailsFieldset';
import StatusLabelsFieldset from './StatusLabelsFieldset';

// Vitest globals are off, so the testing library can't register its own cleanup
afterEach(cleanup);

const click = (el: Element) => (fire.click(el), flush());
const type = (el: Element, value: string) => (
    fire.input(el, { target: { value } }),
    flush()
);

describe('MarkdownEditor', () => {
    function setup(saved = '', options: { readOnly?: boolean } = {}) {
        let field!: Editable;
        render(() => {
            field = createEditable(() => saved);
            return (
                <MarkdownEditor
                    id={'changelog'}
                    legend={'Changelog'}
                    field={field}
                    maxBytes={16}
                    presets={['Added', 'Fixed']}
                    readOnly={options.readOnly}
                />
            );
        });
        return {
            field: () => field,
            textarea: screen.getByRole('textbox', {
                name: 'Changelog',
            }) as HTMLTextAreaElement,
        };
    }

    it('edits the text and resets it to the saved value', () => {
        const { field, textarea } = setup('## Added');
        type(textarea, '## Fixed');
        expect(field().value()).toBe('## Fixed');
        click(screen.getByRole('button', { name: 'Reset Changelog' }));
        expect(textarea.value).toBe('## Added');
    });

    it('inserts a preset heading at the caret', () => {
        const { field, textarea } = setup('Intro');
        textarea.setSelectionRange(5, 5);
        click(screen.getByRole('button', { name: 'Fixed' }));
        expect(field().value()).toBe('Intro\n\n## Fixed\n\n');
        expect(textarea.selectionStart).toBe(field().value().length);
    });

    it('previews the text as rendered Markdown', () => {
        const { textarea } = setup('## Added\n\n- **Face** rig');
        click(screen.getByRole('tab', { name: 'Preview' }));
        expect(screen.getByRole('tab', { name: 'Preview' })).toHaveAttribute(
            'aria-selected',
            'true',
        );
        const panel = screen.getByRole('tabpanel');
        expect(
            within(panel).getByRole('heading', { level: 2 }),
        ).toHaveTextContent('Added');
        expect(panel.querySelector('strong')).toHaveTextContent('Face');
        expect(textarea.closest('[role=tabpanel]')).toHaveAttribute('hidden');
        // The presets only insert into the text
        expect(screen.queryByRole('button', { name: 'Fixed' })).toBeNull();
    });

    it('says when there is nothing to preview', () => {
        setup('');
        click(screen.getByRole('tab', { name: 'Preview' }));
        expect(screen.getByText('Nothing to preview')).toBeInTheDocument();
    });

    it('flags text over the limit', () => {
        const { textarea } = setup('');
        type(textarea, 'x'.repeat(17));
        expect(textarea).toHaveAttribute('aria-invalid', 'true');
        expect(document.getElementById('changelog-size')).toHaveAttribute(
            'data-over',
        );
    });

    it('shows the text without letting it change when read-only', () => {
        const { textarea } = setup('## Added', { readOnly: true });
        expect(textarea).toHaveAttribute('readonly');
        expect(screen.queryByRole('button', { name: 'Added' })).toBeNull();
        // The preview can still be read
        click(screen.getByRole('tab', { name: 'Preview' }));
        expect(screen.getByRole('heading', { level: 2 })).toBeInTheDocument();
    });
});

describe('ReleaseDetailsFieldset', () => {
    function setup(
        options: {
            saved?: ReturnType<typeof releaseDetail>;
            versionLocked?: boolean;
            readOnly?: boolean;
            releases?: ReleaseSummary[];
            repositoryUrl?: string | null;
            listings?: ReleaseListingDetail[];
        } = {},
    ) {
        const saved = options.saved;
        const fields = {} as Record<string, Editable>;
        let listingVersions!: Editable<Record<string, string>>;
        render(() => {
            fields.branchKey = createEditable(() => saved?.branchKey, {
                empty: 'release',
            });
            fields.version = createEditable(() => saved?.version);
            fields.productName = createEditable(
                () => saved?.productName ?? undefined,
            );
            fields.requiresVersion = createEditable(
                () => saved?.requiresVersion ?? undefined,
            );
            const basis = createEditable<ReleaseRequires['basis']>(
                () => saved?.requiresVersionBasis ?? undefined,
                { empty: 'stated' },
            );
            fields.license = createEditable(() => saved?.license ?? undefined);
            const versions = createEditable<Record<string, string>>(
                () =>
                    saved === undefined
                        ? undefined
                        : savedListingVersions(saved, options.listings ?? []),
                { empty: {}, equals: sameListingVersions },
            );
            listingVersions = versions;
            return (
                <ReleaseDetailsFieldset
                    project={project({
                        repositoryUrl:
                            options.repositoryUrl === undefined
                                ? 'https://github.com/sedaia/sacr'
                                : options.repositoryUrl,
                    })}
                    releaseId={saved?.id}
                    releases={options.releases ?? []}
                    branchKey={fields.branchKey}
                    version={fields.version}
                    productName={fields.productName}
                    requiresVersion={fields.requiresVersion}
                    requiresBasis={basis}
                    license={fields.license}
                    listings={options.listings ?? []}
                    listingVersions={versions}
                    versionLocked={options.versionLocked ?? false}
                    readOnly={options.readOnly ?? false}
                />
            );
        });
        return {
            fields,
            listingVersions,
            version: screen.getByLabelText('Version:') as HTMLInputElement,
            branch: screen.getByLabelText('Branch:') as HTMLSelectElement,
        };
    }

    it('has an input for each listing with versions set on each release, labelled with its name', () => {
        const on = listingDetail({ id: 'on' });
        const named = listingDetail({
            id: 'platform-name',
            snapshot: null,
            name: 'Blender Extensions',
        });
        const keyOnly = listingDetail({
            id: 'key',
            snapshot: null,
            name: null,
            platform: 'other-market',
        });
        const off = listingDetail({
            id: 'off',
            perReleaseVersions: false,
            snapshot: { name: 'Off Listing' },
        });
        setup({ listings: [on, named, keyOnly, off] });
        expect(
            screen.getByLabelText("Sakura's Rig Interfaces version:"),
        ).toBeInTheDocument();
        expect(
            screen.getByLabelText('Blender Extensions version:'),
        ).toBeInTheDocument();
        expect(
            screen.getByLabelText('other-market version:'),
        ).toBeInTheDocument();
        expect(screen.queryByLabelText('Off Listing version:')).toBeNull();
    });

    it('prefills a listing input from the release, hints semver, and edits it', () => {
        const on = listingDetail({ id: 'on' });
        const free = listingDetail({
            id: 'free',
            versionScheme: 'free',
            snapshot: { name: 'Free One' },
        });
        const { listingVersions } = setup({
            saved: releaseDetail({
                listingVersions: [
                    { listingId: 'on', version: '3.1.0' },
                    { listingId: 'gone', version: '9.9.9' },
                ],
            }),
            listings: [on, free],
        });
        const input = screen.getByLabelText(
            "Sakura's Rig Interfaces version:",
        ) as HTMLInputElement;
        expect(input).toHaveValue('3.1.0');
        expect(input).toHaveAttribute('placeholder', '4.0.0-alpha.1');
        expect(screen.getByLabelText('Free One version:')).not.toHaveAttribute(
            'placeholder',
        );
        type(input, '3.2.0');
        expect(listingVersions.value()).toEqual({ on: '3.2.0' });
        expect(listingVersions.modified()).toBe(true);
    });

    it('shows the major and linked git tag as the version is typed', () => {
        const { version } = setup();
        type(version, 'R7.4.1');
        const derived = document.getElementById('release-version-derived')!;
        expect(derived).toHaveTextContent('MajorR7');
        const link = within(derived).getByRole('link', { name: 'v7.4.1' });
        expect(link).toHaveAttribute(
            'href',
            'https://github.com/sedaia/sacr/tree/v7.4.1',
        );
        expect(version.validity.valid).toBe(true);
    });

    it('shows the tag without a link when the project has no repository', () => {
        const { version } = setup({ repositoryUrl: null });
        type(version, '7.4.1');
        expect(screen.queryByRole('link')).toBeNull();
        expect(screen.getByText('v7.4.1')).toBeInTheDocument();
    });

    it("follows the branch's prefix", () => {
        const { version, branch } = setup();
        fire.change(branch, { target: { value: 'beta' } });
        flush();
        type(version, '7.5.0');
        expect(document.querySelector('.version-prefix')).toHaveTextContent(
            'B',
        );
        expect(
            document.getElementById('release-version-derived'),
        ).toHaveTextContent('MajorB7');
    });

    it("refuses another branch's prefix and malformed versions", () => {
        const { version } = setup();
        type(version, 'B7.4.1');
        expect(screen.getByRole('alert')).toHaveTextContent(
            'start with R or a number, not B',
        );
        expect(version.validity.valid).toBe(false);
        type(version, '7.4');
        expect(screen.getByRole('alert')).toHaveTextContent('like 7.4.1');
    });

    it('refuses a version the branch already has', () => {
        const { version } = setup({
            releases: [release({ version: '7.4.1' })],
        });
        type(version, '7.4.1');
        expect(screen.getByRole('alert')).toHaveTextContent(
            'R7.4.1 already exists on this branch.',
        );
        expect(version.validity.valid).toBe(false);
    });

    it('locks the branch and version once published', () => {
        const saved = releaseDetail();
        const { version, branch } = setup({
            saved,
            versionLocked: true,
            releases: [saved],
        });
        expect(version).toBeDisabled();
        expect(branch).toBeDisabled();
        // Its own version isn't taken by itself
        expect(screen.queryByRole('alert')).toBeNull();
        expect(screen.getByLabelText('License:')).toBeEnabled();
        expect(screen.getByText(/locked once a release/)).toBeInTheDocument();
    });

    it('labels requires with the target software and holds the basis until a version', () => {
        const { fields } = setup();
        const requires = screen.getByLabelText('Requires Blender:');
        const basis = screen.getByLabelText('Requirement basis');
        expect(basis).toBeDisabled();
        type(requires, '5.0');
        expect(fields.requiresVersion.value()).toBe('5.0');
        expect(basis).toBeEnabled();
    });

    it('disables everything when read-only', () => {
        setup({ saved: releaseDetail(), readOnly: true });
        expect(screen.getByRole('group', { name: 'Details' })).toBeDisabled();
    });
});

describe('StatusLabelsFieldset', () => {
    const latest = release({ version: '7.4.0', labels: ['latest'] });
    const recommended = release({
        branchKey: 'beta',
        version: '7.5.0',
        labels: ['recommended'],
    });
    const self = release({ version: '7.4.1' });

    function setup(
        options: {
            state?: ReleaseSummary['state'];
            saved?: ReleaseStatusLabel[];
            readOnly?: boolean;
        } = {},
    ) {
        const onChange = vi.fn();
        let setLabels!: (labels: ReleaseStatusLabel[]) => void;
        render(() => {
            const [labels, set] = createSignal<ReleaseStatusLabel[]>(
                options.saved ?? [],
            );
            setLabels = set;
            return (
                <StatusLabelsFieldset
                    release={{
                        ...self,
                        state: options.state ?? 'published',
                    }}
                    labels={labels()}
                    saved={options.saved ?? []}
                    releases={[self, latest, recommended]}
                    onChange={(next) => {
                        onChange(next);
                        set(next);
                    }}
                    readOnly={options.readOnly ?? false}
                />
            );
        });
        const chip = (name: string) => screen.getByRole('button', { name });
        return { onChange, chip, setLabels };
    }

    it('toggles labels', () => {
        const { onChange, chip } = setup();
        click(chip('LTS'));
        expect(onChange).toHaveBeenLastCalledWith(['lts']);
        expect(chip('LTS')).toHaveAttribute('aria-pressed', 'true');
        click(chip('LTS'));
        expect(onChange).toHaveBeenLastCalledWith([]);
    });

    it('says which release an exclusive label moves from', () => {
        const { chip } = setup();
        click(chip('Latest'));
        expect(
            screen.getByText('Moves Latest from R7.4.0'),
        ).toBeInTheDocument();
        click(chip('Recommended'));
        expect(
            screen.getByText('Moves Recommended from B7.5.0'),
        ).toBeInTheDocument();
        click(chip('Latest'));
        expect(screen.queryByText(/Moves Latest/)).toBeNull();
    });

    it("doesn't say a saved label moves", () => {
        setup({ saved: ['latest'] });
        expect(screen.queryByText(/Moves/)).toBeNull();
    });

    it('holds Deprecated back while Latest is on, and the other way round', () => {
        const { chip } = setup();
        click(chip('Latest'));
        expect(chip('Deprecated')).toBeDisabled();
        expect(chip('Deprecated')).toHaveAttribute(
            'title',
            "Can't be Deprecated while Latest",
        );
        click(chip('Latest'));
        click(chip('Deprecated'));
        expect(chip('Latest')).toBeDisabled();
    });

    it('is disabled for a draft and when read-only', () => {
        const { chip } = setup({ state: 'draft' });
        expect(chip('Latest')).toBeDisabled();
        expect(screen.getByText(/A draft takes no labels/)).toBeInTheDocument();
        cleanup();
        const readOnly = setup({ state: 'deleting', readOnly: true });
        expect(readOnly.chip('LTS')).toBeDisabled();
    });
});
