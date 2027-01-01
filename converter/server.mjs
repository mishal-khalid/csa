// The converter's server. The API asks for a conversion with links to the Word file and its fonts and a
// link to put the PDF at, all of them short-lived, so files of any size pass straight between here and
// storage and this service holds no keys to it.
//
//   POST /convert   Authorization: Bearer <CONVERTER_KEY>
//   { source: url, target: { url, headers }, fonts: [{ sha256, ext, url }] }   ->   { bytes, ms }
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { keepFont, Refusal, toPdf } from "./convert.mjs";
import { makeStandIns } from "./stand-ins.mjs";

const LARGEST = 80 * 1024 * 1024;
const MOST_FONTS = 200;
const TRANSFER_MS = 60_000;

const digest = (text) => createHash("sha256").update(text).digest();

export function makeServer({ key, hosts, soffice }) {
  if (!key || key.length < 32) throw new Error("CONVERTER_KEY must be at least 32 characters.");
  if (!hosts.length) throw new Error("CONVERTER_HOSTS says where documents may come from, and is empty.");
  const keyDigest = digest(key);
  const standIns = makeStandIns(soffice);

  // a link this service may use: to one of its own hosts, and encrypted unless it's this computer
  const allowed = (raw) => {
    const url = URL.canParse(String(raw)) ? new URL(raw) : null;
    if (!url || !hosts.includes(url.host)) throw new Refusal("not_allowed", 400);
    if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Refusal("not_allowed", 400);
    return url;
  };

  async function fetched(raw) {
    const res = await fetch(allowed(raw), { redirect: "error", signal: AbortSignal.timeout(TRANSFER_MS) }).catch(() => null);
    if (!res?.ok || Number(res.headers.get("content-length") ?? 0) > LARGEST) throw new Refusal("not_fetched", 502);
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.length > LARGEST) throw new Refusal("not_fetched", 502);
    return bytes;
  }

  async function convert(body) {
    const { source, target, fonts = [] } = body ?? {};
    if (!Array.isArray(fonts) || fonts.length > MOST_FONTS) throw new Refusal("invalid", 400);
    if (fonts.some(({ sha256, ext }) => !/^[0-9a-f]{64}$/.test(sha256) || !["ttf", "otf", "ttc"].includes(ext))) throw new Refusal("invalid", 400);
    allowed(target?.url);
    const started = Date.now();
    const [docx, ...paths] = await Promise.all([fetched(source), ...fonts.map((font) => keepFont(font, () => fetched(font.url)))]);
    const pdf = await toPdf(docx, [...paths, ...(await standIns)], soffice);
    const sent = await fetch(allowed(target.url), { method: "PUT", headers: target.headers, body: pdf, redirect: "error", signal: AbortSignal.timeout(TRANSFER_MS) }).catch(() => null);
    if (!sent?.ok) throw new Refusal("not_sent", 502);
    return { bytes: pdf.length, ms: Date.now() - started };
  }

  return createServer(async (req, res) => {
    const answer = (status, data) => res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(data));
    try {
      if (req.method === "GET" && req.url === "/health") return answer(200, { ok: true });
      if (req.method !== "POST" || req.url !== "/convert") return answer(404, { code: "not_found" });
      if (!timingSafeEqual(digest(String(req.headers.authorization ?? "").replace(/^Bearer /, "")), keyDigest)) return answer(401, { code: "unauthenticated" });
      let text = "";
      for await (const part of req) {
        text += part;
        if (text.length > 1_000_000) return answer(413, { code: "too_large" });
      }
      let body;
      try {
        body = JSON.parse(text);
      } catch {
        return answer(400, { code: "invalid" });
      }
      answer(200, await convert(body));
    } catch (error) {
      if (!(error instanceof Refusal)) console.error(error);
      answer(error.status ?? 500, { code: error.code ?? "failed" });
    }
  });
}

export function start() {
  const { CONVERTER_KEY: key, CONVERTER_HOSTS = "", SOFFICE: soffice = "soffice", PORT = "80" } = process.env;
  const hosts = CONVERTER_HOSTS.split(",").map((host) => host.trim()).filter(Boolean);
  const server = makeServer({ key, hosts, soffice });
  // on this computer only, unless it's running in its container
  server.listen(Number(PORT), process.env.CONTAINER ? "0.0.0.0" : "127.0.0.1", () => console.log(`Converter ready on port ${PORT}`));
  process.on("SIGTERM", () => server.close(() => process.exit(0)));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) start();
