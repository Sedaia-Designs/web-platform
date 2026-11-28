#!/usr/bin/env python3
"""Combine per-render metadata CSVs for a one-time database import."""

import argparse
import csv
from pathlib import Path

EXPECTED_COLUMNS = [
    "slug", "display_name", "publish_date", "base_path", "original_image",
    "description", "tags", "upload_timestamp", "content_hash",
]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("creations", type=Path, help="root containing year directories")
    parser.add_argument("output", type=Path, help="combined CSV to write")
    args = parser.parse_args()

    paths = sorted(args.creations.glob("[0-9][0-9][0-9][0-9]/renders/*/metadata.csv"))
    if not paths:
        parser.error("no render metadata.csv files found")

    rows = []
    seen_paths = set()
    for path in paths:
        with path.open(newline="", encoding="utf-8-sig") as source:
            reader = csv.DictReader(source)
            if reader.fieldnames != EXPECTED_COLUMNS:
                parser.error(f"column mismatch: {path}")
            records = list(reader)
        if len(records) != 1:
            parser.error(f"expected one data row: {path}")
        row = records[0]
        if row["base_path"] in seen_paths:
            parser.error(f"duplicate base path: {row['base_path']}")
        seen_paths.add(row["base_path"])
        rows.append(row)

    with args.output.open("w", newline="", encoding="utf-8") as target:
        writer = csv.DictWriter(target, fieldnames=EXPECTED_COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    print(f"Combined {len(rows)} renders into {args.output}")


if __name__ == "__main__":
    main()
