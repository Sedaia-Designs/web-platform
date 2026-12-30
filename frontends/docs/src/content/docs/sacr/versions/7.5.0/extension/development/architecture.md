---
title: Architecture
description: How the rig extension's source is organized, and the rules each package follows.
sidebar:
    label: Architecture
    order: 0
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

The extension lives at the root of the [Advanced-Character-Rig repository](https://github.com/Sedaia-Designs/Advanced-Character-Rig), next to the rig's `.blend` files. This page describes its layout and the conventions new code must follow.

## Layout

| Path                    | Contents                                                                                     |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `blender_manifest.toml` | The extension's identity, permissions, and build exclusions. The source of truth for its ID. |
| `__init__.py`           | Entry point. Calls `modules.register()` and `modules.unregister()`.                          |
| `modules.py`            | Loads and registers the top-level packages in dependency order.                              |
| `core/`                 | Python that does not use Blender. Never imports `bpy`.                                       |
| `preferences/`          | Add-on preferences, the extension's package name, and its storage paths.                     |
| `operators/`            | Operators shared by more than one feature.                                                   |
| `panels/`               | Panels and draw helpers shared by more than one feature.                                     |
| `features/`             | Complete features, one subpackage each.                                                      |
| `tests/`                | Tests for `core/` that run without Blender.                                                  |
| `lib/`                  | The rig `.blend` file and its source assets.                                                 |

### Registration order

`modules.py` registers packages in this order, and unregisters them in reverse:

1. `preferences`, so other packages can read preferences while they register.
2. `operators`
3. `panels`
4. `features`, which registers each feature in turn: `SACR_R7_UI3`, then `skin_manager`.

## core/

`core/` holds logic that can run and be tested in plain Python. Blender-derived values, such as paths from `bpy.utils.extension_path_user`, are passed in as arguments rather than looked up inside `core/`.

| Module                 | Provides                                                                                                                                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core/ids.py`          | `ID_PREFIX` and the `ID` class that builds operator, panel, menu, and UI-list idnames.                                                                                             |
| `core/rigs.py`         | `matches_rig_id()`, used by panel `poll()` methods to recognize a rig.                                                                                                             |
| `core/skin_targets.py` | `SkinTarget` and the shared `registry` that tell the Skin Manager where each rig keeps its skin data. See [Rig targets](/sacr/versions/7.5.0/extension/development/skin-targets/). |
| `core/mojang.py`       | `MojangURL` endpoints and the allowed texture host. The Mojang API adapter is being written.                                                                                       |
| `core/skin_manager.py` | `Route`, the router's possible decisions. The Skin Manager workflow is being written.                                                                                              |
| `core/images.py`       | `is_packed()`, whether an image has packed data.                                                                                                                                   |
| `core/lookup.py`       | `lookup_name()`, the first item whose name contains a string.                                                                                                                      |
| `core/sql.py`          | The `SQLite` connection factory. See [SQLite connections](/sacr/versions/7.5.0/extension/development/database/sqlite/).                                                            |
| `core/network.py`      | `HTTPClient`, for HTTPS JSON lookups and file downloads. See [Network client](/sacr/versions/7.5.0/extension/development/skin-manager/network/).                                   |
| `core/databases/`      | One table-set module per feature, plus shared schema versioning. See [Database](/sacr/versions/7.5.0/extension/development/database/).                                             |

### Design patterns

Code in `core/` is built from seven design patterns, and each class or module names the one it follows in its docstring:

| Pattern   | Use it for                                                                          | Example in `core/`                       |
| --------- | ----------------------------------------------------------------------------------- | ---------------------------------------- |
| Builder   | Objects with many options, set through chained `set_*` methods.                     | `HTTPClient`, `SQLite`                   |
| Factory   | One place that creates configured objects, connections, or IDs.                     | `SQLite.connect()` and `session()`, `ID` |
| Facade    | A small, task-shaped API in front of SQL, HTTP, or a file format.                   | `SkinDatabase`                           |
| Adapter   | Converting outside data and errors into project types at the boundary.              | `parse_legacy()`, `urlopen_opener()`     |
| Strategy  | Swappable behaviour passed in as a callable or `Protocol`, instead of type flags.   | `HTTPClient.set_opener()`                |
| Observer  | Notifying subscribers through callbacks instead of calling the consumer.            | none yet                                 |
| Singleton | State that must exist once per process. A module-level instance, never a metaclass. | `skin_targets.registry`                  |

Pick the pattern that fits the problem; never add classes or layers only to use one. Code that genuinely fits none is allowed: pure functions, constants, enums, and dataclasses need no justification, and anything else says why in its docstring. Blender code (operators, panels, menus) is outside this rule.

## Type packages

Each Blender type has its own package: `operators/`, `panels/`, and later `menus/`, UI lists, or property groups as they are needed. Every type package follows the same pattern.

**A registration layer.** Each module ends with a `classes = (...)` tuple in registration order. The package's `__init__.py` combines them and registers them in order:

```python
from bpy.utils import register_class, unregister_class

from .file import classes as file_classes
from .image import classes as image_classes

classes = (
    *file_classes,
    *image_classes,
)

def register():
    for cls in classes:
        register_class(cls)

def unregister():
    for cls in reversed(classes):
        unregister_class(cls)
```

**A constants module.** `constants.py` declares the idname of every class the package registers, as a `StrEnum` with explicit values:

```python
from enum import StrEnum
from ..core.ids import ID

NAMESPACE = "UTILS"

class OperatorID(StrEnum):
    IMAGE_PACK = ID("image_pack").operator_for(NAMESPACE)
```

Classes take their `bl_idname` from the enum, and UI code refers to enum members instead of literal strings. Values are never generated with `auto()`, so renaming a member cannot change a public idname. See [Blender IDs](/sacr/versions/7.5.0/extension/development/blender-ids/) for the full list.

The root `operators/` and `panels/` packages hold only classes shared between features. A class used by one feature belongs in that feature.

## Feature packages

A feature is a complete piece of functionality in `features/<feature>/`, such as one rig's UI or the skin manager. Inside, it follows the same type-package rules, with an `operators/` or `panels/` subpackage only where it needs one. Each feature:

- has its own `NAMESPACE`, so its idnames cannot collide with other features;
- registers its subpackages from its own `__init__.py`; and
- is added to `features/__init__.py`.

Rig-specific names (bones, properties, materials, nodes, and the rig ID) live as `StrEnum`s in the rig feature's own `constants.py`, for example `features/SACR_R7_UI3/constants.py`. Other features never hard-code them. A rig feature that supports the Skin Manager registers a [rig target](/sacr/versions/7.5.0/extension/development/skin-targets/) built from those enums instead.

| Feature                  | Status                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `features/SACR_R7_UI3/`  | Registered. The [rig panels](/sacr/versions/7.5.0/extension/rig-panels/) for SACR R7.5, and the rig's Skin Manager target.                   |
| `features/skin_manager/` | Registered, namespace `SKINS`. Works with any rig that registers a target. Its operators are placeholders while the skin manager is written. |

## Preferences

Code anywhere in the extension reads preferences through `preferences/access.py`:

- `get_prefs(context=None)` returns the extension's preferences, or `None` if it is not enabled.
- `storage_dir(folder=StorageDir.ROOT)` returns a folder in the extension's user storage, creating it if needed.
- `database_path()` returns the path of the extension's SQLite database, `sakura.sqlite3`, in the storage root.
- `database()` returns a new `SQLite` factory for that database. See [SQLite connections](/sacr/versions/7.5.0/extension/development/database/sqlite/#using-it-from-blender).
- `db_session()` opens a session on that database for a `with` block.

Import from `preferences.access`, never from `preferences.addon_preferences`. The preferences panel imports `operators.constants`, so importing it from an operator would be circular.

The root `constants.py` holds the constants more than one package uses. They are plain Python, not settings in `blender_manifest.toml`, so loading the extension never reads the manifest:

- `ADDON_PACKAGE` is the full module name Blender registered the extension under (for example `bl_ext.user_default.Sakura_Rig_GUI`). It is the root package's own name, so it always matches what Blender loaded. It is the preferences `bl_idname` and the argument `extension_path_user` expects.
- `StorageDir` and `StorageFile` name the folders and files in the extension's user storage.
- `Sidebar` is where panels appear: the 3D Viewport sidebar (`VIEW_3D`, `UI`). Each feature picks its own tab.

Values only one package uses stay in that package's `constants.py`. `core/` can't import the root module, because its tests import `core` on its own, so it keeps its own constants such as `ID_PREFIX`. When the extension version is needed, for example in the Skin Manager's HTTP user agent, it comes from Blender through `addon_utils.module_bl_info()`.

## Operators

Operators hold the code that needs `bpy`. They stay thin: gather context, call `core/`, apply the result to Blender, and report errors.

- Report failures with `self.report({"ERROR"}, message)` and return `{"CANCELLED"}`.
- Use `poll()` to hide operators that cannot run in the current context.
- Do not register custom `bpy.props` on `PoseBone`. Use bone ID properties instead.

## Development setup

The project uses [uv](https://docs.astral.sh/uv/) and Python 3.13 or newer. `fake-bpy-module` provides type stubs for editors and Pyright only; it never runs Blender code.

```sh
uv sync --group dev
uv run python -m compileall -q __init__.py modules.py preferences core operators panels features tests
uv run pyright
uv run python -m unittest discover -s tests
```

Tests cover `core/` and must not import `bpy` or the stubs. Registration, UI drawing, and rig behaviour still need to be checked inside Blender 5.2 or newer.
