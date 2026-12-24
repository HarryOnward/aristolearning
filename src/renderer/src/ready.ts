/** How wide a painting is kept: as much as a large screen shows of it when it is held up. */
const WIDE = 2560;

/**
 * A museum's picture made ready for the ground: without the frame and the edges round the painting, no wider than is
 * needed, and in the colours a screen has. Rejects what is not a picture.
 */
export async function ready(bytes: Uint8Array, [left, top, right, bottom]: readonly number[]): Promise<Uint8Array> {
  const whole = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }));
  try {
    const [w, h] = [whole.width * (1 - left! - right!), whole.height * (1 - top! - bottom!)];
    const by = Math.min(1, WIDE / w);
    const el = document.createElement("canvas");
    [el.width, el.height] = [Math.round(w * by), Math.round(h * by)];
    const pen = el.getContext("2d")!;
    pen.imageSmoothingQuality = "high";
    pen.drawImage(whole, whole.width * left!, whole.height * top!, w, h, 0, 0, el.width, el.height);
    const made = await new Promise<Blob | null>((done) => el.toBlob(done, "image/jpeg", 0.88));
    if (!made) throw new Error("The picture could not be made ready.");
    return new Uint8Array(await made.arrayBuffer());
  } finally {
    whole.close();
  }
}
