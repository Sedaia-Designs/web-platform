import { resolveCdnPath } from '@sedaia/cdnHelpers';
import { Title } from '@solidjs/meta';
import ProjectHeader from '~/components/sections/projects/project-header';
import DownloadBlenderDevelopment from '~/components/sections/projects/download-blender-development';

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
                <section id="downloads">
                    <DownloadBlenderDevelopment />
                </section>
            </article>
        </main>
    );
}
