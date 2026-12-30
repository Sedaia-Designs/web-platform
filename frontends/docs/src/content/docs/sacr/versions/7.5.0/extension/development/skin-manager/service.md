---
title: Skin Manager service
description: How core/skin_manager.py syncs, stores, loads, and purges player skins for the Skin Manager operators.
sidebar:
    label: Skin Manager service
    order: 1
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

`SkinManager` in `core/skin_manager.py` is the one API the Skin Manager operators use. It combines the [skin tables](/sacr/versions/7.5.0/extension/development/database/skins/), the [Mojang adapter](/sacr/versions/7.5.0/extension/development/skin-manager/mojang/), and the player data folder. An operator gathers what it needs from Blender, makes one call, and applies the result to the rig.

`SkinManager` does not use `bpy`. Everything that depends on Blender is passed in:

```python
import asyncio
from pathlib import Path

from core.mojang import MojangClient
from core.network import HTTPClient
from core.skin_manager import SkinManager
from constants import StorageDir
from preferences.access import db_session, storage_dir

manager = SkinManager(
    db_session,
    MojangClient(HTTPClient()),
    Path(storage_dir(StorageDir.PLAYER_DATA)),
    Path(storage_dir(StorageDir.PLAYER_DATA_PURGED)),
)
result = asyncio.run(manager.sync(username))
```

## Where files go

Textures are named by their hash, in one folder per player UUID:

```text
playerdata/
  069a79f444e94726a5befca90e38aaf5/
    skin_<hash>.png
    cape_<hash>.png
```

This means:

- a texture that is already stored is never downloaded again
- files never overwrite each other
- usernames never appear in paths, so a player who changes their name keeps their history

The database stores these paths relative to the player data folder. Players imported from the legacy skin utility keep their absolute paths, which still resolve.

## Choosing what to do: `route()`

`route(has_local, online, prompt)` is a pure function that decides what the router operator does with the username on the rig:

| Player stored | Online Access | Prompt preference | `Route`                                                       |
| ------------- | ------------- | ----------------- | ------------------------------------------------------------- |
| Yes           | On            | On                | `PROMPT`: ask whether to load, check for a new skin, or purge |
| Yes           | On            | Off               | `LOAD`: apply the newest stored skin                          |
| Yes           | Off           | Either            | `LOAD`                                                        |
| No            | On            | Either            | `DOWNLOAD`: sync and apply                                    |
| No            | Off           | Either            | `OFFLINE_ERROR`: nothing can be done                          |

`find_local(name)` gives `has_local`. It returns the stored player with that name if they have at least one skin. Names are matched as they were at the last sync.

## Methods

| Method                      | What it does                                                                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `await sync(name)`          | Fetches the player's current skin and cape, downloads only textures that are not stored yet, and stores the player, skin, and cape. Returns a `SyncResult(player, skin, cape, downloaded)` |
| `selection(uuid, index=-1)` | Returns a `Selection(path, model)` for the stored skin at `index`, or the newest skin for `-1`                                                                                             |
| `purge(uuid, backup)`       | Deletes the player's rows, then moves their folders to the purged folder (`backup=True`) or deletes them. Returns whether the player was stored                                            |
| `import_legacy_dir(folder)` | Imports every legacy `<name>/<name>_Data.json` file under `folder`. Returns an `ImportReport(imported, failed)`                                                                            |

### Syncing

`sync()` replaces the legacy "get" and "add" operators:

1. Look up the name and fetch the profile. No database session is open during network requests.
2. Reuse a stored skin with the same hash and arm model. The same texture with a new model gets a new row that points at the same file.
3. Download any texture whose file does not exist. This also repairs a row whose file was deleted.
4. Store the player and any new skin or cape rows in one transaction.

If a download fails, no rows are written, and files downloaded by that call are removed.

### Purging

Rows are deleted first, so a failed file step never leaves rows that point at nothing. The folders purged are the player's UUID folder plus any legacy username folder their stored paths point into. Only folders directly inside the player data folder are ever touched. Backups are named `<folder>_<n>`, counting up from 1.

### Importing legacy files

Each file is imported in its own transaction, so one bad file never blocks the rest. `ImportReport.failed` lists each skipped file with the reason, such as invalid JSON or a missing field.

## Operators

