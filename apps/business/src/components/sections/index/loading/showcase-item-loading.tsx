import { JSX } from '@solidjs/web';

/** Renders a placeholder while a showcase item loads. */
export default function ShowcaseItemLoading(): JSX.Element {
    return (
        <div
            class="showcase__item showcase__item--loading"
            role="status"
            aria-label="Loading showcase item"
        >
            <div class="showcase__item__content">
                <h3>
                    <span
                        class="showcase-loading-bar showcase-loading-bar--heading"
                        aria-hidden="true"
                    />
                </h3>
                <div class="showcase__item__content__description">
                    <p>
                        <span
                            class="showcase-loading-bar showcase-loading-bar--description"
                            aria-hidden="true"
                        />
                        <span
                            class="showcase-loading-bar showcase-loading-bar--description-short"
                            aria-hidden="true"
                        />
                    </p>
                    <span
                        class="showcase-loading-bar showcase-loading-bar--button"
                        aria-hidden="true"
                    />
                </div>
            </div>
        </div>
    );
}
