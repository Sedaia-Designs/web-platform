#!/usr/bin/env python3
"""Convert the legacy render catalog into immutable dated render folders."""
from __future__ import annotations
import argparse, csv, json, re, sys
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from web_optimizer import SUPPORTED_IMAGES, content_hash, normalize_timestamp, optimize_image, render_folder, slugify, validate_metadata, write_metadata_csv

MONTHS = ('january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december')
DATE_SUFFIX = re.compile(r'_(?:' + '|'.join(MONTHS + tuple(m[:3] for m in MONTHS)) + r')20\d{2}$')

def read_catalog(metadata_csv: Path) -> dict[Path, dict]:
    entries = {}
    unknown_days = defaultdict(int)
    with metadata_csv.open(newline='', encoding='utf-8-sig') as handle:
        for row in csv.reader(handle):
            if len(row) != 11: raise ValueError(f'expected 11 CSV columns, found {len(row)}: {row[:2]}')
            slug, _, title, image_path, width, height, description, tags, created, _, uploaded = row
            relative = Path(image_path)
            if relative.parts[:2] != ('images', 'renders') or len(relative.parts) < 4: raise ValueError(f'unexpected CSV image path: {image_path}')
            relative = Path(*relative.parts[2:])
            try:
                published = date.fromisoformat(created)
                parsed_tags = json.loads(tags)
                int(width), int(height)
                upload_timestamp = normalize_timestamp(uploaded)
            except (ValueError, TypeError) as error: raise ValueError(f'invalid metadata for {slug}: {error}') from error
            if published.year == 2000:
                match = re.search(r'_(' + '|'.join(MONTHS) + r')(20\d{2})$', slug)
                if not match: raise ValueError(f'placeholder date needs review: {slug}')
                year, month = int(match.group(2)), MONTHS.index(match.group(1)) + 1
                unknown_days[(year, month)] += 1
                published = date(year, month, unknown_days[(year, month)])
            if relative in entries: raise ValueError(f'duplicate CSV image path: {relative}')
            entries[relative] = {'slug': slugify(slug), 'display_name': title, 'description': description, 'tags': parsed_tags, 'publish_date': published.isoformat(), 'upload_timestamp': upload_timestamp}
    return entries

def build_creations(source: Path, destination: Path, metadata_csv: Path) -> tuple[int, int]:
    source, destination = source.resolve(strict=True), destination.resolve(strict=True)
    if not source.is_dir() or not destination.is_dir(): raise ValueError('source and output must be directories')
    if source == destination or source in destination.parents or destination in source.parents: raise ValueError('source and output directories must be separate')
    entries = read_catalog(metadata_csv)
    aliases = {}
    for catalog_path in entries:
        base = DATE_SUFFIX.sub('', catalog_path.stem)
        if base != catalog_path.stem:
            alias = catalog_path.with_name(base + catalog_path.suffix)
            if alias in aliases or alias in entries: raise ValueError(f'ambiguous catalog alias: {alias}')
            aliases[alias] = catalog_path
    plans, used = [], set()
    for path in sorted(source.rglob('*')):
        if path.name == '.DS_Store': continue
        if path.is_symlink(): raise ValueError(f'symbolic links are not supported: {path}')
        if path.is_dir(): continue
        if not path.is_file() or path.suffix.lower() not in SUPPORTED_IMAGES: raise ValueError(f'unsupported render file: {path}')
        relative = path.relative_to(source)
        catalog_path = relative if relative in entries else aliases.get(relative)
        alternate = False
        if catalog_path is None:
            sibling = relative.with_suffix('.avif')
            catalog_path = sibling if sibling in entries else aliases.get(sibling)
            alternate = True
        if catalog_path is None: raise ValueError(f'no CSV metadata for render: {relative}')
        used.add(catalog_path)
        info = dict(entries[catalog_path])
        if catalog_path != relative: info['slug'] = slugify(path.stem)
        info = validate_metadata(info)
        plans.append({'path': path, 'info': info, 'hash': content_hash(path)})
    missing = set(entries) - used
    if missing: raise ValueError(f'CSV references missing images: {", ".join(map(str, sorted(missing)))}')
    occupied = {}
    for plan in plans:
        info, digest = plan['info'], plan['hash']
        base_slug = info['slug']
        folder = render_folder(destination, info)
        if folder in occupied or folder.exists():
            if folder in occupied and occupied[folder] == digest:
                raise ValueError(f'duplicate original at {folder}; choose an explicit distinct slug')
            if folder.exists():
                existing = folder / 'metadata.csv'
                if existing.exists():
                    with existing.open(newline='', encoding='utf-8') as handle:
                        old = next(csv.DictReader(handle), {})
                    if old.get('content_hash') == digest: raise ValueError(f'duplicate original at {folder}; choose an explicit distinct slug')
                else: raise ValueError(f'existing render folder lacks metadata: {folder}')
            for length in range(8, 65, 2):
                info['slug'] = f'{base_slug}-{digest[:length]}'
                folder = render_folder(destination, info)
                if folder in occupied and occupied[folder] == digest:
                    raise ValueError(f'duplicate original at {folder}; choose an explicit distinct slug')
                if folder not in occupied and not folder.exists(): break
            else: raise ValueError(f'cannot find distinct slug for {plan["path"]}')
        occupied[folder] = digest
        plan['folder'] = folder
    for plan in plans:
        path, info, folder, digest = plan['path'], plan['info'], plan['folder'], plan['hash']
        optimize_image(path, folder, info['slug'])
        write_metadata_csv(folder, info, digest=digest, extension=path.suffix.lower())
    return len(plans), len(plans)

def main() -> int:
    parser = argparse.ArgumentParser(description='Build dated creation folders from a render catalog.')
    parser.add_argument('renders', type=Path)
    parser.add_argument('creations', type=Path)
    parser.add_argument('--csv', type=Path, help='legacy render metadata CSV (default: creations/RenderMetadata.csv)')
    args = parser.parse_args()
    try: images, folders = build_creations(args.renders, args.creations, args.csv or args.creations / 'RenderMetadata.csv')
    except (OSError, ValueError) as error: parser.exit(1, f'build-creations: {error}\n')
    print(f'Processed {images} images into {folders} dated render folders in {args.creations}')
    return 0

if __name__ == '__main__': sys.exit(main())
