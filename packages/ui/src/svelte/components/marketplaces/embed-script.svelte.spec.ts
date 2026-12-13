import { afterEach, describe, expect, it } from 'vitest';
import {
    jetBrainsWidgetScriptUrl,
    loadScriptOnce,
    resetLoadedScripts,
} from './embed-script';

// A data: URL runs inline, so no spec reaches a real host
const src = (code: string) =>
    `data:text/javascript,${encodeURIComponent(code)}`;
const scriptsFor = (url: string) =>
    document.querySelectorAll(`script[src="${url}"]`);

describe('embed-script', () => {
    afterEach(() => {
        resetLoadedScripts();
        document
            .querySelectorAll('script[src^="data:"]')
            .forEach((s) => s.remove());
        delete (window as { MarketplaceWidget?: unknown }).MarketplaceWidget;
    });

    it('appends one script to the body for any number of calls', async () => {
        const url = src('window.__loadedOnce = 1;');
        const [a, b] = [loadScriptOnce(url), loadScriptOnce(url)];

        expect(a).toBe(b);
        await Promise.all([a, b]);
        expect(scriptsFor(url)).toHaveLength(1);
        expect(scriptsFor(url)[0].parentElement).toBe(document.body);
        await loadScriptOnce(url);
        expect(scriptsFor(url)).toHaveLength(1);
    });

    it('tries again after a failed load', async () => {
        const url = 'data:text/plain;base64,!!!not-valid';
        await expect(loadScriptOnce(url)).rejects.toThrow();
        await expect(loadScriptOnce(url)).rejects.toThrow();
    });

    it('builds the JetBrains script URL from the registry origin', () => {
        expect(jetBrainsWidgetScriptUrl()).toBe(
            'https://plugins.jetbrains.com/assets/scripts/mp-widget.js',
        );
    });
});
