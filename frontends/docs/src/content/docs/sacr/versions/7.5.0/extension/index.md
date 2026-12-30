---
title: Rig extension
description: The Blender extension that provides the SACR 7.5.0 rig controls, Skin Manager, and preferences.
sidebar:
    label: Overview
    order: 0
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

SACR 7.5.0 comes with its own Blender extension, the **Sakura Character Rig Interface**. It replaces the separate SR GUI add-on that earlier releases used.

## At a glance

| Field           | Value                          |
| --------------- | ------------------------------ |
| Name            | Sakura Character Rig Interface |
| Version         | 7.5.0                          |
| Minimum Blender | 5.2.0                          |
| License         | GPL-3.0-or-later               |
| Supported rig   | SACR R7.5                      |

This extension doesn't support older SACR releases. Use the legacy SR GUI download with those.

## What it does

- **Rig panels.** The **SACR Config** tab in the 3D Viewport sidebar holds the rig's controls: the Main Panel, Face Options, and Control Groups. See [Rig panels](/sacr/versions/7.5.0/extension/rig-panels/).
- **Skin Manager.** The **Skins** tab downloads a Minecraft player's skin and applies it to the rig, and keeps every skin it downloads so you can switch back later. See [Skin Manager](/sacr/versions/7.5.0/extension/skin-manager/).
- **Preferences.** Choose how the Skin Manager behaves, import players from the SR GUI skin utility, and open the folder where skins are kept. See [Preferences and storage](/sacr/versions/7.5.0/extension/preferences/).

## Permissions

Blender asks for these permissions when you install the extension:

| Permission | Why                                                                                                 |
| ---------- | --------------------------------------------------------------------------------------------------- |
| Network    | Downloads Minecraft skins from Mojang. Only used when Online Access is on in Blender's preferences. |
| Files      | Saves downloaded skins in the extension's storage folder.                                           |

## For developers

The [Development](/sacr/versions/7.5.0/extension/development/architecture/) section explains how the extension is built: its package layout, Blender IDs, database, and the Skin Manager's internals.
