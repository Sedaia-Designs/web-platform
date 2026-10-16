import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Title } from '@solidjs/meta';
import ProjectHeader from '~/components/sections/projects/project-header';
import DownloadBlenderDevelopment from '~/components/sections/projects/download-blender-development';
import { Grid, GridItem } from '@sedaia/ui';
import BugReporting from '~/components/sections/projects/bug-reporting';

/**
 * Blender Development public download API (current Ktor implementation).
 * Base: https://api.sedaia-designs.org/v1/products/blender-development
 *
 * GET /                         -> { name: "Blender Development", branches }
 *   branches.beta.B1 and branches.canary.C0 are arrays of artifacts. Derive
 *   available major keys from the response; these are the current data keys.
 *   Artifact fields: version, fileName, path, date, size, sizeBytes, sha256,
 *   notes, license, branch, major. `date` is MM/DD/YYYY or null; `size` is a
 *   display label or null. `sizeBytes` and `sha256` are exact file metadata.
 *   `path` is bucket-relative, not an absolute download URL.
 * GET /{branch}                 -> string[] of version keys
 * GET /{branch}/latest          -> one artifact object (highest version)
 * GET /{branch}/{major}         -> artifact[] for that major
 * GET /{branch}/{major}/{semver}        -> one artifact
 * GET /{branch}/{major}/{semver}/{file} -> 302 redirect to the published ZIP
 * GET /{branch}/{major}/{semver}/{file}/sha -> plain-text SHA-256
 *
 * Valid branches: beta, canary. Major keys start with B for beta and C for
 * canary. Use `artifact.fileName` verbatim for {file}; encode path segments.
 * Fetch the catalog for listing and use the API redirect URL for download
 * links. Do not construct a CDN origin from `path` in browser code.
 * Browser requests use this site's /v1 proxy to reach the API.
 * Invalid branch/major returns 400 { code: "invalid_request", message };
 * missing artifact or empty latest branch returns 404 { code: "not_found",
 * message }. The release-publishing POST API in database/plans/release-publishing.md
 * is planned and requires a repository credential; never call it from here.
 */
export default function BlenderDevelopment() {
    return (
        <main>
            <Title>Blender Development - Sedaia Designs</Title>
            <ProjectHeader
                title={'Blender Development for Intellij'}
                description={
                    <p>
                        Tools to help Blender Extension Developers in their
                        favorite IDE
                    </p>
                }
                image={resolveCdnPath(
                    '/images/headers/blend-dev-prototype-screenshot-preview.avif',
                )}
            />
            <article>
                <section id={'summary'}>
                    <h2>About the Project</h2>
                    <p>
                        The Blender Development plugin for PyCharm is a
                        multi-faceted plugin offering deep Blender integration
                        for developers creating Extensions for Blender 3D. The
                        Plugin, written in Kotlin, Makes use of PyCharm's new
                        debugpy integration to provide advanced debugging,
                        Real-Time Development, Blender installation management
                    </p>
                </section>
                <section id={'key-features'}>
                    <h2>Key Features</h2>
                    <Grid class={'feature-grid'}>
                        <GridItem
                            title={'Blender Management'}
                            description={
                                'Manage Blender Installations directly within the IDE, without having to manage multiple installations manually.'
                            }
                        />
                        <GridItem
                            title={'Real-Time Development'}
                            description={
                                'Uses a Bi-directional TCP Connection to provide instant' +
                                ' reloads without having to restart Blender'
                            }
                        />
                        <GridItem
                            title={'Central Project Configuration'}
                            description={
                                'Streamlined Project creation and management with an integrated project' +
                                ' wizard, allowing for multi-source repositories'
                            }
                        />
                        <GridItem
                            title={'Preset Run Configurations'}
                            description={
                                'Includes preset build, run, and validate run configurations ' +
                                ' that read from the shared project configuration for easier development'
                            }
                        />
                    </Grid>
                </section>
                <section id={'instructions'}>
                    <div class={'heading'}>
                        <h2>Operating Instructions</h2>
                    </div>
                    <div class={'standard-container'}>
                        <div class={'instruction-blocks'}>
                            <div class={'instruction-card'}>
                                <h3>Configuration and Setup</h3>
                                <p>
                                    Prerequisites and installation steps for
                                    PyCharm.
                                </p>
                                <ol class={'styled-list'}>
                                    <li>
                                        Ensure <strong>uv</strong> is installed
                                        (the plugin can handle this
                                        automatically).
                                    </li>
                                    <li>
                                        Download the latest ZIP from the{' '}
                                        <a
                                            href="https://codeberg.org/SakuraSedaia/blender_pycharm/releases"
                                            target="_blank"
                                            class={'link'}
                                        >
                                            releases page
                                        </a>
                                        .
                                    </li>
                                    <li>
                                        In PyCharm:{' '}
                                        <strong>
                                            Settings &gt; Plugins &gt; Install
                                            from Disk...
                                        </strong>
                                        .
                                    </li>
                                    <li>
                                        Create a <strong>Blender</strong> Run
                                        Configuration.
                                    </li>
                                    <li>
                                        Enable{' '}
                                        <strong>
                                            Auto-reload extension on save
                                        </strong>{' '}
                                        in Tools settings.
                                    </li>
                                </ol>
                            </div>

                            <div class={'instruction-card'}>
                                <h3>Management & Usage</h3>
                                <p>
                                    How to manage Blender versions and use
                                    reloading.
                                </p>
                                <ul class={'styled-list'}>
                                    <li>
                                        <strong>Blender Management:</strong> Use
                                        the tool window on the right sidebar to
                                        download and manage versions.
                                    </li>
                                    <li>
                                        <strong>Automatic Reload:</strong>{' '}
                                        Triggered on <code>Ctrl+S</code> once
                                        enabled.
                                    </li>
                                    <li>
                                        <strong>Manual Reload:</strong> Use{' '}
                                        <code>Ctrl+Alt+R</code> or the Blender
                                        menu.
                                    </li>
                                    <li>
                                        <strong>Custom Splash:</strong> Add{' '}
                                        <code>splash.png</code> to your project
                                        root.
                                    </li>
                                </ul>
                            </div>
                        </div>
                    </div>
                </section>
                <section id="downloads">
                    <DownloadBlenderDevelopment />
                </section>

                <BugReporting
                    issuesLink={
                        'https://github.com/Sedaia-Designs/blender_pycharm/issues'
                    }
                    projectName={'Blender Development'}
                />
            </article>
        </main>
    );
}
