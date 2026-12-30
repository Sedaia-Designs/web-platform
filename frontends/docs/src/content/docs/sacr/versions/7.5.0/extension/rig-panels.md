---
title: Rig panels
description: The SACR Config tab in the 3D Viewport sidebar and the controls in each of its panels.
sidebar:
    label: Rig panels
    order: 1
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

The extension adds a **SACR Config** tab to the 3D Viewport sidebar. Select a SACR R7.5 rig and press <kbd>N</kbd> to open the sidebar. The tab only appears while a SACR R7.5 rig is the active object.

![The SACR Config tab with the Main Panel, Face Options, and Control Groups panels](../../../../../../assets/sacr/7.5.0/extension/sacr-config.png)

The tab contains three panels, in this order:

1. [Main Panel](#main-panel)
2. [Face Options](#face-options)
3. [Control Groups](#control-groups)

The rig remembers which sections you left open, and saves that with the `.blend` file.

The skin itself is set in the **Skins** tab. See [Skin Manager](/sacr/versions/7.5.0/extension/skin-manager/).

## Adding a rig

The **Add Rig** panel is always in the **SACR Config** tab, even when no rig is selected. In Object Mode:

1. Place the 3D Cursor where you want the rig. Shift + right-click in the viewport moves it.
2. Click **Add SACR Rig**.

A new copy of the SACR R7.5 rig that ships with the extension is added to the active collection at the 3D Cursor. It is selected and active, so its panels appear straight away. Its bone shapes stay hidden, as in the rig file. Each click adds another copy.

## Rig versions

Some controls depend on which version of the rig you are using:

| Rig      | Effect on the panels                                               |
| -------- | ------------------------------------------------------------------ |
| Standard | All controls are shown.                                            |
| Lite     | Hides long hair, deformations, armor, eyelashes, and eyesparkle.   |
| Python   | Adds a **Python Config** toggle that shows the rig's Python bones. |

## Main Panel

- **Reset Rig Scale.** Turns rig scale normalization off or on.
- **Skin Texture.** Shows the skin image used by the rig's skin material, with three controls:
    - Pack or unpack the image. Packing keeps the skin inside the `.blend` file. Save the `.blend` file before unpacking. Otherwise the image is written to the folder Blender was started from instead of next to your file.
    - Edit the image's file path. Disabled while the image is packed.
    - Reload the image from disk. Disabled while the image is packed.
- **Show Jacket Layer** and **Show Extrude Heads.** Show or hide the jacket (outer skin layer) and extruded head meshes, in both the viewport and renders.

### Extras

- **Flip Bone.** Shows or hides the Flip bone collection.
- **Wireframe Bones.** Draws the rig's bones as wireframes.
- **Long Hair** and **Hair Extra Controls.** Turn on the long hair rig and show its extra controls. Not shown for Lite rigs.

### Deformations

Not shown for Lite rigs.

- **Body Lattices** and **Eyelash Lattices.** Show or hide the deformation lattices.
- **Female Curvature.** Controls the strength of the female body curves.

### Sections

- **Arms.** Arm Type, and IK, Stretch, and Wrist IK for each arm.
- **Legs.** IK and Stretch for each leg.
- **Armor.** For the helmet, chestplate, leggings, and boots: a toggle and armor tier, and when the piece is on, its material settings (IOR, Metallic, Specular, Roughness) and an **Enchanted** toggle with glint strength and offset. Not shown for Lite rigs.

## Face Options

**Face Toggle** turns the face on or off. When it is on, the panel shows:

- **Face UV Projection.**
- **Eyelash.** Chooses the eyelash style. Not shown for Lite rigs.
- **Eyebrows.** Depth, Thickness, and Width; inner and outer colors with optional gradient and separate left and right colors; reflection, coat, and emission settings.
- **Iris.** Iris Inset and Eyesparkle; colors with gradient and heterochromia; reflection, clearcoat, and emission settings, including split emission strengths; and pupil color, opacity, and size.
- **Scleras.** Depth; colors with gradient and heterochromia; reflection, clearcoat, and emission settings.
- **Mouth.** Shallow Mouth and Square Mouth; mouth inside color; teeth color and teeth emission.

If a face material is missing or has been changed so the panel cannot find its inputs, that section's material controls are hidden instead of showing an error.

:::note
The **Custom Texture** option for pupils has no image picker yet.
:::

## Control Groups

Shows and hides the rig's bone collections.

- **Face.** Eyebrow, eye, and mouth controls. Each group has a master checkbox, and left and right **Simple** and **Advanced** toggles. An Advanced toggle is only available while its Simple toggle is on.
- **Body.** Torso, left and right arms, and left and right legs.
