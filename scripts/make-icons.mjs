// Makes the app's icon files from the two drawings, build/icon.svg and build/icon-small.svg. Needs a Mac, for its `iconutil`.
//   node scripts/make-icons.mjs                 build/icon.icns, icon.ico, icon.png
//   node scripts/make-icons.mjs --web <folder>  icon.svg and apple-touch-icon.png, for the website
// To change the icon, change the drawings and run this again.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

const build = new URL("../build/", import.meta.url);
const large = readFileSync(new URL("icon.svg", build), "utf8");
const small = readFileSync(new URL("icon-small.svg", build), "utf8");
/** Up to this many pixels the simpler drawing is used: the waves and the thin strokes of the other one are lost there. */
const SMALL = 40;

// The outline of macOS's own icons, measured from them: 824 of 1024 wide, the corner's radius 26.5% of that.
const MAC = 824 / 1024;
const RADIUS = 0.265;

/** A drawing cut to the icon's outline, taking up `share` of the square, with a lit edge unless it is the small one. */
function cut(px, share) {
  const plain = px <= SMALL;
  const inner = (plain ? small : large).replace(/^<svg[^>]*>|<\/svg>$/g, "");
  const at = (1024 * (1 - share)) / 2;
  const r = 1024 * RADIUS;
  // A hairline, but never thinner than can be seen.
  const line = 2 * Math.max(4, (0.6 * 1024) / (px * share));
  const rim = plain ? "" : `<rect width="1024" height="1024" rx="${r}" fill="none" stroke="url(#rim)" stroke-width="${line}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 1024 1024"><defs><clipPath id="cut"><rect width="1024" height="1024" rx="${r}"/></clipPath><linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".45" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".22"/></linearGradient></defs><g transform="translate(${at} ${at}) scale(${share})"><g clip-path="url(#cut)">${inner}${rim}</g></g></svg>`;
}

const png = (svg) => sharp(Buffer.from(svg)).png().toBuffer();

async function forTheApp() {
  const dir = mkdtempSync(join(tmpdir(), "icon-"));
  const set = join(dir, "icon.iconset");
  execFileSync("mkdir", [set]);
  for (const size of [16, 32, 128, 256, 512]) {
    writeFileSync(join(set, `icon_${size}x${size}.png`), await png(cut(size, MAC)));
    writeFileSync(join(set, `icon_${size}x${size}@2x.png`), await png(cut(size * 2, MAC)));
  }
  execFileSync("iconutil", ["-c", "icns", set, "-o", new URL("icon.icns", build).pathname]);
  rmSync(dir, { recursive: true });
  writeFileSync(new URL("icon.png", build), await png(cut(1024, MAC)));

  // Windows leaves no margin around an icon.
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const pictures = await Promise.all(sizes.map((size) => png(cut(size, 1))));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let start = head.length;
  sizes.forEach((size, i) => {
    const at = 6 + i * 16;
    head[at] = head[at + 1] = size % 256; // 256 is written as 0
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(pictures[i].length, at + 8);
    head.writeUInt32LE(start, at + 12);
    start += pictures[i].length;
  });
  writeFileSync(new URL("icon.ico", build), Buffer.concat([head, ...pictures]));
}

async function forTheWeb(folder) {
  writeFileSync(join(folder, "icon.svg"), cut(32, 1).replace(' width="32" height="32"', ""));
  // A phone cuts the corners itself.
  writeFileSync(join(folder, "apple-touch-icon.png"), await sharp(Buffer.from(large), { density: 72 }).resize(180, 180).png().toBuffer());
}

const web = process.argv.indexOf("--web");
if (web > 0) await forTheWeb(process.argv[web + 1]);
else await forTheApp();
