# @sedaia/analytics

A framework-agnostic client that sends analytics events from the Sedaia sites to the API (`POST /v2/analytics/events` in `services/api-worker`), and the wire protocol the API checks them against. It has no dependencies and no framework code, so Svelte, Solid and Astro pages all use it the same way. The package ships source and has no build step.

Page views and storage aren't sent through it: the API reads those from Cloudflare's own analytics. Use it for things Cloudflare can't see, such as downloads, button presses and form submissions.

## Usage

```json
"dependencies": { "@sedaia/analytics": "workspace:*" }
```

Create one client in the browser, for example in a root layout's mount hook, and share it:

```ts
import { createAnalytics } from '@sedaia/analytics';

export const analytics = createAnalytics({
    api: 'https://api.sedaia-designs.org',
});

analytics.track('release.download', { label: 'sacr@1.4.0' });
analytics.track('video.play', { value: 12.5 });
```

`createAnalytics(options)` returns `{ enabled, track(name, details?), flush(), destroy() }`.

| Option                  | Default                 | Purpose                                                                              |
| ----------------------- | ----------------------- | ------------------------------------------------------------------------------------ |
| `api`                   | required                | The API's origin, or `''` to post to the page's own origin through a dev proxy       |
| `enabled`               | `true`                  | `false` makes every call a no-op, for example until a visitor agrees                 |
| `respectPrivacySignals` | `true`                  | Turns tracking off when the browser sends Global Privacy Control or Do Not Track     |
| `flushInterval`         | `5000`                  | How long an event may wait to be batched with others, in milliseconds                |
| `batchSize`             | `MAX_BATCH_EVENTS` (20) | Events per request, capped at `MAX_BATCH_EVENTS`                                     |
| `path`                  | `location.pathname`     | The page path for events that don't give one                                         |
| `transport`             | `beaconTransport`       | Replaces how batches are sent, for tests or other runtimes                           |
| `onError`               | none                    | Called with every dropped event or failed send; the client never throws into the app |

Events are queued and sent in batches. When the page is hidden or closed, the queue is flushed with `navigator.sendBeacon`, falling back to a `keepalive` fetch. Requests send `text/plain`, which needs no CORS preflight, and never send cookies. A batch that fails isn't retried.

Outside a browser `createAnalytics` returns a no-op client unless you pass a `transport`, so calling it during server-side rendering is safe.

## Events

| Field   | Rules                                                                                                                                                              |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`  | Lowercase: a letter, then letters, digits, `.`, `_` or `-`, up to 48 characters (`EVENT_NAME_PATTERN`)                                                             |
| `path`  | Starts with `/`; the query string and fragment are dropped, and it is cut to 256 characters                                                                        |
| `label` | Up to 128 characters. The admin panel's totals are broken down by name and label, so keep labels to a small, fixed set: never put user input or identifiers in one |
| `value` | A finite number to add up across events; defaults to 1                                                                                                             |

A request carries at most 20 events and 16 KiB. The API takes events only from the origins in `services/api-worker/src/v2/analytics/sites.ts`, and stores the site (from `Origin`), whether it came from production, a preview or local dev, and the visitor's country. It never stores an IP address, user agent, cookie or identifier.

## Protocol

`@sedaia/analytics/protocol` exports the limits (`EVENTS_PATH`, `EVENT_NAME_PATTERN`, `MAX_BATCH_EVENTS`, `MAX_PATH_LENGTH`, `MAX_LABEL_LENGTH`, `MAX_BODY_BYTES`), the `AnalyticsEvent` and `AnalyticsBatch` types, and `normalizeEvent` / `normalizePath`. The client and the API both run `normalizeEvent`, so they agree on what's valid.

## Checks

```sh
npx nx run @sedaia/analytics:test
npx nx run @sedaia/analytics:typecheck
```
