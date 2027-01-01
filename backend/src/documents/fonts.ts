// Which of the portal's fonts a Word file needs, by the names Word wrote in it. The same font goes by
// different names in different places (Word for Mac writes "Inter 24pt 24pt" for the family its own file
// calls "Inter 24pt"), so names are matched step by step, closest first. LibreOffice quietly puts another
// font in place of one it can't find: everything here is so that never goes unnoticed.

export interface FontFace {
  sha256: string;
  ext: string;
  family: string;
  legacyFamily: string;
  full: string;
  postscript: string;
  weight: number;
  italic: boolean;
  variable: boolean;
}

// Word's own fonts that free ones stand in for, letter width for letter width, in the converter itself:
// Liberation for the first ones, the converter's own copy of Carlito for Calibri (converter/stand-ins.mjs),
// and Caladea for Cambria. OpenSymbol has the symbols.
const STAND_INS: Record<string, string> = {
  'times new roman': 'Liberation Serif',
  times: 'Liberation Serif',
  arial: 'Liberation Sans',
  helvetica: 'Liberation Sans',
  'courier new': 'Liberation Mono',
  courier: 'Liberation Mono',
  calibri: 'CSA Stand-in Sans',
  'calibri light': 'CSA Stand-in Sans',
  cambria: 'Caladea',
  'cambria math': 'Caladea',
  symbol: 'OpenSymbol',
  wingdings: 'OpenSymbol',
  'wingdings 2': 'OpenSymbol',
  'wingdings 3': 'OpenSymbol',
};
// bullets come out in it whatever font they were in
const ALWAYS = ['opensymbol'];

const plain = (name: string) => name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const compact = (name: string) => plain(name).replace(/[^\p{L}\p{N}]/gu, '');

// "Inter 24pt 24pt" → "Inter 24pt": a last word, or words, said twice
function saidOnce(name: string): string {
  const words = name.split(' ');
  for (let n = 1; n <= words.length / 2; n++) {
    if (words.slice(-n).join(' ') === words.slice(-2 * n, -n).join(' ')) return words.slice(0, -n).join(' ');
  }
  return name;
}

// the name among a font's own that this one is, or null
function nameIn(faces: FontFace[], wanted: string): string | null {
  const name = plain(wanted);
  const own = (face: FontFace) => [face.legacyFamily, face.family, face.full];
  // a static font before a variable one: every app shows those the same way
  const ordered = [...faces].sort((a, b) => Number(a.variable) - Number(b.variable));
  const find = (is: (own: string) => boolean) => {
    for (const face of ordered) for (const one of own(face)) if (is(one)) return one;
    return null;
  };
  return (
    find((one) => plain(one) === name) ??
    find((one) => plain(one) === saidOnce(name)) ??
    find((one) => compact(one) === compact(name)) ??
    ordered.find((face) => plain(face.postscript) === name)?.legacyFamily ??
    find((one) => plain(one) === `${name} variable`)
  );
}

export interface FontPlan {
  // the font files the converter needs
  files: { sha256: string; ext: string }[];
  // names to change in the Word file, to the ones the fonts call themselves
  renames: Record<string, string>;
  // names that are neither here nor have a stand-in
  missing: string[];
  // what the finished PDF's fonts may be called
  families: string[];
}

export function planFonts(wanted: string[], faces: FontFace[], embedded: string[] = []): FontPlan {
  const files = new Map<string, { sha256: string; ext: string }>();
  const plan: FontPlan = { files: [], renames: {}, missing: [], families: [...ALWAYS, ...embedded.map(compact)] };
  const inFile = new Set(embedded.map(plain));
  for (const name of new Set(wanted)) {
    if (inFile.has(plain(name))) continue;
    const found = nameIn(faces, name);
    if (!found) {
      const standIn = STAND_INS[plain(name)];
      if (standIn) {
        plan.families.push(compact(standIn));
        // the others, LibreOffice finds for itself
        if (standIn.startsWith('CSA ')) plan.renames[name] = standIn;
      } else plan.missing.push(name);
      continue;
    }
    if (plain(found) !== plain(name)) plan.renames[name] = found;
    // the whole family, for its bold and italic; not its variable version if it has static files
    const key = plain(found);
    const match = faces.find((face) => [face.legacyFamily, face.family, face.full].some((own) => plain(own) === key) && !face.variable) ?? faces.find((face) => [face.legacyFamily, face.family, face.full].some((own) => plain(own) === key))!;
    const family = faces.filter((face) => plain(face.family) === plain(match.family) && face.variable === match.variable);
    for (const { sha256, ext, family: own, legacyFamily, postscript } of family) {
      files.set(sha256, { sha256, ext });
      plan.families.push(compact(own), compact(legacyFamily), compact(postscript));
    }
  }
  plan.files = [...files.values()];
  plan.families = [...new Set(plan.families)].filter(Boolean);
  return plan;
}

// The fonts in a finished PDF that the Word file didn't ask for: each took the place of one that wasn't
// there, or of letters one doesn't have.
export function strangers(inPdf: string[], plan: FontPlan): string[] {
  return inPdf.filter((name) => {
    const key = compact(name);
    return !plan.families.some((family) => key.startsWith(family) || family.startsWith(key));
  });
}
