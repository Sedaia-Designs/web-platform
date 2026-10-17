import ProjectHeader from '~/components/sections/projects/project-header';
import DownloadAssets from '~/components/sections/projects/download-assets';
import { Anchor, Grid, GridItem } from '@sedaia/ui';
import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Title } from '@solidjs/meta';
import BugReporting from '~/components/sections/projects/bug-reporting';

/**
 * Sakura Character Rig public download API (current Ktor implementation).
 * Base: https://api.sedaia-designs.org/v1/products/sakura-character-rig
 * Asset Base: https://assets.sedaia-designs.org/downloads/blender/sakura-character-rig
 *
 * GET /                              -> { name, software: "Blender", branches }
 *   branches.release, branches.beta, and branches.canary each contain
 *   { description, versions: Release[] }. Versions are newest-first.
 *   Release fields: version (e.g. "R7.4.1"), date (ISO date or null),
 *   blenderVersion, blenderVersionBasis, changelogRef, changelog, builds.
 *   Build fields: buildKey, label, fileName, path, sizeBytes, sha256, notes.
 *   `buildKey` is the URL key; `path` is bucket-relative.
 * GET /{branch}                      -> string[] of version keys
 * GET /{branch}/latest               -> first/newest Release object
 * GET /{branch}/{major}              -> Release[] for that major
 * GET /{branch}/{major}/{semver}     -> one Release object
 * GET /{branch}/{major}/{semver}/{build}     -> 302 archive redirect
 * GET /{branch}/{major}/{semver}/{build}/sha -> plain-text SHA-256
 *
 * Valid branches: release, beta, canary. Major keys use R, B, C respectively
 * plus a number (e.g. release/R7). For {semver}, pass the numeric full version
 * without its branch letter (e.g. 7.4.1 for catalog version R7.4.1); the API
 * also accepts the major-stripped 4.1 form. Encode {build} as one URL segment.
 * Fetch the catalog for listing; use the API redirect route for download
 * links rather than constructing a CDN URL from `path`.
 * Browser requests use this site's /v1 proxy to reach the API.
 * Invalid branch/major/version syntax returns 400 { code: "invalid_request",
 * message }; missing release/build returns 404 { code: "not_found", message }.
 * The release-publishing POST API in database/plans/release-publishing.md is
 * planned and requires a repository credential; never call it from here.
 */
export default function SacrPage() {
    return (
        <main>
            <Title>SACR - Sedaia Designs</Title>
            <ProjectHeader
                title={"Sakura's Character Rig"}
                description={
                    <p>
                        An Advanced, Customizable, and Lightweight Minecraft
                        character rig for Blender.
                    </p>
                }
                image={resolveCdnPath('/images/headers/sr-gui-preview.avif')}
            />
            <article>
                <section id={'summary'}>
                    <h2>What is SACR?</h2>
                    <p>
                        Sakura's Character Rig, better known as SACR, is a
                        lightweight, advanced, mesh-deform based Minecraft
                        Character Rig that offers great customizability while
                        also being light enough to run on lower end systems.
                        Started as a small project in 2020, SACR has grown into
                        a very capable animation rig, used by{' '}
                        <Anchor
                            href={
                                'https://www.youtube.com/@frostlightstudios1081'
                            }
                        >
                            Frostlight Studios
                        </Anchor>{' '}
                        and my own projects.
                    </p>
                </section>
                <section id={'key-features'}>
                    <h2>Key Features</h2>
                    <Grid class={'feature-grid'}>
                        <GridItem
                            title={'Blender 5.X Compatible'}
                            description={
                                'Compatible with the latest versions of Blender, and receives updates'
                            }
                        />
                        <GridItem
                            title={'Lightweight'}
                            description={'Easy to run on lighter end hardware'}
                        />
                    </Grid>
                </section>
                <section id={'render-example'}></section>
                <section id={'getting-started'}>
                    <h2>Getting Started</h2>
                    <p>
                        Choose a release and build in the download section
                        below. The SACR 7.4.1 guide is still awaiting verified
                        Blender compatibility, installation, and first-use
                        instructions.
                    </p>
                </section>
                <section id={'documentation'}>
                    <h2>Documentation</h2>
                    <p>
                        Read the{' '}
                        <a
                            class={'link'}
                            href="https://docs.sedaia-designs.org/sacr/versions/7-4-1/getting-started/"
                        >
                            getting started guide
                        </a>{' '}
                        or browse the{' '}
                        <a
                            class={'link'}
                            href="https://docs.sedaia-designs.org/sacr/"
                        >
                            Sakura Character Rig documentation
                        </a>
                        .
                    </p>
                </section>
                <section id={'downloads'}>
                    <DownloadAssets />
                </section>

                <BugReporting
                    issuesLink={
                        'https://github.com/Sedaia-Designs/Advanced-Character-Rig/issues'
                    }
                    projectName={'Advanced Character Rig'}
                />
            </article>
        </main>
    );
}
