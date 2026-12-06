"""Write a SQL seed file for creation_renders from the live /v1 render catalog.

    python3 database/dev/creation_renders_seed.py                  # writes creation_renders_seed.sql
    python3 database/dev/creation_renders_seed.py -o FILE          # writes FILE instead
    python3 database/dev/creation_renders_seed.py --catalog FILE   # reads a saved catalog JSON
    python3 database/dev/creation_renders_seed.py --apply          # loads it into the local dev database

The catalog comes from the public API, so no database credentials are needed. Each render is
checked against the legacy project_renders schema it was stored under, converted to the
creation_renders schema (016_admin_panel.sql), and checked against that too. Renders that
fail either check are listed and left out of the seed rather than written as rows the database
would reject. Image sizes are read from the original image on the CDN with Pillow.

Every row gets a fresh UUID v4, so regenerating the file changes the ids. The inserts use
ON CONFLICT DO NOTHING, which skips a render already present by id or by base path, so the
file is safe to re-apply. Apply the output with your own database tool.

--apply runs the seed through psql inside the dev compose container (dev/compose.yaml), so it
only ever reaches the local database; it writes no file unless -o is also given. Production
gets the file, applied by hand.
"""

import argparse
import io
import json
import re
import subprocess
import sys
import urllib.request
import uuid
from datetime import date, datetime
from pathlib import Path

from PIL import Image

CATALOG_URL = "https://api.sedaia-designs.org/v1/creations/renders"
CDN_BASE = "https://assets.sedaia-designs.org/creations"
USER_AGENT = "sedaia-render-seed/1.0"
DEFAULT_OUTPUT = Path("creation_renders_seed.sql")
COMPOSE_FILE = Path(__file__).resolve().parent / "compose.yaml"

SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
HEX64 = re.compile(r"^[0-9a-f]{64}$")

# project_renders, as described in .scratchbook/archive/Render Editor.md ("The Current Schema").
OLD_BASE_PATH = re.compile(r"^/[0-9]{4}/([a-z0-9]+(-[a-z0-9]+)*/)*$")
OLD_ORIGINAL_IMAGE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+$")

# creation_renders (016_admin_panel.sql).
NEW_BASE_PATH = re.compile(r"^/[0-9]{4}/renders/[a-z0-9]+(-[a-z0-9]+)*/$")
NEW_ORIGINAL_IMAGE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*\.(avif|png|jpe?g|webp)$")

COLUMNS = (
    "id",
    "slug",
    "display_name",
    "publish_date",
    "base_path",
    "original_image",
    "description",
    "image_width",
    "image_height",
    "image_alt",
    "tags",
    "upload_timestamp",
    "hidden",
    "mature",
)


def fetch(url: str) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def load_catalog(path: Path | None) -> list[dict]:
    raw = path.read_bytes() if path else fetch(CATALOG_URL)
    catalog = json.loads(raw)
    if not isinstance(catalog, list):
        raise SystemExit("creation_renders_seed: the catalog is not a JSON array")
    return catalog


def last_segment(base_path: str) -> str:
    return base_path.rstrip("/").split("/")[-1]


def old_schema_errors(render: dict) -> list[str]:
    """Checks a /v1 render against the legacy project_renders columns and constraints."""
    errors = []
    for key in ("slug", "displayName", "publishDate", "basePath", "originalImage",
                "description", "uploadTimestamp", "contentHash"):
        if not isinstance(render.get(key), str):
            errors.append(f"{key} is missing or not text")
    if not isinstance(render.get("tags"), list):
        errors.append("tags is not an array")
    if errors:
        return errors

    if not SLUG.match(render["slug"]):
        errors.append("slug format")
    if not OLD_BASE_PATH.match(render["basePath"]):
        errors.append("base_path format")
    if not OLD_ORIGINAL_IMAGE.match(render["originalImage"]):
        errors.append("original_image format")
    if not HEX64.match(render["contentHash"]):
        errors.append("content_hash format")
    try:
        published = date.fromisoformat(render["publishDate"])
        if render["basePath"].split("/")[1] != str(published.year):
            errors.append("path_year: base_path year differs from publish_date")
    except ValueError:
        errors.append("publish_date is not a date")
    try:
        datetime.fromisoformat(render["uploadTimestamp"])
    except ValueError:
        errors.append("upload_timestamp is not a timestamp")
    if last_segment(render["basePath"]) != render["slug"]:
        errors.append("path_slug: base_path does not end in the slug")
    return errors


