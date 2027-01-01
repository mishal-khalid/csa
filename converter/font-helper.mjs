// The font helper, for the Mac: looks through the folders where fonts are installed and sends any the
// portal doesn't have yet to its private storage, so that a Word file looks there as it does here.
//
//   npm run fonts              sends what's new, once
//   npm run fonts -- --watch   and again whenever a font is installed
//   npm run fonts:list         says what it would send and what stays here, and sends nothing
//   npm run fonts:install      has the Mac run it by itself from now on (fonts:uninstall undoes that)
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readFont, whyNot } from "./read-font.mjs";

const AT_ONCE = 4;
const SETTLE_MS = 4000;
const AGENT = "csa.font-helper";

export const foldersOf = (more = "") => [join(homedir(), "Library/Fonts"), "/Library/Fonts", ...more.split(":").map((folder) => folder.trim()).filter(Boolean)];

// every font file in the folders, read: { path, sha256, size, ext, faces, stays }, each file once
export async function look(folders) {
  const found = new Map();
  for (const folder of folders) {
    const names = existsSync(folder) ? await readdir(folder, { recursive: true }) : [];
    for (const name of names.sort()) {
      const ext = extname(name).slice(1).toLowerCase();
      if (!["ttf", "otf", "ttc"].includes(ext) || name.split("/").pop().startsWith(".")) continue;
      const path = join(folder, name);
      const bytes = await readFile(path).catch(() => null);
      if (!bytes) continue;
      const sha256 = createHash("sha256").update(bytes).digest("hex");
      if (found.has(sha256)) continue;
      const faces = readFont(bytes);
      found.set(sha256, { path, name: name.split("/").pop(), sha256, size: bytes.length, ext, faces, stays: whyNot(faces) });
    }
  }
  return [...found.values()];
}

const facts = ({ family, legacyFamily, style, full, postscript, weight, italic, variable }) => ({ family, legacyFamily, style, full, postscript, weight, italic, variable });

// sends the ones the portal doesn't have; resolves with how many it sent and which it couldn't
export async function send(fonts, { api, key }) {
  const ask = async (path, body) => {
    const res = await fetch(`${api}/font-helper/${path}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${(await res.text().catch(() => "")).slice(0, 120)}`);
    return res.json();
  };
  const ready = fonts.filter(({ stays }) => !stays);
  const { wanted } = await ask("check", { fonts: ready.map(({ sha256 }) => sha256) });
  const queue = ready.filter(({ sha256 }) => wanted.includes(sha256));
  const failed = [];
  let sent = 0;
  const worker = async () => {
    for (let font = queue.shift(); font; font = queue.shift()) {
      const { sha256, ext, size, name, path, faces } = font;
      try {
        const { upload } = await ask("upload", { sha256, ext, size });
        const put = await fetch(upload.url, { method: "PUT", headers: upload.headers, body: await readFile(path) });
        if (!put.ok) throw new Error(`storage: ${put.status}`);
        await ask("add", { sha256, ext, size, name, faces: faces.map(facts) });
        sent += 1;
      } catch (error) {
        failed.push({ name, why: error.message });
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return { sent, failed, already: ready.length - wanted.length };
}

async function once(folders, where, listOnly) {
  const fonts = await look(folders);
  const staying = fonts.filter(({ stays }) => stays);
  if (listOnly) {
    for (const { name, faces, stays } of fonts) console.log(`${stays ? `stays   ${name}  (${stays})` : `sends   ${name}  (${faces[0].family}, ${faces[0].style})`}`);
    console.log(`\n${fonts.length - staying.length} would be sent, ${staying.length} stay on this Mac.`);
    return;
  }
  const { sent, already, failed } = await send(fonts, where);
  console.log(`Fonts: ${sent} sent, ${already} already there, ${staying.length} stay on this Mac.`);
  for (const { name, why } of failed) console.error(`Not sent: ${name} (${why})`);
  if (failed.length) process.exitCode = 1;
}

export async function keepWatching(folders, where) {
  const run = () => once(folders, where).catch((error) => console.error(`Fonts not sent: ${error.cause?.code ?? error.message}`));
  await run();
  let timer;
  for (const folder of folders.filter((folder) => existsSync(folder))) {
    watch(folder, { recursive: true }, () => {
      clearTimeout(timer);
      timer = setTimeout(run, SETTLE_MS);
    });
  }
  console.log(`Watching ${folders.length} font folders.`);
}

// The Mac's own way of running something by itself: macOS starts the helper when you log in and
// whenever one of the folders changes, and nothing stays running in between.
export function agentFile({ folders, node, script, env, log }) {
  const safe = (text) => text.replace(/[<>&]/g, (sign) => `&#${sign.charCodeAt(0)};`);
  const list = (items) => `<array>${items.map((item) => `<string>${safe(item)}</string>`).join("")}</array>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${AGENT}</string>
  <key>ProgramArguments</key>${list([node, `--env-file=${env}`, script])}
  <key>WatchPaths</key>${list(folders)}
  <key>RunAtLoad</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>${safe(log)}</string>
  <key>StandardErrorPath</key><string>${safe(log)}</string>
</dict>
</plist>
`;
}

async function main() {
  const has = (flag) => process.argv.includes(flag);
  const folders = foldersOf(process.env.FONT_FOLDERS);
  const where = { api: (process.env.API_URL ?? "").replace(/\/$/, ""), key: process.env.FONTS_KEY };
  const plist = join(homedir(), "Library/LaunchAgents", `${AGENT}.plist`);
  const domain = `gui/${process.getuid()}`;
  if (has("--uninstall")) {
    if (existsSync(plist)) {
      execFileSync("launchctl", ["bootout", domain, plist], { stdio: "ignore" });
      await rm(plist);
    }
    return console.log("The font helper no longer runs by itself.");
  }
  if (has("--list")) return once(folders, where, true);
  if (!where.api || !where.key) throw new Error("Set API_URL and FONTS_KEY in converter/.env first.");
  if (has("--install")) {
    const here = dirname(fileURLToPath(import.meta.url));
    await mkdir(dirname(plist), { recursive: true });
    await writeFile(plist, agentFile({ folders, node: process.execPath, script: join(here, "font-helper.mjs"), env: resolve(here, ".env"), log: join(homedir(), "Library/Logs/CSA Font Helper.log") }));
    try {
      execFileSync("launchctl", ["bootout", domain, plist], { stdio: "ignore" });
    } catch {
      // it wasn't running
    }
    execFileSync("launchctl", ["bootstrap", domain, plist]);
    return console.log("The font helper now runs by itself whenever a font is installed.");
  }
  return has("--watch") ? keepWatching(folders, where) : once(folders, where);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.cause?.code === "ECONNREFUSED" ? "The portal’s API isn’t running." : error.message);
    process.exit(1);
  });
}
