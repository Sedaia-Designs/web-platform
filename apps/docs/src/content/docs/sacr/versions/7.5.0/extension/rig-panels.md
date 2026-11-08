---
title: Rig panels
description: The SACR Config tab in the 3D Viewport sidebar and the controls in each of its panels.
sidebar:
  label: Rig panels
  order: 1
---

The extension adds a **SACR Config** tab to the 3D Viewport sidebar (press <kbd>N</kbd> to open the sidebar). The tab appears only when the active object is a SACR R7.5 armature, identified by its `rigID` data property being `SACR.Rev_7.UI_3`.

The tab contains three panels, in this order:

1. [Main Panel](#main-panel)
2. [Face Options](#face-options)
3. [Control Groups](#control-groups)

Collapsible sections inside the panels remember whether they are open. Their state is stored on the rig's `PythonConfig.PanelHelper` bone, so it is saved with the `.blend` file.

## Feature sets

Each rig has a feature set, stored in its `feature_set` data property. Some controls are only shown for certain feature sets.

| Value | Feature set | Effect on the panels                                                                 |
|-------|-------------|--------------------------------------------------------------------------------------|
| `0`   | Standard    | All controls are shown.                                                              |
| `1`   | Lite        | Hides long hair, deformations, armor, eyelashes, and eyesparkle.                     |
| `2`   | Python      | Adds a **Python Config** toggle for the rig's Python bone collection.                |

## Main Panel

- **Reset Rig Scale.** Turns the root bone's `NormalizeScale` constraint off or on.
- **Skin Texture.** Shows the skin image used by the rig's skin material, with three controls:
  - Pack or unpack the image. In an unsaved file, unpacking writes the image next to Blender's working directory (`USE_LOCAL`).
  - Edit the image's file path. Disabled while the image is packed.
  - Reload the image from disk. Disabled while the image is packed.
- **Show Jacket Layer** and **Show Extrude Heads.** Show or hide the object collections referenced by the rig's `PythonConfig.Objects` bone. Hiding a collection hides it in both the viewport and renders.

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
