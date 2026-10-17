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
                        <h2>Getting Started</h2>
                    </div>
                    <ol class={'styled-list'}>
                        <li>
                            Install PyCharm 2026.1 or newer. Download the plugin
                            archive below, then use{' '}
                            <strong>
                                Settings → Plugins → Install Plugin from Disk
                            </strong>{' '}
                            in PyCharm.
                        </li>
                        <li>
                            Create a new <strong>Blender Project</strong> and
                            choose an Add-on or Extension. Configure the Python
                            environment and Blender SDK in the wizard.
                        </li>
                        <li>
                            Select a Blender installation in{' '}
                            <strong>Project Blender Manager</strong>, then use{' '}
                            <strong>Launch Blender</strong> to develop and
                            debug. Enable <strong>Reload on Save</strong> for
                            quick updates.
                        </li>
                        <li>
                            Use <strong>Build or Validate Extension</strong> to
                            check or package an extension before sharing it.
                        </li>
                    </ol>
                </section>
                <section id={'documentation'}>
                    <h2>Documentation</h2>
                    <p>
                        Follow the{' '}
                        <a
                            class={'link'}
                            href="https://docs.sedaia-designs.org/blender-dev/versions/1-0-0-beta-4/getting-started/"
                        >
                            getting started guide
                        </a>{' '}
                        or browse the{' '}
                        <a
                            class={'link'}
                            href="https://docs.sedaia-designs.org/blender-dev/"
                        >
                            Blender Development documentation
                        </a>
                        .
                    </p>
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
