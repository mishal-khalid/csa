// A stand-in for Calibri that keeps its line height as well as its letter widths.
//
// Carlito has Calibri's widths, but puts part of its height in the "line gap", which LibreOffice adds to
// a line on top of the tallest font in it: a line with a little Calibri in it came out 15% taller, and a
// long document a page longer. This makes a copy of Carlito with Calibri's own ascent and descent and no
// gap (the same height in all). Carlito's licence (the SIL Open Font License) lets it be changed as long
// as the copy has another name.
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

// the API asks for it by this name (backend/src/documents/fonts.ts)
export const FAMILY = "CSA Stand-in Sans";
const STYLES = { Regular: "Regular", Bold: "Bold", Italic: "Italic", BoldItalic: "Bold Italic" };
const ASCENT = 1950;
const DESCENT = -550;

const u16 = (...values) => Buffer.concat(values.map((v) => (v < 0 ? (() => { const b = Buffer.alloc(2); b.writeInt16BE(v); return b; })() : (() => { const b = Buffer.alloc(2); b.writeUInt16BE(v); return b; })())));

// a "name" table with only what's needed, for Windows, in English
function namesTable(names) {
  const strings = names.map(([, text]) => Buffer.from(text, "utf16le").swap16());
  let offset = 0;
  const records = names.map(([id], i) => {
    const record = u16(3, 1, 0x409, id, strings[i].length, offset);
    offset += strings[i].length;
    return record;
  });
  return Buffer.concat([u16(0, names.length, 6 + 12 * names.length), ...records, ...strings]);
}

const padded = (data) => Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
function checksum(data) {
  const whole = padded(data);
  let sum = 0;
  for (let i = 0; i < whole.length; i += 4) sum = (sum + whole.readUInt32BE(i)) >>> 0;
  return sum;
}

// Carlito's bytes with the new name and heights
export function evened(font, style) {
  const count = font.readUInt16BE(4);
  const tables = Array.from({ length: count }, (_, i) => {
    const at = 12 + i * 16;
    const start = font.readUInt32BE(at + 8);
    return { tag: font.toString("latin1", at, at + 4), data: Buffer.from(font.subarray(start, start + font.readUInt32BE(at + 12))) };
  });
  const table = (tag) => tables.find((one) => one.tag === tag);
  const hhea = table("hhea").data;
  hhea.writeInt16BE(ASCENT, 4);
  hhea.writeInt16BE(DESCENT, 6);
  hhea.writeInt16BE(0, 8);
  const os2 = table("OS/2").data;
  os2.writeInt16BE(ASCENT, 68);
  os2.writeInt16BE(DESCENT, 70);
  os2.writeInt16BE(0, 72);
  const plain = FAMILY.replace(/[^A-Za-z]/g, "");
  table("name").data = namesTable([
    [0, "Made from Carlito, Copyright 2010-2013 by tyPoland Lukasz Dziedzic"],
    [1, FAMILY],
    [2, style],
    [3, `${FAMILY} ${style}`],
    [4, style === "Regular" ? FAMILY : `${FAMILY} ${style}`],
    [5, "Version 1.0"],
    [6, `${plain}-${style.replace(" ", "")}`],
    [13, "This Font Software is licensed under the SIL Open Font License, Version 1.1."],
    [14, "https://openfontlicense.org"],
  ]);
  const head = table("head").data;
  head.writeUInt32BE(0, 8);

  const kept = tables.filter(({ tag }) => tag !== "DSIG");
  const power = Math.floor(Math.log2(kept.length));
  const header = Buffer.concat([font.subarray(0, 4), u16(kept.length, 16 * 2 ** power, power, 16 * (kept.length - 2 ** power))]);
  let offset = 12 + 16 * kept.length;
  const places = kept.map(({ tag, data }) => {
    const entry = Buffer.alloc(16);
    entry.write(tag, 0, "latin1");
    entry.writeUInt32BE(checksum(data), 4);
    entry.writeUInt32BE(offset, 8);
    entry.writeUInt32BE(data.length, 12);
    if (tag === "head") header.headAt = offset;
    offset += padded(data).length;
    return entry;
  });
  const whole = Buffer.concat([header, ...places, ...kept.map(({ data }) => padded(data))]);
  whole.writeUInt32BE((0xb1b0afba - checksum(whole)) >>> 0, header.headAt + 8);
  return whole;
}

// where LibreOffice, or the system, keeps Carlito
async function carlito(soffice) {
  const places = [join(dirname(soffice), "../Resources/fonts/truetype"), "/usr/share/fonts/truetype/crosextra", "/usr/share/fonts"];
  for (const place of places) {
    if (!existsSync(place)) continue;
    const found = (await readdir(place, { recursive: true })).filter((name) => /(^|\/)Carlito-(Regular|Bold|Italic|BoldItalic)\.ttf$/.test(name));
    if (found.length === 4) return found.map((name) => join(place, name));
  }
  return [];
}

// makes the stand-ins; resolves with where they are. Without Carlito there are none, and the portal says
// that Calibri is missing.
export async function makeStandIns(soffice) {
  const folder = join(tmpdir(), "csa-converter-stand-ins");
  await mkdir(folder, { recursive: true });
  const made = [];
  for (const path of await carlito(soffice)) {
    const key = /Carlito-(\w+)\.ttf$/.exec(path)[1];
    const to = join(folder, `StandInSans-${key}.ttf`);
    await writeFile(to, evened(await readFile(path), STYLES[key]));
    made.push(to);
  }
  if (!made.length) console.error("Carlito isn't installed here, so there's no stand-in for Calibri.");
  return made;
}
