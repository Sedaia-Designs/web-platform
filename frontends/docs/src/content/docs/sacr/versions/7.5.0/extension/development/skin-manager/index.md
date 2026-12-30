---
title: Skin Manager internals
description: How the Skin Manager is split into Blender-free core layers and a thin Blender feature package.
sidebar:
    label: Overview
    order: 0
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

This section covers how the [Skin Manager](/sacr/versions/7.5.0/extension/skin-manager/) is built. For how to use it, see the user page.

## Layers

Each player is stored once, keyed by their Minecraft UUID, with their current username. Every skin or cape downloaded for that player is added as a numbered entry, so earlier skins stay available after a player changes theirs.

| Layer           | Code                                       | Page                                                                                                  |
| --------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Storage         | `core/databases/skins.py` (`SkinDatabase`) | [Skin tables](/sacr/versions/7.5.0/extension/development/database/skins/)                             |
| Workflow        | `core/skin_manager.py` (`SkinManager`)     | [Skin Manager service](/sacr/versions/7.5.0/extension/development/skin-manager/service/)              |
| Background work | `core/background.py` (`BackgroundTask`)    | [Background tasks](/sacr/versions/7.5.0/extension/development/skin-manager/service/#background-tasks) |
| Downloads       | `core/network.py` (`HTTPClient`)           | [Network client](/sacr/versions/7.5.0/extension/development/skin-manager/network/)                    |
| Mojang          | `core/mojang.py` (`MojangClient`)          | [Mojang adapter](/sacr/versions/7.5.0/extension/development/skin-manager/mojang/)                     |
| Rig description | `core/skin_targets.py` (`SkinTarget`)      | [Rig targets](/sacr/versions/7.5.0/extension/development/skin-targets/)                               |
| Blender         | `features/skin_manager/`                   | [Blender IDs](/sacr/versions/7.5.0/extension/development/blender-ids/#skin-manager)                   |

None of the `core/` layers import `bpy`, so they are tested in plain Python. The skin tables live in the extension's shared [database](/sacr/versions/7.5.0/extension/development/database/), which handles connections and schema versions for every feature.

## The Blender feature package

`features/skin_manager/` registers the Blender side, in this order:

| Package      | Contents                                                                                                                                                                                                                                       |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `operators/` | `skin_router` (**Change Skin**), `skin_add` (**Check for New Skin**, modal from the UI), `skin_load` (**Load Saved Skin**), `skin_purge`, and `skin_import_legacy`. `base.py` holds the shared poll, `build_manager()`, and `call_operator()`. |
| `menus/`     | `SEDAIA_RIGS_SKINS_MT_existing`, the **Player Already Saved** menu opened by `skin_router`.                                                                                                                                                    |
| `panels/`    | The **Skin Manager** panel and its **Saved Skins** sub-panel, in the sidebar's **Skins** tab.                                                                                                                                                  |

The operators stay thin: they read the rig through its registered `SkinTarget`, call `SkinManager`, and apply the result to Blender. See [Operators](/sacr/versions/7.5.0/extension/development/skin-manager/service/#operators) for which service methods each one calls.

### Menu operator context

`wm.call_menu` runs a menu's operator items with `EXEC_DEFAULT` unless the menu says otherwise. The **Player Already Saved** menu sets `layout.operator_context = "INVOKE_DEFAULT"` at the top of `draw()`. Without it, **Purge** would skip its confirmation, and **Check for New Skin** would block Blender instead of downloading in the background.

### Saved Skins cache

The **Saved Skins** sub-panel caches its rows by username and the database file's modification time, so it does not query SQLite on every redraw. Each row is a label and an icon-only load button, split 82/18 so the date and model fit in the narrow sidebar.

## Upgrading from the legacy skin utility

The legacy SR GUI skin utility kept one `playerdata/<name>/<name>_Data.json` file per player. `SkinManager.import_legacy_dir()` reads those into the database. See [Importing legacy player files](/sacr/versions/7.5.0/extension/development/database/skins/#importing-legacy-player-files).
