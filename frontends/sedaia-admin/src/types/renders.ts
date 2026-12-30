import type { RenderCreate, RenderEdit } from '~/api';

/** The fields the editor's form sends whether it creates or edits a render. */
export type RenderFields = Omit<RenderEdit, 'updatedAt'>;

/** The image picked for a render, not yet saved, with its size and a URL to preview it. */
export interface PickedImage {
    file: File;
    contentType: RenderCreate['image']['contentType'];
    width: number;
    height: number;
    url: string;
}
