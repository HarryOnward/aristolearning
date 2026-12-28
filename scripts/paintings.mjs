// The paintings the app comes with: the list of them, and their pictures.
//
//   node scripts/paintings.mjs list              writes src/shared/paintings.json
//   node scripts/paintings.mjs fetch <folder>    brings into <folder> the museums' own pictures that are not there yet
//   node scripts/paintings.mjs make <folder>     makes each painting's two pictures from those, into paintings/
//
// Which paintings there are, and in which order, is said in scripts/paintings/. plan.json names those that come first
// and says how many there are in all: a number, or "all". year.json is the year's list the others are taken from, in
// its order, with where each museum keeps its picture and how much of that is frame. before.json are the ten the app
// had before there was a list: their pictures were made then and are kept as they are. For more paintings, or another
// order, change the plan and run the three again; tests/unit/paintings-list.test.ts sees to it that list and pictures
// agree. A painting whose cut is changed is made anew once its two pictures are taken away.
//
// <folder> is for the museums' pictures alone and is not in the repository: they are 3.6 MB each on average, the
// largest 16 MB. `make` leaves alone what is made already; with --again it makes everything anew. Behind a proxy that
// signs with its own certificate, Node needs the system's list for `fetch`: NODE_USE_SYSTEM_CA=1.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { card, ordered, within } from "./paintings/order.mjs";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const read = (file) => JSON.parse(readFileSync(here(`paintings/${file}`), "utf8"));
const paintings = () => ordered({ year: read("year.json"), before: read("before.json"), plan: read("plan.json") });
const OUT = here("../paintings");
const small = (key) => join(OUT, "small", `${key}.jpg`);
const large = (key) => join(OUT, "large", `${key}.webp`);

/** How wide the large picture is: as much as a large screen shows of a painting when it is held up. */
const WIDE = 2560;
/** The small one, which the ground's colours are taken from and which stands for the painting wherever many are shown, fits in this. */
const SMALL = { width: 600, height: 625 };
/** Only these are ever asked, wherever an address sends on to. */
const MUSEUMS = /(^|\.)(metmuseum\.org|clevelandart\.org)$/;
/** No picture of theirs is nearly this large, in bytes. */
const MOST = 40_000_000;
/** How long one may take to come, in milliseconds, and how many are asked for at a time. */
const PATIENCE = 180_000;
const AT_A_TIME = 4;

