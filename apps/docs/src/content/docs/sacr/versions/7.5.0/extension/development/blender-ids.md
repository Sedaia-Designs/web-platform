---
title: Blender IDs
description: Every operator, panel, and preferences ID the rig extension registers, and how they are built.
sidebar:
    label: Blender IDs
    order: 1
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

Blender identifies operators, panels, and menus by their idname. Keymaps, scripts, and other add-ons refer to these names, so changing one breaks anything that uses it.

:::caution
The extension is mid-rename. `ID_PREFIX` and the namespaces below are expected to change before release. Any change is recorded in the changelog.
:::

## How IDs are built

Every idname combines `ID_PREFIX` from `core/ids.py` (currently `sedaia_rigs`), a namespace, and a name:

| Type     | Method                      | Pattern                            | Example                                    |
| -------- | --------------------------- | ---------------------------------- | ------------------------------------------ |
| Operator | `ID(name).operator_for(ns)` | `{prefix}_{ns}.{name}` (lowercase) | `sedaia_rigs_utils.image_pack`             |
| Panel    | `ID(name).panel_for(ns)`    | `{PREFIX}_{NS}_PT_{name}`          | `SEDAIA_RIGS_SACR7_UI3_PT_main`            |
| Menu     | `ID(name).menu_for(ns)`     | `{PREFIX}_{NS}_MT_{name}`          | `SEDAIA_RIGS_SKINS_MT_existing` (declared) |
| UI list  | `ID(name).list_for(ns)`     | `{PREFIX}_{NS}_UL_{name}`          | none registered yet                        |

Operators use Blender's Python form, `module.name`. Blender stores `sedaia_rigs_utils.image_pack` as `SEDAIA_RIGS_UTILS_OT_image_pack` and adds the `_OT_` type marker itself, so the namespace never ends in `_ot`.

## Shared operators

Namespace `UTILS`, declared in `operators/constants.py`.

| Member            | idname                              | What it does                                                                                                         |
| ----------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `FILE_OPEN`       | `sedaia_rigs_utils.file_open`       | Opens `path` with the operating system. Errors if `path` is empty.                                                   |
| `IMAGE_PACK`      | `sedaia_rigs_utils.image_pack`      | Packs the image named `path`, or unpacks it if it is already packed. Errors if there is no image with that name.     |
| `IMAGE_RELOAD`    | `sedaia_rigs_utils.image_reload`    | Reloads the image named `path` from disk. Errors if there is no image with that name.                                |
| `RIG_RENAME`      | `sedaia_rigs_utils.rig_rename`      | Renames the active object and its data to `name`, and its first collection if `update_collection` is set.            |
| `DEBUG_COPY_INFO` | `sedaia_rigs_utils.debug_copy_info` | Copies a JSON debug report to the clipboard: extension, rig, Blender, render, database, Python, and system versions. |

## SACR R7.5 UI

Namespace `SACR7_UI3`, from `RIG_ID_GROUP` in `features/SACR_R7_UI3/ui/__init__.py`.

### Operators

