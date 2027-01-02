// Finds a signature in a picture, and lifts it off whatever is printed behind it: ruled lines, table
// borders and typed words. All by fixed steps over the pixels, so a picture always gives the same result.
//
// 1. Ink is what's darker than the paper around it, so uneven light doesn't matter.
// 2. A ruled line is straight to within a pixel and even in thickness; a pen never is. Each is taken out,
//    and the strokes that cross it are joined up again.
// 3. Typed words show themselves by their letters standing in a row. Letters apart from the signature go.
// 4. Where letters touch the signature, its strokes are followed along their middles. At a crossing, a
//    stroke goes on in the direction it was going: what belongs to a stroke that leaves the row of letters
//    is the signature's, and what never leaves it is a letter's.

const FAINT = 40;
const SOLID = 128;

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

const median = (values) => (values.length ? [...values].sort((a, b) => a - b)[values.length >> 1] : 0);
const AROUND = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

// joined-up pieces of ink, each with its spots and how far it reaches
function piecesOf(ink, width, height) {
  const seen = new Uint8Array(ink.length);
  const pieces = [];
  for (let start = 0; start < ink.length; start++) {
    if (seen[start] || !ink[start]) continue;
    const spots = [start];
    let [left, top, right, bottom] = [width, height, 0, 0];
    seen[start] = 1;
    for (let i = 0; i < spots.length; i++) {
      const x = spots[i] % width;
      const y = (spots[i] - x) / width;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
      for (const [dx, dy] of AROUND) {
        const [nx, ny] = [x + dx, y + dy];
        const next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || seen[next] || !ink[next]) continue;
        seen[next] = 1;
        spots.push(next);
      }
    }
    pieces.push({ spots, left, top, right, bottom, wide: right - left + 1, tall: bottom - top + 1, edge: left === 0 || top === 0 || right === width - 1 || bottom === height - 1 });
  }
  return pieces;
}

// how thick the pen's strokes are, as a rule: the shorter way across, over a sample of the ink
function strokeWidth(ink, width, height) {
  const across = [];
  for (let i = 0; i < ink.length; i += 7) {
    if (!ink[i]) continue;
    const x = i % width;
    const y = (i - x) / width;
    let [a, b, c, d] = [x, x, y, y];
    while (a > 0 && ink[y * width + a - 1]) a--;
    while (b < width - 1 && ink[y * width + b + 1]) b++;
    while (c > 0 && ink[(c - 1) * width + x]) c--;
    while (d < height - 1 && ink[(d + 1) * width + x]) d++;
    across.push(Math.min(b - a, d - c) + 1);
  }
  return Math.max(2, median(across));
}

// ---- ruled lines ----

