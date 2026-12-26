// Owner: WP-D (The original UI and shell). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-D: atlas crops for the `.wnd` images through the
// skin's `ui/images.json` (the same `CameoBook` lookup the cameos use, case-insensitive), so the DOM draws exactly the rectangle `MappedImage` names; probe P13, mutation D-2.
import type { ImageRef } from '../atlas';
import { imageSize } from '../atlas';

export interface ImageCrop { atlas: string; x: number; y: number; width: number; height: number; rotated: boolean }

/** What resolves an image name to its atlas rectangle: `CameoBook.image` (null when the images document lacks the name). */
export interface ImageResolver { image(name: string | null | undefined): ImageRef | null }

/** The crop of an atlas reference: exactly its `MappedImage` rectangle. Every image the UI draws, by name or by a cameo's reference, is cut through here (mutation D-2). */
export function cropOfRef(ref: ImageRef): ImageCrop {
  const [x, y, width, height] = ref.rect;
  return { atlas: ref.atlas, x, y, width, height, rotated: ref.rotated };
}

/** The crop of an image name (or of a reference the cameo book already resolved), or null when the images document lacks it (`NoImage` and empty names are null). */
export function cropOf(resolver: ImageResolver | null, image: string | ImageRef | null | undefined): ImageCrop | null {
  if (image === null || image === undefined) return null;
  if (typeof image !== 'string') return cropOfRef(image);
  if (resolver === null || image === '' || image === 'NoImage') return null;
  const ref = resolver.image(image);
  return ref === null ? null : cropOfRef(ref);
}

/** The crop back as the `ImageRef` the atlas helpers (`cropAtlas`, `CameoImages`) take. */
export function refOf(c: ImageCrop): ImageRef {
  return { atlas: c.atlas, rect: [c.x, c.y, c.width, c.height], rotated: c.rotated };
}

/** The picture's own size (a rotated crop is as wide as its stored rectangle is high). */
export function cropSize(c: ImageCrop): { width: number; height: number } {
  return imageSize(refOf(c));
}
