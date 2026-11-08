---
title: Skin Management
description: The Skin management system built into the rig.
sidebar: 
    label: Overview
    order: 0
---

SACR's skin system is a robust, asynchronous system backed by SQLite. The SQLite database stores text records of all skins and usernames.

:::note
The skin manager is still being written. Its storage, network, Mojang, service, and operator layers exist and are tested, but it has no panel yet. Until then, run its operators from the Python console or a script.
:::

## How it fits together

Each player is stored once, keyed by their Minecraft UUID, with their current username. Every skin or cape downloaded for that player is added as a numbered entry, so earlier skins stay available after a player changes theirs.

| Layer    | Code                                       | Page                                                                 |
|----------|--------------------------------------------|----------------------------------------------------------------------|
| Storage  | `core/databases/skins.py` (`SkinDatabase`) | [Skin tables](/sacr/versions/7.5.0/extension/database/skins/) |
| Workflow | `core/skin_manager.py` (`SkinManager`)   | [Skin Manager service](/sacr/versions/7.5.0/extension/skin-system/service/) |
| Downloads | `core/network.py` (`HTTPClient`)          | [Network client](/sacr/versions/7.5.0/extension/skin-system/network/) |
| Mojang   | `core/mojang.py` (`MojangClient`)          | [Mojang adapter](/sacr/versions/7.5.0/extension/skin-system/mojang/) |
| Blender  | `features/skin_manager/`                   | [Blender IDs](/sacr/versions/7.5.0/extension/development/blender-ids/#skin-manager) |

None of the `core/` layers import `bpy`, so they are tested in plain Python. The operators in `features/skin_manager/` connect them to the rig.

The skin tables live in the extension's shared [database](/sacr/versions/7.5.0/extension/database/), which handles connections and schema versions for every feature.

## Upgrading from the legacy skin utility

The legacy SR GUI skin utility kept one `playerdata/<name>/<name>_Data.json` file per player. The new skin manager stores the same information in the database and can import those files. See [Importing legacy player files](/sacr/versions/7.5.0/extension/database/skins/#importing-legacy-player-files).
