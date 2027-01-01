import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { agentFile, look, send } from "./font-helper.mjs";
import { readFont, whyNot } from "./read-font.mjs";
import { makeServer } from "./server.mjs";
import { evened, FAMILY } from "./stand-ins.mjs";

// a font with nothing in it but what it says about itself
function font(names, { weight = 400, fsType = 0 } = {}) {
  const strings = Object.values(names).map((text) => Buffer.from(text, "utf16le").swap16());
  const table = Buffer.alloc(6 + 12 * strings.length);
  table.writeUInt16BE(strings.length, 2);
  table.writeUInt16BE(table.length, 4);
  let at = 0;
  Object.keys(names).forEach((id, i) => {
    [3, 1, 0x409, Number(id), strings[i].length, at].forEach((value, j) => table.writeUInt16BE(value, 6 + i * 12 + j * 2));
    at += strings[i].length;
  });
  const name = Buffer.concat([table, ...strings]);
  const os2 = Buffer.alloc(96);
  os2.writeUInt16BE(weight, 4);
  os2.writeUInt16BE(fsType, 8);
  const header = Buffer.alloc(12 + 32);
  header.writeUInt32BE(0x00010000, 0);
  header.writeUInt16BE(2, 4);
  [["OS/2", os2, 44], ["name", name, 140]].forEach(([tag, data, offset], i) => {
    header.write(tag, 12 + i * 16, "latin1");
    header.writeUInt32BE(offset, 20 + i * 16);
    header.writeUInt32BE(data.length, 24 + i * 16);
  });
  return Buffer.concat([header, os2, name]);
}

const KEY = "k".repeat(40);
const listening = (server) => new Promise((done) => server.listen(0, "127.0.0.1", () => done(server.address().port)));
let folder;
let converter;
let port;
before(async () => {
  folder = await mkdtemp(join(tmpdir(), "csa-converter-test-"));
  converter = makeServer({ key: KEY, hosts: ["localhost:1"], soffice: "/nowhere/soffice" });
  port = await listening(converter);
});
after(async () => {
  converter.close();
  await rm(folder, { recursive: true, force: true });
});

test("reads a font's names, and leaves Apple's, Microsoft's and restricted ones on the Mac", () => {
  const [face] = readFont(font({ 0: "Copyright 2020 The Example Project", 1: "Example Sans Medium", 4: "Example Sans Medium", 16: "Example Sans", 17: "Medium" }, { weight: 500 }));
  assert.deepEqual([face.family, face.legacyFamily, face.style, face.weight], ["Example Sans", "Example Sans Medium", "Medium", 500]);
  assert.equal(whyNot([face]), null);
  assert.match(whyNot(readFont(font({ 0: "© 2015 Apple Inc. All rights reserved.", 1: "X" }))), /Apple/);
  assert.match(whyNot(readFont(font({ 0: "© 2017 The Monotype Corporation", 1: "X", 8: "Microsoft Corporation" }))), /Microsoft/);
  assert.match(whyNot(readFont(font({ 1: "X" }, { fsType: 2 }))), /maker/);
  assert.equal(readFont(Buffer.from("not a font at all")), null);
});

test("sends only the fonts the portal doesn't have, each once", async () => {
  const [one, two] = [font({ 1: "One" }), font({ 1: "Two" })];
  await Promise.all([writeFile(join(folder, "one.ttf"), one), writeFile(join(folder, "one copy.ttf"), one), writeFile(join(folder, "two.ttf"), two), writeFile(join(folder, "apple.ttf"), font({ 0: "© Apple Inc.", 1: "A" })), writeFile(join(folder, "notes.txt"), "x")]);
  const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const calls = [];
  const portal = createServer(async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    const body = Buffer.concat(parts);
    if (req.method === "PUT") {
      calls.push(["put", sha(body)]);
      return res.end();
    }
    assert.equal(req.headers.authorization, `Bearer ${KEY}`);
    const { fonts, sha256 } = JSON.parse(body);
    const step = req.url.split("/").pop();
    if (step !== "check") calls.push([step, sha256]);
    res.end(JSON.stringify({ check: { wanted: fonts?.filter((one) => one === sha(two)) }, upload: { upload: { url: `http://127.0.0.1:${portal.address().port}/put`, headers: {} } }, add: { ok: true } }[step]));
  });
  const at = await listening(portal);
  const fonts = await look([folder, join(folder, "missing")]);
  assert.equal(fonts.length, 3);
  assert.deepEqual(await send(fonts, { api: `http://127.0.0.1:${at}`, key: KEY }), { sent: 1, failed: [], already: 1 });
  assert.deepEqual(calls, [["upload", sha(two)], ["put", sha(two)], ["add", sha(two)]]);
  portal.close();
});

test("converts only for someone with the key, and only to and from its own storage", async () => {
  const ask = (body, key = KEY) => fetch(`http://127.0.0.1:${port}/convert`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify(body) }).then(async (res) => [res.status, (await res.json()).code]);
  const own = "http://localhost:1/file";
  assert.deepEqual(await ask({}, "wrong"), [401, "unauthenticated"]);
  assert.deepEqual(await ask({ source: own, target: { url: "http://169.254.169.254/x" } }), [400, "not_allowed"]);
  assert.deepEqual(await ask({ source: "http://127.0.0.1:3300/x", target: { url: own } }), [400, "not_allowed"]);
  assert.deepEqual(await ask({ source: own, target: { url: own }, fonts: [{ sha256: "../../etc/passwd", ext: "ttf", url: own }] }), [400, "invalid"]);
  assert.deepEqual(await ask({ source: own, target: { url: own } }), [502, "not_fetched"]);
  assert.throws(() => makeServer({ key: "short", hosts: ["x"], soffice: "x" }));
});

test("the Mac can read the file that has the helper run by itself", { skip: process.platform !== "darwin" }, async () => {
  const path = join(folder, "agent.plist");
  await writeFile(path, agentFile({ folders: ["/Library/Fonts", "/A & B"], node: "/usr/bin/node", script: "/x/font-helper.mjs", env: "/x/.env", log: "/tmp/x.log" }));
  assert.match(execFileSync("plutil", ["-lint", path]).toString(), /OK/);
  assert.match(execFileSync("plutil", ["-extract", "WatchPaths", "json", "-o", "-", path]).toString(), /A & B/);
});

const CARLITO = "/Applications/LibreOffice.app/Contents/Resources/fonts/truetype/Carlito-Bold.ttf";
test("the stand-in for Calibri has its line height and a name of its own", { skip: !existsSync(CARLITO) }, async () => {
  const made = evened(await readFile(CARLITO), "Bold");
  const [face] = readFont(made);
  assert.deepEqual([face.family, face.style, face.weight, face.postscript], [FAMILY, "Bold", 700, "CSAStandinSans-Bold"]);
  let sum = 0;
  for (let i = 0; i < made.length; i += 4) sum = (sum + made.readUInt32BE(i)) >>> 0;
  assert.equal(sum, 0xb1b0afba);
});
