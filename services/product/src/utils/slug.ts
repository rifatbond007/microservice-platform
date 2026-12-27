import { randomBytes } from 'crypto';

export const slugify = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 200)
    .replace(/^-+|-+$/g, '') || 'item';

export const withSuffix = (slug: string): string => `${slug}-${randomBytes(3).toString('hex')}`;
