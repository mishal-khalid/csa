// Where stamps go on a document, and pressing them on. Everything is measured in millimetres from the
// page's top left corner to the middle of the stamp, with the angle in degrees clockwise, so that the
// signing screen and the finished PDF put it in exactly the same place.

import { BlendMode, degrees, type PDFDocument, type PDFImage } from 'pdf-lib';
import { getDocumentProxy } from 'unpdf';
import { z } from 'zod';

const MM = 72 / 25.4;
export const round = (value: number) => Math.round(value * 100) / 100;

export const placedStamp = z
  .object({
    // tells it from the document's other stamps, which can be of the same one in the library
    id: z.string().min(1).max(60),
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
export const placedStamps = z
  .array(placedStamp)
  .max(100)
  .refine((stamps) => new Set(stamps.map(({ id }) => id)).size === stamps.length);

// a draft's stamps, as they were kept; one from when a document could only have one is that one alone
export function keptStamps(kept: unknown): PlacedStamp[] {
  const list = Array.isArray(kept) ? kept : kept ? [{ id: (kept as PlacedStamp).stampId, ...(kept as object) }] : [];
  return placedStamps.catch([]).parse(list);
}

// The place beside the signature, in millimetres on its page: stamps go up against `right`, standing on
// `bottom`, and no further left than `left`, where a signature is.
export interface Spot {
  page: number;
  right: number;
  bottom: number;
  left: number;
  // how tall that page is, and how many there are
  tall: number;
  pages: number;
}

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

// The place beside the signature: against the right edge of the text, level with where the last signature's
// block ends. The signatures are found by the marks a preview has at each (word.ts); without any, it's the
// foot of the last page.
export async function besideSignature(preview: Uint8Array, { rightMargin, signatureWidths }: { rightMargin: number; signatureWidths: number[] }): Promise<Spot> {
  const pdf = await getDocumentProxy(new Uint8Array(preview));
  try {
    for (let number = pdf.numPages; number >= 1; number--) {
      const page = await pdf.getPage(number);
      const { width, height } = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      const texts = (items as { str?: string; transform: number[]; width: number }[]).flatMap(({ str, transform, width }) => (str ? [{ text: str, x: transform[4], y: transform[5], width, size: Math.hypot(transform[0], transform[1]) }] : []));
      const marks = texts.filter(({ text }) => MARK.test(text)).map((mark) => ({ ...mark, wide: (signatureWidths[Number(mark.text.match(/\d+/)![0]) - 1] ?? 48) * MM }));
      if (!marks.length) continue;
      const ends = marks.map((mark) => endOfBlock(texts, mark, mark.wide, width));
      return {
        page: number,
        right: round(width / MM - rightMargin),
        bottom: round((height - Math.min(...ends)) / MM),
        left: round(Math.max(rightMargin, ...marks.filter(({ x }) => x < width / 2).map(({ x, wide }) => (x + wide) / MM))),
        tall: round(height / MM),
        pages: pdf.numPages,
      };
    }
    const { width, height } = (await pdf.getPage(pdf.numPages)).getViewport({ scale: 1 });
    return { page: pdf.numPages, right: round(width / MM - rightMargin), bottom: round(height / MM - rightMargin), left: rightMargin, tall: round(height / MM), pages: pdf.numPages };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
// between two stamps side by side
const BETWEEN = 4;
const boxOf = ({ x, y, width }: PlacedStamp, ratio: number): Box => ({ left: x - width / 2, right: x + width / 2, top: y - (width * ratio) / 2, bottom: y + (width * ratio) / 2 });

// The first free room for a stamp beside the signature, clear of the others there: along to the left as far
// as the signature, and then above.
function roomFor(wide: number, tall: number, spot: Spot, others: Box[]): Box {
  const at = (right: number, bottom: number): Box => ({ left: right - wide, right, top: bottom - tall, bottom });
  const corner = at(Math.max(wide, spot.right), Math.min(spot.tall, Math.max(tall, spot.bottom)));
  let box = corner;
  while (box.top >= 0) {
    const row: Box[] = [];
    for (;;) {
      const inTheWay = others.find((one) => one.left < box.right && one.right > box.left && one.top < box.bottom && one.bottom > box.top);
      if (!inTheWay) return box;
      row.push(inTheWay);
      const next = at(inTheWay.left - BETWEEN, box.bottom);
      if (next.left < spot.left) break;
      box = next;
    }
    box = at(corner.right, Math.min(...row.map(({ top }) => top)) - BETWEEN);
  }
  return corner;
}

// Gives every stamp that's still to have a place one, and moves those the portal placed along with the
// signature, if it has moved since (`before`). Those placed by hand stay where they are.
export function settled(stamps: PlacedStamp[], spot: Spot, before: Spot | null, ratioOf: (stampId: string) => number): PlacedStamp[] {
  const moved = stamps.map((stamp) => {
    // the page it was put on may be gone
    if (!stamp.auto) return { ...stamp, page: Math.min(stamp.page, spot.pages) };
    if (!stamp.page || !before) return { ...stamp, page: 0 };
    const half = (stamp.width * ratioOf(stamp.stampId)) / 2;
    return { ...stamp, page: spot.page, x: round(stamp.x + spot.right - before.right), y: round(Math.max(half, Math.min(spot.tall - half, stamp.y + spot.bottom - before.bottom))) };
  });
  for (const [i, stamp] of moved.entries()) {
    if (stamp.page) continue;
    const others = moved.filter(({ page }) => page === spot.page).map((one) => boxOf(one, ratioOf(one.stampId)));
    const room = roomFor(stamp.width, stamp.width * ratioOf(stamp.stampId), spot, others);
    moved[i] = { ...stamp, page: spot.page, x: round((room.left + room.right) / 2), y: round((room.top + room.bottom) / 2) };
  }
  return moved;
}

// Presses a stamp onto a page: over what's there, as ink is, so that words under it can still be read.
export function press(file: PDFDocument, { image, ratio }: { image: PDFImage; ratio: number }, { page, x, y, width, angle }: Omit<PlacedStamp, 'id' | 'stampId' | 'auto'>) {
  const sheet = file.getPage(page - 1);
  const box = sheet.getCropBox();
  const [wide, tall] = [width * MM, width * ratio * MM];
  const turn = (-angle * Math.PI) / 180;
  // pdf-lib turns a picture around its bottom left corner; this finds where that corner ends up
  const [cx, cy] = [box.x + x * MM, box.y + box.height - y * MM];
  sheet.drawImage(image, {
    x: cx - (wide / 2) * Math.cos(turn) + (tall / 2) * Math.sin(turn),
    y: cy - (wide / 2) * Math.sin(turn) - (tall / 2) * Math.cos(turn),
    width: wide,
    height: tall,
    rotate: degrees(-angle),
    blendMode: BlendMode.Multiply,
  });
}
