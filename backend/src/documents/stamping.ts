// Where a stamp goes on a document, and pressing it on. Everything is measured in millimetres from the
// page's top left corner to the middle of the stamp, with the angle in degrees clockwise, so that the
// signing screen and the finished PDF put it in exactly the same place.

import { BlendMode, degrees, type PDFDocument } from 'pdf-lib';
import { getDocumentProxy } from 'unpdf';
import { z } from 'zod';

const MM = 72 / 25.4;
const round = (value: number) => Math.round(value * 100) / 100;

export const placedStamp = z
  .object({
    stampId: z.uuid(),
    // it's where the portal put it, and follows the signature; moved by hand, it stays
    auto: z.boolean(),
    // 0 until it has been given a place
    page: z.number().int().min(0).max(2000),
    x: z.number().min(-100).max(3000),
    y: z.number().min(-100).max(3000),
    width: z.number().min(15).max(90),
    angle: z.number().min(-180).max(180),
  })
  .strict();
export type PlacedStamp = z.infer<typeof placedStamp>;

interface Text {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
}
const MARK = /\u00a7\d+\u00a7/;
// the most lines a signature has under it, and how far apart they can be and still belong to it
const MOST_LINES = 7;
const FIRST_GAP = 46;
const GAP = 2.4;

// The bottom of a signature's block, going down from the signature itself: the name, the post and
// whatever else is typed close under it. A wide paragraph, or a gap, is the end of it.
export function endOfBlock(texts: Text[], mark: { x: number; y: number }, signatureWidth: number, pageWidth: number): number {
  const rows: { y: number; x0: number; x1: number; size: number }[] = [];
  for (const { x, y, width, size } of texts.filter((one) => one.size >= 3 && one.text.trim() && one.y < mark.y - 1).sort((a, b) => b.y - a.y)) {
    const row = rows.find((one) => Math.abs(one.y - y) < 2.5);
    // two columns on one line are two people's
    if (row && x - row.x1 < 40 && row.x0 - (x + width) < 40) Object.assign(row, { x0: Math.min(row.x0, x), x1: Math.max(row.x1, x + width), size: Math.max(row.size, size) });
    else rows.push({ y, x0: x, x1: x + width, size });
  }
  const [left, right] = [mark.x - 12, mark.x + signatureWidth + 12];
  let [end, before, lines] = [mark.y, mark.y, 0];
  for (const row of rows) {
    if (row.x1 < left || row.x0 > right) continue;
    const gap = before - row.y;
    if (lines >= MOST_LINES || gap > (lines ? Math.max(GAP * row.size, 20) : FIRST_GAP) || row.x1 - row.x0 > 0.62 * pageWidth) break;
    end = row.y - 0.22 * row.size;
    before = row.y;
    lines += 1;
  }
  return end;
}

// Where a stamp goes by itself: against the right edge of the text, its bottom level with where the last
// signature's block ends. The signatures are found by the marks a preview has at each (word.ts).
export async function besideSignature(preview: Uint8Array, stamp: { width: number; ratio: number }, { rightMargin, signatureWidths }: { rightMargin: number; signatureWidths: number[] }): Promise<Pick<PlacedStamp, 'page' | 'x' | 'y'> | null> {
  const pdf = await getDocumentProxy(new Uint8Array(preview));
  try {
    for (let number = pdf.numPages; number >= 1; number--) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const texts = (items as { str?: string; transform: number[]; width: number }[]).flatMap(({ str, transform, width }) => (str ? [{ text: str, x: transform[4], y: transform[5], width, size: Math.hypot(transform[0], transform[1]) }] : []));
      const marks = texts.filter(({ text }) => MARK.test(text));
      if (!marks.length) continue;
      const ends = marks.map((mark) => endOfBlock(texts, mark, (signatureWidths[Number(mark.text.match(/\d+/)![0]) - 1] ?? 48) * MM, width));
      const [wide, tall] = [stamp.width, stamp.width * stamp.ratio];
      const [pageWide, pageTall] = [width / MM, height / MM];
      return {
        page: number,
        x: round(Math.max(wide / 2, pageWide - rightMargin - wide / 2)),
        y: round(Math.min(pageTall - tall / 2, Math.max(tall / 2, pageTall - Math.min(...ends) / MM - tall / 2))),
      };
    }
    return null;
  } finally {
    await pdf.loadingTask.destroy();
  }
}

// Presses a stamp onto a page: over what's there, as ink is, so that words under it can still be read.
export async function press(file: PDFDocument, { image, ratio }: { image: Uint8Array; ratio: number }, { page, x, y, width, angle }: PlacedStamp) {
  const sheet = file.getPage(page - 1);
  const box = sheet.getCropBox();
  const [wide, tall] = [width * MM, width * ratio * MM];
  const turn = (-angle * Math.PI) / 180;
  // pdf-lib turns a picture around its bottom left corner; this finds where that corner ends up
  const [cx, cy] = [box.x + x * MM, box.y + box.height - y * MM];
  sheet.drawImage(await file.embedPng(image), {
    x: cx - (wide / 2) * Math.cos(turn) + (tall / 2) * Math.sin(turn),
    y: cy - (wide / 2) * Math.sin(turn) - (tall / 2) * Math.cos(turn),
    width: wide,
    height: tall,
    rotate: degrees(-angle),
    blendMode: BlendMode.Multiply,
  });
}
