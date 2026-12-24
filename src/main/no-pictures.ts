/**
 * In place of `sharp`. The speech library loads it as it starts, for models that look at pictures; speech never calls it. Left
 * out, the app needs no picture library built for each system.
 */
export default function sharp(): never {
  throw new Error("The app's speech recognition has nothing to do with pictures.");
}
