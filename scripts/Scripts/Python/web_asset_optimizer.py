#!/usr/bin/env python3
"""Optimize website images into one folder without render metadata."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from web_optimizer import SUPPORTED_IMAGES, _variant, slugify


def image_size(value: str) -> tuple[int, int]:
    try:
        width, height = (int(part) for part in value.lower().split('x'))
        if width <= 0 or height <= 0:
            raise ValueError
        return width, height
    except ValueError as error:
        raise argparse.ArgumentTypeError('size must be WIDTHxHEIGHT with positive numbers') from error


def output_paths(destination: Path, name: str, include_thumbnail: bool, output_format: str) -> list[Path]:
    extension = f'.{output_format}'
    paths = [destination / f'{name}-preview{extension}' if include_thumbnail else destination / f'{name}{extension}']
    if include_thumbnail:
        paths.append(destination / f'{name}-thumbnail{extension}')
    return paths


def write_variant(
    image: Image.Image,
    target: Path,
    size: tuple[int, int],
    quality: int,
    output_format: str,
    lossless: bool,
) -> None:
    if output_format == 'webp':
        _variant(image, target, size, quality, lossless=lossless)
        return
    variant = image.copy()
    variant.thumbnail(size, Image.Resampling.LANCZOS)
    if variant.mode not in ('RGB', 'RGBA'):
        alpha = 'A' in variant.getbands() or 'transparency' in variant.info
        variant = variant.convert('RGBA' if alpha else 'RGB')
    variant.save(target, format='AVIF', quality=quality)


def optimize_asset(
    source: Path,
    destination: Path,
    name: str,
    preview_size: tuple[int, int],
    thumbnail_size: tuple[int, int],
    include_thumbnail: bool,
    output_format: str,
    lossless: bool,
    verbose: bool = False,
) -> list[Path]:
    source = source.resolve(strict=True)
    destination = destination.resolve()
    if not source.is_file() or source.suffix.lower() not in SUPPORTED_IMAGES:
        raise ValueError(f'unsupported image: {source}')

    outputs = output_paths(destination, name, include_thumbnail, output_format)
    for output in outputs:
        if output.exists() or output == source:
            raise ValueError(f'output already exists: {output}')

    created = []
    try:
        with Image.open(source) as opened:
            if getattr(opened, 'is_animated', False):
                raise ValueError(f'animated image is not supported: {source}')
            image = ImageOps.exif_transpose(opened)
            destination.mkdir(parents=True, exist_ok=True)
            created.append(outputs[0])
            write_variant(image, outputs[0], preview_size, 82, output_format, lossless)
            if verbose:
                print(f'Created: {outputs[0]}', flush=True)
            if include_thumbnail:
                created.append(outputs[1])
                write_variant(image, outputs[1], thumbnail_size, 72, output_format, lossless)
                if verbose:
                    print(f'Created: {outputs[1]}', flush=True)
    except (UnidentifiedImageError, OSError, ValueError):
        for path in created:
            path.unlink(missing_ok=True)
        raise
    return outputs


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('paths', type=Path, nargs='+', help='input image(s), then one output folder')
    parser.add_argument('--name', help='custom output name for a single image only')
    parser.add_argument('--preview-size', type=image_size, default=(1920, 1080), metavar='WIDTHxHEIGHT')
    parser.add_argument('--thumbnail-size', type=image_size, default=(320, 320), metavar='WIDTHxHEIGHT')
    parser.add_argument('--format', choices=('avif', 'webp'), default='avif', help='output format (default: avif)')
    parser.add_argument('--no-thumbnail', action='store_true', help='create only the preview')
    parser.add_argument('--lossless', action='store_true', help='use lossless WebP (requires --format webp)')
    args = parser.parse_args()
    if len(args.paths) < 2:
        parser.error('provide at least one input image followed by an output folder')
    images, destination = args.paths[:-1], args.paths[-1]
    if args.name and len(images) != 1:
        parser.error('--name can only be used with one input image')
    if args.lossless and args.format != 'webp':
        parser.error('--lossless is available only with --format webp')
    try:
        destination = destination.resolve()
        plans = []
        seen_outputs = set()
        for image in images:
            source = image.resolve(strict=True)
            if not source.is_file() or source.suffix.lower() not in SUPPORTED_IMAGES:
                raise ValueError(f'unsupported image: {source}')
            name = slugify(args.name or source.stem)
            for output in output_paths(destination, name, not args.no_thumbnail, args.format):
                if output in seen_outputs or output.exists() or output == source:
                    raise ValueError(f'output name collides or already exists: {output}')
                seen_outputs.add(output)
            plans.append((source, name))
        for source, name in plans:
            optimize_asset(
                source, destination, name, args.preview_size, args.thumbnail_size,
                not args.no_thumbnail, args.format, args.lossless, verbose=True,
            )
    except (OSError, ValueError) as error:
        parser.exit(1, f'web-asset-optimizer: {error}\n')
    return 0


if __name__ == '__main__':
    sys.exit(main())
