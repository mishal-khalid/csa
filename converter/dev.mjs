// For this Mac: the converter, with the font helper watching for new fonts beside it. The helper waits
// for the API, which may start later.
import { foldersOf, keepWatching } from "./font-helper.mjs";
import { start } from "./server.mjs";

start();
const api = process.env.API_URL.replace(/\/$/, "");
while (!(await fetch(`${api}/health`).then((res) => res.ok, () => false))) await new Promise((done) => setTimeout(done, 2000));
await keepWatching(foldersOf(process.env.FONT_FOLDERS), { api, key: process.env.FONTS_KEY });
