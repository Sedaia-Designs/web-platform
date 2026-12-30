---
title: Rig targets
description: How a rig tells the Skin Manager where it keeps its skin data, so the Skin Manager works with any rig.
sidebar:
    label: Rig targets
    order: 2
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

The Skin Manager is not tied to one rig. Each rig feature describes where its rig keeps skin data with a **rig target**, and the Skin Manager reads and writes only the bones, properties, and nodes that target names. Supporting a new rig means writing one target in that rig's feature; the Skin Manager does not change.

The layer lives in `core/skin_targets.py`. It does not import `bpy`, so targets are tested in plain Python.

## How it fits together

1. A rig feature builds a `SkinTarget` in its `constants.py`.
2. The feature's `register()` adds the target to `core.skin_targets.registry`, and its `unregister()` removes it.
3. Skin Manager operators call `registry.for_rig(context.active_object)`. Their `poll()` hides them on any object without a target, and `execute()` uses the names the target gives.

The rig feature and the Skin Manager never import each other. Both depend only on `core/skin_targets.py`, so either can be removed without breaking the other.

```python
# features/<rig>/__init__.py
from ...core.skin_targets import registry as skin_targets
from .constants import SKIN_TARGET

def register():
    ...
    skin_targets.register(SKIN_TARGET)

def unregister():
    skin_targets.unregister(SKIN_TARGET)
    ...
```

## Describing a rig

A target is built from frozen dataclasses. Every name in them is a plain string, usually a `StrEnum` member from the rig feature's constants.

### `BoneProp`

A custom property on a pose bone, read as `rig.pose.bones[bone][key]`.

| Field  | Meaning                            |
| ------ | ---------------------------------- |
| `bone` | Name of the pose bone.             |
| `key`  | Name of the custom property on it. |

### `TextureSlot`

The Image Texture node a downloaded texture is applied to.

| Field      | Meaning                                                      |
| ---------- | ------------------------------------------------------------ |
| `material` | `BoneProp` whose value is the material.                      |
| `node`     | Name of the Image Texture node in that material's node tree. |

### `ArmTypeSync`

How the rig sets its arm width from a skin's model.

| Field    | Meaning                                                               |
| -------- | --------------------------------------------------------------------- |
| `toggle` | `BoneProp` holding the bool that turns arm syncing on.                |
| `target` | `BoneProp` holding the int that receives the value.                   |
| `values` | Maps every `SkinModel` (`classic`, `slim`) to the rig's value for it. |

`values` must cover every `SkinModel`, or creating the `ArmTypeSync` raises `ValueError`. It is copied into a read-only mapping, so a target cannot change after it is built. `value_for(model)` returns the value for a model.

### `SkinTarget`

| Field             | Required | Meaning                                                                                                     |
| ----------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `label`           | Yes      | Rig name used in reports, such as `"SACR R7.5.0"`.                                                          |
| `rig_id_property` | Yes      | Armature data property that identifies the rig.                                                             |
| `rig_ids`         | Yes      | Values of that property this target matches. At least one.                                                  |
| `username`        | Yes      | `BoneProp` holding the Minecraft username.                                                                  |
| `skin`            | Yes      | `TextureSlot` the skin texture is applied to.                                                               |
| `arm_type`        | No       | `ArmTypeSync`. `None` means the rig has no arm-type syncing.                                                |
| `sync_name`       | No       | `BoneProp` holding the bool that renames the rig after the player. `None` means the rig has no such option. |

The optional fields are the rig's feature flags. When one is `None`, the Skin Manager skips that step instead of failing, so a simple rig only needs the required fields.

`matches(obj)` returns whether a Blender object is a rig this target describes. It uses `matches_rig_id()` from `core/rigs.py`.

## The registry

`registry` is the one process-wide `SkinTargetRegistry`. It follows the Singleton pattern, because rig features and the Skin Manager register separately and never import each other.

| Method               | What it does                                                   |
| -------------------- | -------------------------------------------------------------- |
| `register(target)`   | Adds `target`. Registering an equal target again does nothing. |
| `unregister(target)` | Removes `target` if it is registered.                          |
| `for_rig(obj)`       | Returns the target that matches `obj`, or `None`.              |
| `clear()`            | Removes every target.                                          |

- **Conflicts are errors.** If a different target already claims one of the new target's rig IDs under the same property, `register()` raises `ValueError` naming the existing rig. The Skin Manager could not tell which one applies.
- **Targets compare by value.** Reloading the add-on rebuilds the target as a new object, and `unregister()` still removes the old one.
- **Tests use their own registry.** Build a `SkinTargetRegistry()` in a test instead of touching the shared `registry`.

## SACR R7.5.0's target

`features/SACR_R7_UI3/constants.py` defines `SKIN_TARGET` from the rig's own enums (`RigID`, `RigBone`, `SkinProp`, `MaterialKey`, `SkinNode`, `RigProp`, and `ArmType`). The same enums are used by the R7.5 panels, so each name in the rig is written once.

| Field             | Value                                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `label`           | `"SACR R7.5.0"`                                                                                                         |
| `rig_id_property` | `rigID`                                                                                                                 |
| `rig_ids`         | `SACR.Rev_7.UI_3`                                                                                                       |
| `username`        | `PythonConfig.Skin["Username"]`                                                                                         |
| `skin`            | Material `PythonConfig.Materials["skin"]`, node `Skin_Texture`                                                          |
| `arm_type`        | Toggle `PythonConfig.Skin["SyncArms"]`, target `Rig_Properties["Arm Type"]`, classic → `0` (Default), slim → `1` (Slim) |
| `sync_name`       | `PythonConfig.Skin["SyncName"]`                                                                                         |

The rig's third arm type, `2` (Super-Slim), is a custom layout with no Mojang model, so a skin download never sets it.

## Adding a rig

1. In the rig feature's `constants.py`, declare `StrEnum`s for the bones, properties, and nodes the rig uses, then build a `SkinTarget` from them. Leave `arm_type` or `sync_name` as `None` if the rig does not have them.
2. Register the target in the feature's `register()` and remove it in `unregister()`.
3. Check every name against the rig's `.blend` file. A wrong name makes the Skin Manager report a missing bone or node when it runs.

```python
from ...core.databases.skins import SkinModel
from ...core.skin_targets import ArmTypeSync, BoneProp, SkinTarget, TextureSlot

SKIN_TARGET = SkinTarget(
    label="My Rig 1.0",
    rig_id_property="rigID",
    rig_ids=frozenset({"MY_RIG.1"}),
    username=BoneProp("SkinConfig", "Username"),
    skin=TextureSlot(BoneProp("Materials", "skin"), "Skin_Texture"),
    arm_type=ArmTypeSync(
        toggle=BoneProp("SkinConfig", "SyncArms"),
        target=BoneProp("Properties", "Arm Type"),
        values={SkinModel.CLASSIC: 0, SkinModel.SLIM: 1},
    ),
    # No sync_name: this rig has no rename option.
)
```
