---
title: Rig extension
description: The Blender extension that provides the SACR 7.5.0 rig controls, preferences, and skin tools.
sidebar:
  label: Overview
  order: 0
---

SACR 7.5.0 ships with its own Blender extension, the **Sakura Character Rig Interface**. It replaces the separate SR GUI add-on used by earlier releases and is developed in the same repository as the rig.

:::caution[In development]
The extension is being rebuilt alongside the 7.5.0 rig. These pages describe the code as it currently exists. Features such as the skin manager are still being written, and names and IDs may change before release.
:::

## At a glance

| Field             | Value                                                    |
|-------------------|----------------------------------------------------------|
| Name              | Sakura Character Rig Interface                           |
| Extension ID      | `Sakura_Character_Rig`                                   |
| Version           | 7.5.0                                                    |
| Minimum Blender   | 5.2.0                                                    |
| License           | GPL-3.0-or-later                                         |
| Supported rig     | SACR R7.5 (rig ID `SACR.Rev_7.UI_3`)                     |

Older SACR releases are not supported by this extension. Use the legacy SR GUI download with them.

## What it does today

- **Rig panels.** Adds a **SACR Config** tab to the 3D Viewport sidebar with the Main Panel, Face Options, and Control Groups panels. See [Rig panels](/sacr/versions/7.5.0/extension/rig-panels/).
- **Preferences.** Adds a button to open the extension's storage folder and one stored setting. See [Preferences and storage](/sacr/versions/7.5.0/extension/preferences/).
- **Database.** Keeps records in one SQLite database, `sakura.sqlite3`, that every feature shares through the same core layers. See [Database](/sacr/versions/7.5.0/extension/database/).
- **Skin system (in progress).** A skin manager is being written on top of the database. Its storage and network layers exist, and the feature registers two placeholder operators, but it has no panel yet. See [Skin Management](/sacr/versions/7.5.0/extension/skin-system/).

## Permissions

Blender asks for these permissions when the extension is installed:

| Permission | Reason                                                              |
|------------|---------------------------------------------------------------------|
| Network    | Download Minecraft skin data when Online Access is enabled.         |
| Files      | Store downloaded Minecraft player skin data in extension storage.   |

Both permissions are for the skin system. The current build does not make network requests yet.

## For developers

- [Architecture](/sacr/versions/7.5.0/extension/development/architecture/) explains the package layout and the rules each package follows.
- [Blender IDs](/sacr/versions/7.5.0/extension/development/blender-ids/) lists every operator, panel, and preferences ID the extension registers.
