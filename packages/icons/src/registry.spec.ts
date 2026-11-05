import { getIconMarkup, iconNames } from './registry.js';

describe('icon registry', () => {
    it.each(iconNames)('resolves the %s icon to its inner markup', (name) => {
        const markup = getIconMarkup(name);

        expect(markup).toBeTruthy();
        // The components supply the root <svg>, so the file's own root must be stripped
        expect(markup).not.toMatch(/^\s*<svg\b|<\/svg>\s*$/);
    });

    it('maps public names to differently named files', () => {
        expect(getIconMarkup('bi-external-link')).toBeTruthy();
    });
});
