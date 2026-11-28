#!/usr/bin/env python3
"""Publish one immutable render from one source image."""
from __future__ import annotations
import argparse, csv, hashlib, json, re, shutil, sys, unicodedata
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from PIL import Image, ImageOps, UnidentifiedImageError

SUPPORTED_IMAGES = {'.avif', '.bmp', '.jpeg', '.jpg', '.png', '.tif', '.tiff', '.webp'}
THUMBNAIL_SIZE, PREVIEW_SIZE = (320, 320), (1920, 1080)
FIXED_OFFSET = timezone(timedelta(hours=-5))
CSV_COLUMNS = ('slug', 'display_name', 'publish_date', 'base_path', 'original_image', 'description', 'tags', 'upload_timestamp', 'content_hash')

def slugify(name: str) -> str:
    stem = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode('ascii')
    stem = re.sub(r'[^a-z0-9]+', '-', stem.lower()).strip('-')
    if not stem: raise ValueError('render name cannot be sluggified')
    return stem

def content_hash(source: Path) -> str:
    digest = hashlib.sha256()
    with source.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''): digest.update(chunk)
    return digest.hexdigest()

def normalize_timestamp(value: str) -> str:
    parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if parsed.tzinfo is None: raise ValueError('upload timestamp needs an explicit UTC offset')
    return parsed.astimezone(FIXED_OFFSET).isoformat(timespec='minutes')

def validate_metadata(row: dict) -> dict:
    slug = row['slug']
    if not re.fullmatch(r'[a-z0-9]+(?:-[a-z0-9]+)*', slug): raise ValueError(f'invalid extensionless render slug: {slug}')
    published = date.fromisoformat(row['publish_date']).isoformat()
    tags = row['tags']
    if not isinstance(tags, list) or any(not isinstance(tag, str) for tag in tags): raise ValueError('tags must be a list of strings')
    return {**row, 'publish_date': published, 'tags': [t.strip().lower() for t in tags if t.strip()], 'upload_timestamp': normalize_timestamp(row['upload_timestamp'])}

def prompt_metadata(source: Path) -> dict:
    default_slug = slugify(source.stem)
    slug = input(f'Slug [{default_slug}]: ').strip() or default_slug
    default_name = source.stem.replace('-', ' ').replace('_', ' ').title()
    display_name = input(f'Display Name [{default_name}]: ').strip() or default_name
    published = input('Publish Date (YYYY-MM-DD): ').strip()
    print("Description (Markdown; enter '.' alone to finish):")
    lines = []
    while (line := input()) != '.': lines.append(line)
    tags = [t.strip() for t in input('Tags (comma-separated): ').split(',')]
    timestamp = input('Upload Timestamp (YYYY-MM-DDTHH:MM-05:00): ').strip()
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}-05:00', timestamp): raise ValueError('upload timestamp must use minute precision and -05:00')
    return validate_metadata({'slug': slug, 'display_name': display_name, 'publish_date': published, 'description': '\n'.join(lines), 'tags': tags, 'upload_timestamp': timestamp})

def render_folder(destination: Path, row: dict) -> Path:
    return destination / row['publish_date'][:4] / 'renders' / row['slug']

def write_metadata_csv(folder: Path, row: dict, *, digest: str, extension: str) -> Path:
    target = folder / 'metadata.csv'
    if target.exists(): raise ValueError(f'metadata already exists: {target}')
    row = validate_metadata(row)
    with target.open('w', newline='', encoding='utf-8') as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_COLUMNS)
        writer.writeheader()
        writer.writerow({'slug': row['slug'], 'display_name': row['display_name'], 'publish_date': row['publish_date'], 'base_path': f"/{row['publish_date'][:4]}/renders/{row['slug']}/", 'original_image': row['slug'] + extension, 'description': row['description'], 'tags': json.dumps(row['tags'], ensure_ascii=False), 'upload_timestamp': row['upload_timestamp'], 'content_hash': digest})
    return target

def _variant(image: Image.Image, target: Path, size: tuple[int, int], quality: int, *, lossless: bool = False) -> None:
    variant = image.copy()
    variant.thumbnail(size, Image.Resampling.LANCZOS)
    if variant.mode not in ('RGB', 'RGBA'):
        alpha = 'A' in variant.getbands() or 'transparency' in variant.info
        variant = variant.convert('RGBA' if alpha else 'RGB')
    variant.save(target, format='WEBP', quality=quality, method=6, lossless=lossless)

def optimize_image(source: Path, folder: Path, slug: str, *, verbose: bool = False) -> None:
    """Copy exactly one original unchanged and make fixed WebP variants."""
    source = source.resolve(strict=True)
    folder = folder.resolve()
    if not source.is_file() or source.suffix.lower() not in SUPPORTED_IMAGES: raise ValueError(f'unsupported image: {source}')
    if folder == source.parent or folder in source.parents or source in folder.parents: raise ValueError('source and output directories must be separate')
    if folder.exists(): raise ValueError(f'render folder already exists: {folder}')
    original = folder / (slug + source.suffix.lower())
    if original.name in ('preview.webp', 'thumbnail.webp'): raise ValueError('original filename conflicts with a fixed variant')
    try:
        with Image.open(source) as opened:
            if getattr(opened, 'is_animated', False): raise ValueError(f'animated image is not supported: {source}')
            image = ImageOps.exif_transpose(opened)
            folder.mkdir(parents=True)
            shutil.copyfile(source, original)
            if verbose: print(f'Created original: {original}', flush=True)
            _variant(image, folder / 'thumbnail.webp', THUMBNAIL_SIZE, 72)
            if verbose: print(f'Created thumbnail: {folder / "thumbnail.webp"}', flush=True)
            _variant(image, folder / 'preview.webp', PREVIEW_SIZE, 82)
            if verbose: print(f'Created preview: {folder / "preview.webp"}', flush=True)
    except (UnidentifiedImageError, OSError) as error:
        raise ValueError(f'cannot process image {source}: {error}') from error

def main() -> int:
    parser = argparse.ArgumentParser(description='Publish one image in the dated render layout.')
    parser.add_argument('image', type=Path)
    parser.add_argument('creations', type=Path, help='creations root containing year directories')
    parser.add_argument('--verbose', action='store_true', help='print each created file path')
    parser.add_argument('--interactive-metadata', action='store_true',
                        help='prompt for metadata (the default interactive behavior)')
    args = parser.parse_args()
    try:
        row = prompt_metadata(args.image)
        folder = render_folder(args.creations, row)
        digest = content_hash(args.image)
        optimize_image(args.image, folder, row['slug'], verbose=args.verbose)
        metadata_path = write_metadata_csv(folder, row, digest=digest, extension=args.image.suffix.lower())
        if args.verbose: print(f'Created metadata CSV: {metadata_path}', flush=True)
    except (OSError, ValueError) as error:
        parser.exit(1, f'web-optimizer: {error}\n')
    if not args.verbose: print(f'Created render in {folder}')
    return 0

if __name__ == '__main__': sys.exit(main())
