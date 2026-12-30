---
title: Mojang adapter
description: How core/mojang.py looks up Minecraft players and turns their profiles into skin and cape records.
sidebar:
    label: Mojang adapter
    order: 3
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

The skin system gets player data from Mojang's public API through `MojangClient` in `core/mojang.py`. It turns Mojang's JSON into two project records, so the rest of the extension never handles raw responses.

`MojangClient` does not use `bpy`. It sends its requests through an [`HTTPClient`](/sacr/versions/7.5.0/extension/development/skin-manager/network/), which the caller passes in.

## Usage

```python
from core.mojang import MojangClient
from core.network import HTTPClient

mojang = MojangClient(HTTPClient())
uuid, name = await mojang.lookup("mamakitty19")  # name comes back as "MamaKitty19"
profile = await mojang.profile(uuid)
```

| Method          | Endpoint                                                    | Returns                                                                                          |
| --------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `lookup(name)`  | `api.mojang.com/users/profiles/minecraft/<name>`            | `(uuid, name)`, with the UUID as 32 lowercase hex digits and the name in Mojang's capitalisation |
| `profile(uuid)` | `sessionserver.mojang.com/session/minecraft/profile/<uuid>` | A `Profile`. The UUID may include dashes                                                         |

Like every `HTTPClient` call, these never check Blender's **Online Access** setting. The operator must check it first.

## Records

| Record       | Fields                         | Notes                                                                                         |
| ------------ | ------------------------------ | --------------------------------------------------------------------------------------------- |
| `Profile`    | `uuid`, `name`, `skin`, `cape` | `skin` is `None` when the player uses a default skin. `cape` is `None` when they have no cape |
| `TextureRef` | `url`, `hash`, `model`         | `model` is `SkinModel.CLASSIC` or `SkinModel.SLIM` for skins, and `None` for capes            |

Mojang leaves out the skin's `metadata` for classic skins, so a skin without it is classic.

## Texture URL checks

Texture URLs come from a server response, and `HTTPClient` checks the scheme but not the host. A texture URL is accepted only when:

- its host is exactly `textures.minecraft.net`
- its path is `/texture/<hash>`, where the hash is hexadecimal
- it has no query or fragment

Mojang sends texture URLs as plain `http://`, which `HTTPClient` refuses. An accepted URL is therefore rebuilt from its hash as `https://textures.minecraft.net/texture/<hash>`, so `TextureRef.url` is always HTTPS. Because the hash is checked to be hexadecimal, the [Skin Manager service](/sacr/versions/7.5.0/extension/development/skin-manager/service/) can safely use it in file names.

## Errors

| Error                 | Base class      | Raised when                                                                                            |
| --------------------- | --------------- | ------------------------------------------------------------------------------------------------------ |
| `PlayerNotFoundError` | `NotFoundError` | No player has the name or UUID (HTTP 404 or 204), or the name is empty                                 |
| `MojangFormatError`   | `ValueError`    | A response is missing fields, has the wrong types, has invalid base64, or names a foreign texture host |
| `NetworkError`        | `Exception`     | Any other request failure: timeouts, connection errors, or other status codes                          |
| `ValueError`          |                 | `profile()` is given a malformed UUID                                                                  |

The parsers behind the client, `parse_lookup`, `parse_profile`, and `parse_texture`, are public, so they can be tested without a client.

## Testing

`tests/test_mojang.py` runs `MojangClient` against a fake opener, so no test touches the network:

```sh
uv run python -m unittest tests.test_mojang
```
