import { describe, expect, it } from 'vitest';
import { canonicalOrigins, deployment, siteOrigins } from './sites.ts';

describe('site origins', () => {
    it('defaults to the local origins when the build sets no deployment', () => {
        expect(deployment).toBe('local');
        expect(siteOrigins).toEqual({
            business: 'http://localhost:3002',
            portfolio: 'http://localhost:3003',
        });
    });

    it('always puts canonical URLs on the production www domains', () => {
        expect(canonicalOrigins).toEqual({
            business: 'https://www.sedaia-designs.org',
            portfolio: 'https://www.sakura-sedaia.com',
        });
    });
});
