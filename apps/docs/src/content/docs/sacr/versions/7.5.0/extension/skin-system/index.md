---
title: Skin Management
description: The Skin management system built into the rig.
sidebar: 
    label: Overview
    order: 0
---

SACR's skin system is a robust, asynchronous system backed by SQLite. The SQLite database stores text records of all skins and usernames.

## Using the Skin Manager

Select a supported rig, such as SACR R7.5, and open the **Skins** tab in the 3D Viewport sidebar (**N**).

1. Type a Minecraft Java Edition username under **Minecraft Username**.
2. Click **Change Skin**.
   - If that player's skin has never been downloaded, it is downloaded and applied. Blender needs **Online Access** (Preferences › System) for this.
   - If it has been downloaded before, a menu asks what to do:
     - **Load Saved Skin** applies the saved copy without going online.
     - **Check for New Skin** downloads the skin only if the player has changed it.
     - **Back Up and Purge** moves the player's saved files to a backup folder, then downloads the skin again.
     - **Purge** deletes the player's saved files, then downloads the skin again.

     Both purge options ask for confirmation first. To skip the menu and always load the saved copy, turn off **Prompt to Regen Player Data** in the [preferences](/sacr/versions/7.5.0/extension/preferences/).
   - Offline, a saved skin is loaded, and a skin that was never downloaded cannot be applied.
3. While a skin downloads, a progress bar replaces the buttons, and you can keep working. Press **Esc** to cancel.

**Player Data** opens the folder where downloaded skins are kept.

### Options

| Option | What it does |
|---|---|
| **Sync Arm Type** | Sets the rig's Arm Type to match the skin: Default for classic skins and Slim for slim skins. |
| **Set Rig Name to Username** | Renames the rig to `<username> - SACR R7.5.0`. Its collection is renamed too, if its name already ends in ` - SACR R7.5.0`. |

### Saved Skins

Expand **Saved Skins** to see every skin saved for the player, newest first, with the date and arm model. Click **Load** to apply one. A skin whose file is missing is marked with a warning and cannot be loaded. **Check for New Skin** restores the player's current skin, but not older ones.

The applied skin is packed into the `.blend` file, so it stays with the file when you share it.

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
