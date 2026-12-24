import type { Cleaned } from "../../shared/cleaned";
import type { FileKind } from "./open-file";

export type { Cleaned };

export interface Picture {
  type: string;
  bytes: Uint8Array;
}
/** Fetches the picture an address names, or gives null when there is none to be had. */
export type FindPicture = (src: string) => Promise<Picture | null>;

/** What a link led to: a page to read, or a file. */
export type Visited = { kind: "page"; url: string; article: Cleaned; picture: FindPicture } | { kind: "file"; url: string; name: string; type: FileKind; bytes: Uint8Array };

/** The parts of setting a text in pages that need a browser. */
export interface Press {
  /** Cleans pieces of HTML. Nothing in them runs, and nothing they name is loaded. With `article`, menus and the like are left out too. */
  clean(htmls: string[], article: boolean): Promise<Cleaned[]>;
  /** Goes to a web address. */
  visit(url: string): Promise<Visited>;
  /** Prints a whole HTML document, and gives the PDF. */
  print(html: string): Promise<Uint8Array>;
}
