# Admin refactor follow-ups

Small clean-ups found while reviewing the finished [structure refactor](admin-structure-refactor-plan.md). Each step is one commit and must pass:

```sh
npx nx run-many -t typecheck test lint build -p @sedaia/sedaia-admin
```

Behaviour doesn't change, except in step 1, which makes a row follow its `data` prop.

## 1. Read `props.data` in `RenderListItem` - Partially Complete

`RenderListItem` copies `props.data` into `data` once, so the row, its menu options and its title ignore later changes. Its dialogs already read `props.render`, so one row now reads props both ways. Lint reports it as three `solid(reactivity)` warnings.

Nothing is broken today: `RenderList`'s `<For>` is keyed by item, and a revalidate returns new objects, so each row is rebuilt.

- Drop `const data = props.data`. Make `scheduledForDeletion`, `restorable` and `unpublished` functions over `props.data`, and build `options` in a function that `RenderActionsMenu` calls.
- `restore` and `refresh` read `props.data.id` when they run.
- Remove the item from "Out of scope" in the refactor plan.
- Done when the lint warnings for `RenderListItem.tsx` are gone.

**Partial Completion (2026-11-29 12:39)**: `props.data` is no longer copied, and the refactor plan's "Out of scope" item is updated. `scheduledForDeletion`, `restorable` and `unpublished` are still worked out once at the top of the component, so the three lint warnings remain and the menu options still ignore a changed `data` prop.

## 2. Give `StartOver` its own file - Done

`StartOver` sits in `LoginNotice.tsx` but has nothing to do with the notice. Move it to `components/login/StartOver.tsx` as a default export, and update `PasswordResetStep` and `PasskeyStep`. Update the plan's `components/login/` table.

**Done (2026-11-29)**: Refactor and documentation complete

## 3. Name the two publish dialogs apart - Done

Rename `components/renders/list/PublishRenderDialog.tsx` to `QuickPublishDialog.tsx`, and `components/renders/editor/PublishRenderDialog.tsx` to `PublishConfirmDialog.tsx`. The names say what each one does: the list's dialog picks a date and publishes; the editor's confirms a schedule already set in the form. Update the imports, the README layout, and the plan's tables.

**Done (2026-11-29)**: Refactor and documentation complete

## 4. Keep the variant worker out of the render list - Done

`lib/renders/index.ts` re-exports all of `variants/`, so `VariantStatus` gets `VARIANT_NAMES` through the barrel. That puts `makeVariants` in the chunk the render list shares with the editor.

- Remove `export * from './variants'` from `lib/renders/index.ts`. `lib/renders/variants/index.ts` stays the public entry for that folder (rule 9).
- Import from `~/lib/renders/variants` in `VariantStatus`, `ProgressBar` (`Progress`), `api/renders/urls.ts` and `api/renders/files.ts` (`VariantName`).
- Done when `grep variant-worker dist/client/assets/*.js` matches only the `RenderEditor` chunk (and the worker itself).

**Done (2026-11-29)**: Refactor and documentation complete

## 5. Finish renaming `ModifyRender` - Done

- In `RenderEditor.tsx`, rename the default export `ModifyRender` to `RenderEditorPage`. Leave the inner editor body as `RenderEditor` and `EditRender` as it is, so the route switch still reads page → `EditRender` → `RenderEditor`.
- Rename `styles/renders/editor/_modify-render.scss` to `_render-editor.scss`, the article's `id` from `modify-render` to `render-editor`, and the `#modify-render` selector to match. Update `editor/_index.scss`.
- Compare the built CSS before and after: the only change should be the selector name.
- Update the plan's mention of `ModifyRender` in the editor section.

**Done (2026-11-29)**: Refactor and documentation complete

## Order

The steps don't depend on each other. Step 1 changes behaviour, so test it by hand in the dev server: publish, delete and restore from the list.
