// Turns a picture of a signature (a photo of paper, a scan, or a drawing) into just its ink: nothing
// behind it, cut to size, in one even colour. All of it happens in the browser.

const LARGEST = 1400;
const BLACK = [16, 24, 28];

// the average of each spot's surroundings, `radius` wide, by running sums along rows and then columns
function blurred(values, width, height, radius) {
  const pass = (from, count, length, at) => {
    const to = new Float32Array(from.length);
    for (let line = 0; line < count; line++) {
      let sum = 0;
      for (let i = -radius; i <= radius; i++) sum += from[at(line, Math.min(length - 1, Math.max(0, i)))];
      for (let i = 0; i < length; i++) {
        to[at(line, i)] = sum / (2 * radius + 1);
        sum += from[at(line, Math.min(length - 1, i + radius + 1))] - from[at(line, Math.max(0, i - radius))];
      }
    }
    return to;
  };
  return pass(pass(values, height, width, (y, x) => y * width + x), width, height, (x, y) => y * width + x);
}

// Joined-up pieces of ink that touch the picture's edge are shadows or the paper's edge, and tiny ones
// are specks: both go. In a picture cut close to the signature, though, the signature itself touches the
// edge: that shows by there being nothing nearly as large inside, or by the picture having no paper
// (`cutOut`).
function tidy(alpha, width, height, cutOut) {
  const seen = new Uint8Array(alpha.length);
  const pieces = [];
  for (let start = 0; start < alpha.length; start++) {
    if (seen[start] || alpha[start] < 40) continue;
    const spots = [start];
    let edge = false;
    seen[start] = 1;
    for (let i = 0; i < spots.length; i++) {
      const x = spots[i] % width;
      const y = (spots[i] - x) / width;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) edge = true;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const [nx, ny] = [x + dx, y + dy];
          const next = ny * width + nx;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[next] || alpha[next] < 40) continue;
          seen[next] = 1;
          spots.push(next);
        }
      }
    }
    pieces.push({ spots, edge });
  }
  const most = (some) => some.reduce((largest, { spots }) => Math.max(largest, spots.length), 0);
  const inside = most(pieces.filter(({ edge }) => !edge));
  const close = cutOut || inside < 0.25 * most(pieces);
  const largest = close ? most(pieces) : inside;
  const kept = pieces.filter(({ spots, edge }) => (close || !edge) && spots.length > largest * 0.004);
  const clean = new Uint8ClampedArray(alpha.length);
  for (const { spots } of kept) for (const spot of spots) clean[spot] = alpha[spot];
  return clean;
}

// resolves with a PNG, or null if there is no signature to be found in the picture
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
  const cutOut = seeThrough > 0.3 * width * height;
  // white paper behind it
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  const image = context.getImageData(0, 0, width, height);
  const { data } = image;

  // how much darker each spot is than the paper around it, so that uneven light doesn't matter
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) light[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2];
  const paper = blurred(light, width, height, Math.max(8, Math.round(Math.max(width, height) / 12)));
  const depths = light.map((v, i) => Math.max(0, paper[i] - v));
  const deepest = Float32Array.from(depths).sort()[Math.floor(depths.length * 0.997)];
  if (deepest < 25) return null;
  const rough = new Uint8ClampedArray(light.length);
  for (let i = 0; i < rough.length; i++) rough[i] = ((depths[i] - 0.2 * deepest) / (0.45 * deepest)) * 255;
  const alpha = tidy(rough, width, height, cutOut);

  // coloured ink keeps its colour; anything near grey becomes black
  const sum = [0, 0, 0];
  let count = 0;
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i] < 40) continue;
    const x = i % width;
    const y = (i - x) / width;
    [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    if (alpha[i] < 250) continue;
    count += 1;
    for (let c = 0; c < 3; c++) sum[c] += data[i * 4 + c];
  }
  if (right - left < 20 || bottom - top < 8) return null;
  const average = sum.map((v) => v / Math.max(1, count));
  const ink = Math.max(...average) - Math.min(...average) > 45 ? average : BLACK;
  for (let i = 0; i < alpha.length; i++) data.set([...ink, alpha[i]], i * 4);

  const pad = 4;
  const cut = Object.assign(document.createElement("canvas"), { width: right - left + 1 + 2 * pad, height: bottom - top + 1 + 2 * pad });
  cut.getContext("2d").putImageData(image, pad - left, pad - top, left, top, right - left + 1, bottom - top + 1);
  return new Promise((done) => cut.toBlob(done, "image/png"));
}
