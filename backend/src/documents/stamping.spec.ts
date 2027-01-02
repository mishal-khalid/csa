import { PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream, type PDFPage } from 'pdf-lib';
import { png } from '../../test/png.js';
import { besideSignature, keptStamps, press, settled, type PlacedStamp, type Spot } from './stamping.js';

const MM = 72 / 25.4;
const margins = { rightMargin: 25.4, signatureWidths: [48, 48] };

// an A4 page with a signature's mark at `mark`, and lines of text at [x, y, words]
async function sheet(...pages: { mark?: [number, number][]; lines: [number, number, string][] }[]) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  let n = 0;
  for (const { mark = [], lines } of pages) {
    const page = doc.addPage([595.28, 841.89]);
    for (const [x, y] of mark) page.drawText(`\u00a7${++n}\u00a7`, { x, y, size: 1, font });
    for (const [x, y, words] of lines) page.drawText(words, { x, y, size: 11, font });
  }
  return doc.save();
}
// how far up the page, in points, something this far down it is
const up = (down: number) => 841.89 - down * MM;
const wide = 'A paragraph that runs the whole width of the page, from one margin to the other, as text does.';

describe('the place beside the signature', () => {
  it('is against the right of the text, level with the end of the signature’s block', async () => {
    const at = await besideSignature(await sheet({ mark: [[72, 300]], lines: [[72, 380, wide], [72, 284, 'Jo Smith'], [72, 269, 'Director'], [72, 254, 'An Office'], [72, 200, 'cc: Somebody else']] }), margins);
    expect(at.page).toBe(1);
    expect(at.right).toBeCloseTo(210 - 25.4, 1);
    // no further left than the signature, 48 mm wide
    expect(at.left).toBeCloseTo(72 / MM + 48, 1);
    expect(at).toMatchObject({ tall: 297, pages: 1 });
    expect(up(at.bottom)).toBeCloseTo(254 - 0.22 * 11, 0);
  });

  it('goes by the last signature in the document, and not by text that follows it', async () => {
    const at = await besideSignature(await sheet({ mark: [[72, 300]], lines: [[72, 284, 'Jo Smith']] }, { mark: [[72, 600]], lines: [[72, 584, 'Sam Lee'], [72, 566, wide]] }, { lines: [[72, 700, 'Appendix']] }), margins);
    expect(at.page).toBe(2);
    expect(up(at.bottom)).toBeCloseTo(584 - 0.22 * 11, 0);
  });

  it('takes the lower of two people who sign side by side', async () => {
    const at = await besideSignature(await sheet({ mark: [[72, 300], [320, 300]], lines: [[72, 284, 'Jo Smith'], [320, 284, 'Sam Lee'], [320, 269, 'Secretary']] }), margins);
    expect(up(at.bottom)).toBeCloseTo(269 - 0.22 * 11, 0);
  });

  it('is the foot of the last page when nothing marks a signature', async () => {
    const at = await besideSignature(await sheet({ lines: [[72, 300, 'Nobody signs']] }, { lines: [[72, 700, 'Here either']] }), margins);
    expect(at).toMatchObject({ page: 2, bottom: expect.closeTo(297 - 25.4, 0) });
  });
});

