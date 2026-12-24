import type { PaintingCard } from "../../shared/types";

/** The sites whose pages the app opens in the reader's browser: where the paintings it shows are kept. */
export const MUSEUMS = ["www.metmuseum.org", "www.clevelandart.org"];
/** Where an article about a painting is read from. */
const ARTICLES = ["en.wikipedia.org"];
const MOST_PICTURE = 8_000_000;

const at = (address: unknown, hosts: string[]) => {
  const url = typeof address === "string" && address.length <= 2000 && URL.canParse(address) ? new URL(address) : null;
  return url && url.protocol === "https:" && hosts.includes(url.hostname) ? url.href : null;
};

/** An address at a museum the app knows, made whole; null for anything else. */
export const museumPage = (address: unknown) => at(address, MUSEUMS);

/**
 * A painting as the page gives it, or null when it is not one. What a page says is not to be trusted: its
 * addresses must be a museum's and an encyclopedia's own, and its picture a picture and nothing more.
 */
export function asPainting(given: unknown): PaintingCard | null {
  if (!given || typeof given !== "object") return null;
  const g = given as Record<string, unknown>;
  const words = (key: string, least: number) => (typeof g[key] === "string" && g[key].trim().length >= least && g[key].length <= 500 ? g[key].trim() : null);
  const [title, artist, date, medium, dimensions, credit] = [words("title", 1), words("artist", 0), words("date", 0), words("medium", 0), words("dimensions", 0), words("credit", 0)];
  const page = museumPage(g["page"]);
  const read = g["read"] === null ? null : at(g["read"], ARTICLES);
  const picture = typeof g["picture"] === "string" && g["picture"].length <= MOST_PICTURE && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(g["picture"]) ? g["picture"] : null;
  if (title === null || artist === null || date === null || medium === null || dimensions === null || credit === null || !page || !picture) return null;
  if (g["read"] !== null && !read) return null;
  return { title, artist, date, medium, dimensions, credit, page, read, picture };
}

const plain = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A sheet to read: the painting, and what its museum says of it. */
export function sheetOf(p: PaintingCard): string {
  const line = (text: string) => (text ? `<p>${plain(text)}</p>` : "");
  return [
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${plain(p.title)}</title></head><body><article>`,
    `<h1>${plain(p.title)}</h1>`,
    line([p.artist, p.date].filter(Boolean).join(", ")),
    `<figure><img src="${p.picture}" alt="${plain([p.title, p.artist].filter(Boolean).join(", "))}"></figure>`,
    line(p.medium),
    line(p.dimensions),
    line(p.credit),
    `<p>Kept at its museum, where there is more about it: <a href="${plain(p.page)}">${plain(p.page)}</a></p>`,
    "</article></body></html>",
  ].join("\n");
}

/** A name for the sheet's file that any system takes. */
export const sheetName = (p: PaintingCard) => `${p.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "painting"}.html`;