const isJpeg = (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
const megabytes = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

function list() {
  const cards = paintings().map(card);
  writeFileSync(here("../src/shared/paintings.json"), `[\n${cards.map((c) => `  ${JSON.stringify(c)}`).join(",\n")}\n]\n`);
  console.log(`${cards.length} paintings are in src/shared/paintings.json.`);
}

/** A picture as its museum has it. */
async function bring(url) {
  let at = new URL(url);
  for (let sent = 0; sent < 5; sent++) {
    if (at.protocol !== "https:" || !MUSEUMS.test(at.hostname)) throw new Error(`${at.host} is not one of the museums`);
    const answer = await fetch(at, { redirect: "manual", signal: AbortSignal.timeout(PATIENCE) });
    const on = answer.status >= 300 && answer.status < 400 && answer.headers.get("location");
    if (on) {
      at = new URL(on, at);
      continue;
    }
    if (!answer.ok) throw new Error(`the museum answered ${answer.status}`);
    const said = Number(answer.headers.get("content-length") ?? 0);
    if (said > MOST) throw new Error(`it is ${megabytes(said)}, which no painting's picture is`);
    const bytes = new Uint8Array(await answer.arrayBuffer());
    if (said && bytes.length !== said) throw new Error(`${bytes.length} bytes came of ${said}`);
    if (bytes.length > MOST) throw new Error(`it is ${megabytes(bytes.length)}, which no painting's picture is`);
    if (!isJpeg(bytes)) throw new Error("what came is not a JPEG picture");
    return bytes;
  }
  throw new Error("one address sends on to the next without end");
}

async function fetchAll(folder) {
  mkdirSync(folder, { recursive: true });
  const wanted = paintings().filter((p) => p.large && !existsSync(join(folder, `${p.key}.jpg`)));
  const there = paintings().filter((p) => p.large).length - wanted.length;
  const failed = [];
  let [came, next] = [0, 0];
  const one = async () => {
    while (next < wanted.length) {
      const p = wanted[next++];
      const to = join(folder, `${p.key}.jpg`);
      try {
        const bytes = await bring(p.large);
        // Under its own name only when it is whole.
        writeFileSync(`${to}.part`, bytes);
        renameSync(`${to}.part`, to);
        came += bytes.length;
        console.log(`${p.key}  ${megabytes(bytes.length)}`);
      } catch (e) {
        failed.push(`${p.key}: ${e instanceof Error ? e.message : e}`);
      }
    }
  };
  await Promise.all(Array.from({ length: AT_A_TIME }, one));
  console.log(`${wanted.length - failed.length} came (${megabytes(came)}), ${there} were there already.`);
  if (failed.length) throw new Error(`These could not be brought:\n  ${failed.join("\n  ")}`);
}

async function make(folder, again) {
  const { default: sharp } = await import("sharp");
  for (const size of ["small", "large"]) mkdirSync(join(OUT, size), { recursive: true });
  const all = paintings();
  let made = 0;
  for (const p of all) {
    const [had, source] = [existsSync(small(p.key)) && existsSync(large(p.key)), join(folder ?? "", `${p.key}.jpg`)];
    if (!p.large) {
      if (!had) throw new Error(`${p.key} was made before there was a list, and its pictures are not in paintings/.`);
      continue;
    }
    if (had && !again) continue;
    if (!folder || !existsSync(source)) throw new Error(`${p.key} is not made yet and its museum's picture is not in ${folder ?? "a folder that was named"}: fetch it first.`);
    const { width, height, orientation } = await sharp(source).metadata();
    if ((orientation ?? 1) !== 1) throw new Error(`${p.key} is to be turned before it is looked at (orientation ${orientation}), which the cut does not reckon with.`);
    // The colours become a screen's own, and nothing that was written into the file is kept: sharp does both unasked.
    const painting = sharp(source).extract(within(width, height, p.cut));
    for (const [to, picture] of [
      [large(p.key), painting.clone().resize({ width: WIDE, withoutEnlargement: true }).webp({ quality: 82, effort: 6 })],
      [small(p.key), painting.clone().resize({ ...SMALL, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 86, mozjpeg: true })],
    ]) {
      await picture.toFile(`${to}.part`);
      renameSync(`${to}.part`, to);
    }
    made++;
    console.log(p.key);
  }
  // What belongs to no painting is not taken away here: it is said, and whoever put it there decides.
  const strange = [["small", ".jpg"], ["large", ".webp"]].flatMap(([size, ending]) => readdirSync(join(OUT, size)).filter((f) => !all.some((p) => f === p.key + ending)).map((f) => `paintings/${size}/${f}`));
  const bytes = (size, of) => all.reduce((sum, p) => sum + statSync(of(p.key)).size, 0);
  console.log(`${made} made anew. ${all.length} paintings: small ${megabytes(bytes("small", small))}, large ${megabytes(bytes("large", large))}.`);
  if (strange.length) throw new Error(`These belong to no painting of the list:\n  ${strange.join("\n  ")}`);
}

const [what, ...rest] = process.argv.slice(2);
const folder = rest.find((a) => !a.startsWith("--"));
try {
  if (what === "list") list();
  else if (what === "fetch" && folder) await fetchAll(folder);
  else if (what === "make") await make(folder, rest.includes("--again"));
  else throw new Error("Say what to do: list, fetch <folder> or make <folder>. The top of scripts/paintings.mjs tells more.");
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
