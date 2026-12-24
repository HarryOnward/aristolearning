/** The number of a day, counted from midnight where the reader is. */
export const day = (now: number) => Math.floor((now - new Date(now).getTimezoneOffset() * 60_000) / 86_400_000);
