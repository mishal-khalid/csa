// Reading PDFs in the browser, with Mozilla's PDF.js (loaded only when a page needs it).

// The library, with one worker for as long as the page is open. It's handed to each PDF by name: left to
// find it, a PDF that's closed would take the worker with it, and the next one couldn't open.
let library;
async function load() {
  library ??= import("pdfjs-dist").then((pdfjs) => {
    const port = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
    return { pdfjs, worker: pdfjs.PDFWorker.create({ port }) };
  });
  return library;
}

export async function openPdf(bytes) {
  const { pdfjs, worker } = await load();
  return pdfjs.getDocument({ data: bytes, worker }).promise;
}

// a page's text, line by line
export async function linesOf(page) {
  const { items } = await page.getTextContent();
  const lines = [""];
  for (const item of items) {
    lines[lines.length - 1] += item.str;
    if (item.hasEOL) lines.push("");
  }
  return lines.map((line) => line.replace(MARK, "").replace(/\s+/g, " ").trim()).filter(Boolean);
}

// The places to sign on a page of a preview. The API leaves a tiny invisible mark at each ("§1§" for the
// first in the document): this finds them, as { index, left, bottom } in parts of the page's width and
// height, with the page's width in millimetres.
const MARK = /\u00a7(\d+)\u00a7/g;
export async function marksOf(page) {
  const { width, height } = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  return items.flatMap(({ str = "", transform }) => [...str.matchAll(MARK)].map(([, place]) => ({ index: Number(place) - 1, left: transform[4] / width, bottom: transform[5] / height, millimetres: (width / 72) * 25.4, ratio: height / width })));
}
