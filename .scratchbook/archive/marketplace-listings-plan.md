# External Marketplace Listings Plan

This plan adds listings on outside marketplaces, starting with the
[JetBrains Marketplace](https://plugins.jetbrains.com/) and
[Blender Extensions](https://extensions.blender.org/), to the
[release management](../release-management-plan.md) system. A project can then
show where else it can be installed from, with install controls that suit each
platform, beside or instead of the downloads we host on our CDN.

Written 2026-12-13. The platform facts below were checked against the live
APIs that day.

## Contents

1. [Goals](#goals)
2. [What the platforms offer](#platforms)
3. [Design: a platform registry](#registry)
4. [Schema](#schema)
5. [Syncing](#sync)
6. [Install controls and the external-asset rule](#install)
7. [API](#api)
8. [Admin panel](#panel)
9. [Public catalog and sites](#public)
10. [Build order](#order)
11. [Later](#later)
12. [Decisions made](#decisions)
13. [Open questions](#open)

<a id="goals"></a>

## 1. Goals

- **Modular.** Each platform is one module in a registry, with its own typed
  field set. Adding a platform means adding a module, with no migration and no
  change to the routes or panel.
- **Typed fields.** A listing stores `{ platform, fields }`. The platform's
  schema validates the fields in the API, generates the form in the panel and
  types them for the sites, so the three can't drift apart.
- **Facts come from the platform.** Version, size, hash and approval are
  fetched from the platform on a schedule, not typed by hand. The admin enters
  only the identifiers.
- **The sites don't call platform APIs.** The Worker fetches platform data,
  and the catalog carries it. The one outside load is a platform's official
  embed, such as the JetBrains install widget (see [§6](#install)).

<a id="platforms"></a>

## 2. What the platforms offer

### JetBrains Marketplace

Read from `https://plugins.jetbrains.com/api/plugins/33424` (Blender
Development), the Marketplace docs, the vendor pages (checked in a signed-in
browser) and the anonymous routes below, all on 2026-12-13.

| Identifier | Example                               | Used for                                                                                  |
| ---------- | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| Numeric id | `33424`                               | `/api/plugins/{id}`, the embeddable widgets, the IDE's `installPlugin`                    |
| XML id     | `com.sakurasedaia.BlenderDevelopment` | Version downloads by version, and the `plugins/list` XML feeds                            |
| Update id  | `1140410`                             | One uploaded version: `/api/updates/{updateId}` and `/plugin/download?rel=true&updateId=` |
| Link       | `/plugin/33424-blender-development`   | The listing page. Returned by the API as `link`, so it can be synced instead of entered.  |

- **Details** (`/api/plugins/{id}`): `name`, `link`, `xmlId`, `approve`,
  `hasUnapprovedUpdate`, `isHidden`, `isBlocked`, `downloads`, `urls`
  (`sourceCodeUrl`, `bugtrackerUrl`, …), `vendor`, `tags`. It has no version
  field.
- **Channels** (`/api/plugins/{id}/channels`): `["dev"]` for 33424. The
  default (stable) channel is the empty string and isn't in that list. Blender
  Development has published only to `dev`, which is why
  `/api/plugins/{id}/updates` with no channel answers `[]`.
- **Versions per channel** (`/api/plugins/{id}/updates?channel=dev`, name
  case-insensitive): an array of the channel's **approved, listed** updates,
  newest first. Today that's `1.0.0-beta.3` only; `1.0.0-beta.4` (under
  review) is left out. Fields of each update, as returned:

    | Field                                                  | Example                                                            |
    | ------------------------------------------------------ | ------------------------------------------------------------------ |
    | `id`                                                   | `1140410` (the update id)                                          |
    | `pluginId`                                             | `33424`                                                            |
    | `version`                                              | `1.0.0-beta.3`                                                     |
    | `channel`                                              | `dev`                                                              |
    | `approve`                                              | `true` (`false` while under review)                                |
    | `listed`, `hidden`                                     | `true`, `false`                                                    |
    | `cdate`                                                | `"1786868735000"` (milliseconds, **as a string**)                  |
    | `since`, `until`                                       | `"261.0"`, `""` (empty: no upper bound)                            |
    | `sinceUntil`                                           | `"261.0+"`                                                         |
    | `compatibleVersions`                                   | `{ "PYCHARM": "2026.1+", "PYCHARM_COMMUNITY": "build 261.0+", … }` |
    | `size`                                                 | `3671925` (bytes)                                                  |
    | `downloads`                                            | `11`                                                               |
    | `file`                                                 | `33424/1140410/BlenderPythonDevelopment-1.0.0-beta.3.zip`          |
    | `link`                                                 | `/plugin/33424-blender-development/versions/dev/1140410`           |
    | `notes`                                                | The change notes, as HTML                                          |
    | `author`, `modules`, `recalculateCompatibilityAllowed` | Not needed                                                         |

    There's no hash field.

- **One update** (`/api/updates/{updateId}`): the same object, answered
  anonymously even while the update is under review (`1236160`, `1.0.0-beta.4`,
  `approve: false`, `listed: false`).
- **Downloads** (all anonymous; each answers `301` to
  `/files/{file}?updateId=…&pluginId=…&family=INTELLIJ`):
    - `/plugin/download?rel=true&updateId={updateId}`: works for any update,
      including one under review. The form to store.
    - `/plugin/download?pluginId={xmlId}&version={v}&channel={channel}`: needs
      the channel for a non-default channel; without it, it's 404.
- **Channel repository for the IDE**:
  `https://plugins.jetbrains.com/plugins/list?channel=dev` (the short
  `/plugins/dev/list` redirects there) is the XML feed a user adds under
  Settings → Plugins → Manage Plugin Repositories to get `dev` updates. The
  IDE's Marketplace tab, and so the install widget, only see the default
  channel.
- **Install widget**: `mp-widget.js` mounts an iframe from
  `/embeddable/install/{id}` (245 × 48) or `/embeddable/card/{id}` (384 × 319).
  The install path calls the running IDE's built-in server:
  `http://localhost:63342/api/installPlugin?pluginId={id}&action=install`
  (`action=checkCompatibility` answers `{ compatible }`), probing ports from 63342.
- No CORS or rate-limit terms are documented.

### Blender Extensions

Read from `https://extensions.blender.org/api/v1/extensions/` (the whole
public listing: 1,749 rows, about 800 KB, no CORS headers) and the
`sakura-rig-gui` pages.

The entry for **Sakura's Rig Interfaces**, verbatim:

```json
{
    "id": "Sakura_Rig_GUI",
    "schema_version": "1.0.0",
    "name": "Sakura's Rig Interfaces",
    "version": "3.1.0",
    "tagline": "A control script for use with Sakura's Rigs",
    "archive_hash": "sha256:98421bd6…07bf0",
    "archive_size": 23119,
    "archive_url": "https://extensions.blender.org/download/sha256:98421bd6…/add-on-sakura-rig-gui-v3.1.0.zip",
    "type": "add-on",
    "blender_version_min": "4.2.0",
    "website": "https://extensions.blender.org/add-ons/sakura-rig-gui/",
    "maintainer": "SakuraSedaia",
    "license": ["SPDX:GPL-3.0-or-later"],
    "permissions": { "files": "…", "network": "…" },
    "tags": ["Rigging", "User Interface"]
}
```

- **Identifiers**: `id` is the manifest id (`Sakura_Rig_GUI`, case
  significant). The page slug (`sakura-rig-gui`) and type path (`add-ons`)
  aren't derivable from it reliably, but `website` carries both, so only `id`
  must be entered.
- **Fields across the listing**: `id`, `schema_version`, `name`, `version`,
  `tagline`, `archive_hash`, `archive_size`, `archive_url`, `type`
  (`add-on`, `theme`, `asset-library`), `blender_version_min`,
  `blender_version_max`, `website`, `maintainer`, `license`, `permissions`,
  `platforms`, `tags`.
- **One row per platform build.** 61 ids appear more than once, one row per
  `platforms` value (`windows-x64`, `macos-arm64`, `linux-x64`), each with its
  own archive.
- **Latest version only.** The API lists the current version. Older ones are
  only on the HTML page `/add-ons/{slug}/versions/` (3.0.0 is there).
- **Install**: the site's "Drag and Drop into Blender" control is a
  `draggable` link to the archive URL with
  `?repository=%2Fapi%2Fv1%2Fextensions%2F&blender_version_min=4.2.0`
  appended. Blender recognizes a dropped link of that shape and installs from
  that repository. This needs no script, so we can render it ourselves.
- The only other API route is the authenticated version upload
  (`POST /api/v1/extensions/{id}/versions/upload/`), relevant to
  [CI publishing](#later).

<a id="registry"></a>

## 3. Design: a platform registry

Platforms are **code, not rows**: each needs its own URL builders, sync logic
and install control, so a database table of platforms would only duplicate
the registry. Listings, which are data, go in the database.

**Where it lives.** A new `marketplaces` module in `@sedaia/lib` (the field
schemas and pure helpers the API, panel and sites all use), with the response
types in `@sedaia/types` beside `ProductCatalog`. Sync code that calls
`fetch` stays in `apps/api-worker`, since only the Worker runs it.

```ts
// @sedaia/lib — one module per platform, collected in one registry
interface FieldSpec {
    label: string;
    help?: string;
    placeholder?: string;
}

interface PlatformDefinition<
    Key extends string,
    Fields extends z.ZodObject,
    Snapshot extends z.ZodObject,
> {
    key: Key; // 'jetbrains-marketplace'
    name: string; // 'JetBrains Marketplace'
    domain: string; // 'https://plugins.jetbrains.com/'
    fields: Fields; // what the admin enters
    fieldSpecs: Record<keyof z.infer<Fields>, FieldSpec>; // drives the panel form
    snapshot: Snapshot; // what a sync stores
    pageUrl(fields: z.infer<Fields>, snapshot?: z.infer<Snapshot>): string;
    state(snapshot: z.infer<Snapshot>): 'live' | 'pending' | 'unavailable'; // see §9
}
```

The stored listing is a discriminated union, so code that switches on
`platform` gets the right `fields` type:

```ts
type MarketplaceListing =
    | {
          platform: 'jetbrains-marketplace';
          fields: JetBrainsFields;
          snapshot: JetBrainsSnapshot | null;
      }
    | {
          platform: 'blender-extensions';
          fields: BlenderFields;
          snapshot: BlenderSnapshot | null;
      };
```

Name and domain come from the registry, not from each row, so renaming a
platform is one change and a row can't disagree with it.

### Field sets

**JetBrains Marketplace** (`jetbrains-marketplace`)

| Field      | Required | Example                               | Note                                            |
| ---------- | -------- | ------------------------------------- | ----------------------------------------------- |
| `pluginId` | yes      | `33424`                               | Numeric id, `^[1-9][0-9]*$`                     |
| `xmlId`    | no       | `com.sakurasedaia.BlenderDevelopment` | Filled by the first sync and checked against it |
| `channels` | no       | `{ "beta": "dev" }`                   | Project branch key → Marketplace channel        |

`channels` maps the project's branches to Marketplace channels, `""` being
the default channel. A branch left out isn't published to the Marketplace.
Left empty, it's `{ <first branch>: "" }`. The API refuses a branch the
project doesn't have, and the sync reports a channel that
`/api/plugins/{id}/channels` doesn't list.

Snapshot, from `/api/plugins/{id}`, `/channels` and `/updates?channel=` for
each mapped channel:

```ts
interface JetBrainsSnapshot {
    pageUrl: string; // 'https://plugins.jetbrains.com' + link
    xmlId: string;
    name: string;
    approved: boolean; // the plugin's own `approve`
    hidden: boolean; // isHidden
    blocked: boolean; // isBlocked
    downloads: number;
    channels: string[]; // what /channels answered, plus '' when the default has updates
    updates: {
        // approved, listed updates of mapped channels, newest first
        updateId: number;
        version: string;
        channel: string;
        branchKey: string; // from the mapping
        date: string; // from cdate, YYYY-MM-DD
        since: string;
        until: string | null; // '' becomes null
        sizeBytes: number;
        downloads: number;
        pageUrl: string; // from link
        downloadUrl: string; // /plugin/download?rel=true&updateId=
    }[];
}
```

Updates under review aren't in the lists, so they never reach the site.
Change notes (`notes`) aren't kept: our changelog is the source.

The `slug` and `type` from the example in the request aren't fields: `link`
from the API replaces the slug, and every Marketplace page is under
`/plugin/`, so `type` has nothing to select. Either can come back as a field
if a use appears.

**Blender Extensions** (`blender-extensions`)

| Field         | Required | Example          | Note                                                                                   |
| ------------- | -------- | ---------------- | -------------------------------------------------------------------------------------- |
| `extensionId` | yes      | `Sakura_Rig_GUI` | The manifest id, case kept                                                             |
| `platform`    | no       | `windows-x64`    | Only for an extension published per OS; empty keeps every row and the site picks by OS |

Snapshot: per matching row `version`, `archiveUrl`, `archiveSize`,
`archiveHash`, `platforms`; and once `name`, `tagline`, `type`, `website`,
`blenderVersionMin`, `blenderVersionMax`, `license`, `permissions`, `tags`.

<a id="schema"></a>

## 4. Schema

```sql
CREATE TABLE release_listings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES release_projects (id) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK (platform ~ '^[a-z0-9]+(-[a-z0-9]+)*$'), -- a registry key; the API checks it exists
    fields JSONB NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
    identity TEXT NOT NULL,               -- the registry's identity(fields), e.g. '33424' or 'Sakura_Rig_GUI'
    snapshot JSONB,                       -- null until the first successful sync
    page_url TEXT,                        -- the registry's pageUrl, stored with the snapshot
    state TEXT CHECK (state IN ('live', 'pending', 'unavailable')), -- the registry's state, likewise
    synced_at TIMESTAMPTZ,
    sync_error TEXT,                      -- last failure, cleared on success
    hidden BOOLEAN NOT NULL DEFAULT FALSE, -- the admin's own switch, apart from the platform's state
    display_order SMALLINT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (platform, identity),
    UNIQUE (project_id, display_order) DEFERRABLE INITIALLY IMMEDIATE
);
```

- **Field validation is in TypeScript**, against the registry, before any
  write; the database only checks that `fields` is an object. A JSON Schema
  in SQL would duplicate the registry.
- **One identity per platform**: the API stores the registry's
  `identity(fields)` in `identity`, and `UNIQUE (platform, identity)` stops two
  projects (or one twice) claiming the same plugin. A new platform needs no
  index change, unlike an index over each platform's key field.
- **No external-only projects for now** (decided 2026-12-13). Every listing
  belongs to a project that also hosts its files: Sakura's Rig Interfaces
  (`Sakura_Rig_GUI`) is the add-on the full SACR builds bundle (as RC4 is
  packaged), so its Blender Extensions page is a listing on Sakura Character
  Rig. `cdn_prefix` stays required.
- `updated_at` is bumped by `set_updated_at()` for the same `updatedAt`
  checks as the other tables, but its trigger is declared
  `BEFORE UPDATE OF fields, hidden, display_order`, so sync writes (`snapshot`,
  `synced_at`, `sync_error`) don't bump it and never make the admin's form
  stale.
- `sedaia_admin_api` gets `SELECT, INSERT, UPDATE, DELETE`.

**Migration.** Folded into `017_release_management.sql`, as the upload hash
was: Neon has had no migration since this branch started (checked
2026-12-13).

<a id="sync"></a>

## 5. Syncing

- Each platform has a `sync` function in `apps/api-worker/src/v2/admin/releases/listings/`
  that takes the listings of that platform and returns a snapshot or an error
  for each. Blender fetches the whole listing **once per run** and matches
  every Blender listing in it (about 800 KB, well inside the 128 MB limit).
  JetBrains fetches `/api/plugins/{id}`, `/api/plugins/{id}/channels` and
  `/api/plugins/{id}/updates?channel={channel}` for each mapped channel, per
  listing.
- **When**: from the existing hourly cron, for listings whose `synced_at` is
  older than 6 hours (`LISTING_SYNC_INTERVAL`), isolated from the purge runs as
  renders and releases are from each other. Also on save, and from a
  **Check now** action in the panel.
- **Validation**: every response is parsed with the platform's Zod schema.
  A failure keeps the old snapshot and records `sync_error`. A 404 or an id
  that isn't in the Blender listing sets `state` to `missing`; any other
  failure sets it to `error` (decided 2026-12-13, replacing step 3's
  `unavailable` for a missing id and its kept state for an outage). Both show
  on the panel and the site until a sync succeeds.
- **Checks on save**: the API syncs before committing a new listing and
  refuses it (422 `listing_not_found`) when the platform doesn't know the id.
  A JetBrains plugin that exists but isn't approved is accepted; its snapshot
  says so. A platform that can't be reached doesn't block the save: the
  listing is stored with `state` `error` and the cron retries it.
- **Cache**: when a sync changes a snapshot that the catalog shows, purge
  `catalog-releases-<slug>`.
- **Audit**: `release_listing.create`, `release_listing.update`,
  `release_listing.delete`, and `release_listing.sync` for failures and for
  successes that changed the snapshot (not for every unchanged run).
- Outbound requests send a generic `User-Agent` (`sedaia-catalog-sync`).

<a id="install"></a>

## 6. Install controls and the external-asset rule

**Marketplace widgets are an exception to the external-asset rule**
(decided 2026-12-13, recorded in `CLAUDE.md`). A platform's own embed is
populated with the platform's own data and installs from the platform, so it
is loaded from the platform rather than rebuilt. The exception covers only a
platform's official embed script and frames, not images or fonts taken from
it.

| Platform  | Control                                                                                                                                                                                                                                                                                                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JetBrains | For a default-channel listing, the official **Install** widget: `mp-widget.js` from `plugins.jetbrains.com`, then `MarketplaceWidget.setupMarketplaceWidget('install', pluginId, element)` on the component's own element, plus **View on JetBrains Marketplace**. The script is loaded once, on first mount, never in the page's `<head>` for every route. |
| Blender   | Blender Extensions offers no embed script. Its "Drag and Drop into Blender" control is a plain link, so it's rebuilt as ours: a `draggable` link to `archiveUrl` + `?repository=%2Fapi%2Fv1%2Fextensions%2F&blender_version_min={min}`, plus **View on Blender Extensions**.                                                                                |

**JetBrains channels.** The widget and the IDE's Marketplace tab install from
the default channel only. A branch mapped to another channel (Blender
Development's beta → `dev`) gets no widget; it shows the channel's repository
URL (`https://plugins.jetbrains.com/plugins/list?channel={channel}`) with a
Copy button and the steps to add it (Settings → Plugins → ⚙ → Manage Plugin
Repositories), beside the link to the version's Marketplace page. The URL
is read-only with a Copy button; the steps sit in a collapsed "How to add
this repository" section (decided 2026-12-13).

**CSP.** The business site's CSP (`apps/business-svelte/vite.config.ts`) is
`script-src 'self'` with no `frame-src`, so it blocks the widget. Product
pages need `script-src` and `frame-src` for `https://plugins.jetbrains.com`.
The registry gives each platform an optional `embedOrigins` list, and the
site's CSP adds every platform's origins from it, so a new platform's embed
doesn't need a hand edit to the CSP. The origins go in for every route, in
dev and production alike (decided 2026-12-13), so the widget can be tried on
`localhost`; only the component loads the script.

**Install from the IDE.** The widget's iframe calls the running IDE's server
(`localhost:63342/api/installPlugin`) itself, so nothing on our side talks to
`localhost`. Whether the widget works for a plugin that isn't approved yet is
unknown, which is why a pending listing shows no widget (see [§9](#public)).

The controls are one component per platform in `@sedaia/ui`, chosen by a map
keyed on the platform key, so a new platform's site control is one more
entry. The business site gets them when it moves to `/v2/products`.

<a id="api"></a>

## 7. API

Under `/v2/admin/releases`, with the same guards as project settings
(`requireSession()`, `requireRole('sudoer')`), Zod bodies and
`{ code, message }` errors.

| Method   | Path                                  | Does                                                                  |
| -------- | ------------------------------------- | --------------------------------------------------------------------- |
| `GET`    | `/platforms`                          | The registry: key, name, domain, field specs (drives the panel form)  |
| `GET`    | `/projects/{slug}/listings`           | The project's listings with fields, snapshot, sync state              |
| `POST`   | `/projects/{slug}/listings`           | Add one (`{ platform, fields }`); syncs first                         |
| `PATCH`  | `/projects/{slug}/listings/{id}`      | Edit fields or `hidden` (`updatedAt` checked); re-syncs on new fields |
| `PUT`    | `/projects/{slug}/listings/order`     | Reorder (`{ listingIds }`, as builds do)                              |
| `POST`   | `/projects/{slug}/listings/{id}/sync` | Check now                                                             |
| `DELETE` | `/projects/{slug}/listings/{id}`      | Remove (no grace period: nothing is hosted)                           |

`GET /projects` gains each project's listings (platform and state), for the
projects page's badges.

<a id="panel"></a>

## 8. Admin panel

- **Project settings** gains a **Marketplaces** fieldset: one row per
  listing with the platform name, its fields (inputs generated from
  `fieldSpecs`), the synced name and version, a state chip, last synced,
  **Check now**, Hidden, Up/Down and Remove. **Add listing** picks a platform,
  then shows its fields. Rows save on their own, as build rows do.
- **State chips** (decided 2026-12-13): Live, Pending approval, Unavailable,
  Missing, Error, and Not synced for a listing with no state yet. Missing and
  Error show the sync error message under the chip on the settings row.
  Unavailable is the chip alone: the panel doesn't say whether the platform
  hid or blocked it.
- **JetBrains channel map** (decided 2026-12-13): one row per saved project
  branch, with a Publish checkbox and a channel text box (blank is the
  default channel). With nothing checked, a note says the first branch
  publishes to the default channel.
- **Projects page**: cards show a badge per listing with its platform name and
  state chip; a listing the admin hid is shown dimmed with a Hidden mark
  (decided 2026-12-13).

<a id="public"></a>

## 9. Public catalog and sites

`release_catalog` gains a `listings` array per project: platform key, page
URL, state, fields and snapshot, for every listing that isn't `hidden` and
has been synced at least once (successfully or not). A project with no
listings shows no marketplace section. The page URL and state are computed by the
registry and stored on sync in `page_url` and `state`, so the view needn't
know platform rules. The view can't know platform names, so the **API adds
`name` and `domain`** from the registry when it parses the row.
`ProductCatalog` in `@sedaia/types` gets the matching
`listings: ProductListing[]`.

**Listing states** (decided 2026-12-13: our own downloads are published
whether or not a platform has approved the listing, and a pending listing is
still shown):

| State         | When                                                                                                                                   | Site shows                                                                                                    |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `live`        | Blender: present in the API. JetBrains: the plugin is approved and a mapped channel has a listed update                                | The install control and the platform link                                                                     |
| `pending`     | Known to the platform, with nothing approved to show yet (JetBrains: plugin `approve: false`, or no listed update in a mapped channel) | "Coming to JetBrains Marketplace, pending approval": no widget, no link, since the page may not be public yet |
| `unavailable` | Hidden or blocked on the platform                                                                                                      | The platform name with an "Unavailable" status; no install control                                           |
| `missing`     | The last sync found no such listing on the platform (404, or the Blender id or OS build isn't listed)                                 | The platform name with a "Missing" status; no install control                                                |
| `error`       | The last sync couldn't reach the platform or use its answer, or the stored fields no longer fit it                                    | The platform name with an "Error" status; no install control                                                 |

`missing` and `error` are set by a failed sync, not by the registry's
`state(snapshot)`, and the next successful sync replaces them. A listing in
either may have no snapshot (one saved while its platform was down), so
`ProductListing.snapshot` is nullable for those states, and so is `pageUrl`
when it can't be worked out from the fields. Decided 2026-12-13: products
with a listing show its status on the panel and the site, whatever it is;
products without one show nothing.

A pending listing turns live on the first sync after approval, with no admin
step. Blender Development is the case today: its downloads are on our CDN,
and its Marketplace listing (33424) is pending.

The sites stay on `/v1` until the admin panel is published, so nothing on the
business site changes now. When it moves to `/v2/products`, the product pages
render an **Also available on** section from `listings` beside the downloads
table. `DownloadSource` in `apps/business-svelte` becomes the project slug at
that point.

<a id="order"></a>

## 10. Build order

Each step is tested with Vitest before the next starts and committed on its
own, as in the release plan.

1. **Registry** in `@sedaia/lib` and types in `@sedaia/types`: the two
   platforms' field and snapshot schemas, `pageUrl`, `state`, `identity`,
   `embedOrigins`, the Blender drag URL builder. Tests against saved copies
   of the real responses (the Sakura entries above, `/api/plugins/33424`, its
   `/channels`, `/updates?channel=dev` and `/api/updates/1236160`).
   **Done 2026-12-13** in `packages/lib/src/lib/marketplaces/`
   (`platform.ts`, `jetbrains.ts`, `blender.ts`, `index.ts`), exported from
   `@sedaia/lib`, which now depends on `zod` and `@sedaia/types`. Types are in
   `@sedaia/types` `api/v2/responses/listings.ts` (`JetBrainsFields`,
   `JetBrainsSnapshot`, `JetBrainsUpdate`, `BlenderFields`, `BlenderSnapshot`,
   `BlenderArchive`, `ListingState`, `MarketplacePlatformKey`,
   `MarketplaceListingData`); each Zod schema `satisfies` its type. Beyond the
   plan:
    - The platforms' **response schemas and snapshot builders are pure and in
      the lib** (`jetBrainsSnapshot(channelMap, { plugin, channels, updates })`,
      `blenderSnapshot(fields, response)`), with the API URL builders, so the
      Worker's sync only fetches and parses. `blenderSnapshot` parses only the
      matching rows, so another extension's odd row can't fail a run; it
      returns null when the id (case-sensitive) or the chosen OS build isn't
      listed.
    - `BlenderSnapshot` has `pageUrl` (from `website`), `archives[]` (one per
      OS row, `platforms: []` meaning every OS) and `blocked`, from the
      listing's `blocklist`, which makes it `unavailable`.
    - JetBrains helpers: `jetBrainsChannelMap(fields, branchKeys)` (empty →
      `{ first: '' }`), `jetBrainsUnknownBranches`, `jetBrainsUnknownChannels`
      (the default channel is always known), `jetBrainsDownloadUrl`,
      `jetBrainsChannelRepositoryUrl`.
    - Registry helpers: `marketplacePlatforms`, `isMarketplacePlatform`,
      `parseListingFields(platform, fields)` → `{ success, listing }` or
      `{ error: 'unknown_platform' | 'invalid_fields', issues }`,
      `listingIdentity`, `listingPageUrl`, `listingState` (null before the
      first sync), `marketplacePlatformSummaries()` for `GET /platforms`, and
      `marketplaceEmbedOrigins()` for the CSP. `FieldSpec` gained `kind`
      (`text` | `branch-map`) and `required`.
    - Fields are strict objects: unknown keys such as `slug` are refused.
    - Fixtures are trimmed copies (no email, author or change notes) in
      `fixtures/`, read with `fs` in the tests.
    - Not done yet: `ProductCatalog.listings` waits for step 2, when the view
      produces it. How a listing that has **gone** from its platform becomes
      `unavailable` (the snapshot is kept on a sync error) is left to step 3.
2. **Migration**: `release_listings` and the `listings` part of
   `release_catalog`, folded into `017`, with grants. Rehearsed on a
   throwaway database.
   **Done 2026-12-13** in `database/017_release_management.sql`, rehearsed on
   a throwaway PostgreSQL 18 container (all migrations from empty, the
   runner's catalog checks, then inserts, updates and refusals by hand, the
   admin API role's four grants, and `api-worker`'s `flow.db.test.ts`), not
   yet on Neon. The runner checks that every project's `listings` is an
   array, that it holds exactly the public listings, and their keys and
   state. `ProductListing` (in `listings.ts`) is the catalog's type, and
   `ProductCatalogSchema` in `apps/api-worker/src/v2/products/schemas.ts`
   checks each listing against the registry. Beyond the plan:
    - **`page_url` and `state` columns** (state `CHECK` live, pending,
      unavailable; `page_url` `https://`), and a `release_listings_synced`
      check that the snapshot, page URL and state are null together.
      `snapshot` must be an object, `identity` not blank, `display_order`
      not negative.
    - **The view leaves out `unavailable` listings** as well as hidden and
      unsynced ones, since the site shows nothing for them; the panel reads
      the table. A catalog listing's state is `live` or `pending`.
    - **The API adds `name` and `domain`** from the registry, rather than the
      view, and parses `fields` and `snapshot` with the platform's schemas. A
      listing whose platform has left the registry, or whose stored data no
      longer parses, is dropped from the catalog rather than failing it; the
      next sync rewrites it.
    - `synced_at` is the last attempt, successful or not, so a failing
      listing waits the interval like the others.
    - For step 3: the trigger fires on `UPDATE OF fields`, so a sync that
      writes `fields` (filling `xmlId`) bumps `updated_at`. Fill `xmlId` on
      save, where the API syncs before committing, and keep the cron's
      writes to the sync columns.
3. **Sync** functions and the cron step, with fetch mocked; one `*.db.test.ts`
   for the write and the trigger.
   **Done 2026-12-13** in `apps/api-worker/src/v2/admin/releases/listings/`:
   `fetch.ts` (`fetchPlatformJson`, `ListingSyncError`, `ListingSyncResult`),
   `jetbrains.ts` (`syncJetBrainsListings`), `blender.ts`
   (`syncBlenderListings`), `sync.ts` (`syncListings`, which checks stored
   fields with `parseListingFields` and hands each platform its listings),
   `sql.ts` (`listDueListings`, `writeSyncSuccess`, `writeSyncFailure`) and
   `cron.ts` (`syncDueListings`), run by `cleanUp` after the render and
   release purges, in the same try/catch isolation. Constants
   `LISTING_SYNC_INTERVAL` (`'6 hours'`), `LISTING_SYNC_BATCH` (50),
   `LISTING_SYNC_TIMEOUT_MS` (15 s) and `LISTING_SYNC_USER_AGENT`. Specs with
   `fetch` stubbed on the lib's fixtures (`src/test/marketplaces.ts` reads
   them), and `sql.db.test.ts`, run on a throwaway PostgreSQL 18 container
   with every migration. Decided, and beyond the plan:
    - **Gone from the platform** (decided 2026-12-13): a 404 from
      `/api/plugins/{id}`, or a Blender id (or OS build) missing from the
      listing, is failure reason `not_found`. It keeps the snapshot, records
      `sync_error`, and sets `state` to `unavailable`, so the view drops it at
      once; the next successful sync sets the state from the snapshot again
      and clears the error. A listing never synced has no state to set (the
      `release_listings_synced` check) and only records the error. One miss is
      enough: both platforms answer from their own database, and a wrong
      `unavailable` lasts at most one interval. An **empty** Blender listing
      fails every Blender listing as `invalid_response` instead, since it
      means an outage, not every extension removed.
    - **Failure reasons**, recorded in the audit: `not_found`, `http_error`,
      `network_error` (including the timeout), `invalid_response`,
      `unknown_channels` (a mapped channel `/channels` doesn't list: a failure
      before any `/updates` fetch, not a warning beside a new snapshot),
      `xml_id_mismatch` (a stored `xmlId` that disagrees with the plugin's),
      `unknown_platform` and `invalid_fields` (stored data the registry
      refuses, failed without a fetch). `sync_error` is cut to 500
      characters.
    - **A listing edited meanwhile is left alone**: both writes lock the row
      only while `updated_at` is still the version read (as text, to keep its
      microseconds), so a sync of old fields never overwrites a save's.
      Neither write touches `fields`, `hidden` or `display_order`, so neither
      bumps `updated_at` (checked in the DB spec).
    - **Change detection is in SQL**: each write returns whether the snapshot
      changed (`jsonb` equality, so key order doesn't count), the old and new
      state and page URL, and `catalogChanged`: the snapshot, page URL or
      state changed and the listing was or is shown in the catalog (not
      hidden, synced, not `unavailable`). The cron purges
      `catalog-releases-<slug>` for those, once per run, through
      `purgeAfterRun`.
    - **Audit** `release_listing.sync` under `cron` (added to
      `ReleaseAction`): `success` only when the snapshot changed, with the
      state (and page URL when it changed); `failure` for every failure, with
      the reason, message and any state change. A failing listing is audited
      every interval (four a day) until fixed.
    - JetBrains listings sync one after another; the Blender listing is
      fetched once per run, beside them. The cron also logs each failure.
4. **Listing routes**, in two parts, each committed on its own:
    - **4a. Error and Missing states** (decided 2026-12-13, see [§9](#public)):
      `ListingState` gains `missing` and `error`; the registry's
      `state(snapshot)` still answers `live`, `pending` or `unavailable`. In
      `017`: the state `CHECK`, `release_listings_synced` relaxed so an
      `error` or `missing` listing may have no snapshot, and the catalog view
      showing every listing that isn't hidden and has a state; the runner's
      checks to match. Step 3's failure write sets `missing` for `not_found`
      and `error` for any other reason, snapshot or not, and fills `page_url`
      from the fields when it has none; `catalogChanged` follows the new
      view. `ProductListing` and `ProductCatalogSchema` accept the new states
      with a nullable snapshot and page URL.
      **Done 2026-12-13.** `SnapshotListingState` (live, pending,
      unavailable) in `listings.ts` is what `PlatformDefinition.state` and
      `listingState` answer; `ListingState` adds `missing` and `error`.
      `ProductListing` is a union per state, so live, pending and unavailable
      keep a non-null snapshot and `pageUrl`. In `017`,
      `release_listings_synced` became
      `release_listings_snapshot_has_state_and_page_url` and
      `release_listings_snapshotless_state_is_failure`; the view shows
      `NOT hidden AND state IS NOT NULL`. `writeSyncFailure(db, listing,
      { message, state, pageUrl })` sets the state and
      `page_url = COALESCE(page_url, pageUrl)`; cron.ts works out the fallback
      with `pageUrlFromFields` (null when the fields don't parse).
      `productListing` drops a live, pending or unavailable listing without a
      snapshot or page URL, and any listing whose present snapshot doesn't
      parse. Tested with mocks (cron, products) and on a throwaway PostgreSQL
      18 (DB specs, `verify-catalog`). This supersedes step 2's "view leaves
      out unavailable listings" and step 3's "gone → unavailable".
      For 4b: a route that saves while the platform is down calls the same
      failure write (or an insert with `state` `error`, no snapshot, and
      `page_url` from the fields).
    - **4b. Routes** (§7), with these decided 2026-12-13: a create or field
      edit whose sync fails with `not_found` is refused 422
      `listing_not_found`, and `unknown_channels` or `xml_id_mismatch` 422
      with that code; any other sync failure saves the listing with `state`
      `error`. A project edit that removes a branch a JetBrains listing maps
      is refused 409, as for a branch with releases. Every write answers the
      project's listings; **Check now** answers 200 with the failure recorded
      on the listing.
      **4b-1 done 2026-12-13** (SQL and project changes): in
      `listings/sql.ts`, `listListings`, `getListing` (with `updatedAt` as
      text for the sync writes), `lockListing`, `insertListing` (end of the
      order; call after `lockProject`), `updateListing(db, id, { save?,
      hidden? })` with `ListingSave`, `orderListings` (defers
      `release_listings_project_id_display_order_key`), `deleteListing`
      (answers whether the catalog showed it) and `mappedBranchKeys`.
      `ReleaseListingResponse` and `ReleaseListingBadge` in `types.ts`;
      `projectJson` gains `listings` badges. `listingConflictMessage` in
      `errors.ts` maps `release_listings_platform_identity_key`. Project PATCH
      refuses 409 a removed branch a JetBrains listing maps, checked in code
      (no constraint) before the password confirmation is consumed. Audit
      actions `release_listing.create`, `.update`, `.delete` added. DB specs
      in `listings/sql.db.test.ts` ("listing panel queries").
      For 4b-2: the listing routes don't re-check mapped branches; they
      refuse unknown branches with `jetBrainsUnknownBranches`, under
      `lockProject` so a project edit can't race them.
      **4b-2 done 2026-12-13** (routes), so **step 4 is done**: in
      `listings/routes.ts` (`listingRoutes`, mounted in `releases/index.ts`
      before release.ts's `/:id`), with helpers in `listings/save.ts`
      (`pageUrlFromFields`, moved from cron.ts; `checkListingFields`;
      `listingSaveFor`, which fills `xmlId` and builds the `error` save).
      Schemas `listingId`, `listingCreate`, `listingEdit` (fields and/or
      hidden; a `platform` sent is ignored) and `listingOrder`. Answers are
      `ReleaseListingDetail` (`ReleaseListingResponse` + registry `name` and
      `domain`, null for a platform no longer in the registry), always the
      project's whole list. `unprocessable()` answers the 422s;
      `purgeListingsCatalog` shares `purgeCatalog`'s helper; `staleRow`
      takes `'listing'`. Beyond the plan:
        - PATCH checks `updatedAt` early to the millisecond, before any
          fetch, and decides under `lockListing`; fields are compared with
          the stored ones after the registry parses both, and only new ones
          sync. A PATCH that changes nothing writes and purges nothing but
          is still audited.
        - Check now is audited with `superseded: true` when the listing was
          edited during the sync (nothing written).
        - Field refusals are 400 `invalid_request`, audited with reason
          `unknown_platform`, `invalid_fields` or `unknown_branches`.
      Tested in `listings/routes.test.ts` (55 specs, SQL and `syncListings`
      mocked). Not in OpenAPI: the admin release routes aren't.
      For step 5: the admin app is SolidJS (`apps/sedaia-admin`, see its
      `AGENTS.md`), with its own copies of the API types in
      `src/types/releases.ts`. `ReleaseProjectResponse` there needs
      `listings` (badges: id, platform, state, hidden), and the listing
      types and calls go beside `src/api/releases/projects.ts`. The project
      settings form is `src/lib/releases/settings/form.ts` with
      `pages/private/releases/ProjectSettings.tsx`; the projects page is
      `ReleaseProjects.tsx`. Field inputs come from `GET /platforms`'s
      `fieldSpecs` (`kind` `text` or `branch-map`). Every listing write
      answers the whole list, so the fieldset can replace its state from
      each answer.
5. **Panel**: the Marketplaces fieldset and badges.
   **Done 2026-12-13** in `apps/sedaia-admin/src`: listing types copied into
   `types/releases.ts` (`ReleaseListingBadge`, `ReleaseListingResponse`,
   `ReleaseListingDetail`, `ListingPlatform`, `ListingFieldSpec`;
   `ReleaseProjectResponse.listings`; the three 422 codes in
   `ReleaseErrorCode`); calls in `api/releases/listings.ts` (`createListing`,
   `patchListing`, `orderListings`, `syncListing`, `deleteListing`, through
   `sendRelease`) and the `listPlatforms` and `listListings(slug)` queries;
   pure helpers in `lib/releases/settings/listings.ts` (`listingStateName`,
   `platformName`, `moveListing`, `channelRows`/`channelMap`, `listingForm`,
   `listingFields`, `listingChanged`, `syncedSummary`). Components in
   `components/releases/settings/`: `MarketplacesFieldset` (shown on an
   existing project only, after Branches), `ListingRow`, `NewListingRow`,
   `ListingFields` (text inputs and the per-branch channel rows) and
   `ListingStateChip`, which `ProjectCard` reuses for its badges. Tested with
   Vitest in jsdom (`api/releases/listings.spec.ts`,
   `lib/releases/settings/listings.spec.ts`, `listings.spec.tsx`, new
   `ProjectCard` and `ProjectSettings` specs), API mocked; not tried in a
   browser yet. Beyond the plan:
    - The fieldset sits inside the project `<form>`, but its inputs carry a
      `form=` id of their own and its buttons are `type=button`, so the
      project's Save, validation and "Not saved" ignore it. Unsaved listing
      edits aren't covered by the leave guard.
    - Fields save with **Save listing** (with Reset); Hidden saves when
      toggled, sending only `{ updatedAt, hidden }`. Remove confirms in the
      row, as `BuildRow` does. A `stale_row` refusal shows its message and
      revalidates `listListings`.
    - An optional text left blank is left out of `fields`, and so is a channel
      map with nothing checked (the API then uses the first branch).
    - After each write the list is replaced from the answer and
      `listReleaseProjects` is revalidated, for the cards' badges. The cards
      read platform names from `listPlatforms` (keys as the fallback) and
      fetch it only for a project with listings.
   For step 6: `@sedaia/ui` has `svelte` and `solid` entries; the business
   site is SvelteKit and Solid is frozen, so the controls go in
   `packages/ui/src/svelte` only. The CSP is in
   `apps/business-svelte/vite.config.ts` (`script-src 'self'`, no
   `frame-src`); add `marketplaceEmbedOrigins()` there.
6. **Site controls** in `@sedaia/ui` (the JetBrains widget wrapper and the
   Blender drag link) and the CSP origins from the registry, built now and
   used by the business site when it moves to `/v2/products`.
   **Done 2026-12-13** in `packages/ui/src/svelte/components/marketplaces/`:
   `MarketplaceListing.svelte` (the dispatcher, `listing: ProductListing`,
   picking from a `Record<MarketplacePlatformKey, Component>` map; `pending`
   reads "Coming to <name>, pending approval"; `unavailable`, `missing` and
   `error` show the name with the status as text), `JetBrainsListing.svelte`,
   `BlenderListing.svelte`, `CopyField.svelte` and `embed-script.ts`
   (`loadScriptOnce`, a module-level promise per URL appended to `body`;
   `loadJetBrainsWidget`). The three listing components are exported from
   `@sedaia/ui/svelte`, which now depends on `@sedaia/lib` and
   `@sedaia/types`. The business CSP spreads `marketplaceEmbedOrigins()` into
   `script-src` and a new `frame-src`; `@sedaia/lib` is in its
   `ssr.noExternal`. Tested in headless Chromium
   (`MarketplaceListing.svelte.spec.ts`, 15 specs with `./embed-script`
   mocked; `embed-script.svelte.spec.ts` with `data:` scripts), and the
   prerendered pages' CSP checked in a build. Beyond the plan:
    - The widget script is `https://plugins.jetbrains.com/assets/scripts/mp-widget.js`
      (checked live 2026-12-13; `/static/js/` answers 403). The widget is
      mounted only when the snapshot has a default-channel update; if the
      script fails, a note points to the Marketplace page.
    - Each mapped named channel shows its newest update, labelled with the
      branch key and version.
    - Blender: one drag link per archive, labelled with its OS builds when
      there are several; an empty `blenderVersionMin` falls back to the
      plain archive URL. Picking an archive by the visitor's OS is left for
      the site move.
    - `vite.config.ts` imports the registry by relative path
      (`../../packages/lib/src/lib/marketplaces/index`), since Node can't load
      `@sedaia/lib`'s `.js` specifiers when it loads the config; the origins
      are cast to SvelteKit's `https://` source type.
   For the site move (not a step here): an "Also available on" section
   wrapping `MarketplaceListing` per listing, beside the downloads table.
   For step 7: nothing in the controls depends on the seed.
7. **Seed** the two listings in `017`, as the projects are: Blender
   Development on JetBrains Marketplace (`pluginId` 33424,
   `channels: { "beta": "dev" }`) and Sakura
   Character Rig on Blender Extensions (`extensionId` `Sakura_Rig_GUI`).
   **Done 2026-12-13** in `database/017_release_management.sql`: one
   `INSERT INTO release_listings … SELECT` after the branch seed, joining a
   `VALUES` list to `release_projects` by slug. Identities `'33424'` and
   `'Sakura_Rig_GUI'`, `display_order` 0 each, no `xmlId`. Snapshot,
   `page_url`, `state`, `synced_at` and `sync_error` stay null, so the
   catalog shows neither row until the first cron run syncs them
   (`listDueListings` takes `synced_at IS NULL` first). Blender Development
   gets its `beta` branch from `blender_development_branches`. The fields
   were checked with `parseListingFields` and `listingIdentity`. Rehearsed on
   a throwaway PostgreSQL 18: every migration from empty, the runner's
   catalog checks, both rows present with empty catalog `listings`, and
   `api-worker`'s DB specs (26 passed). Not yet on Neon. **Every step is
   done.**

<a id="later"></a>

## 11. Later

- **Per-release links.** Show "also on JetBrains Marketplace" on a hosted
  release whose branch is mapped and whose version is in the snapshot's
  `updates` (matched on `branchKey` and `version`), with the update's page and
  download URLs. The snapshot already holds what it needs; it's left out of
  the first pass to keep the catalog view unchanged per release. Blender has
  no versions API, so it would match the current version only.
- **Publishing to the platforms** from the CI publishing phase: Blender's
  authenticated upload route and the JetBrains Plugin Upload API, with tokens
  as Worker secrets.
- **More platforms**: Modrinth, GitHub Releases, Gumroad and the like are each
  a registry module.

<a id="decisions"></a>

## 12. Decisions made

| Question                 | Decision (2026-12-13)                                                                                                                                                            |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JetBrains widget         | Use the official `mp-widget.js` embed. Marketplace embeds are an exception to the external-asset rule, since they show the platform's own data. Recorded in `CLAUDE.md`.         |
| Sakura's Rig Interfaces  | Not its own project. The full SACR builds bundle it as `Sakura_Rig_GUI`, and its Blender Extensions page is kept as a listing on Sakura Character Rig.                           |
| Pending listings         | Shown with a pending note. Our own downloads are published whatever a platform's approval state.                                                                                 |
| Migration                | Folded into `017`: Neon has had no migration since this branch started.                                                                                                          |
| Platform name and domain | Added by the API from the registry, not stored or emitted by the view. Unavailable listings are left out of the public catalog.                                                  |
| Gone from a platform     | A 404 or missing Blender id keeps the snapshot, records `sync_error` and sets `missing` (was `unavailable` until 2026-12-13); the next successful sync restores the state. An empty Blender listing is an outage. |
| Unreachable platform     | A sync failure other than `not_found` sets `error`, keeping the snapshot. `error`, `missing` and `unavailable` listings show their status on the panel and the site; only the admin's `hidden` removes one. |
| Saving while unreachable | Saved with `state` `error`; the cron retries. `not_found`, `unknown_channels` and `xml_id_mismatch` on save are refused 422. |
| Removing a mapped branch | A project edit that removes a branch a JetBrains listing maps is refused 409.                                                                                                     |
| Panel state chips        | Live, Pending approval, Unavailable, Missing, Error, Not synced. Missing and Error show the sync message on the settings row; Unavailable gives no platform reason. |
| Channel map input        | One row per saved branch: Publish checkbox and channel text box (blank = default channel). |
| Hidden listings on cards | Shown dimmed with a Hidden mark. |
| Unavailable on the site  | Shown with an "Unavailable" status and no install control, as step 4a does; confirmed 2026-12-13. |
| CSP for embeds           | `marketplaceEmbedOrigins()` added to `script-src` and `frame-src` for every route, in dev and production alike, so the widget can be tried on `localhost`. |
| Non-default channel box  | The repository URL read-only with a Copy button and a link to the version's Marketplace page; the steps in a collapsed "How to add this repository" section. |

<a id="open"></a>

## 13. Open questions

None.

The JetBrains version and channel fields were read from the live API on
2026-12-13 (§2).