describe('where stamps go by themselves', () => {
  const spot: Spot = { page: 2, right: 184.6, bottom: 200, left: 75, tall: 297, pages: 3 };
  const stamp = (id: string, extra: Partial<PlacedStamp> = {}): PlacedStamp => ({ id, stampId: id, auto: true, page: 0, x: 0, y: 0, width: 38, angle: 0, ...extra });
  const round = () => 1;
  const at = (stamps: PlacedStamp[]) => stamps.map(({ page, x, y }) => [page, x, y]);

  it('stand side by side from the right, then in a row above, clear of the signature', () => {
    expect(at(settled(['a', 'b', 'c'].map((id) => stamp(id)), spot, null, round))).toEqual([[2, 165.6, 181], [2, 123.6, 181], [2, 165.6, 139]]);
  });

  it('keep clear of one that was put there by hand, which stays', () => {
    const [byHand, added] = settled([stamp('a', { auto: false, page: 2, x: 160, y: 185 }), stamp('b')], spot, spot, round);
    expect(byHand).toMatchObject({ auto: false, x: 160, y: 185 });
    expect(added).toMatchObject({ page: 2, x: 118, y: 181 });
  });

  it('move along with the signature, and no others do', () => {
    const before = settled([stamp('a'), stamp('b'), stamp('c', { auto: false, page: 3, x: 50, y: 60 })], spot, null, round);
    const after = settled(before, { ...spot, page: 1, bottom: 220, pages: 2 }, spot, round);
    expect(at(after)).toEqual([[1, 165.6, 201], [1, 123.6, 201], [2, 50, 60]]);
    // one that leaves the corner leaves the others where they were
    const moved = before.map((one) => (one.id === 'a' ? { ...one, auto: false, x: 40, y: 40 } : one));
    expect(at(settled(moved, spot, spot, round))[1]).toEqual(at(before)[1]);
  });

  it('stay on the page, however low the signature is and however many there are', () => {
    const many = settled(Array.from({ length: 30 }, (_, i) => stamp(`s${i}`)), { ...spot, bottom: 20 }, null, round);
    for (const { x, y } of many) expect(x >= 19 && y >= 19 && y <= 278).toBe(true);
    expect(settled([stamp('a')], { ...spot, bottom: 300 }, null, round)[0].y).toBe(278);
  });

  it('are read from a draft made when it could only have one', () => {
    const { id: _, ...old } = { ...stamp('x'), stampId: '3f0c7d52-7a53-4c5e-9d39-0d1a5a2b6c11' };
    expect(keptStamps(old)).toEqual([{ ...old, id: old.stampId }]);
    expect(keptStamps(null)).toEqual([]);
    expect(keptStamps(keptStamps(old))).toEqual(keptStamps(old));
  });
});

// where the corners of a picture end up on a page, from the matrices it's drawn with
function cornersOf(page: PDFPage) {
  const streams = page.node.normalizedEntries().Contents!.asArray().map((ref) => page.doc.context.lookup(ref) as PDFRawStream);
  const words = streams.map((stream) => ('getUnencodedContents' in stream ? Buffer.from((stream as never as { getUnencodedContents(): Uint8Array }).getUnencodedContents()).toString() : Buffer.from(decodePDFRawStream(stream).decode()).toString())).join('\n');
  let m = [1, 0, 0, 1, 0, 0];
  for (const [, numbers] of words.matchAll(/((?:-?[\d.]+(?:e-?\d+)? ){6})cm/g)) {
    const [a, b, c, d, e, f] = numbers.trim().split(' ').map(Number);
    m = [a * m[0] + b * m[2], a * m[1] + b * m[3], c * m[0] + d * m[2], c * m[1] + d * m[3], e * m[0] + f * m[2] + m[4], e * m[1] + f * m[3] + m[5]];
  }
  return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]]);
}

describe('pressing a stamp on', () => {
  it.each([0, 30, -90, 145])('keeps its middle where it was put, turned by %i°', async (angle) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595.28, 841.89]);
    press(doc, { image: await doc.embedPng(png(300, 150)), ratio: 0.5 }, { page: 1, x: 120, y: 200, width: 40, angle });
    expect(page.node.Resources()?.get(PDFName.of('ExtGState'))).toBeDefined();
    const corners = cornersOf(page);
    const middle = [0, 1].map((i) => corners.reduce((sum, corner) => sum + corner[i], 0) / 4);
    expect(middle[0]).toBeCloseTo(120 * MM, 1);
    expect(middle[1]).toBeCloseTo(841.89 - 200 * MM, 1);
    // clockwise on the page: its bottom edge goes down to the right for a small turn
    const turned = (Math.atan2(corners[1][1] - corners[0][1], corners[1][0] - corners[0][0]) * 180) / Math.PI;
    expect(Math.cos(((turned + angle) * Math.PI) / 180)).toBeCloseTo(1, 4);
    expect(Math.hypot(corners[1][0] - corners[0][0], corners[1][1] - corners[0][1])).toBeCloseTo(40 * MM, 1);
  });
});
