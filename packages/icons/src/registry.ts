// Framework-agnostic icon registry shared by the Svelte and Solid components.
// Ported from packages/ui/src/lib/media/icon-bundle.tsx.

const iconAssets = import.meta.glob<string>('./assets/*.svg', {
    eager: true,
    import: 'default',
    query: '?raw',
});

/** Public icon name → SVG filename in `src/assets/` (without the extension). */
const iconFiles = {
    discord: 'discord',
    github: 'github',
    youtube: 'youtube',
    deviantart: 'deviantart',
    artstation: 'artstation',
    codeberg: 'codeberg',
    gumroad: 'gumroad',
    git: 'git',
    instagram: 'instagram',
    pinterest: 'pinterest',
    reddit: 'reddit',
    twitch: 'twitch',
    twitter: 'twitter',
    patreon: 'patreon',
    telegram: 'telegram',
    pixiv: 'pixiv',
    envelope: 'envelope',
    globe: 'globe',
    'arrow-down': 'arrow-down',
    hamburger: 'hamburger',
    'image-management': 'image-management',
    'rig-renaming': 'rig-renaming',
    'skin-downloader': 'skin-downloader',
    'quick-access': 'quick-access',
    'blender-bw': 'blender-bw',
    'python-bw': 'python-bw',
    'bi-external-link': 'external-link',
    'heart-book': 'heart-book',
} as const;

export type IconName = keyof typeof iconFiles;

/** Every registered icon name. */
export const iconNames = Object.keys(iconFiles) as IconName[];

/** The 24×24 viewBox every icon is drawn in; the components supply the root `<svg>`. */
export const iconViewBox = '0 0 24 24';

// Strip each file's root <svg> once, keyed by filename, so lookups are a single map read
const rootSvgPattern = /^<svg\b[^>]*>|<\/svg>\s*$/g;
const markupByFile = new Map(
    Object.entries(iconAssets).map(([path, svg]) => [
        path.slice(path.lastIndexOf('/') + 1, -'.svg'.length),
        svg.trim().replace(rootSvgPattern, ''),
    ]),
);

/**
 * The inner markup (everything inside the root `<svg>`) of a registered icon,
 * or `undefined` when its file is missing.
 */
export const getIconMarkup = (name: IconName): string | undefined =>
    markupByFile.get(iconFiles[name]);
