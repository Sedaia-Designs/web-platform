// Social and contact links shared by the navbar and page sections.

import type { IconName } from '@sedaia/icons/svelte';

export interface ExternalLink {
    label: string;
    href: string;
    description: string;
    icon?: IconName;
}

export const socialLinks: readonly ExternalLink[] = [
    {
        label: 'YouTube',
        icon: 'youtube',
        href: 'https://youtube.com/c/SakuraSedaia',
        description: 'Watch videos and creative work from Sakura Sedaia.',
    },
    {
        label: 'ArtStation',
        icon: 'artstation',
        href: 'https://www.artstation.com/sedaia-designs',
        description: 'Browse finished artwork and 3D renders on ArtStation.',
    },
    {
        label: 'GitHub',
        icon: 'github',
        href: 'https://github.com/SakuraSedaia',
        description: 'Explore source code and development projects on GitHub.',
    },
];

export const contactLinks: readonly ExternalLink[] = [
    {
        label: 'Email',
        icon: 'envelope',
        href: 'mailto:email@sakura-sedaia.com',
        description: 'email@sakura-sedaia.com',
    },
    {
        label: 'Discord DM',
        icon: 'discord',
        href: 'https://discord.com/users/705154478382252053',
        description: 'Send a direct message on Discord.',
    },
    {
        label: 'Discord Server',
        icon: 'discord',
        href: 'https://discord.com/invite/Qk4pfbG7Pf',
        description: 'Join the Sedaia Designs Discord server.',
    },
    {
        label: 'Telegram',
        icon: 'telegram',
        href: 'https://t.me/SakuraSedaia',
        description: 'Message SakuraSedaia on Telegram.',
    },
];
