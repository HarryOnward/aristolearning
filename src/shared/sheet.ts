/**
 * The sheet a text with no pages of its own is set on, in millimetres: a book's page. What prints such a text and
 * what shows it both go by these, so that the size its print is shown in follows from the size it is printed in.
 */
export const SHEET = { width: 150, height: 212 } as const;

/** The size of its print, in points: of running text, and of running text that is mostly Chinese. */
export const PRINT = { usual: 11.5, han: 11 } as const;

/** How wide the sheet is, in points. */
export const SHEET_POINTS = (SHEET.width / 25.4) * 72;

/** The ink its text is printed in. */
export const INK = "#1b1c20";

/**
 * The colour the words of a link are shown in. They are printed in the ink of the text around them, and it is the
 * page that shows them which gives them this colour: so a text set long ago has it as much as one set today, and
 * the colour can be another one day with nothing printed anew.
 */
export const LINK_INK = "#2a6bb8";
