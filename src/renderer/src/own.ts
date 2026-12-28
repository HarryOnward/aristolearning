/** The reader's own pictures, as the library's ground takes them. */

/** What can be chosen. HEIC is what a phone takes; the system opens it for the app. */
export const KINDS = "image/jpeg,image/png,image/webp,image/avif,image/gif,image/bmp,.heic,.heif";
export const fromPhone = (name: string) => /\.hei[cf]$/i.test(name);

/** The longest side of the copy that is kept: as much as a large screen shows of it when it is held up. */
const LONGEST = 2560;

/** A small copy of a picture, as a JPEG's data address, its longest side no longer than `longest`. Rejects what is not a picture. */
export async function small(from: Blob | string, longest = LONGEST): Promise<string> {
  const src = typeof from === "string" ? from : URL.createObjectURL(from);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const by = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
    const el = document.createElement("canvas");
    [el.width, el.height] = [Math.max(1, Math.round(img.naturalWidth * by)), Math.max(1, Math.round(img.naturalHeight * by))];
    const pen = el.getContext("2d")!;
    pen.fillStyle = "#fff"; // under what is clear in it
    pen.fillRect(0, 0, el.width, el.height);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(img, 0, 0, el.width, el.height);
    return el.toDataURL("image/jpeg", 0.88);
  } finally {
    if (src !== from) URL.revokeObjectURL(src);
  }
}

type Colour = readonly [number, number, number];

/** The colour of the ground under a picture: nearly paper, as light as under the paintings, in a tint of the picture's mean colour. */
export function groundOf(mean: Colour): Colour {
  const grey = (mean[0] + mean[1] + mean[2]) / 3;
  const tint = (c: number) => Math.round(234 + Math.max(-16, Math.min(16, (c - grey) * 0.3)));
  return [tint(mean[0]), tint(mean[1]), tint(mean[2])];
}

export function meanOf(img: HTMLImageElement): Colour {
  const el = document.createElement("canvas");
  [el.width, el.height] = [16, 16];
  const pen = el.getContext("2d");
  if (!pen) return [234, 234, 234];
  pen.imageSmoothingQuality = "high";
  pen.drawImage(img, 0, 0, 16, 16);
  const { data } = pen.getImageData(0, 0, 16, 16);
  const sum = [0, 0, 0];
  for (let k = 0; k < data.length; k++) if (k % 4 < 3) sum[k % 4]! += data[k]!;
  return [sum[0]! / 256, sum[1]! / 256, sum[2]! / 256];
}

/** A number of its own for a picture, by which its squares are chosen. */
export const seedOf = (id: string) => [...id].reduce((h, c) => (Math.imul(h, 31) + c.codePointAt(0)!) | 0, 7);