// The straight, even lines that run across most of the picture, as { slope, from, thick }: at x, its middle
// is from + slope·x. `at(x, y)` is whether there's ink, so that upright ones are found the same way.
function rulesIn(at, width, height) {
  const candidates = [];
  for (let slope = -0.03; slope <= 0.0301; slope += 0.0025) {
    for (let from = 0; from < height; from++) {
      let count = 0;
      for (let x = 0; x < width; x += 2) if (at(x, Math.round(from + slope * x))) count += 2;
      if (count > 0.5 * width) candidates.push({ slope, from, count });
    }
  }
  candidates.sort((a, b) => b.count - a.count);
  const rules = [];
  const tried = [];
  for (const { slope, from } of candidates) {
    const mid = from + (slope * width) / 2;
    if (tried.some((one) => Math.abs(one - mid) < 6)) continue;
    tried.push(mid);
    if (tried.length > 24) break;
    // its edges, column by column
    const found = [];
    for (let x = 0; x < width; x++) {
      let y = Math.round(from + slope * x);
      if (!at(x, y)) y = at(x, y - 1) ? y - 1 : at(x, y + 1) ? y + 1 : -1;
      if (y < 0) continue;
      let [top, bottom] = [y, y];
      while (top > 0 && at(x, top - 1) && y - top < 60) top--;
      while (bottom < height - 1 && at(x, bottom + 1) && bottom - y < 60) bottom++;
      found.push({ x, middle: (top + bottom) / 2, thick: bottom - top + 1 });
    }
    const thick = median(found.map((one) => one.thick));
    let inside = found.filter((one) => Math.abs(one.thick - thick) <= Math.max(1.5, 0.3 * thick));
    let line = null;
    let off = Infinity;
    for (let round = 0; round < 3 && inside.length > 20; round++) {
      const n = inside.length;
      const mx = inside.reduce((sum, { x }) => sum + x, 0) / n;
      const my = inside.reduce((sum, { middle }) => sum + middle, 0) / n;
      const slant = inside.reduce((sum, { x, middle }) => sum + (x - mx) * (middle - my), 0) / inside.reduce((sum, { x }) => sum + (x - mx) ** 2, 1e-9);
      line = { slope: slant, from: my - slant * mx, thick };
      off = Math.sqrt(inside.reduce((sum, { x, middle }) => sum + (middle - line.from - slant * x) ** 2, 0) / n);
      inside = inside.filter(({ x, middle }) => Math.abs(middle - line.from - slant * x) < Math.max(1.5, 2.5 * off));
    }
    const reach = inside.length ? inside.at(-1).x - inside[0].x + 1 : 0;
    const atEdges = inside.length && (inside[0].x < 4 || inside.at(-1).x > width - 5);
    // a pen stroke this long wanders by several pixels, and swells and thins
    if (line && off < 0.8 && inside.length > 0.4 * width && reach > (atEdges ? 0.5 : 0.7) * width && thick < 0.05 * Math.max(width, height)) rules.push({ ...line, start: inside[0].x, end: inside.at(-1).x });
  }
  return rules;
}

// Takes a ruled line out of the ink, and joins up each stroke that goes in on one side and comes out on the
// other, even where a faint line was printed over the pen. `put(x, y, 1)` puts ink in a spot, and 0 takes it out.
function takeOutRule(rule, at, put, width, height, pen) {
  const half = rule.thick / 2 + 1.6;
  const top = (x) => Math.floor(rule.from + rule.slope * x - half);
  const bottom = (x) => Math.ceil(rule.from + rule.slope * x + half);
  const [start, end] = [rule.start < 12 ? 0 : rule.start, rule.end > width - 13 ? width - 1 : rule.end];
  const side = (edge, by) => {
    const parts = [];
    for (let x = start; x <= end; x++) {
      const y = edge(x) + by;
      if (y < 0 || y >= height || !at(x, y)) continue;
      const last = parts.at(-1);
      if (last && x - last.b <= 2) last.b = x;
      else parts.push({ a: x, b: x });
    }
    return parts.filter(({ a, b }) => b - a >= 1);
  };
  const over = side(top, -1);
  const under = side(bottom, 1);
  const deep = 2 * half + 2;
  const joins = [];
  for (const one of over) {
    for (const two of under) {
      // a flatter stroke is wider where it meets the line, and comes out further along
      const wide = Math.max(one.b - one.a, two.b - two.a) + 1;
      const shift = Math.abs(one.a + one.b - two.a - two.b) / 2;
      const most = deep * Math.max(0.7, wide / pen) + 0.5 * pen;
      if (shift <= most) joins.push({ one, two, shift: shift / most });
    }
  }
  joins.sort((a, b) => a.shift - b.shift);
  const used = new Set();
  const kept = joins.filter(({ one, two }) => {
    // one way through for each end, and a second only for an end that has none yet
    if (used.has(one) && used.has(two)) return false;
    used.add(one);
    used.add(two);
    return true;
  });
  for (let x = start; x <= end; x++) {
    for (let y = Math.max(0, top(x)); y <= Math.min(height - 1, bottom(x)); y++) {
      const down = (y - top(x) + 1) / deep;
      const crossed = kept.some(({ one, two }) => x >= one.a + (two.a - one.a) * down - 0.5 && x <= one.b + (two.b - one.b) * down + 0.5);
      if (crossed !== at(x, y)) put(x, y, crossed ? 1 : 0);
    }
  }
}

// ---- typed words ----

