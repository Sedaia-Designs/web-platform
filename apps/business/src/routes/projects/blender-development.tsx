/**
 * Blender Development public download API (current Ktor implementation).
 * Base: https://api.sedaia-designs.org/v1/project/blender-development
 *
 * GET /                         -> { name: "Blender Development", branches }
 *   branches.beta.B1 and branches.canary.C0 are arrays of artifacts. Derive
 *   available major keys from the response; these are the current data keys.
 *   Artifact fields: version, fileName, path, date, size, sizeBytes, sha256,
 *   notes, license, branch, major. `date` is MM/DD/YYYY or null; `size` is a
 *   display label or null. `sizeBytes` and `sha256` are exact file metadata.
 *   `path` is bucket-relative, not an absolute download URL.
 * GET /{branch}                 -> string[] of major keys, e.g. ["C0"]
 * GET /{branch}/latest          -> one artifact object (highest version)
 * GET /{branch}/{major}         -> artifact[] for that major
 * GET /{branch}/{major}/{file}  -> 302 redirect to the published ZIP
 *
 * Valid branches: beta, canary. Major keys start with B for beta and C for
 * canary. Use `artifact.fileName` verbatim for {file}; encode path segments.
 * Fetch the catalog for listing and use the API redirect URL for download
 * links. Do not construct a CDN origin from `path` in browser code.
 * Browser fetches from this site to the API need Ktor CORS configured for
 * this site's origin or a same-origin proxy; no CORS plugin is wired today.
 * Invalid branch/major returns 400 { code: "invalid_request", message };
 * missing artifact or empty latest branch returns 404 { code: "not_found",
 * message }. The release-publishing POST API in database/RELEASE_PUBLISHING_PLAN.md
 * is planned and requires a repository credential; never call it from here.
 */
export default function BlenderDevelopment() {
    return (
        <main>
            <h1>Blender Development</h1>
        </main>
    );
}
