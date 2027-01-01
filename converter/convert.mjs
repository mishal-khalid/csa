// Turns one Word file into a PDF with LibreOffice, using only the fonts it's given (and LibreOffice's
// own). Nothing is left behind: every conversion has its own folder and settings, deleted afterwards.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const LONGEST_MS = 90_000;
const CACHE = join(tmpdir(), "csa-converter-fonts");

export class Refusal extends Error {
  constructor(code, status = 422) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

// Keeps a font for the next document that needs it, under its own SHA-256. `fetchIt` is only called for
// one that isn't here yet, and what comes back must be exactly the font that was asked for.
export async function keepFont({ sha256, ext }, fetchIt) {
  const path = join(CACHE, `${sha256}.${ext}`);
  if (existsSync(path)) return path;
  const bytes = await fetchIt();
  if (createHash("sha256").update(bytes).digest("hex") !== sha256) throw new Refusal("wrong_font");
  await mkdir(CACHE, { recursive: true });
  const part = `${path}.${process.pid}.${Math.random().toString(36).slice(2)}`;
  await writeFile(part, bytes);
  await rename(part, path);
  return path;
}

// On Linux, LibreOffice finds fonts through fontconfig: this shows it the document's fonts and the free
// stand-ins installed beside it, and nothing else. The Mac's takes them from its settings folder.
const fontconfig = (fonts, cache) => `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${fonts}</dir>
  <dir>/usr/share/fonts</dir>
  <cachedir>${cache}</cachedir>
  <include ignore_missing="yes">/etc/fonts/conf.d</include>
</fontconfig>
`;

let last = Promise.resolve();

// One at a time: each conversion takes a whole processor for a few seconds.
export function toPdf(docx, fonts, soffice) {
  const turn = last.then(() => convert(docx, fonts, soffice));
  last = turn.catch(() => {});
  return turn;
}

async function convert(docx, fonts, soffice) {
  const folder = await mkdtemp(join(tmpdir(), "csa-converter-"));
  try {
    const own = join(folder, "settings");
    const shown = join(own, "user", "fonts");
    await mkdir(shown, { recursive: true });
    for (const path of fonts) await symlink(path, join(shown, path.split("/").pop())).catch(() => copyFile(path, join(shown, path.split("/").pop())));
    const word = join(folder, "document.docx");
    await writeFile(word, docx, { mode: 0o600 });
    const env = { PATH: process.env.PATH, HOME: folder, LANG: "en_US.UTF-8" };
    if (process.platform === "linux") {
      env.FONTCONFIG_FILE = join(folder, "fonts.conf");
      await writeFile(env.FONTCONFIG_FILE, fontconfig(shown, join(folder, "cache")));
    }
    const args = [`-env:UserInstallation=${pathToFileURL(own).href}`, "--headless", "--norestore", "--nolockcheck", "--convert-to", "pdf:writer_pdf_Export", "--outdir", folder, word];
    await new Promise((done, reject) => {
      execFile(soffice, args, { timeout: LONGEST_MS, killSignal: "SIGKILL", env }, (error) => (error ? reject(error) : done()));
    });
    return await readFile(join(folder, "document.pdf"));
  } catch (error) {
    // never the document's own words, only what went wrong
    console.error("Not converted:", error?.code ?? error?.signal ?? error?.message);
    throw new Refusal("not_converted");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
