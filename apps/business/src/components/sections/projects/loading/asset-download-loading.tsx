import { JSX } from '@solidjs/web';

/**
 * Renders a placeholder UI for the asset download section indicating that content is loading
 *
 * @return {JSX.Element} A placeholder for asset downloads.
 */
export default function AssetDownloadLoading(): JSX.Element {
    return (
        <div
            role="status"
            aria-label="Loading downloads"
            class="download-assets"
        >
            <div class="heading">
                <h2>
                    <span
                        class="download-loading-bar download-loading-bar--heading"
                        aria-hidden="true"
                    />
                </h2>
                <hr />
            </div>
            <div class="download-select">
                <span>Version:</span>
                <span class="download-loading-bar" aria-hidden="true" />
            </div>
            <div class="build-select">
                <span class="download-loading-bar" aria-hidden="true" />
            </div>
            <div class="download-info">
                <div class="download-link">
                    <span
                        class="download-loading-bar download-loading-bar--button"
                        aria-hidden="true"
                    />
                </div>
                <table>
                    <thead>
                        <tr>
                            <th>Build</th>
                            <th>Release date</th>
                            <th>File size</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr>
                            <td>
                                <span
                                    class="download-loading-bar"
                                    aria-hidden="true"
                                />
                            </td>
                            <td>
                                <span
                                    class="download-loading-bar"
                                    aria-hidden="true"
                                />
                            </td>
                            <td>
                                <span
                                    class="download-loading-bar"
                                    aria-hidden="true"
                                />
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
            <div class="download-notes">
                <h2>Changes summary</h2>
                <p>
                    <span
                        class="download-loading-bar download-loading-bar--notes"
                        aria-hidden="true"
                    />
                </p>
            </div>
        </div>
    );
}
