---
title: Skin tables
description: The tables the skin manager stores players, skins, and capes in, and the SkinDatabase API that reads and writes them.
sidebar:
    label: Skin tables
    order: 2
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

The [skin manager](/sacr/versions/7.5.0/extension/skin-manager/) keeps its records in the extension's shared [database](/sacr/versions/7.5.0/extension/development/database/). All access goes through `SkinDatabase` in `core/databases/skins.py`, so skin manager code never writes SQL itself.

## Tables

Every skin manager table starts with `skin_`, so it cannot collide with tables from other features.

### `skin_players`

One row per Minecraft Java Edition profile.

| Column       | Type | Notes                                                                             |
| ------------ | ---- | --------------------------------------------------------------------------------- |
| `uuid`       | TEXT | Primary key. 32 lowercase hex digits, without dashes, as Mojang's API returns it. |
| `name`       | TEXT | The player's username. Compared without regard to case.                           |
| `created_at` | TEXT | When the player was first stored, in UTC.                                         |
| `updated_at` | TEXT | When the username last changed, in UTC.                                           |

Players can change their username, so the UUID is the key, and `upsert_player()` replaces the stored name each time it is called.

### `skin_skins` and `skin_capes`

One row per downloaded texture. Both tables have the same columns, except that only skins have a `model`.

| Column        | Type    | Notes                                                                 |
| ------------- | ------- | --------------------------------------------------------------------- |
| `player_uuid` | TEXT    | The owning player. Deleting the player deletes their textures.        |
| `idx`         | INTEGER | Counts up from 0 per player. The primary key is `(player_uuid, idx)`. |
| `hash`        | TEXT    | The texture hash from Mojang's texture URL.                           |
| `path`        | TEXT    | Where the image file is stored. See [Texture paths](#texture-paths).  |
| `model`       | TEXT    | Skins only: `classic` (4 px arms) or `slim` (3 px arms).              |
| `added_at`    | TEXT    | When the texture was stored, in UTC.                                  |

A player with no cape has no `skin_capes` rows.

## Using `SkinDatabase`

`SkinDatabase` works on a connection you open; it never opens the database itself. In an operator, open one with `db_session()` and create the tables first. `create_schema()` is safe to call every time:

```python
from ...core.databases.skins import SkinDatabase, SkinModel
from ...preferences.access import db_session

with db_session() as conn:
    db = SkinDatabase(conn)
    db.create_schema()
    player = db.upsert_player(uuid, "Steve")
    if db.find_skin(player.uuid, texture_hash) is None:
        db.add_skin(player.uuid, texture_hash, "Steve/skin_0.png", SkinModel.SLIM)
```

Every method runs inside the session's transaction, so if anything in the block fails, none of its changes are saved.

| Method                                                    | Returns                                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `upsert_player(uuid, name)`                               | The stored `Player`, adding it or updating its name. UUIDs may include dashes.                       |
| `player(uuid)` / `find_player(name)`                      | The matching `Player`, or `None`. Name lookups ignore case.                                          |
| `players()`                                               | Every `Player`, sorted by name.                                                                      |
| `delete_player(uuid)`                                     | Whether the player existed. Their skins and capes are deleted too, but not their image files.        |
| `add_skin(uuid, hash, path, model)`                       | The new `Skin`, numbered one past the player's newest.                                               |
| `skins(uuid)` / `skin(uuid, index)` / `latest_skin(uuid)` | The player's skins oldest first, one by index (`-1` for the newest), or the newest.                  |
| `find_skin(uuid, hash)`                                   | The newest skin with that texture hash, or `None`. Use it to skip a download that is already stored. |
| `add_cape`, `capes`, `latest_cape`, `find_cape`           | The same, for capes.                                                                                 |
| `import_legacy(data)`                                     | The `Player` stored from a legacy player file. See below.                                            |

Records are frozen dataclasses: `Player`, `Skin`, and `Cape`. `Skin.model` is a `SkinModel` enum member.

## Texture paths

`path` is stored exactly as given. Store paths relative to the player data folder and join them onto it when loading:

```python
image_path = Path(player_data_dir) / skin.path
```

Joining an absolute path returns it unchanged, so absolute paths imported from legacy files still work.

## Schema versions

The skin tables are recorded as schema `skin_manager`, version 1. If the database was written by a newer version of the extension, `create_schema()` raises `SchemaVersionError`. See [Schema versions](/sacr/versions/7.5.0/extension/development/database/#schema-versions).

## Importing legacy player files

The legacy SR GUI skin utility stored each player in `playerdata/<name>/<name>_Data.json`:

```json
{
    "UUID": "069a79f444e94726a5befca90e38aaf5",
    "NAME": "Notch",
    "SKINS": [{ "index": 0, "path": "...", "hash": "...", "model": "0" }],
    "CAPES": [{ "index": 0, "path": "...", "hash": "...", "exists": true }]
}
```

Pass a parsed file to `import_legacy()`:

```python
with open(legacy_file) as file, db_session() as conn:
    db = SkinDatabase(conn)
    db.create_schema()
    db.import_legacy(json.load(file))
```

- Skins and capes keep their legacy index.
- Model `"0"` becomes `classic` and `"1"` becomes `slim`.
- Cape entries with `"exists": false` are skipped.
- Importing a file again replaces that player's skins and capes, so repeating an import is safe.
- A malformed file raises `LegacyFormatError`, and nothing is written.

To check a file without a database, call `parse_legacy(data)`, which returns a validated `LegacyPlayer`.

## Testing

`SkinDatabase` does not use `bpy`. Tests run it against an in-memory database:

```python
import sqlite3
from core.databases.skins import SkinDatabase

db = SkinDatabase(sqlite3.connect(":memory:"))
db.create_schema()
```

The tests are in `tests/test_skin_database.py` and `tests/test_database_schema.py`.
