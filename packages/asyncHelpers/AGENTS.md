# Sedaia Async Helpers

This internal package provides reusable TypeScript helpers for asynchronous work. Keep its public API independent of either website and of any particular backend.

## TypeScript guidelines

- Follow the workspace's strict TypeScript settings. Prefer precise parameter and return types, and avoid `any` and unchecked type assertions.
- Keep exported functions small and focused. Export only what callers need, and document the behavior, inputs, and failure cases of public helpers.
- Use `async`/`await` for asynchronous flows. Let errors propagate unless a helper can add useful context or handle them correctly; do not silently swallow failures.
- Treat data from network and database boundaries as untrusted. A generic type argument is a compile-time promise, not runtime validation; validate external data when a helper relies on its shape.
- Write tests for observable behavior and failure paths. Mock external I/O, and keep tests independent of live services.

## Endpoint ownership

- Do not hardcode API origins, paths, or database endpoints in production helpers. Callers must supply the endpoint or route they need.
- Hardcoded example endpoints are permitted only in tests.
