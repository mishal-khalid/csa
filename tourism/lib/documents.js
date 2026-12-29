// The documents of the World Tourism Corporation CPbc.
//
// To add one: put the PDF in public/documents/<file>.pdf and add an entry at the end of the list.
// Each row links straight to the PDF, which opens in the browser's own viewer.
//
// The kind of document and the body that issued it are read from the reference. In
// P10(CR-26)/01/01, P10 is the Corporation, CR the kind, 26 the year, the first 01 the issuing body
// and the last 01 the document's index number.

export const documents = [
  {
    file: "p10-cr-26-01-01",
    number: "P10(CR-26)/01/01",
    title: "World Tourism Corporation established by the Continental Security Agency",
    date: "2026-12-29",
    pages: 3,
  },
];

// Each kind has its own tile from the logo, in public/tiles. A quarter-circle tile is turned so that
// its curve faces out at the start of a row.
export const kinds = {
  CR: { name: "Corporate Release", tile: "sun", turn: -90 },
};

export const bodies = {
  "01": "Board / Executive Bureau",
};

export const pdfUrl = (doc) => `/documents/${doc.file}.pdf`;

function read(doc) {
  const [, kind, year, body] = doc.number.match(/^P10\(([A-Z]+)-(\d\d)\)\/(\d\d)\/\d\d+$/) ?? [];
  if (!kind) throw new Error(`${doc.number} isn't in the form P10(CR-26)/01/01`);
  if (!kinds[kind]) throw new Error(`Add ${kind} (${doc.number}) to kinds in lib/documents.js`);
  if (!bodies[body]) throw new Error(`Add body ${body} (${doc.number}) to bodies in lib/documents.js`);
  if (doc.date.slice(2, 4) !== year) throw new Error(`${doc.number} and its date ${doc.date} are in different years`);
  return { ...doc, kind, body: bodies[body] };
}

// Newest first. Documents with the same date keep the reverse of their order in the list above.
export const newestFirst = () => documents.map(read).reverse().sort((a, b) => b.date.localeCompare(a.date));

// { day: "29", month: "December 2026" }
export function dateParts(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const month = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return { day: String(d), month };
}
