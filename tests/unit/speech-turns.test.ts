import { describe, expect, it } from "vitest";
import { Turns } from "../../src/core/speech/turns";

/** Something to recognise that ends when the test says so, and notes what happened to it. */
function job(name: string, sofar: boolean, log: string[]) {
  let end!: () => void;
  const done = new Promise<void>((resolve) => (end = resolve));
  return { end, turn: { sofar, run: () => (log.push(`${name} begins`), done.then(() => void log.push(`${name} ends`))), hurry: () => void log.push(`${name} is hurried`) } };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the turns recognitions take", () => {
  it("are one at a time, in the order they were asked for", async () => {
    const log: string[] = [];
    const turns = new Turns();
    const [a, b] = [job("a", false, log), job("b", false, log)];
    turns.take(a.turn);
    turns.take(b.turn);
    expect(log).toEqual(["a begins"]);
    a.end();
    await tick();
    expect(log).toEqual(["a begins", "a ends", "b begins"]);
    b.end();
    await tick();
    expect(log).toEqual(["a begins", "a ends", "b begins", "b ends"]);
  });

  it("let what the reader is waiting for go before a look at what is still being said, and hurry the look that is in the way", async () => {
    const log: string[] = [];
    const turns = new Turns();
    const [look, another, whole] = [job("look", true, log), job("another look", true, log), job("whole", false, log)];
    turns.take(look.turn);
    turns.take(another.turn);
    turns.take(whole.turn);
    expect(log).toEqual(["look begins", "look is hurried"]);
    look.end();
    await tick();
    expect(log.slice(2)).toEqual(["look ends", "whole begins"]);
    whole.end();
    await tick();
    expect(log.slice(4)).toEqual(["whole ends", "another look begins"]);
  });

  it("hurry nothing for a look, nor what the reader is waiting for", async () => {
    const log: string[] = [];
    const turns = new Turns();
    const [whole, look, later] = [job("whole", false, log), job("look", true, log), job("later", false, log)];
    turns.take(whole.turn);
    turns.take(look.turn);
    turns.take(later.turn);
    expect(log).toEqual(["whole begins"]);
  });
});