// Rows of letters: at least three standing on one line, of like height and close together. Once there's one,
// two are enough for another in the same type, however far apart: the signature may be over the rest. Each
// row is the space its letters can take up, tails and all.
function rowsOf(pieces, main, height) {
  const letters = pieces.filter((one) => one !== main && one.tall >= 9 && one.tall < 0.3 * height && one.wide < 2.6 * one.tall && one.wide > 2);
  const rows = [];
  const free = new Set(letters);
  const add = (near) => {
    near.forEach((one) => free.delete(one));
    const tall = Math.max(...near.map((one) => one.tall));
    const base = median(near.map((one) => one.bottom));
    near.sort((a, b) => a.left - b.left);
    rows.push({ top: base - tall, base, bottom: base + 0.32 * tall, tall, left: near[0].left - 4 * tall, right: Infinity, heights: near.map((one) => one.tall) });
  };
  for (const first of [...letters].sort((a, b) => b.tall - a.tall)) {
    if (!free.has(first)) continue;
    const row = letters.filter((one) => free.has(one) && Math.abs(one.bottom - first.bottom) <= Math.max(2, 0.09 * first.tall) && one.tall > 0.5 * first.tall).sort((a, b) => a.left - b.left);
    // the ones that follow on from each other, allowing for a few hidden under the signature
    const near = row.filter((one) => row.some((two) => two !== one && Math.max(one.left - two.right, two.left - one.right) < 2.2 * first.tall));
    if (near.length < 3) continue;
    add(near);
  }
  // the heights letters have here, and others standing on one line that have them too
  const heights = rows.flatMap((row) => row.heights);
  const known = (one) => heights.filter((tall) => Math.abs(tall - one.tall) <= Math.max(1, 0.05 * tall)).length >= 2;
  for (const first of [...letters].sort((a, b) => b.tall - a.tall)) {
    if (!free.has(first) || !known(first)) continue;
    const row = letters.filter((one) => free.has(one) && known(one) && Math.abs(one.bottom - first.bottom) <= Math.max(2, 0.05 * first.tall));
    if (row.length >= 2) add(row);
  }
  return rows;
}
const rowAt = (rows, x, y, by = 0) => rows.findIndex((row) => y >= row.top - 2 - by && y <= row.bottom + 2 + by && x >= row.left && x <= row.right);
const inRow = (rows, x, y, by = 0) => rowAt(rows, x, y, by) >= 0;

// how far each spot of ink is from the paper
function depthsOf(ink, width, height) {
  const far = new Float32Array(ink.length);
  for (let i = 0; i < ink.length; i++) far[i] = ink[i] ? 1e6 : 0;
  const near = (i, j, by) => {
    if (far[j] + by < far[i]) far[i] = far[j] + by;
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!far[i]) continue;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) far[i] = 1;
      if (x > 0) near(i, i - 1, 1);
      if (y > 0) near(i, i - width, 1);
      if (x > 0 && y > 0) near(i, i - width - 1, 1.414);
      if (x < width - 1 && y > 0) near(i, i - width + 1, 1.414);
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (!far[i]) continue;
      if (x < width - 1) near(i, i + 1, 1);
      if (y < height - 1) near(i, i + width, 1);
      if (x < width - 1 && y < height - 1) near(i, i + width + 1, 1.414);
      if (x > 0 && y < height - 1) near(i, i + width - 1, 1.414);
    }
  }
  return far;
}

