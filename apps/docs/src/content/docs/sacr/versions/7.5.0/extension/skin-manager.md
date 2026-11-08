---
title: Skin Manager
description: Download a Minecraft player's skin and apply it to the rig, and switch between saved skins.
sidebar:
    label: Skin Manager
    order: 2
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

The Skin Manager downloads a Minecraft Java Edition player's skin and applies it to the rig. It keeps every skin it downloads, so you can switch back to a player's earlier skins later, even when you are offline.

## Open the Skin Manager

Select a SACR R7.5 rig, press <kbd>N</kbd> to open the 3D Viewport sidebar, and click the **Skins** tab.

![The Skin Manager panel in the Skins tab, with MamaKitty19 entered as the username](../../../../../../assets/sacr/7.5.0/extension/panel.png)

| Control                      | What it does                                                                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Minecraft Username**       | The player whose skin the rig uses. This is saved with the rig.                                                                                                            |
| **Change Skin**              | Applies that player's skin. See [Change the skin](#change-the-skin).                                                                                                       |
| **Player Data**              | Opens the folder where downloaded skins are kept.                                                                                                                          |
| **Sync Arm Type**            | Sets the rig's Arm Type to match the skin: Default for classic skins, Slim for slim skins.                                                                                 |
| **Set Rig Name to Username** | Renames the rig to `<username> - SACR R7.5.0`, for example `MamaKitty19 - SACR R7.5.0`. The rig's collection is renamed too, if its name already ends in ` - SACR R7.5.0`. |
| **Saved Skins**              | Lists the skins saved for this player. See [Saved skins](#saved-skins).                                                                                                    |

## Change the skin

1. Type the player's username under **Minecraft Username**, for example `MamaKitty19`.
2. Click **Change Skin**.

The first time you use a player, their skin is downloaded and applied. This needs **Online Access**, which you turn on in **Edit › Preferences › System › Network**.

While the skin downloads, a progress bar replaces the buttons. You can keep working in Blender during the download. Press <kbd>Esc</kbd> to cancel it.

![The Skin Manager downloading MamaKitty19's skin, with a progress bar and the hint "Press Esc to cancel"](../../../../../../assets/sacr/7.5.0/extension/progress.png)

When the download finishes, the skin appears on the rig.

![The rig with the default skin](../../../../../../assets/sacr/7.5.0/extension/rig-before.png)

![The rig after applying MamaKitty19's skin](../../../../../../assets/sacr/7.5.0/extension/rig-after.png)

:::caution[Skin size]
SACR R7.5 supports 64×64 skins. Some old accounts still use a 64×32 skin. Those skins download, but they do not map onto the rig correctly.
:::

### Players you have used before

If the player's skin is already saved and Online Access is on, **Change Skin** opens a menu:

![The Player Already Saved menu with Load Saved Skin, Check for New Skin, Back Up and Purge, and Purge](../../../../../../assets/sacr/7.5.0/extension/menu.png)

| Item                   | What it does                                                                                                    |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Load Saved Skin**    | Applies the saved copy of the player's current skin, without going online.                                      |
| **Check for New Skin** | Asks Mojang for the player's current skin. It is downloaded only if the player changed it since the last check. |
| **Back Up and Purge**  | Moves the player's saved skins to a backup folder, then downloads their current skin again.                     |
| **Purge**              | Deletes the player's saved skins, then downloads their current skin again.                                      |

Both purge items ask you to confirm first:

![The Purge Player Data confirmation, with Cancel and Purge buttons](../../../../../../assets/sacr/7.5.0/extension/purge-confirm.png)

If you would rather skip the menu and always load the saved copy, turn off **Prompt to Regen Player Data** in the [preferences](/sacr/versions/7.5.0/extension/preferences/).

### Offline

With Online Access off, **Change Skin** loads the player's saved skin. A player who was never downloaded can't be applied until you go online.

## Saved skins

Expand **Saved Skins** to see every skin saved for the player, newest first. Each row shows its number, the date it was saved, and its arm model. Click the download button at the end of a row to apply that skin.

![The Saved Skins list showing skin #0 for MamaKitty19, saved 2026-11-08 with the Slim model](../../../../../../assets/sacr/7.5.0/extension/panel-saved-skins.png)

A row whose file is missing is marked with a warning icon and can't be loaded. **Check for New Skin** restores the player's current skin, but not older ones.

## Sharing files

The applied skin is packed into the `.blend` file. Anyone you send the file to sees the same skin, without needing the extension's saved skins.

## Coming from the SR GUI skin utility

The old SR GUI skin utility kept its own player files. To bring those players into the Skin Manager, use **Import Legacy Player Data** in the [preferences](/sacr/versions/7.5.0/extension/preferences/#import-legacy-player-data).

:::note
Importing a player who is already in the Skin Manager replaces their saved skin list with the one from the legacy file.
:::

## Troubleshooting

| Message                                                            | What to do                                                                                             |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Online Access is off                                               | Turn on **Online Access** in **Edit › Preferences › System › Network**, or load a saved skin.          |
| No Minecraft player is named …                                     | Check the spelling. Only Minecraft Java Edition usernames work.                                        |
| Wait for the current download to finish                            | Skin buttons are unavailable while a download runs. Wait for it, or press <kbd>Esc</kbd> to cancel it. |
| Saved the skin, but the rig's username changed during the download | The skin was saved but not applied. Apply it with **Load Saved Skin** or from **Saved Skins**.         |
