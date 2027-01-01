// Gets a picture of a stamp ready: cut to its own edges, no larger than it needs to be in print, with its
// colours as they are. White behind it is fine: a stamp is pressed on like ink, so white doesn't show.

const LARGEST = 1200;

// resolves with a PNG, or null if there's nothing in the picture
export async function stampOf(file) {
  const picture = new Image();
  const address = URL.createObjectURL(file);
  try {
    picture.src = address;
    await picture.decode();
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(address);
  }
  // a drawing (SVG) may not say how large it is
  const [naturalWidth, naturalHeight] = [picture.naturalWidth || 1200, picture.naturalHeight || 1200];
  const first = Math.min(1, 2400 / Math.max(naturalWidth, naturalHeight));
  const [width, height] = [Math.round(naturalWidth * first), Math.round(naturalHeight * first)];
  const whole = Object.assign(document.createElement("canvas"), { width, height });
  const context = whole.getContext("2d", { willReadFrequently: true });
  context.drawImage(picture, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let i = 0; i < width * height; i++) {
    const at = i * 4;
    if (data[at + 3] < 16 || (data[at] > 246 && data[at + 1] > 246 && data[at + 2] > 246)) continue;
    const x = i % width;
    const y = (i - x) / width;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  const [wide, tall] = [right - left + 1, bottom - top + 1];
  if (wide < 40 || tall < 40) return null;
  const scale = Math.min(1, LARGEST / Math.max(wide, tall));
  const cut = Object.assign(document.createElement("canvas"), { width: Math.max(100, Math.round(wide * scale)), height: Math.max(100, Math.round(tall * scale)) });
  const to = cut.getContext("2d");
  to.imageSmoothingQuality = "high";
  to.drawImage(whole, left, top, wide, tall, 0, 0, cut.width, cut.height);
  return new Promise((done) => cut.toBlob(done, "image/png"));
}
