---
title: Preferences and storage
description: The extension's preferences and the folder where it keeps downloaded skins.
sidebar:
    label: Preferences and storage
    order: 3
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

To open the extension's preferences, go to **Edit › Preferences › Get Extensions** and expand **Sakura Character Rig Interface**.

![The extension's preferences: the Open button and the Skin Manager section](../../../../../../assets/sacr/7.5.0/extension/preferences.png)

## Preferences

| Control                         | What it does                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Open**                        | Opens the extension's storage folder in your file browser.                                                                                                                                                                                                                                                                                       |
| **Prompt to Regen Player Data** | On by default. When you click **Change Skin** for a player who is already saved, and Online Access is on, a menu asks whether to load the saved skin, check for a new one, or purge. Turn this off to always load the saved skin. See [Players you have used before](/sacr/versions/7.5.0/extension/skin-manager/#players-you-have-used-before). |
| **Import Legacy Player Data**   | Brings players saved by the old SR GUI skin utility into the Skin Manager. See below.                                                                                                                                                                                                                                                            |
| **Copy Debug Info**             | Copies your extension, rig, Blender, and system versions to the clipboard. Paste it into a bug report or support message. See below.                                                                                                                                                                                                             |

### Import Legacy Player Data

1. Click **Import Legacy Player Data**.
2. In the file browser, choose the SR GUI's `playerdata` folder. It contains one folder per player, each with a `<name>_Data.json` file.
3. Click **Import Legacy Player Data** in the file browser.

A message says how many players were imported, and lists any files that were skipped. The import reads the player records only, not their skin images, so imported skins can show as missing under **Saved Skins**. Use **Check for New Skin** to download a player's current skin.

:::note
If a player is already in the Skin Manager, importing them replaces their saved skin list with the one from the legacy file.
:::

### Copy Debug Info

Select your rig first, so the report includes its version, then click **Copy Debug Info** and paste the result into your bug report. It is a JSON block listing:

- the extension's exact version, such as `4.0.0-beta.1`
- the active rig, its rig ID, and its rig version
- the Blender version and build, and whether Online Access is on
- the render engine, and the Cycles device when you render with Cycles
- the SQLite version and the extension database's schema versions
- the Python version, operating system, and processor architecture

It never includes file paths, Minecraft usernames, or other personal data, so it is safe to post publicly.

## Storage folder

The extension keeps its data in a folder Blender sets aside for it. Its location depends on your operating system and Blender version, so use the **Open** button to find it.

| Folder or file       | Contents                                                                                                             |
| -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `playerdata/`        | Downloaded skins and capes, one folder per player. The **Player Data** button in the Skin Manager opens this folder. |
| `playerdata_purged/` | Backups made by **Back Up and Purge**.                                                                               |
| `sakura.sqlite3`     | The extension's database, which records each player and their saved skins.                                           |

Don't edit or move these by hand while Blender is open. To remove a player's skins, use **Purge** or **Back Up and Purge** in the Skin Manager.

## Installation folder name

Blender must install the extension in a folder named `Sakura_Rig_GUI`. This is the default when you install the packaged `.zip`. If the folder has another name, the extension stops with an error saying the folder name must match its ID.
