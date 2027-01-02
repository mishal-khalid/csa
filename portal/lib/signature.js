// Turns a picture of a signature (a photo of paper, a scan, a drawing, or a piece of a signed page) into
// just its ink: nothing behind it, cut to size, in one even colour. All of it happens in the browser.
import { findInk } from "./ink";

const LARGEST = 1400;
const BLACK = [16, 24, 28];

// The signature in a picture, or null if there is none. `signature` is how much of its ink is in each spot
// (0 to 255), `all` is the same for everything in the picture, and `printed` says whether ruled lines or
// letters were behind it.
export async function inkOf(file) {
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
  const scale = Math.min(1, LARGEST / Math.max(picture.naturalWidth, picture.naturalHeight)) || 1;
  const width = Math.max(1, Math.round((picture.naturalWidth || 1000) * scale));
  const height = Math.max(1, Math.round((picture.naturalHeight || 400) * scale));
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(picture, 0, 0, width, height);
  const seeThrough = context.getImageData(0, 0, width, height).data.reduce((count, v, i) => count + (i % 4 === 3 && v < 20 ? 1 : 0), 0);
  // white paper behind it
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);

  const found = findInk(context.getImageData(0, 0, width, height), seeThrough > 0.3 * width * height);
  if (!found) return null;
  const { all, signature, printed, average } = found;
  // coloured ink keeps its colour; anything near grey becomes black
  const colour = Math.max(...average) - Math.min(...average) > 45 ? average.map(Math.round) : BLACK;
  const ink = { width, height, all, signature, printed, colour };
  return edgesOf(ink) && ink;
}

// where the signature is in its picture, or null if there's too little of it to be one
export function edgesOf({ width, height, signature }) {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let i = 0; i < signature.length; i++) {
    if (signature[i] < 40) continue;
    const x = i % width;
    const y = (i - x) / width;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  }
  return right - left < 20 || bottom - top < 8 ? null : { left, top, right, bottom };
}

// the signature as a PNG, cut to its own edges, or null if there's nothing left of it
export async function pngOf(ink) {
  const edges = edgesOf(ink);
  if (!edges) return null;
  const pad = 4;
  const [wide, tall] = [edges.right - edges.left + 1, edges.bottom - edges.top + 1];
  const cut = Object.assign(document.createElement("canvas"), { width: wide + 2 * pad, height: tall + 2 * pad });
  const image = new ImageData(wide, tall);
  for (let y = 0; y < tall; y++) {
    for (let x = 0; x < wide; x++) image.data.set([...ink.colour, ink.signature[(y + edges.top) * ink.width + x + edges.left]], (y * wide + x) * 4);
  }
  cut.getContext("2d").putImageData(image, pad, pad);
  return new Promise((done) => cut.toBlob(done, "image/png"));
}
