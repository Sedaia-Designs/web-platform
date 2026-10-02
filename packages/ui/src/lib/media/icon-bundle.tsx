import { omit, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';

const IconNamesList = {
  discord: 'discord',
  github: 'github',
  youtube: 'youtube',
  deviantart: 'deviantart',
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
} as const;

export type IconNames = keyof typeof IconNamesList;
export type IconBundleName = IconNames;

export interface IconBundleProps extends JSX.SvgSVGAttributes<SVGSVGElement> {
  name: IconNames;
  class?: string;
}

export function IconBundle(props: IconBundleProps) {
  const others = omit(props, 'name', 'class');
  const iconName = () => IconNamesList[props.name];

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
              href={`/images/vectors/${resolvedIconName()}.svg#${resolvedIconName()}`}
            />
          </svg>
        </div>
      )}
    </Show>
  );
}
