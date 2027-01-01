// Reads what a font file says about itself, from the tables every TrueType and OpenType font has: its
// names, weight and slant, and what its maker allows.

const WINDOWS = 3;
const MAC = 1;

// every name in the font's "name" table, English ones first
function namesOf(view, at) {
  const count = view.getUint16(at + 2);
  const strings = at + view.getUint16(at + 4);
  const names = new Map();
  const found = [];
  for (let i = 0; i < count; i++) {
    const record = at + 6 + i * 12;
    const [platform, , language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((by) => view.getUint16(record + by));
    if (platform !== WINDOWS && platform !== MAC) continue;
    const start = strings + offset;
    if (start + length > view.byteLength) continue;
    let text = "";
    if (platform === WINDOWS) for (let j = 0; j + 1 < length; j += 2) text += String.fromCharCode(view.getUint16(start + j));
    else for (let j = 0; j < length; j++) text += String.fromCharCode(view.getUint8(start + j));
    const english = (platform === WINDOWS && language === 0x409) || (platform === MAC && language === 0);
    found.push({ id, text: text.replace(/\0/g, "").trim(), rank: (english ? 0 : 2) + (platform === WINDOWS ? 0 : 1) });
  }
  for (const { id, text } of found.sort((a, b) => a.rank - b.rank)) if (text && !names.has(id)) names.set(id, text);
  return names;
}

function readFace(view, start) {
  const tables = new Map();
  const count = view.getUint16(start + 4);
  for (let i = 0; i < count; i++) {
    const record = start + 12 + i * 16;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((by) => view.getUint8(record + by)));
    tables.set(tag, view.getUint32(record + 8));
  }
  if (!tables.has("name")) return null;
  const names = namesOf(view, tables.get("name"));
  const os2 = tables.get("OS/2");
  const head = tables.get("head");
  const legacy = names.get(1);
  if (!legacy) return null;
  return {
    // the family as most apps list it, and as older ones do ("Noto Sans" and "Noto Sans Medium")
    family: names.get(16) ?? legacy,
    legacyFamily: legacy,
    style: names.get(17) ?? names.get(2) ?? "Regular",
    full: names.get(4) ?? legacy,
    postscript: names.get(6) ?? "",
    weight: os2 === undefined ? 400 : view.getUint16(os2 + 4),
    italic: head !== undefined && (view.getUint16(head + 44) & 2) !== 0,
    variable: tables.has("fvar"),
    // OS/2 fsType: 2 on its own means it may not be embedded in a document at all
    embeddable: os2 === undefined || (view.getUint16(os2 + 8) & 0xf) !== 2,
    owner: [0, 7, 8].map((id) => names.get(id) ?? "").join(" "),
  };
}

// the faces in a font file: one, or several in a collection (.ttc). Null if it isn't a font.
export function readFont(bytes) {
  try {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const kind = view.getUint32(0);
    if (kind === 0x74746366) {
      const faces = Array.from({ length: Math.min(view.getUint32(8), 64) }, (_, i) => readFace(view, view.getUint32(12 + i * 4)));
      return faces.every(Boolean) ? faces : null;
    }
    if (![0x00010000, 0x4f54544f, 0x74727565].includes(kind)) return null;
    const face = readFace(view, 0);
    return face && [face];
  } catch {
    return null;
  }
}

// Why a font stays on the Mac, or null if it may be sent. Apple's and Microsoft's own fonts are licensed
// for the computers they come with, not for a server.
export function whyNot(faces) {
  if (!faces) return "not a font the converter can read";
  const owners = faces.map(({ owner }) => owner).join(" ");
  if (/\bapple (computer|inc)|©\s*apple\b|copyright[^.]{0,24}\bapple\b/i.test(owners)) return "belongs to Apple";
  if (/\bmicrosoft\b/i.test(owners)) return "belongs to Microsoft";
  if (faces.some(({ embeddable }) => !embeddable)) return "its maker doesn’t allow it in documents";
  return null;
}
