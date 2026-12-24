/**
 * The small picture of the painting the ground is made of now. The ground tells it, and whatever else takes its
 * colours from the painting asks for it, and hears when it is another.
 */
let picture: HTMLImageElement | null = null;
const heard = new Set<() => void>();

export const groundPicture = {
  get: (): HTMLImageElement | null => picture,
  set(to: HTMLImageElement | null): void {
    if (to === picture) return;
    picture = to;
    heard.forEach((hear) => hear());
  },
  subscribe(hear: () => void): () => void {
    heard.add(hear);
    return () => void heard.delete(hear);
  },
};
