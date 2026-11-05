import type { IconName } from '@sedaia/icons/solid';

export type ContactType = 'email' | 'discord_user' | 'telegram';

export type ContactResponse = {
  type: ContactType;
  label: string;
  icon: IconName;
  value: string;
  href: string;
};

export type ProgrammingResponse = {
  title: string;
  description: string;
  projectPage: string;
  sourceCode: string;
  documentation?: string;
};

export type PortfolioContent = {
  programming: ProgrammingResponse[];
  contact: ContactResponse[];
};
