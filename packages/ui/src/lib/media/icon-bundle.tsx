import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';

export interface IconBundleProps extends JSX.SvgSVGAttributes<SVGSVGElement> {
  name: string;
  class?: string;
  /** URL of the directory containing the SVG symbols. */
  assetBasePath?: string;
}

export function IconBundle(props: IconBundleProps) {
  const others = omit(props, 'name', 'class', 'assetBasePath');
  const icons: Record<string, string> = {
    discord: 'bi-logos-discord',
    github: 'bi-logos-github',
    youtube: 'bi-logos-youtube',
    deviantart: 'bi-logos-deviantart',
    codeberg: 'logos-codeberg',
    gumroad: 'logos-gumroad',
    git: 'bi-logos-git',
    instagram: 'bi-logos-instagram',
    pinterest: 'bi-logos-pinterest',
    reddit: 'bi-logos-reddit',
    twitch: 'bi-logos-twitch',
    twitter: 'bi-logos-twitter',
    patreon: 'bi-logos-patreon',
    telegram: 'bi-logos-telegram',
    pixiv: 'logos-pixiv',
    envelope: 'bi-envelope',
    globe: 'bi-globe',
    'arrow-down': 'arrow-down',
    hamburger: 'hamburger',
    'image-management': 'image-management',
    'rig-renaming': 'rig-renaming',
    'skin-downloader': 'skin-downloader',
    'quick-access': 'quick-access',
    'blender-bw': 'logo-blender-bw',
    'python-bw': 'logo-python-bw',
    'bi-external-link': 'bi-external-link',
  };

  const iconName = () => icons[props.name];

  return (
    <Show when={iconName()}>
      {(resolvedIconName) => (
        <div class={'icon'}>
          <svg
            viewBox="0 0 24 24"
            fill="currentColor"
            class={props.class}
            {...others}
          >
            <use
              href={`${(props.assetBasePath ?? '/images/vectors').replace(/\/$/, '')}/${resolvedIconName()}.svg#${resolvedIconName()}`}
            />
          </svg>
        </div>
      )}
    </Show>
  );
}
