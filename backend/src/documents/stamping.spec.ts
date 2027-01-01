import { PDFDocument, PDFName, PDFRawStream, StandardFonts, decodePDFRawStream, type PDFPage } from 'pdf-lib';
import { png } from '../../test/png.js';
import { besideSignature, press } from './stamping.js';

const MM = 72 / 25.4;
const stamp = { width: 40, ratio: 1 };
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
// how far up the page, in points, the bottom of the stamp is
const bottomOf = (y: number) => 841.89 - (y + stamp.width / 2) * MM;
const wide = 'A paragraph that runs the whole width of the page, from one margin to the other, as text does.';

describe('where a stamp goes by itself', () => {
  it('is against the right of the text, level with the end of the signature’s block', async () => {
    const at = await besideSignature(await sheet({ mark: [[72, 300]], lines: [[72, 380, wide], [72, 284, 'Jo Smith'], [72, 269, 'Director'], [72, 254, 'An Office'], [72, 200, 'cc: Somebody else']] }), stamp, margins);
    expect(at!.page).toBe(1);
    expect(at!.x).toBeCloseTo(210 - 25.4 - 20, 1);
    expect(bottomOf(at!.y)).toBeCloseTo(254 - 0.22 * 11, 0);
  });

  it('goes by the last signature in the document, and not by text that follows it', async () => {
    const at = await besideSignature(await sheet({ mark: [[72, 300]], lines: [[72, 284, 'Jo Smith']] }, { mark: [[72, 600]], lines: [[72, 584, 'Sam Lee'], [72, 566, wide]] }, { lines: [[72, 700, 'Appendix']] }), stamp, margins);
    expect(at!.page).toBe(2);
    expect(bottomOf(at!.y)).toBeCloseTo(584 - 0.22 * 11, 0);
  });

  it('takes the lower of two people who sign side by side', async () => {
    const at = await besideSignature(await sheet({ mark: [[72, 300], [320, 300]], lines: [[72, 284, 'Jo Smith'], [320, 284, 'Sam Lee'], [320, 269, 'Secretary']] }), stamp, margins);
    expect(bottomOf(at!.y)).toBeCloseTo(269 - 0.22 * 11, 0);
  });

  it('stays on the page when a signature is right at its foot', async () => {
    const at = await besideSignature(await sheet({ mark: [[72, 20]], lines: [[72, 8, 'Jo Smith']] }), stamp, margins);
    expect(bottomOf(at!.y)).toBeGreaterThanOrEqual(-0.01);
    expect(await besideSignature(await sheet({ lines: [[72, 300, 'Nobody signs']] }), stamp, margins)).toBeNull();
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
    await press(doc, { image: png(300, 150), ratio: 0.5 }, { stampId: '', auto: false, page: 1, x: 120, y: 200, width: 40, angle });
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
