---
name: add-api-route
description: Add a Ktor v1 API route and its typed Business or Portfolio frontend handler. Use when creating an endpoint that a frontend app will fetch.
---

# Add an API route

## Locate the route and response shape

- Follow the repository's CLAUDE.md instructions. Load `nx-workspace` before exploring projects; use `nx-run-tasks` when running project checks.
- Inspect `apps/api/src/main/kotlin/Application.kt` and neighboring files in `apps/api/src/main/kotlin/v1/routes/`. Choose the route group that fits the resource and check its actual `/v1` mount path. Do not infer the URL from a directory name.
- Identify the response shape from the server DTO, serializer, or data source. Check nullability, arrays, and field names against the JSON actually returned.

## Ktor API

- Add the endpoint to the appropriate route group under the application's `/v1` routing tree. Register a new group from `Application.module()` if the group does not exist.
- Keep the HTTP method and path consistent with neighboring routes. Return the intended JSON content type and status. Use the existing data source pattern for the resource and inject it when a route test needs a controlled response.
- Add a focused route test for the method, path, status, and representative response.

## OpenAPI document

The Ktor OpenAPI compiler plugin builds `/v1/openapi.json` from the routing tree, and `OpenApiTest` requires every operation to be documented. For each new route:

- Respond with a `@Serializable` type through `call.respond(...)` so the plugin can infer the response schema. Avoid `respondText` with raw JSON or `JsonElement` responses, which produce no schema.
- Throw the exceptions in `lib/exceptions/` for errors instead of responding with plain text, so every error body is an `ErrorResponse`.
- Put a comment block directly above the route call. Use the existing routes as the pattern:
  ```kotlin
  /**
   * Summary sentence.
   *
   * Path: name [String] Description.
   *
   * Response: 200 Description of the success body.
   * Response: 400 [org.sedaiadesigns.api.lib.exceptions.ErrorResponse] When it is returned.
   */
  ```
  Then chain `.operation("kebab-case-id", ApiTags.<GROUP>)` onto the route call (`lib/OpenApi.kt`). It sets the `operationId`, which becomes the page URL in the docs app's API reference, and the tag, which becomes its sidebar group. Don't use `Tag:` comment lines: the parser splits tag names on spaces.
  Write one `Response:` line per status code. A grouped `Responses:` list is ignored. Give `[Type]` links a fully qualified name, because short names do not resolve even when imported. Keep colons out of annotation descriptions, because the parser reads everything up to the last colon as the keyword. Start descriptions with a capital letter; the docs app capitalizes them anyway.
- Describe new response fields with `@JsonSchema.Description`, and use `@JsonSchema.Format` and `@JsonSchema.Pattern` where they apply. Don't use `@JsonSchema.Example` or `@JsonSchema.Enum`: in Ktor 3.6 they make each use of the class a separate, numbered schema. Put examples and allowed values in the description instead.
- Run `npx nx run api:openapi` to regenerate `apps/api/openapi.json`, review its diff, and commit it with the route. The docs app renders its API reference from this file.

## Business or Portfolio frontend

- Create or update an API handler next to the other API utilities. Put handlers shared by more than one frontend in `packages/ui/src/api/` (framework-neutral, exported from `@sedaia/ui`), and handlers used by one app in that app's `src/lib/`. Use `packages/ui/src/api/renders.ts` as an example of the pattern, not as the source of every endpoint's path or shape.
- Fetch the exact same-origin path mounted by Ktor (for example `/v1/creations/renders`), throw an error with a descriptive message when the response is not OK, and set request options such as a cache policy only when the request needs them.
- Export a TypeScript `interface` for each response object shape. Use an array or wrapper type when the endpoint returns a collection. Match server JSON field names and nullable fields; the cast to the response type is compile-time only and does not validate the response at runtime.
- Add a spec next to the handler, like `renders.spec.ts`. Give the handler a descriptive function name and a `Promise<ResponseType>` return type. Update existing callers when replacing a handler.

## Verify

- Run the relevant API and frontend checks through `npx nx` using the projects' available targets. Check that the frontend URL matches the full Ktor route and that the response type matches the returned JSON.
- Review the diff and run `git diff --check`. Preserve unrelated working-tree changes.