// the middles of the strokes, one spot wide (Zhang and Suen's thinning)
function thinned(ink, width, height) {
  const thin = Uint8Array.from(ink);
  let edge = [];
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) if (thin[y * width + x]) edge.push(y * width + x);
  for (let y = 0; y < height; y++) thin[y * width] = thin[y * width + width - 1] = 0;
  for (let x = 0; x < width; x++) thin[x] = thin[(height - 1) * width + x] = 0;
  for (let changed = true; changed; ) {
    changed = false;
    for (const odd of [0, 1]) {
      const gone = [];
      for (const i of edge) {
        const [n, ne, e, se, s, sw, w, nw] = [thin[i - width], thin[i - width + 1], thin[i + 1], thin[i + width + 1], thin[i + width], thin[i + width - 1], thin[i - 1], thin[i - width - 1]];
        const count = n + ne + e + se + s + sw + w + nw;
        if (count < 2 || count > 6) continue;
        const turns = (!n && ne) + (!ne && e) + (!e && se) + (!se && s) + (!s && sw) + (!sw && w) + (!w && nw) + (!nw && n);
        if (turns !== 1) continue;
        if (odd ? (n && e && w) || (n && s && w) : (n && e && s) || (e && s && w)) continue;
        gone.push(i);
      }
      for (const i of gone) thin[i] = 0;
      if (gone.length) {
        changed = true;
        edge = edge.filter((i) => thin[i]);
      }
    }
  }
  // the corners of its steps go too: a spot whose neighbours touch each other without it isn't needed
  const ring = AROUND.map(([dx, dy]) => dy * width + dx);
  for (const i of edge) {
    const near = AROUND.filter((_, k) => thin[i + ring[k]]);
    if (near.length < 2) continue;
    const joined = [near[0]];
    for (let k = 0; k < joined.length; k++) for (const one of near) if (!joined.includes(one) && Math.abs(one[0] - joined[k][0]) <= 1 && Math.abs(one[1] - joined[k][1]) <= 1) joined.push(one);
    if (joined.length === near.length) thin[i] = 0;
  }
  return thin;
}

// The strokes' middles as pieces of line between places where they meet: { points, ends: [meeting, meeting] }
function linesOf(thin, width, height) {
  const around = (i) => AROUND.map(([dx, dy]) => i + dy * width + dx).filter((j) => j >= 0 && j < thin.length && thin[j]);
  const meet = new Int32Array(thin.length).fill(-1);
  const meetings = [];
  for (let i = 0; i < thin.length; i++) {
    if (!thin[i] || meet[i] >= 0) continue;
    const isMeeting = (j) => around(j).length !== 2;
    if (!isMeeting(i)) continue;
    const spots = [i];
    meet[i] = meetings.length;
    for (let k = 0; k < spots.length; k++) for (const j of around(spots[k])) if (meet[j] < 0 && isMeeting(j)) spots.push(((meet[j] = meetings.length), j));
    meetings.push(spots);
  }
  const done = new Uint8Array(thin.length);
  const lines = [];
  const follow = (from, first) => {
    const points = [];
    let [before, now] = [from, first];
    while (meet[now] < 0 && !done[now]) {
      done[now] = 1;
      points.push(now);
      const next = around(now).filter((j) => j !== before && !done[j]);
      const onto = next.find((j) => meet[j] >= 0) ?? next[0];
      if (onto === undefined) break;
      [before, now] = [now, onto];
    }
    return { points, to: meet[now] >= 0 ? meet[now] : -1 };
  };
  meetings.forEach((spots, m) => {
    for (const i of spots) {
      for (const j of around(i)) {
        if (meet[j] >= 0 || done[j]) continue;
        const { points, to } = follow(i, j);
        if (points.length) lines.push({ points, ends: [m, to] });
      }
    }
  });
  // rings that meet nothing
  for (let i = 0; i < thin.length; i++) if (thin[i] && meet[i] < 0 && !done[i]) lines.push({ points: follow(-1, i).points, ends: [-1, -1] });
  return { lines, meetings };
}

