import ProjectHeader from '~/components/sections/projects/project-header';
import {IconBundle} from "@sedaia/ui";

/**
 * Sakura Character Rig public download API (current Ktor implementation).
 * Base: https://api.sedaia-designs.org/v1/project/sakura-character-rig
 * Asset Base: https://assets.sedaia-designs.org/downloads/blender/sakura-character-rig
 *
 * GET /                              -> { name, software: "Blender", branches }
 *   branches.release, branches.beta, and branches.canary each contain
 *   { description, versions: Release[] }. Versions are newest-first.
 *   Release fields: version (e.g. "R7.4.1"), date (ISO date or null),
 *   blenderVersion, blenderVersionBasis, changelogRef, changelog, builds.
 *   Build fields: label, fileName, path, sizeBytes, sha256, notes. `path` is
 *   bucket-relative. IMPORTANT: the route's {build} is the database build_key,
 *   but the catalog currently exposes only `label`, not build_key. These can
 *   differ (e.g. key "Pack" has label "Packaged"; key "default" can display
 *   as "Standard"). Add `buildKey` or an API download URL to the catalog
 *   before generating reliable download links from its build objects.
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
 * Browser fetches from this site to the API need Ktor CORS configured for
 * this site's origin or a same-origin proxy; no CORS plugin is wired today.
 * Invalid branch/major/version syntax returns 400 { code: "invalid_request",
 * message }; missing release/build returns 404 { code: "not_found", message }.
 * The release-publishing POST API in database/RELEASE_PUBLISHING_PLAN.md is
 * planned and requires a repository credential; never call it from here.
 */
export default function SacrPage() {
    return (
        <main>
            <ProjectHeader
                title={"Sakura's Character Rig"}
                description={
                    <p>
                        An Advanced, Customizable, and Lightweight Minecraft
                        character rig for Blender.
                    </p>
                }
                image={'https://assets.sedaia-designs.org/images/headers/sr-gui.avif'}
            />
          <article>
            <section id={"summary"}>
              <h2>What is SACR?</h2>
              <p>
                Sakura's Character Rig, better known as SACR, is a
                lightweight, advanced, mesh-deform based Minecraft
                Character Rig that offers great customizability while
                also being light enough to run on lower end systems. Started as a small project in 2020, SACR has grown into a very capable animation rig, used by <a href={"https://www.youtube.com/@frostlightstudios1081"}>Frostlight
                Studios</a> and my own projects.
              </p>
            </section>
            <section id={"key-features"}>
              <h2>Key Features</h2>
              <div class={"feature-grid"}>

                <div class={"grid-item"}> {
                  /*
                  This will get turned into the
                  {
                  GridItem
                    icon: IconNames,
                    title: JSX.Element | string,
                    description: JSX.Element | string
                  }
                  */}
                  <h3><IconBundle name={"blender-bw"} /> Blender 5.X compatible</h3>
                  <p>
                    Compatible with the latest versions of Blender, and receives updates
                  </p>
                </div>

                <div class={"grid-item"}> {
                  /*
                  This will get turned into the
                  {
                  GridItem
                    icon: IconNames,
                    title: JSX.Element | string,
                    description: JSX.Element | string
                  }
                  */}
                  <h3><IconBundle name={"blender-bw"} /> Blender 5.X compatible</h3>
                  <p>
                    Compatible with the latest versions of Blender, and receives updates
                  </p>
                </div>


              </div>
            </section>
            <section id={"render-example"}>

            </section>
            <section id={"downloads"}>

            </section>
          </article>
          <aside>
            // TODO: Write a scroll tracker here
            <ul>
              <li></li>
            </ul>
          </aside>
        </main>
    );
}
