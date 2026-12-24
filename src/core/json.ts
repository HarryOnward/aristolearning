/** The first whole JSON object in a text, whatever an AI may have written around it. Null when there is none. */
export function objectIn(text: string): unknown {
  const [from, to] = [text.indexOf("{"), text.lastIndexOf("}")];
  if (from < 0 || to < from) return null;
  const object = text.slice(from, to + 1);
  for (const written of [object, marked(object)]) {
    try {
      return JSON.parse(written);
    } catch {
      // Then with the quotation marks put right, and then not at all.
    }
  }
  return null;
}

/** A string ends at a quotation mark after which the object goes on: at a colon, a bracket, or a comma with the next value behind it. */
const ENDS = /^\s*(?:[:}\]]|,\s*(?:["{[\d-]|true|false|null)|$)/;

/** The same with those quotation marks and line breaks marked that belong to the words, as an AI often forgets where it quotes in Chinese. */
function marked(object: string): string {
  let out = "";
  let inside = false;
  for (let i = 0; i < object.length; i++) {
    const c = object[i]!;
    if (inside && c === "\\") out += c + (object[++i] ?? "");
    else if (inside && c === "\n") out += "\\n";
    else if (c !== '"') out += c;
    else if (!inside || ENDS.test(object.slice(i + 1, i + 40))) {
      inside = !inside;
      out += c;
    } else out += '\\"';
  }
  return out;
}
