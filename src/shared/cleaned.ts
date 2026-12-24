/** HTML with only what a text is made of left in it. Its pictures are named `picture:0`, `picture:1` and so on. */
export interface Cleaned {
  html: string;
  /** What the HTML said each picture's address is, by number. */
  pictures: string[];
  /** Only when an article was looked for: what it is called, who wrote it and the site it is from. */
  title: string | null;
  byline: string | null;
  site: string | null;
  lang: string | null;
  /** The first heading of the highest rank. */
  heading: string | null;
  /** How many characters of text there are, and the first few hundred. */
  chars: number;
  opening: string;
}