| Member              | idname                                    | What it does                                                                                                                                               |
| ------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOGGLE_COLLECTION` | `sedaia_rigs_sacr7_ui3.toggle_collection` | Toggles viewport and render visibility of `collection`. Only works on collections referenced by the active rig's `PythonConfig.Objects` bone.              |
| `ADD_RIG`           | `sedaia_rigs_sacr7_ui3.add_rig`           | Appends the bundled rig's `Default - SACR R7.5.0` collection into the active collection, moves the rig to the 3D Cursor, and selects it. Object Mode only. |

### Panels

| Member        | idname                                 | Label                                  |
| ------------- | -------------------------------------- | -------------------------------------- |
| `MAIN`        | `SEDAIA_RIGS_SACR7_UI3_PT_main`        | Main Panel                             |
| `FACE`        | `SEDAIA_RIGS_SACR7_UI3_PT_face`        | Face Options                           |
| `COLLECTIONS` | `SEDAIA_RIGS_SACR7_UI3_PT_collections` | Control Groups                         |
| `ADD_RIG`     | `SEDAIA_RIGS_SACR7_UI3_PT_add_rig`     | Add Rig (shown without a rig selected) |

## Skin Manager

Namespace `SKINS`, declared in `features/skin_manager/constants.py`. Each type package declares its own IDs in its `constants.py`. The Skin Manager only runs on rigs that register a [rig target](/sacr/versions/7.5.0/extension/development/skin-targets/).

### Operators

| Member          | idname                                 | Properties                                         | What it does                                                                                                                                                                                                                                                     |
| --------------- | -------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ROUTER`        | `sedaia_rigs_skins.skin_router`        | `use_modal` (hidden)                               | **Change Skin.** Reads the username on the rig and loads the stored skin, asks what to do, downloads it, or reports that Online Access is off.                                                                                                                   |
| `ADD`           | `sedaia_rigs_skins.skin_add`           |                                                    | **Check for New Skin.** Syncs the player from Mojang, downloading only a skin that is new, then runs `LOAD`. Needs Online Access. From the UI it runs in the background with progress in the status bar, and Esc cancels it. From a script it blocks until done. |
| `LOAD`          | `sedaia_rigs_skins.skin_load`          | `index` (int, default `-1` for the newest)         | **Load Saved Skin.** Applies a stored skin without going online, then syncs Arm Type and the rig name if the rig's toggles are on.                                                                                                                               |
| `PURGE`         | `sedaia_rigs_skins.skin_purge`         | `backup` (bool, default off), `use_modal` (hidden) | **Purge Player Data.** Asks for confirmation, deletes or backs up the player's stored data, then runs `ADD`. Needs Online Access.                                                                                                                                |
| `IMPORT_LEGACY` | `sedaia_rigs_skins.skin_import_legacy` | `directory` (folder path)                          | **Import Legacy Player Data.** Imports legacy `<name>/<name>_Data.json` files from a chosen folder, the player data folder by default, and reports how many were imported or skipped.                                                                            |

Every operator except `IMPORT_LEGACY` is only available when the active object is a rig with a registered target. `IMPORT_LEGACY` only touches the database, so it works anywhere, including the preferences.

`use_modal` is set automatically when `ROUTER` or `PURGE` is run from the UI, so that they start `ADD` in the background. Scripts leave it off, and `ADD` then blocks until it finishes. `ROUTER`, `ADD`, and `PURGE` are disabled while a background download runs.

### Menus and panels

| Member            | idname                              | What it is                                                                                                                                                                                                                                                                                                                        |
| ----------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MenuID.EXISTING` | `SEDAIA_RIGS_SKINS_MT_existing`     | **Player Already Saved.** Opened by `ROUTER` from the UI when the player is stored and Online Access is on: Load Saved Skin, Check for New Skin, Back Up and Purge, Purge. Its items run with `INVOKE_DEFAULT`, so Purge confirms and Check for New Skin downloads in the background. From a script, `ROUTER` runs `ADD` instead. |
| `PanelID.MAIN`    | `SEDAIA_RIGS_SKINS_PT_skin_manager` | **Skin Manager**, in the sidebar tab `CATEGORY = "Skins"`.                                                                                                                                                                                                                                                                        |
| `PanelID.HISTORY` | `SEDAIA_RIGS_SKINS_PT_skin_history` | **Saved Skins**, a sub-panel of `MAIN`, closed by default. Each row has an icon-only button that runs `LOAD` with that skin's index.                                                                                                                                                                                              |

The panels use the same check as the operators, so they appear only for rigs with a registered target. `CATEGORY` names no rig, because the Skin Manager works with any supported rig.

## Preferences

The preferences class (`PREFS_user_preferences`) uses the extension's full module name as its `bl_idname`, for example `bl_ext.user_default.Sakura_Rig_GUI`. The repository part depends on where the extension was installed. Read it with `get_prefs()` from `preferences/access.py` instead of hard-coding it.

## Calling operators from scripts

```python
import bpy

bpy.ops.sedaia_rigs_utils.image_reload(path="skin.png")
```