// The part of a piece of ink that's the signature's, where it runs through rows of letters.
function untangled(piece, rows, width, height) {
  const pad = 3;
  const [ox, oy] = [piece.left - pad, piece.top - pad];
  const [w, h] = [piece.wide + 2 * pad, piece.tall + 2 * pad];
  const ink = new Uint8Array(w * h);
  for (const spot of piece.spots) ink[(Math.floor(spot / width) - oy) * w + (spot % width) - ox] = 1;
  const depth = depthsOf(ink, w, h);
  const { lines, meetings } = linesOf(thinned(ink, w, h), w, h);
  const xy = (i) => [i % w, Math.floor(i / w)];
  const inside = (i, by = 0) => inRow(rows, (i % w) + ox, Math.floor(i / w) + oy, by);

  // meetings joined by a line shorter than the strokes are thick are one crossing
  const group = meetings.map((_, i) => i);
  const root = (i) => (group[i] === i ? i : (group[i] = root(group[i])));
  const degree = meetings.map(() => 0);
  for (const { ends } of lines) for (const end of ends) if (end >= 0) degree[end] += 1;
  const real = lines.filter((line) => {
    const [a, b] = line.ends;
    const thick = Math.max(...line.points.map((i) => depth[i]), 1);
    const at = (m) => Math.max(...meetings[m].map((i) => depth[i]));
    // a stub that thinning left on the side of a stroke
    if (a >= 0 && b >= 0 && (degree[a] === 1) !== (degree[b] === 1) && line.points.length < 1.3 * at(degree[a] === 1 ? b : a)) return false;
    if (a >= 0 && b >= 0 && a !== b && degree[a] > 1 && degree[b] > 1 && line.points.length < 1.5 * thick) {
      group[root(a)] = root(b);
      return false;
    }
    return true;
  });

  // each line's end at a crossing, with the way it's going as it leaves
  const crossings = new Map();
  real.forEach((line, l) => {
    line.ends.forEach((end, e) => {
      if (end < 0) return;
      const points = e ? [...line.points].reverse() : line.points;
      const thick = median(points.slice(0, 40).map((i) => depth[i]));
      const [near, far] = [points[Math.min(points.length - 1, Math.round(0.8 * thick))], points[Math.min(points.length - 1, Math.round(0.8 * thick + 18))]];
      const [[x1, y1], [x2, y2]] = [xy(near), xy(far)];
      const size = Math.hypot(x2 - x1, y2 - y1) || 1;
      const key = root(end);
      crossings.set(key, [...(crossings.get(key) ?? []), { l, e, at: points[0], x: (x2 - x1) / size, y: (y2 - y1) / size, thick, short: points.length < 6 }]);
    });
  });
  // how far a stroke would have to turn to go from one end to the other: in direction, and on the way there
  const angle = (x1, y1, x2, y2) => Math.acos(Math.max(-1, Math.min(1, x1 * x2 + y1 * y2)));
  const bend = (a, b) => {
    const [[x1, y1], [x2, y2]] = [xy(a.at), xy(b.at)];
    const far = Math.hypot(x2 - x1, y2 - y1);
    const turn = angle(-a.x, -a.y, b.x, b.y);
    if (far < 1.2 * Math.max(a.thick, b.thick)) return turn;
    const [ux, uy] = [(x2 - x1) / far, (y2 - y1) / far];
    return Math.max(turn, 1.2 * angle(-a.x, -a.y, ux, uy), 1.2 * angle(b.x, b.y, ux, uy));
  };
  // at each crossing, the two ends that carry straight on from each other are one stroke
  const stroke = real.map((_, i) => i);
  const top = (i) => (stroke[i] === i ? i : (stroke[i] = top(stroke[i])));
  const joins = [];
  const loose = [];
  for (const ends of crossings.values()) {
    const pairs = [];
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) {
        const turn = bend(ends[i], ends[j]);
        pairs.push({ i, j, turn, cost: turn + 0.5 * Math.abs(Math.log(ends[i].thick / ends[j].thick)) + (ends[i].short || ends[j].short ? 0.4 : 0) });
      }
    }
    const used = new Set();
    for (const { i, j, turn } of pairs.sort((a, b) => a.cost - b.cost)) {
      if (used.has(i) || used.has(j) || (turn > 0.62 && ends.length > 2)) continue;
      used.add(i).add(j);
      stroke[top(ends[i].l)] = top(ends[j].l);
      joins.push({ l: ends[i].l, from: ends[i].at, to: ends[j].at });
    }
    ends.forEach((end, i) => !used.has(i) && ends.length > 1 && loose.push(end));
  }

  // a stroke that leaves the rows of letters by more than a letter could is the signature's
  const tall = median(rows.map((row) => row.tall));
  const outside = new Map();
  const thicks = new Map();
  real.forEach((line, l) => {
    const s = top(l);
    for (const i of line.points) {
      if (inside(i, 0.06 * tall)) continue;
      outside.set(s, (outside.get(s) ?? 0) + 1);
      if (!thicks.has(s)) thicks.set(s, []);
      thicks.get(s).push(depth[i]);
    }
  });
  const isPen = (l) => (outside.get(top(l)) ?? 0) > Math.max(5, 0.1 * tall);

  // everything outside the rows stays; inside them, only what's along the signature's own strokes
  const keep = new Uint8Array(w * h);
  for (let i = 0; i < keep.length; i++) keep[i] = ink[i] && !inside(i) ? 1 : 0;
  const draw = (i, r) => {
    const [cx, cy] = xy(i);
    const reach = Math.ceil(r);
    for (let y = Math.max(0, cy - reach); y <= Math.min(h - 1, cy + reach); y++) {
      for (let x = Math.max(0, cx - reach); x <= Math.min(w - 1, cx + reach); x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r && ink[y * w + x]) keep[y * w + x] = 1;
    }
  };
  const between = (from, to, r) => {
    const [[x1, y1], [x2, y2]] = [xy(from), xy(to)];
    const steps = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1)));
    for (let k = 0; k <= steps; k++) draw(Math.round(y1 + ((y2 - y1) * k) / steps) * w + Math.round(x1 + ((x2 - x1) * k) / steps), r);
  };
  // how thick the pen was just before it went in among the letters
  const penAt = (l) => {
    const own = real[l].points.filter((i) => !inside(i)).map((i) => depth[i]);
    return median(own.length > 8 ? own : thicks.get(top(l))) * 1.12 + 0.8;
  };
  // A stroke that goes into a row of letters on one side and comes out on the other is drawn from how it
  // runs outside them, where no letter can mislead it, as long as there's ink all the way through.
  const rowOf = (i) => rowAt(rows, (i % w) + ox, Math.floor(i / w) + oy);
  const doors = [];
  real.forEach((line, l) => {
    if (!isPen(l)) return;
    for (let k = 1; k < line.points.length; k++) {
      const [before, now] = [rowOf(line.points[k - 1]), rowOf(line.points[k])];
      if ((before < 0) === (now < 0)) continue;
      const out = (now < 0 ? line.points.slice(k, k + 30) : line.points.slice(Math.max(0, k - 30), k).reverse()).filter((i) => rowOf(i) < 0);
      if (out.length < 8) continue;
      const [[x1, y1], [x2, y2]] = [xy(out.at(-1)), xy(out[Math.min(2, out.length - 1)])];
      const size = Math.hypot(x2 - x1, y2 - y1) || 1;
      doors.push({ l, row: Math.max(before, now), at: out[0], x: (x2 - x1) / size, y: (y2 - y1) / size, thick: median(out.map((i) => depth[i])) });
    }
  });
  const ways = [];
  for (let i = 0; i < doors.length; i++) {
    for (let j = i + 1; j < doors.length; j++) {
      const [a, b] = [doors[i], doors[j]];
      if (a.row !== b.row) continue;
      const [[x1, y1], [x2, y2]] = [xy(a.at), xy(b.at)];
      const far = Math.hypot(x2 - x1, y2 - y1);
      const [ux, uy] = [(x2 - x1) / far, (y2 - y1) / far];
      const turn = Math.max(angle(a.x, a.y, ux, uy), angle(-b.x, -b.y, ux, uy));
      if (far < 4 || turn > 0.7) continue;
      const path = [];
      const steps = Math.ceil(far);
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const [h1, h2, h3, h4] = [2 * t ** 3 - 3 * t ** 2 + 1, t ** 3 - 2 * t ** 2 + t, -2 * t ** 3 + 3 * t ** 2, t ** 3 - t ** 2];
        path.push([h1 * x1 + h2 * far * a.x + h3 * x2 - h4 * far * b.x, h1 * y1 + h2 * far * a.y + h3 * y2 - h4 * far * b.y, a.thick + (b.thick - a.thick) * t]);
      }
      const inked = path.filter(([x, y]) => ink[Math.round(y) * w + Math.round(x)]).length / path.length;
      if (inked > 0.94) ways.push({ a, b, path, turn });
    }
  }
  const through = new Set();
  const settled = new Set();
  for (const { a, b, path } of ways.sort((one, two) => one.turn - two.turn)) {
    if (through.has(a) || through.has(b)) continue;
    through.add(a).add(b);
    for (const [x, y, r] of path) draw(Math.round(y) * w + Math.round(x), r * 1.08 + 0.8);
  }
  for (const door of through) if (!doors.some((one) => one.row === door.row && top(one.l) === top(door.l) && !through.has(one))) settled.add(`${top(door.l)} ${door.row}`);
  const isSettled = (l, i) => settled.has(`${top(l)} ${rowOf(i)}`);

  // the others are followed along their middles
  real.forEach((line, l) => {
    if (!isPen(l)) return;
    const most = penAt(l);
    for (const i of line.points) if (inside(i) && !isSettled(l, i)) draw(i, Math.min(depth[i] + 0.8, most));
  });
  for (const { l, from, to } of joins) if (isPen(l) && (inside(from) || inside(to)) && !isSettled(l, inside(from) ? from : to)) between(from, to, penAt(l));
  // strokes that lost their way among the letters: an end that's heading for another is joined to it
  const lost = loose.filter((end) => isPen(end.l) && inside(end.at) && !isSettled(end.l, end.at));
  const links = [];
  for (let i = 0; i < lost.length; i++) {
    for (let j = i + 1; j < lost.length; j++) {
      const [[x1, y1], [x2, y2]] = [xy(lost[i].at), xy(lost[j].at)];
      const far = Math.hypot(x2 - x1, y2 - y1);
      if (far < 1 || far > 1.6 * tall) continue;
      const [ux, uy] = [(x2 - x1) / far, (y2 - y1) / far];
      const bend = Math.acos(Math.max(-1, Math.min(1, -(lost[i].x * ux + lost[i].y * uy)))) + Math.acos(Math.max(-1, Math.min(1, lost[j].x * ux + lost[j].y * uy)));
      if (bend < 1) links.push({ i, j, bend });
    }
  }
  const linked = new Set();
  for (const { i, j } of links.sort((a, b) => a.bend - b.bend)) {
    if (linked.has(i) || linked.has(j)) continue;
    linked.add(i).add(j);
    between(lost[i].at, lost[j].at, Math.min(penAt(lost[i].l), penAt(lost[j].l)));
  }
  const spots = [];
  for (let i = 0; i < keep.length; i++) if (keep[i]) spots.push((Math.floor(i / w) + oy) * width + (i % w) + ox);
  return spots;
}

