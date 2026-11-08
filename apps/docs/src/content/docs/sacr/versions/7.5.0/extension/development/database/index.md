---
title: Database
description: The extension's shared SQLite database, the core layers every feature uses to store data in it, and how to add tables for a new feature.
sidebar:
    label: Overview
    order: 0
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

The extension keeps all of its stored records in one SQLite database, `sakura.sqlite3`, in the root of its [storage folder](/sacr/versions/7.5.0/extension/preferences/). Every feature shares this one file and the same database layers in `core/`. The skin manager is the first feature to use it, and others, such as a rig manager, will add their own tables beside it.

None of these layers import `bpy`, so they are tested in plain Python.

## Layers

Each layer only talks to the one below it:

| Layer               | Code                                 | What it does                                                                                                            |
| ------------------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Feature operators   | for example `features/skin_manager/` | Open a session, call a table set, and apply the result to Blender.                                                      |
| Table sets          | `core/databases/<feature>.py`        | One Facade class per feature, such as `SkinDatabase`. The only code that writes SQL.                                    |
| Schema versions     | `core/databases/schema.py`           | Creates each feature's tables and records their version.                                                                |
| Connections         | `core/sql.py`                        | The `SQLite` connection factory. See [SQLite connections](/sacr/versions/7.5.0/extension/development/database/sqlite/). |
| Blender path lookup | `preferences/access.py`              | Finds `sakura.sqlite3` in the extension's storage and opens sessions on it.                                             |

Operators never build SQL or resolve the database path themselves:

```python
from ...core.databases.skins import SkinDatabase
from ...preferences.access import db_session

with db_session() as conn:
    db = SkinDatabase(conn)
    db.create_schema()
    players = db.players()
```

A table set works on the connection it is given and never opens one itself. Several table sets can share one session, and if anything in the `with` block fails, none of its changes are saved.

## Table sets

| Module                    | Tables                                     | Page                                                                      |
| ------------------------- | ------------------------------------------ | ------------------------------------------------------------------------- |
| `core/databases/skins.py` | `skin_players`, `skin_skins`, `skin_capes` | [Skin tables](/sacr/versions/7.5.0/extension/development/database/skins/) |

Every table name starts with its feature's prefix, such as `skin_`, so features cannot collide in the shared file.

## Schema versions

Each feature's tables have their own version, stored as one row of a shared `schema_versions` table:

| Column    | Type    | Notes                                                           |
| --------- | ------- | --------------------------------------------------------------- |
| `name`    | TEXT    | Primary key. The feature's schema name, such as `skin_manager`. |
| `version` | INTEGER | The version of that feature's tables.                           |

Because each feature is versioned separately, one feature's tables can change without touching another's.

`core/databases/schema.py` provides two functions:

- `apply_schema(conn, name, version, statements)` creates a feature's tables and records its version. The statements must use `CREATE ... IF NOT EXISTS`, because they run every time.
- `schema_version(conn, name)` returns a feature's recorded version, or `None` if its tables were never created.

If the database was written by a newer version of the extension, `apply_schema()` raises `SchemaVersionError` instead of writing to tables it does not understand. Report it to the user and ask them to update the extension.

When a feature first changes its tables, its migration from the previous version is added to `apply_schema()`.

## Adding tables for a new feature

1. Create `core/databases/<feature>.py`. Don't import `bpy` in it.
2. Declare `SCHEMA_NAME`, `SCHEMA_VERSION = 1`, and a `SCHEMA` tuple of `CREATE ... IF NOT EXISTS` statements. Prefix every table and index name with the feature's prefix.
3. Write one Facade class that takes a `sqlite3.Connection`. Give it a `create_schema()` method that calls `apply_schema()`, and methods that return frozen dataclass records rather than raw rows.
4. If its tables use foreign keys, run `PRAGMA foreign_keys = ON` in the constructor. SQLite turns them off for each new connection, and ignores the pragma once a transaction has started.
5. Pass values as `?` or `:name` parameters. Only table and column names from the module's own constants may be formatted into SQL.
6. Add tests in `tests/` that run the class against `sqlite3.connect(":memory:")`, and list the module in the table above.

`core/databases/skins.py` follows every step and is the reference to copy.
