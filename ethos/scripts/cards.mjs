// Makes the folder-card images on the home page: art/cards/<slug>.svg → public/cards/<slug>.webp,
// 800 px square. Run `npm run cards` after adding or changing a card; it remakes them all.
//
// Each card is a 2048 px rounded square in the format of the Ethos company cards
// (Ethos Group/Ethos_Company_Cards). The Group, Ethos Medicine and Ethos Institute cards were
// composed from their brand files' logos.

import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "art/cards");

for (const file of readdirSync(src).filter((f) => f.endsWith(".svg"))) {
  const out = path.join(root, "public/cards", file.replace(/\.svg$/, ".webp"));
  // density 72 keeps the SVG at its own 2048 px before the resize; the corners stay transparent
  await sharp(path.join(src, file), { density: 72 }).resize({ width: 800 }).webp({ quality: 86 }).toFile(out);
  console.log(`made ${path.relative(root, out)}`);
}
