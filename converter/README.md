# The converter

Turns Word files into PDFs for the portal's Documents tab, with LibreOffice and the fonts from the Mac. A document is never sent to anyone else for it.

- `server.mjs`: the service. The API sends it links to a Word file and its fonts, and a link to put the PDF at, all short-lived. It needs `CONVERTER_KEY`, and only reads from and writes to `CONVERTER_HOSTS`.
- `stand-ins.mjs`: makes a copy of Carlito with Calibri's line height, so that long documents keep their page breaks. Liberation stands in for Times New Roman, Arial and Courier New, and Caladea for Cambria.
- `font-helper.mjs`: for the Mac. Sends the fonts installed on it to the portal's private storage. Apple's and Microsoft's own fonts, and any their maker doesn't allow in documents, stay on the Mac.

**This repository is public: never put a font in it.**

## On this Mac

1. Copy `.env.example` to `.env` and fill in the two keys (`openssl rand -hex 32` for each). Put the same ones in `backend/.env`, with `CONVERTER_URL="http://localhost:3800"`.
2. `npm run dev`: the converter on port 3800, with the font helper watching for new fonts beside it.

- `npm run fonts:list`: which fonts would be sent and which stay, sending nothing.
- `npm run fonts`: sends what's new, once.
- `npm test`: the checks.

## Online

It's a Vercel project of its own, `csa-converter`, which runs `Dockerfile.vercel` as a container (a beta feature) next to the API and the database. It isn't connected to GitHub, since every push would build LibreOffice again. After changing anything here, deploy it from this folder:

```bash
npx vercel deploy --prod
```

- A new project has to be set to containers first, or Vercel builds an empty site: `npx vercel project update <name> --framework container`.
- Its settings: `CONVERTER_KEY`, and `CONVERTER_HOSTS` with Supabase's host name.
- The API's: `CONVERTER_URL`, `CONVERTER_KEY` and `FONTS_KEY`.

To have a Mac send its fonts to the live portal by itself, put `API_URL="https://api.agee.pro"` and the live `FONTS_KEY` in `.env`, then `npm run fonts:install` (`npm run fonts:uninstall` undoes it). From then on the local converter's own helper sends them there too.
