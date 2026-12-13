# Lib

Browser cookie helpers shared by the Sedaia sites. The package has no runtime dependencies and is imported from source, so it needs no build step. It reads and writes `document.cookie`, so call it only in the browser, not during server-side rendering.

- `createCookie({ name, value, options })` writes a cookie and returns whether it can be read back. The value is URI-encoded. `options` sets `expires`, `maxAge` (seconds), `path` (default `"/"`), `sameSite`, and `secure`. It returns `false` when the browser refuses the cookie, for example `secure` on a plain HTTP page, `sameSite: "None"` without `secure`, or a cookie that is already expired.
- `readCookie(name)` returns a cookie's decoded value, or `undefined` if it doesn't exist.
- `getCookies()` lists every cookie visible to the page as `{ name, value }` pairs. A value with a malformed `%` escape is returned as-is.
- `invalidateCookie(name, path = "/")` deletes a cookie and returns whether it is gone. The path must match the one the cookie was created with.

The `Cookie` and `CookieOptions` types are exported too.

```ts
import { createCookie, readCookie, invalidateCookie } from '@sedaia/lib';

createCookie({
    name: 'theme',
    value: 'dark',
    options: { maxAge: 60 * 60 * 24 * 365, sameSite: 'Lax' },
});
readCookie('theme'); // "dark"
invalidateCookie('theme');
```

Cookies set from JavaScript can't be `HttpOnly`, so any script on the page can read them. Use these helpers for preferences and other non-sensitive values; session tokens should be set by the server with a `Set-Cookie` header.

To use it in an app, add `"@sedaia/lib": "workspace:*"` to the app's dependencies, run `pnpm install`, and import from `@sedaia/lib`.

## Marketplace listings

`marketplacePlatforms` is the registry of outside marketplaces a project can be listed on (JetBrains Marketplace and Blender Extensions). Each platform has Zod schemas for the fields the admin enters and the snapshot a sync stores, the pure functions that build a snapshot from the platform's responses, and its page URL, state and identity rules. `parseListingFields(platform, fields)` checks a listing before it's written, and `marketplaceEmbedOrigins()` lists the origins the sites' CSP must allow. The types are in `@sedaia/types/api/v2/responses`.

## Tests

Run `npx nx run @sedaia/lib:test`.
