# Changelog

All notable changes to the Sedaia API (`@sedaia/api-worker`). The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 2.1.0 - Unreleased

Changes since 2.0.0.

### Added

- `GET /v2/products/{project}/{branch}`: one branch of a project's release catalog, with its
  published releases, highest version first, and each release's builds. An unknown project or
  branch answers `404`.
- `GET /v2/products/{project}/{branch}/{version}`: the whole release with that exact version,
  with all of its builds and metadata. The version may carry the branch's prefix (`7.4.1` or
  `R7.4.1`). An unknown project, branch or version answers `404`. Until now, only the latest
  release and a single build of a release could be fetched.
- `GET /v2/products/{project}/{branch}/major/{m}`: every published release of one major
  version, highest version first, each with all of its builds. The major may carry the branch's
  prefix (`7` or `R7`). An unknown project or branch, a malformed major, or a major with no
  published releases answers `404`.
- The three routes in the v2 OpenAPI document, as `v2-get-branch`, `v2-get-release` and
  `v2-list-major-releases`. Like the
  other `/v2/products` routes, they are publicly cacheable, open to the Sedaia sites through
  CORS, and purged when a release changes in the admin panel.

### Changed

- Upgraded Hono from 4.13.18 to 5.0.6, and `@hono/zod-openapi` from 1.6.3 to 1.7.3. Hono 4 now
  gets security fixes only, until the end of April 2027. No route, response or OpenAPI output
  changes.

### Security

The Hono upgrade brings the fixes released since 4.13.18, including:

- A `HEAD` request to a route that streams a file, such as a render image or a release upload,
  no longer leaves the stream running after the response is sent (GHSA-mw99-gmf7-9h45).
- Request validation no longer skips the body when `Content-Type` holds more than one media
  type (GHSA-j3r2-rrfw-mq2r), and a crafted `Content-Type` can no longer make that check slow
  (GHSA-fp85-3h2p-83r3).
- Router fixes for middleware that did not run on some route patterns, and for a method name
  that could corrupt the router for later requests (GHSA-4g8q-x826-x59j, GHSA-656w-x92q-369m).
