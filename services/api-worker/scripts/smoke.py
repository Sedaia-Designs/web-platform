"""Check the public API contract after a Workers deployment: python3 scripts/smoke.py <base URL>."""

import json
import re
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlparse
from urllib.request import HTTPRedirectHandler, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


opener = build_opener(NoRedirect)
# Cloudflare's Browser Integrity Check rejects Python's default `Python-urllib` agent (error 1010).
opener.addheaders = [("User-Agent", "sedaia-api-smoke/1.0")]
base = sys.argv[1].rstrip("/")


def get(path, expected=200):
    url = base + path
    for attempt in range(6):
        try:
            response = opener.open(url, timeout=20)
            status = response.status
        except HTTPError as error:
            response = error
            status = error.code
        except URLError:
            if attempt < 5:
                time.sleep(10)
                continue
            raise
        if status == expected:
            return response
        if attempt < 5:
            response.close()
            time.sleep(10)
            continue
        raise AssertionError(f"{path}: expected HTTP {expected}, got {status}")


def data(path):
    with get(path) as response:
        return json.load(response)


def download(path, sha):
    with get(path, 302) as response:
        location = response.headers.get("Location", "")
    parsed = urlparse(location)
    assert parsed.scheme == "https" and parsed.hostname == "assets.sedaia-designs.org", location
    with get(path + "/sha") as response:
        digest = response.read().decode().strip()
    assert re.fullmatch(r"[a-fA-F0-9]{64}", digest), path
    assert digest.lower() == sha.strip().lower(), path


assert data("/v1/health") == {"status": "ok"}
rig = data("/v1/products/sakura-character-rig")
release = rig["branches"]["release"]["versions"][0]
assert data("/v1/products/sakura-character-rig/release/latest") == release
version = release["version"]
build = release["builds"][0]
rig_path = f"/v1/products/sakura-character-rig/release/{quote(version.split('.')[0])}/{quote(version[1:])}/{quote(build['buildKey'])}"
download(rig_path, build["sha256"])

blender = data("/v1/products/blender-development")
assert blender["branches"]["canary"]
latest = data("/v1/products/blender-development/canary/latest")
blender_path = "/v1/products/blender-development/canary/" + "/".join(
    quote(latest[key], safe="") for key in ("major", "version", "fileName")
)
download(blender_path, latest["sha256"])


def check_v2(project):
    """Walk one project's v2 catalog: branch, latest, release, major, a build and a bad major."""
    root = f"/v2/products/{quote(project)}"
    catalog = data(root)
    branch = next(branch for branch in catalog["branches"] if branch["releases"])
    path = f"{root}/{quote(branch['key'])}"
    assert data(path) == branch, path
    assert data(f"{path}/latest") in branch["releases"], path
    release = branch["releases"][0]
    for version in (release["version"], release["displayVersion"]):
        assert data(f"{path}/{quote(version)}") == release, version
    major = release["major"]
    expected = [entry for entry in branch["releases"] if entry["major"] == major]
    for key in (major, major[len(branch["prefix"]):]):
        assert data(f"{path}/major/{quote(key)}") == expected, key
    get(f"{path}/major/not-a-major", 404).close()
    build = release["builds"][0]
    download(f"{path}/{quote(release['version'])}/{quote(build['buildKey'])}", build["sha256"])


check_v2("sakura-character-rig")
check_v2("blender-development")
print("API health, v1 and v2 catalogs, latest, release and major routes, redirects and checksums passed")
