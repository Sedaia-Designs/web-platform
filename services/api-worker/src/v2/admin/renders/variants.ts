interface Size {
    width: number;
    height: number;
}

/**
 * The size an image becomes when fit within a box, keeping its aspect ratio and never growing.
 * Rounds the way Pillow's `Image.thumbnail` does, picking whichever of the floor and ceiling of
 * the scaled side keeps the aspect ratio closest. The same as the editor's `fitWithin`
 * (`frontends/sedaia-admin/src/images/variants.ts`), which makes the files this checks.
 */
export function fitWithin(image: Size, box: Size): Size {
    const { width, height } = image;
    if (box.width >= width && box.height >= height) return { width, height };

    const aspect = width / height;
    if (box.width / box.height >= aspect) {
        const fit = roundAspect(box.height * aspect, (n) =>
            Math.abs(aspect - n / box.height),
        );
        return { width: fit, height: box.height };
    }
    const fit = roundAspect(box.width / aspect, (n) =>
        n === 0 ? 0 : Math.abs(aspect - box.width / n),
    );
    return { width: box.width, height: fit };
}

/** The floor or ceiling of `n` with the smaller error, the floor on a tie, and at least 1. */
function roundAspect(n: number, error: (candidate: number) => number): number {
    const floor = Math.floor(n);
    const ceil = Math.ceil(n);
    return Math.max(error(ceil) < error(floor) ? ceil : floor, 1);
}