The Skin Manager operators in `features/skin_manager/operators/` are thin wrappers around these methods. See [Blender IDs](/sacr/versions/7.5.0/extension/development/blender-ids/#skin-manager) for their idnames and properties.

| Operator        | Calls                                                   |
| --------------- | ------------------------------------------------------- |
| `ROUTER`        | `find_local()` and `route()`, then `LOAD` or `ADD`      |
| `ADD`           | `sync()`, then `LOAD` with the synced skin's index      |
| `LOAD`          | `find_local()` and `selection()`, then applies the skin |
| `PURGE`         | `find_local()` and `purge()`, then `ADD`                |
| `IMPORT_LEGACY` | `import_legacy_dir()`                                   |

### Downloading without freezing Blender

When `ADD` is run from the UI, the download happens in the background:

- `sync()` runs on a worker thread through a [`BackgroundTask`](#background-tasks), so Blender stays responsive.
- A modal operator checks the worker every 0.1 seconds. It shows progress in the status bar, for example _Skin Manager: Downloading MamaKitty19's skin... (Esc to cancel)_, and redraws the Skin Manager panel.
- **Esc** cancels the download. Nothing is written, and no files are left behind.
- When the download finishes, the skin is applied to the rig it was started on, even if the selection changed meanwhile. If that rig was deleted, or its username changed, the skin is saved but not applied.
- Only one download runs at a time. While one runs, `ROUTER`, `ADD`, and `PURGE` are disabled, and their tooltip says why. `LOAD` stays available.
- Opening another file, or disabling the extension, cancels a running download.

`ROUTER` and `PURGE` start this background version when they are run from the UI.

From a script, or in background mode (`blender -b`), `ADD` blocks until the download finishes, so the next line of the script can rely on the result. Every request has a 10 second timeout.

Applying a skin with `LOAD`:

1. The image in the rig target's skin node is pointed at the stored file, reloaded, and packed, so a shared `.blend` file keeps the skin. The old packed copy is dropped without being written to disk.
2. If the rig has Arm Type syncing and its toggle is on, Arm Type is set from the skin's model.
3. If the rig has name syncing and its toggle is on, the rig is renamed to `<player> - <rig label>`, for example `MamaKitty19 - SACR R7.5.0`. Its collection is renamed too, but only if its name already ends in ` - <rig label>`.

Every bone and node is checked before anything changes, so a rig with a missing bone never ends up half updated. A skin image linked from a library cannot be changed, and `LOAD` reports that instead.

## Progress

`subscribe(listener)` registers a callback that `sync()` calls at each `SyncStage`: `LOOKUP`, `PROFILE`, `DOWNLOAD_SKIN`, `DOWNLOAD_CAPE`, `SAVE`, and `DONE`. The download stages are skipped when nothing is downloaded. `subscribe()` returns a function that removes the callback:

```python
unsubscribe = manager.subscribe(lambda stage, name: print(stage, name))
```

`stage_progress(stage)` turns a stage into a value from 0 to 1 for a progress bar, and `stage_text(stage, name)` gives a short message such as _Downloading MamaKitty19's skin_.

`sync(name, should_cancel=...)` takes an optional function that is checked before each stage and before anything is saved. Once it returns `True`, the sync stops with `SyncCancelledError`, writes no rows, and removes any files it downloaded.

`sync_progress` is the one shared record of the background download that is running. The operators and the panel read its `running`, `fraction`, and `text`.

## Background tasks

`BackgroundTask` in `core/background.py` runs a coroutine on a worker thread with its own event loop. `bpy` is not thread-safe, so the work must not use it: `build_manager()` looks up every path on the main thread before the task starts.

```python
from core.background import BackgroundTask

task = BackgroundTask()
manager.subscribe(lambda stage, name: task.publish((stage, name)))
task.start(lambda: manager.sync(name, should_cancel=task.cancelled))

# Later, on the main thread:
events = task.drain()       # (stage, name) pairs published since the last call
if task.done():
    result = task.result()  # Returns the SyncResult or re-raises the worker's error
```

| Method                    | What it does                                                              |
| ------------------------- | ------------------------------------------------------------------------- |
| `start(make_coro)`        | Runs `make_coro()` on a new daemon thread                                 |
| `publish(event)`          | Queues an event for the main thread. Safe to call from any thread         |
| `drain()`                 | Returns every queued event, oldest first                                  |
| `cancel()`, `cancelled()` | Sets and reads the cancel flag                                            |
| `done()`, `wait(timeout)` | Checks, or waits for, the end of the work                                 |
| `result()`                | Returns the value, or raises the worker's exception on the calling thread |

A thread that is waiting on a network request cannot be stopped from outside, so `cancel()` only takes effect at the work's next check. The request timeout limits how long that can take.

## Errors

| Error                                                      | Raised when                                                                                      |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `DefaultSkinError`                                         | The player uses a default skin, so there is nothing to download                                  |
| `SyncCancelledError`                                       | A sync was cancelled, for example with Esc                                                       |
| `SkinNotStoredError`                                       | `selection()` asks for a skin that is not stored                                                 |
| `MissingTextureError`                                      | A stored skin's file is gone. Syncing again downloads it                                         |
| `PlayerNotFoundError`, `MojangFormatError`, `NetworkError` | See the [Mojang adapter](/sacr/versions/7.5.0/extension/development/skin-manager/mojang/#errors) |
| `SchemaVersionError`                                       | The database was written by a newer version of the extension                                     |
| `OSError`                                                  | A file could not be written, moved, or deleted                                                   |

The first four share the base class `SkinManagerError`, so an operator can catch them together.

## Testing

`tests/test_skin_manager.py` uses in-memory SQLite, a temporary folder, and a fake Mojang client:

```sh
uv run python -m unittest tests.test_skin_manager
```