// ---- all of it ----

// The ink in a picture: `all` of it, and the part that's the `signature`, each as how solid every spot is
// (0 to 255), with its colour. `printed` says whether anything was taken from behind it. Null if the
// picture has no ink to speak of. `cutOut` is a picture that has no paper.
export function findInk({ data, width, height }, cutOut = false) {
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) light[i] = 0.3 * data[i * 4] + 0.59 * data[i * 4 + 1] + 0.11 * data[i * 4 + 2];
  const paper = blurred(light, width, height, Math.max(8, Math.round(Math.max(width, height) / 12)));
  // heavy type darkens its surroundings; paper is never darker than most of the picture is
  const usual = median(Array.from({ length: 2000 }, (_, k) => light[Math.floor((k / 2000) * light.length)]));
  const depths = light.map((v, i) => Math.max(0, Math.max(paper[i], Math.min(usual, paper[i] + 60)) - v));
  const deepest = Float32Array.from(depths).sort()[Math.floor(depths.length * 0.997)];
  if (deepest < 25) return null;
  const all = new Uint8ClampedArray(light.length);
  for (let i = 0; i < all.length; i++) all[i] = ((depths[i] - 0.2 * deepest) / (0.45 * deepest)) * 255;

  // a coloured pen over black print is told apart by its colour alone
  const vivid = (i) => Math.max(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) - Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) > 48;
  let [bright, grey] = [0, 0];
  for (let i = 0; i < all.length; i++) if (all[i] > 200) vivid(i) ? bright++ : grey++;
  const coloured = bright > 0.2 * (bright + grey);
  let printed = false;
  const ink = new Uint8Array(all.length);
  for (let i = 0; i < ink.length; i++) ink[i] = all[i] >= SOLID && (!coloured || vivid(i)) ? 1 : 0;
  if (coloured && grey > 0.1 * bright) printed = true;

  const pen = strokeWidth(ink, width, height);
  // ruled lines, dark ones and then faint ones, across and then upright
  const faint = new Uint8Array(ink.length);
  for (let i = 0; i < faint.length; i++) faint[i] = depths[i] > 0.1 * deepest ? 1 : 0;
  const filled = new Uint8Array(ink.length);
  for (const from of [ink, faint]) {
    for (const upright of [false, true]) {
      const [long, short] = upright ? [height, width] : [width, height];
      const spot = (x, y) => (upright ? x * width + y : y * width + x);
      const has = (map) => (x, y) => y >= 0 && y < short && map[spot(x, y)] === 1;
      for (const rule of rulesIn(has(from), long, short)) {
        printed = true;
        const changes = [];
        takeOutRule(rule, has(ink), (x, y, on) => changes.push(spot(x, y), on), long, short, pen);
        for (let i = 0; i < changes.length; i += 2) filled[changes[i]] = ink[changes[i]] = changes[i + 1];
        // what's been dealt with isn't found again among the faint ones
        for (let x = 0; x < long; x++) for (let y = Math.floor(rule.from + rule.slope * x - rule.thick / 2 - 2); y <= rule.from + rule.slope * x + rule.thick / 2 + 2; y++) if (y >= 0 && y < short) faint[spot(x, y)] = 0;
      }
    }
  }

  const pieces = piecesOf(ink, width, height);
  if (!pieces.length) return null;
  const reach = (one) => Math.hypot(one.wide, one.tall);
  const main = pieces.reduce((a, b) => (reach(b) > reach(a) ? b : a));
  const rows = rowsOf(pieces, main, height);
  const most = (some) => some.reduce((largest, { spots }) => Math.max(largest, spots.length), 0);
  let kept;
  if (rows.length) {
    printed = true;
    const letter = (one) => one.tall < 1.7 * Math.max(...rows.map((row) => row.tall)) && inRow(rows, (one.left + one.right) / 2, (one.top + one.bottom) / 2);
    kept = pieces.filter((one) => one !== main && !one.edge && one.spots.length > 0.004 * main.spots.length && !letter(one)).map(({ spots }) => spots);
    const touches = rows.some((row) => main.bottom >= row.top && main.top <= row.bottom && main.right >= row.left && main.left <= row.right);
    kept.push(touches ? untangled(main, rows, width, height) : main.spots);
  } else {
    // Pieces at the picture's edge are shadows or the paper's edge, and tiny ones are specks. In a picture
    // cut close, though, the signature itself touches the edge: then there's nothing nearly as large inside.
    const middle = most(pieces.filter(({ edge }) => !edge));
    const close = cutOut || printed || middle < 0.25 * most(pieces);
    const largest = close ? most(pieces) : middle;
    // a dot beside the signature is as thick as the pen; a speck is thinner
    const dot = (one) => one.spots.length > 0.6 * pen * pen && one.left < main.right + 0.15 * main.wide && one.right > main.left - 0.15 * main.wide && one.top < main.bottom + 0.15 * main.tall && one.bottom > main.top - 0.15 * main.tall;
    kept = pieces.filter((one) => (close || !one.edge) && (one.spots.length > largest * 0.004 || dot(one))).map(({ spots }) => spots);
  }

  // the soft edges go with the ink they're next to
  const mine = new Uint8Array(ink.length);
  for (const spots of kept) for (const spot of spots) mine[spot] = 1;
  const signature = new Uint8ClampedArray(all.length);
  const sum = [0, 0, 0];
  let count = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!mine[i] && all[i] < 12) continue;
      let near = mine[i];
      if (!near && all[i] < SOLID) for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2 && !near; dx++) near = x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height && mine[(y + dy) * width + x + dx];
      if (!near) continue;
      signature[i] = filled[i] ? 255 : all[i];
      if (all[i] < 250) continue;
      count += 1;
      for (let c = 0; c < 3; c++) sum[c] += data[i * 4 + c];
    }
  }
  for (let i = 0; i < all.length; i++) if (all[i] < FAINT && !signature[i]) all[i] = 0;
  return { all, signature, printed, average: sum.map((v) => v / Math.max(1, count)) };
}
