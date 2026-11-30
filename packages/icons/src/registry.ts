// Framework-agnostic icon registry shared by the Svelte and Solid components.
// Ported from packages/ui/src/lib/media/icon-bundle.tsx.

const iconAssets = import.meta.glob<string>('./assets/*/*.svg', {
    eager: true,
    import: 'default',
    query: '?raw',
});

/**
 * Public icon name → SVG path in `src/assets/` (`<category>/<file>`, without the extension).
 * - `logos/`: platform and social brand logos
 * - `software/`: software and tool logos
 * - `ui/`: interface glyphs
 * - `features/`: icons for Sedaia products and tool features
 */
const iconFiles = {
    // Logos
    artstation: 'logos/artstation',
    codeberg: 'logos/codeberg',
    deviantart: 'logos/deviantart',
    discord: 'logos/discord',
    github: 'logos/github',
    gumroad: 'logos/gumroad',
    instagram: 'logos/instagram',
    patreon: 'logos/patreon',
    pinterest: 'logos/pinterest',
    pixiv: 'logos/pixiv',
    reddit: 'logos/reddit',
    telegram: 'logos/telegram',
    twitch: 'logos/twitch',
    twitter: 'logos/twitter',
    youtube: 'logos/youtube',

    // Software
    'blender-bw': 'software/blender-bw',
    git: 'software/git',
    'python-bw': 'software/python-bw',

    // UI
    'arrow-down': 'ui/arrow-down',
    'backup-restore': 'ui/backup-restore',
    'bi-external-link': 'ui/external-link',
    'dots-vertical': 'ui/dots-vertical',
    envelope: 'ui/envelope',
    globe: 'ui/globe',
    hamburger: 'ui/hamburger',
    'heart-book': 'ui/heart-book',
    passkey: 'ui/passkey',
    reset: 'ui/reset',
    'sign-out': 'ui/sign-out',
    stopwatch: 'ui/stopwatch',
    trash: 'ui/trash',

    // Features
    'image-management': 'features/image-management',
    'quick-access': 'features/quick-access',
    'rig-renaming': 'features/rig-renaming',
    'skin-downloader': 'features/skin-downloader',
} as const;

export type IconName = keyof typeof iconFiles;

/** Every registered icon name. */
export const iconNames = Object.keys(iconFiles) as IconName[];

/** The 24×24 viewBox every icon is drawn in; the components supply the root `<svg>`. */
export const iconViewBox = '0 0 24 24';

// Strip each file's root <svg> once, keyed by `<category>/<file>`, so lookups are a single map read
const rootSvgPattern = /^<svg\b[^>]*>|<\/svg>\s*$/g;
const markupByFile = new Map(
    Object.entries(iconAssets).map(([path, svg]) => [
        path.slice('./assets/'.length, -'.svg'.length),
        svg.trim().replace(rootSvgPattern, ''),
    ]),
);

/**
 * The inner markup (everything inside the root `<svg>`) of a registered icon,
 * or `undefined` when its file is missing.
 */
export const getIconMarkup = (name: IconName): string | undefined =>
    markupByFile.get(iconFiles[name]);
