import { jetBrainsMarketplace } from '@sedaia/lib';

const scripts = new Map<string, Promise<void>>();

/**
 * Appends a classic script to the page's body the first time `src` is asked for, and resolves
 * when it has run. Every later call for the same `src`, from any component instance, gets the
 * same promise, so the script is fetched and run once per page. A failed load is forgotten, so
 * a later mount can try again.
 */
export function loadScriptOnce(src: string): Promise<void> {
    const loaded = scripts.get(src);
    if (loaded) return loaded;

    const promise = new Promise<void>((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => {
            script.remove();
            reject(new Error(`Couldn't load ${src}`));
        };
        document.body.append(script);
    });
    promise.catch(() => scripts.delete(src));
    scripts.set(src, promise);
    return promise;
}

/** Forgets which scripts were loaded, for tests. */
export function resetLoadedScripts(): void {
    scripts.clear();
}

/** The part of JetBrains' `MarketplaceWidget` global the install control uses. */
export interface MarketplaceWidgetApi {
    setupMarketplaceWidget(
        type: 'install' | 'card',
        pluginId: string,
        element: HTMLElement | string,
    ): void;
}

/** The official widget script, on the origin the registry lists for the platform. */
export function jetBrainsWidgetScriptUrl(): string {
    const [origin] = jetBrainsMarketplace.embedOrigins;
    return `${origin}/assets/scripts/mp-widget.js`;
}

/** Loads JetBrains' `mp-widget.js` once per page and returns its `MarketplaceWidget` global. */
export async function loadJetBrainsWidget(): Promise<MarketplaceWidgetApi> {
    await loadScriptOnce(jetBrainsWidgetScriptUrl());
    const api = (window as { MarketplaceWidget?: MarketplaceWidgetApi })
        .MarketplaceWidget;
    if (!api) throw new Error('mp-widget.js did not define MarketplaceWidget');
    return api;
}
