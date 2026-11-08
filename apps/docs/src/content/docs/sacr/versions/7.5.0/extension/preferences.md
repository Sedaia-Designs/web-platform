---
title: Preferences and storage
description: The extension's preferences and the folder where it stores user data.
sidebar:
  label: Preferences and storage
  order: 2
---

Open the extension's preferences from **Edit › Preferences › Get Extensions**, then expand **Sakura Character Rig Interface**.

## Preferences

| Control                         | What it does                                                                                     |
|---------------------------------|--------------------------------------------------------------------------------------------------|
| **Open**                        | Opens the extension's storage folder in your file browser.                                       |
| **Prompt to Regen Player Data** | On by default. When **Change Skin** finds a player who is already saved, and Online Access is on, a menu asks whether to load the saved skin, check for a new one, or purge. Turn it off to always load the saved skin. |
| **Import Legacy Player Data** | Imports player files saved by the legacy SR GUI skin utility (`<name>/<name>_Data.json`). Choose the legacy `playerdata` folder in the file browser. The report says how many players were imported and which files were skipped. |

## Storage folder

The extension keeps user data in the per-extension folder Blender provides (`bpy.utils.extension_path_user`). Blender creates the folder the first time it is needed. Its location depends on your operating system and Blender version; use the **Open** button to find it.

The extension reserves these subfolders:

| Folder               | Contents |
|----------------------|----------|
| `rigs/`              | Planned: downloaded rig files. Not written to by the current build. |
| `playerdata/`        | Downloaded skins and capes, in one folder per player UUID. See [Skin Manager service](/sacr/versions/7.5.0/extension/skin-system/service/#where-files-go). |
| `playerdata_purged/` | Backups made by **Back Up and Purge**. Created the first time a backup is made. |

The extension's SQLite database, `sakura.sqlite3`, is kept in the root of the storage folder and shared by every feature that stores records. It is created the first time the extension opens it. See [Database](/sacr/versions/7.5.0/extension/database/).

## Installation folder name

The extension reads its ID from `blender_manifest.toml` when it loads. Blender must install it in a folder named `Sakura_Character_Rig`, which is the default when installing from a packaged `.zip`. If the folder has a different name, for example when you link a development checkout into Blender's extensions folder under another name, the extension stops with an error explaining that the folder name must match the manifest ID.
