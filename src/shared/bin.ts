/** What the system calls the place that removed files go to, from where they can be put back. */
export const binName = (windows: boolean): string => (windows ? "Recycle Bin" : "Trash");
