---
title: Network client
description: How the skin system downloads player profiles and textures with HTTPClient in core/network.py.
sidebar:
    label: Network client
    order: 2
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

The skin system looks up player profiles and downloads skin textures from Mojang. All requests go through `HTTPClient` in `core/network.py`.

`HTTPClient` does not use `bpy`, so it can be tested without Blender or a network connection.

## Online Access

`HTTPClient` never checks Blender's **Online Access** setting. Every operator that uses it must check `bpy.app.online_access` first, and report an error instead of making the request when it is off:

```python
if not bpy.app.online_access:
    self.report({"ERROR"}, "Enable Online Access in Preferences > System to download skins.")
    return {"CANCELLED"}
```

## Options

Every option starts at a working default, so `HTTPClient()` is ready to use. Each setter checks its value and returns the client, so setters can be chained:

```python
from core.network import HTTPClient

client = HTTPClient().set_user_agent("SakuraCharacterRig/4.0.0").set_timeout(5)
```

| Option               | Setter                     | Default                | What it controls                                                    |
| -------------------- | -------------------------- | ---------------------- | ------------------------------------------------------------------- |
| `user_agent`         | `set_user_agent()`         | `"SakuraCharacterRig"` | The `User-Agent` header sent with each request.                     |
| `timeout`            | `set_timeout()`            | `10.0`                 | Seconds to wait to connect, or for each read, before failing.       |
| `max_json_bytes`     | `set_max_json_bytes()`     | 1 MiB                  | The largest JSON response `fetch_json()` accepts.                   |
| `max_download_bytes` | `set_max_download_bytes()` | 16 MiB                 | The largest file `download()` accepts.                              |
| `chunk_size`         | `set_chunk_size()`         | 64 KiB                 | How many bytes are read at a time.                                  |
| `opener`             | `set_opener()`             | `urlopen_opener`       | The function that sends each request. Tests replace it with a fake. |

The timeout applies to each wait on the connection, not to the whole request, so a slow download that keeps receiving data does not time out.

## Making requests

Both request methods are `async`. Each runs in a worker thread, so several requests started together with `asyncio.gather()` run at the same time:

```python
import asyncio

async def lookup(client, name):
    profile = await client.fetch_json(f"{MojangURL.PROFILES}{name}")
    return profile["id"]

uuid = asyncio.run(lookup(HTTPClient(), "Steve"))
```

`asyncio.run()` blocks until the requests finish, so Blender's interface waits while an operator runs it.

| Method                | What it does                                                   |
| --------------------- | -------------------------------------------------------------- |
| `fetch_json(url)`     | Returns the decoded JSON body of `url`.                        |
| `download(url, dest)` | Saves `url` to the file `dest`, creating its folder if needed. |

`download()` writes to a temporary file and only replaces `dest` once the whole file has arrived. If the download fails, any existing file at `dest` is left untouched and no partial file is left behind.

The Mojang endpoints are in `MojangURL` in `features/skin_manager/constants.py`.

## Errors

| Error           | When it is raised                                                                                                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NotFoundError` | The server has nothing at the URL (HTTP 404 or 204), for example a username that does not exist.                                                                        |
| `NetworkError`  | Any other failure: a non-HTTPS URL, a timeout, a connection error, another status code, a response over the size limit, or invalid JSON. `NotFoundError` is a subclass. |
| `OSError`       | `download()` could not write `dest`.                                                                                                                                    |

Only HTTPS URLs are accepted, so a URL from a server response or a user field cannot read local files. Error messages name only the host, never the full URL, so they are safe to show with `self.report()`.

## Testing

Pass a fake opener with `set_opener()` so tests never use the network. The opener receives the request and the timeout, and returns an object with a `status`, a `read(size)` method, and `with` support:

```python
import io

class FakeResponse(io.BytesIO):
    status = 200

client = HTTPClient().set_opener(lambda request, timeout: FakeResponse(b'{"id": "abc"}'))
assert asyncio.run(client.fetch_json("https://example.com")) == {"id": "abc"}
```

The tests are in `tests/test_network.py`.
