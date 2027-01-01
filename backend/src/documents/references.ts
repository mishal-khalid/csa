// Reference numbers. Every institution writes its own way (EMPC/J-3/2026, EGC/2026/01, H95/PR/26/001,
// P10(CR-26)/01/01), so the portal learns each way from the documents already in the library and
// continues it, never from a list of formats.

export interface Numbered {
  reference: string;
  type: string;
  year: number;
}

// a reference as compared: no spaces, no case, one kind of dash, no zeros in front of numbers
export const sameAs = (reference: string) =>
  reference
    .normalize('NFKC')
    .replace(/[\u2010-\u2015]/g, '-')
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/(?<!\d)0+(?=\d)/g, '');

// its shape: every number as "#"
export const shapeOf = (reference: string) => sameAs(reference).replace(/\d+/g, '#');
// whether a shape says whose it is: "07/2026" could be anyone's
export const isOwn = (reference: string) => (sameAs(reference).match(/[A-Z]/g)?.length ?? 0) >= 2 || /^(?=\w*[A-Z])\w{4,}\//.test(sameAs(reference));
// what comes before the first stroke: "EMPC"
export const prefixOf = (reference: string) => sameAs(reference).split('/')[0].replace(/\(.*$/, '');

type Piece = { text: string; number: boolean };
const piecesOf = (reference: string): Piece[] => (reference.match(/\d+|\D+/g) ?? []).map((text) => ({ text, number: /^\d/.test(text) }));

// which of a reference's numbers is the year it was dated in, written in full or as two digits
const yearAt = (pieces: Piece[], year: number) => {
  const full = pieces.findIndex(({ text, number }) => number && text === String(year));
  return full >= 0 ? full : pieces.findIndex(({ text, number }) => number && text === String(year).slice(2));
};

// Which number counts the documents: the last one that differs between two references of one shape, or
// else the last that isn't the year.
function countAt(group: Numbered[]): number {
  const all = group.map(({ reference, year }) => ({ pieces: piecesOf(reference), year }));
  const [{ pieces, year }] = all;
  const skip = yearAt(pieces, year);
  const numbers = pieces.flatMap(({ number }, i) => (number && i !== skip ? [i] : []));
  const changing = numbers.filter((i) => new Set(all.map((one) => one.pieces[i]?.text)).size > 1);
  return changing.at(-1) ?? numbers.at(-1) ?? -1;
}

// The next reference for a document of this type and year at one institution, from the ones it has had;
// null where there's nothing to go by.
export function nextReference(documents: Numbered[], type: string, year: number): string | null {
  const own = documents.filter(({ reference }) => reference && /\d/.test(reference));
  // the latest of this type, and the others written the same way
  const ofType = own.filter((one) => one.type === type);
  if (!ofType.length) return null;
  const last = ofType.reduce((a, b) => (b.year > a.year || (b.year === a.year && serialOf(b, ofType) > serialOf(a, ofType)) ? b : a));
  const shape = shapeOf(last.reference);
  const group = ofType.filter(({ reference }) => shapeOf(reference) === shape);
  const pieces = piecesOf(last.reference);
  const at = countAt(group);
  if (at < 0) return null;
  const yearPiece = yearAt(pieces, last.year);

  // Some count every document together, whatever its type (EMPC/J-3, EMPC/A-4, EMPC/A-5): then the same
  // shape with other letters carries on the same count, with no number twice and none left out.
  const letters = (reference: string) => shapeOf(reference).replace(/[A-Z]+(?=-?#)/g, '@').replace(/\/[A-Z]+(?=\/)/g, '/@');
  const family = own.filter((one) => letters(one.reference) === letters(last.reference) && one.year === year);
  const counts = family.map(({ reference }) => Number(piecesOf(reference)[at]?.text));
  const codes = new Set(family.map(({ reference }) => shapeOf(reference)));
  const together = codes.size > 1 && counts.length >= 4 && new Set(counts).size === counts.length && Math.max(...counts) - Math.min(...counts) < counts.length + Math.ceil(counts.length / 4);

  const sameYear = group.filter((one) => one.year === year).map(({ reference }) => Number(piecesOf(reference)[at].text));
  // without the year in it, a count never starts again
  const used = together ? counts : yearPiece < 0 ? group.map(({ reference }) => Number(piecesOf(reference)[at].text)) : sameYear;
  const next = Math.max(0, ...used.filter(Number.isFinite)) + 1;
  return pieces
    .map(({ text }, i) => {
      if (i === at) return String(next).padStart(text.startsWith('0') || text.length > String(Number(text)).length ? text.length : 1, '0');
      if (i === yearPiece) return text.length === 2 ? String(year).slice(2) : String(year);
      return text;
    })
    .join('');
}

function serialOf(one: Numbered, all: Numbered[]): number {
  const group = all.filter(({ reference }) => shapeOf(reference) === shapeOf(one.reference));
  return Number(piecesOf(one.reference)[countAt(group)]?.text ?? 0);
}