def convert(render: dict, width: int, height: int) -> dict:
    return {
        "id": str(uuid.uuid4()),
        "slug": render["slug"],
        "display_name": render["displayName"],
        "publish_date": render["publishDate"],
        "base_path": render["basePath"],
        "original_image": render["originalImage"],
        "description": render["description"],
        "image_width": width,
        "image_height": height,
        "image_alt": None,
        "tags": [str(tag).lower() for tag in render["tags"]],
        "upload_timestamp": render["uploadTimestamp"],
        "hidden": False,
        "mature": False,
    }


def new_schema_errors(row: dict) -> list[str]:
    """Checks a converted row against the creation_renders constraints."""
    errors = []
    if not SLUG.match(row["slug"]):
        errors.append("slug format")
    if not NEW_BASE_PATH.match(row["base_path"]):
        errors.append("base_path format (expected /<year>/renders/<slug>/)")
    if not NEW_ORIGINAL_IMAGE.match(row["original_image"]):
        errors.append("original_image format (avif, png, jpg, jpeg or webp)")
    if row["image_width"] <= 0 or row["image_height"] <= 0:
        errors.append("image_size")
    if row["base_path"].split("/")[1] != str(date.fromisoformat(row["publish_date"]).year):
        errors.append("path_year")
    if not row["base_path"].endswith(f"/{row['slug']}/"):
        errors.append("path_slug")
    return errors


def image_size(render: dict) -> tuple[int, int]:
    data = fetch(f"{CDN_BASE}{render['basePath']}{render['originalImage']}")
    with Image.open(io.BytesIO(data)) as image:
        return image.size


def sql_literal(value) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, list):
        if not value:
            return "'{}'::TEXT[]"
        return "ARRAY[" + ", ".join(sql_literal(item) for item in value) + "]::TEXT[]"
    return "'" + str(value).replace("'", "''") + "'"


def insert_statement(row: dict) -> str:
    values = ",\n    ".join(sql_literal(row[column]) for column in COLUMNS)
    return (
        f"INSERT INTO creation_renders ({', '.join(COLUMNS)})\n"
        f"VALUES (\n    {values}\n)\nON CONFLICT DO NOTHING;"
    )


def apply_locally(sql: str) -> None:
    """Runs the seed in the dev compose database, stopping at the first error."""
    command = [
        "docker", "compose", "-f", str(COMPOSE_FILE), "exec", "-T", "postgres",
        "psql", "-q", "-v", "ON_ERROR_STOP=1", "-U", "sedaia", "-d", "sedaia",
    ]
    result = subprocess.run(command, input=sql, text=True)
    if result.returncode != 0:
        raise SystemExit("creation_renders_seed: psql failed; nothing was committed")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("-o", "--output", type=Path)
    parser.add_argument("--catalog", type=Path, help="read the catalog from a JSON file")
    parser.add_argument("--apply", action="store_true",
                        help="load the seed into the local dev compose database")
    args = parser.parse_args()
    if args.output is None and not args.apply:
        args.output = DEFAULT_OUTPUT

    catalog = load_catalog(args.catalog)
    rows, failures, retagged = [], [], []
    for render in catalog:
        name = render.get("basePath") or render.get("slug") or repr(render)[:60]
        errors = old_schema_errors(render)
        if errors:
            failures.append((name, "legacy schema", errors))
            continue
        try:
            width, height = image_size(render)
        except Exception as error:
            failures.append((name, "image", [f"{type(error).__name__}: {error}"]))
            continue
        row = convert(render, width, height)
        errors = new_schema_errors(row)
        if errors:
            failures.append((name, "new schema", errors))
            continue
        if row["tags"] != render["tags"]:
            retagged.append((name, render["tags"], row["tags"]))
        rows.append(row)
        print(f"ok  {name} ({width}x{height})", file=sys.stderr)

    header = [
        f"-- creation_renders seed from {CATALOG_URL}",
        f"-- Generated {datetime.now().astimezone().isoformat(timespec='seconds')}: "
        f"{len(rows)} of {len(catalog)} renders.",
    ]
    for name, stage, errors in failures:
        header.append(f"-- Skipped {name} ({stage}): {'; '.join(errors)}")
    body = "\n\n".join(insert_statement(row) for row in rows)
    sql = "\n".join(header) + "\n\nBEGIN;\n\n" + body + "\n\nCOMMIT;\n"

    for name, before, after in retagged:
        print(f"tags lowercased  {name}: {before} -> {after}", file=sys.stderr)
    for name, stage, errors in failures:
        print(f"SKIPPED  {name} ({stage}): {'; '.join(errors)}", file=sys.stderr)
    if args.output:
        args.output.write_text(sql)
        print(f"Wrote {len(rows)} of {len(catalog)} renders to {args.output}", file=sys.stderr)
    if args.apply:
        apply_locally(sql)
        print(f"Applied {len(rows)} of {len(catalog)} renders to the local dev database "
              "(renders already present are left alone)", file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
