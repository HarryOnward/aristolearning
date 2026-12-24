/** The colours a book may have, by their numbers (see `.cover-N` in tokens.css). A number is kept in the reader's files, so none is ever given to another colour. None is yellow: that is the colour of a question. */
export const COVERS = ["Charcoal", "Blue", "Mist", "White", "Sage", "Brick", "Plum", "Sea", "Olive", "Brown", "Rose", "Sky"] as const;

/** Whether a value is the number of a colour there is. */
export const isCover = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < COVERS.length;
