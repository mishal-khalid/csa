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

## Going live

Not done yet. It needs, in this order:

1. The private `documents` bucket (`npm run supabase:gazette-storage` in `backend`) and the migration (`npm run supabase:migrate`).
2. A project of its own for the converter, built from `Dockerfile.vercel`. **The image has only been written, not built or run**: Vercel's containers are in beta, and whether LibreOffice fits has to be tried first. Its settings: `CONVERTER_KEY`, and `CONVERTER_HOSTS` with Supabase's host name.
3. `CONVERTER_URL`, `CONVERTER_KEY` and `FONTS_KEY` in the API's settings.
4. On the Mac, `API_URL` and `FONTS_KEY` for the live API in `.env`, then `npm run fonts:install`: macOS then runs the helper by itself whenever a font is installed (`npm run fonts:uninstall` undoes it).
5. `npm run supabase:library-import` in `backend`, for the Ethos and World Tourism documents.
