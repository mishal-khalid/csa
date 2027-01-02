import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { DOMParser, XMLSerializer, type Document as XmlDocument, type Element } from '@xmldom/xmldom';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

// Word files with markers in them. {{s}} becomes someone's signature and nothing else, for a file whose
// name and post are typed already; {{sign}} becomes the whole block: signature, name, post, institution
// and date. {{ref}} becomes the document's number and {{date}} the day it's signed. A Word file is a ZIP
// of XML files: the text is in word/document.xml, with its headers and footers beside it.

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const MARKER = /\{\{\s*([^{}]*?)\s*\}\}/g;
const SIGNS: Record<string, PlaceKind> = { s: 'signature', signature: 'signature', sign: 'block' };
const DOCUMENT = 'word/document.xml';

// a Word file is refused if it opens up to more than this, or holds more files
const LARGEST = 120 * 1024 * 1024;
const MOST_FILES = 3000;
export const MOST_PLACES = 12;

export type PlaceKind = 'signature' | 'block';
type Files = Record<string, Uint8Array>;
type Part = { path: string; xml: XmlDocument };

const refuse = (code: string, more: object = {}): never => {
  throw new BadRequestException({ code, ...more });
};

function unzip(docx: Uint8Array): Files {
  let size = 0;
  let count = 0;
  try {
    return unzipSync(docx, {
      filter: (file) => {
        size += file.originalSize;
        count += 1;
        if (size > LARGEST || count > MOST_FILES) throw new Error('too much in it');
        return true;
      },
    });
  } catch {
    return refuse('not_a_word_file');
  }
}

const parse = (bytes: Uint8Array) =>
  new DOMParser({
    onError: (level, message) => {
      if (level !== 'warning') throw new Error(message);
    },
  }).parseFromString(strFromU8(bytes), 'text/xml');
const print = (xml: XmlDocument) => strToU8(new XMLSerializer().serializeToString(xml));

const all = (within: XmlDocument | Element, name: string, space = W) => Array.from(within.getElementsByTagNameNS(space, name)) as Element[];
const children = (parent: Element) => Array.from(parent.childNodes).filter((node) => node.nodeType === 1) as Element[];
const isW = (node: unknown, name: string): node is Element => (node as Element | null)?.namespaceURI === W && (node as Element).localName === name;
const child = (parent: Element, name: string) => children(parent).find((node) => isW(node, name));
function above(node: Element, name: string): Element | null {
  for (let at = node.parentNode; at; at = at.parentNode) if (isW(at, name)) return at;
  return null;
}

// a paragraph's own pieces of text (not those of a text box inside it)
const textsOf = (paragraph: Element) => all(paragraph, 't').filter((text) => above(text, 'p') === paragraph);
const wordsOf = (paragraph: Element) => textsOf(paragraph).map((text) => text.textContent ?? '').join('');
const markersIn = (words: string) => [...words.matchAll(MARKER)].map(([, name]) => name.toLowerCase());

function open(docx: Uint8Array) {
  const files = unzip(docx);
  if (!files[DOCUMENT] || !files['[Content_Types].xml']) refuse('not_a_word_file');
  try {
    const parts: Part[] = Object.keys(files)
      .filter((path) => /^word\/(document|header\d*|footer\d*)\.xml$/.test(path))
      .sort()
      .map((path) => ({ path, xml: parse(files[path]) }));
    for (const { xml } of parts) {
      // Word keeps a second, older copy of some shapes; nothing here reads it, and a marker in it would
      // be counted twice
      for (const old of all(xml, 'Fallback', MC)) old.parentNode?.removeChild(old);
    }
    return { files, parts };
  } catch {
    return refuse('not_a_word_file');
  }
}

// ---- what's in a file ----

export interface WordLine {
  text: string;
  // its style is Word's own "Title"
  title: boolean;
  // the largest type in it, in points, where the file says
  size: number | null;
  bold: boolean;
}

export interface WordFile {
  // each place to sign, in order, with the lines that come right after it (a typed name, most often)
  places: { kind: PlaceKind; printed: string[] }[];
  ref: boolean;
  date: boolean;
  header: string[];
  footer: string[];
  lines: WordLine[];
  // the pictures in its header and at its very top, each by its SHA-256: a letterhead's logo, usually
  logos: string[];
  // how far in from the page's right edge its text ends, in millimetres
  rightMargin: number;
  // it has a stamp or a seal in it already
  stamped: boolean;
}

// the cell straight under this one in its table, and the ones under that
function cellsUnder(cell: Element): Element[] {
  const row = above(cell, 'tr');
  if (!row) return [];
  const at = children(row).filter((node) => isW(node, 'tc')).indexOf(cell);
  const under: Element[] = [];
  for (let next = row.nextSibling; next; next = next.nextSibling) {
    const below = isW(next, 'tr') ? children(next).filter((node) => isW(node, 'tc'))[at] : null;
    if (below) under.push(below);
  }
  return under;
}

// The next few lines under a place to sign. In a table, that's down the same column: two people who sign
// side by side each have their own name under them.
function printedUnder(paragraph: Element, paragraphs: Element[]): string[] {
  const cell = above(paragraph, 'tc');
  const after = cell
    ? [...all(cell, 'p').slice(all(cell, 'p').indexOf(paragraph) + 1), ...cellsUnder(cell).flatMap((one) => all(one, 'p'))]
    : paragraphs.slice(paragraphs.indexOf(paragraph) + 1);
  const lines: string[] = [];
  const own = wordsOf(paragraph).replace(MARKER, ' ').replace(/\s+/g, ' ').trim();
  if (own) lines.push(own);
  for (const next of after.slice(0, 12)) {
    const words = wordsOf(next);
    if (markersIn(words).some((name) => name in SIGNS)) break;
    if (words.trim()) lines.push(words.replace(/\s+/g, ' ').trim());
    if (lines.length >= 4) break;
  }
  return lines;
}

const points = (run: Element | undefined) => {
  const size = run && child(run, 'rPr') && child(child(run, 'rPr')!, 'sz')?.getAttributeNS(W, 'val');
  return size ? Number(size) / 2 : null;
};

function lineOf(paragraph: Element): WordLine {
  const runs = children(paragraph).filter((node) => isW(node, 'r') && wordsOf(node).trim());
  const style = all(paragraph, 'pStyle')[0]?.getAttributeNS(W, 'val');
  const sizes = runs.map(points).filter((size): size is number => size !== null);
  return {
    text: wordsOf(paragraph).replace(MARKER, ' ').replace(/\s+/g, ' ').trim(),
    title: style === 'Title',
    size: sizes.length ? Math.max(...sizes) : null,
    bold: runs.length > 0 && runs.every((run) => child(run, 'rPr') && child(child(run, 'rPr')!, 'b')),
  };
}

// the pictures a part of the file shows, by what it calls them
function picturesOf(files: Files, path: string, ids: string[] | null): string[] {
  const rels = files[path.replace(/^word\//, 'word/_rels/') + '.rels'];
  if (!rels) return [];
  return all(parse(rels), 'Relationship', REL)
    .filter((link) => link.getAttribute('Type')?.endsWith('/image') && (!ids || ids.includes(link.getAttribute('Id') ?? '')))
    .map((link) => files[`word/${link.getAttribute('Target')?.replace(/^\/word\//, '')}`])
    .filter(Boolean)
    .map((bytes) => createHash('sha256').update(bytes).digest('hex'));
}

// Checks a Word file that's to be signed, and says what's in it. It's refused, saying why, if a marker is
// misspelt, there's nowhere to sign, or it isn't finished being edited.
export function readWord(docx: Uint8Array): WordFile {
  const { files, parts } = open(docx);
  if (Object.keys(files).some((path) => /vbaProject|\/activeX\//i.test(path))) refuse('has_extras');
  // nothing in it may be fetched from somewhere else while it's turned into a PDF (web links are fine)
  for (const [path, bytes] of Object.entries(files)) {
    if (!path.endsWith('.rels')) continue;
    const outside = all(parse(bytes), 'Relationship', REL).filter((link) => link.getAttribute('TargetMode') === 'External' && !link.getAttribute('Type')?.endsWith('/hyperlink'));
    if (outside.length > 0) refuse('has_extras');
  }

  const found = new Set<string>();
  const unknown = new Set<string>();
  const file: WordFile = { places: [], ref: false, date: false, header: [], footer: [], lines: [], logos: [], rightMargin: 25.4, stamped: false };
  for (const { path, xml } of parts) {
    if (['ins', 'del', 'moveFrom', 'moveTo'].some((name) => all(xml, name).length > 0)) refuse('has_changes');
    const paragraphs = all(xml, 'p');
    for (const paragraph of paragraphs) {
      const words = wordsOf(paragraph);
      for (const name of markersIn(words)) {
        if (name in SIGNS) {
          if (path !== DOCUMENT) refuse('sign_in_margin');
          if (SIGNS[name] === 'block' && words.replace(MARKER, '').trim()) refuse('sign_not_alone');
          file.places.push({ kind: SIGNS[name], printed: SIGNS[name] === 'signature' ? printedUnder(paragraph, paragraphs) : [] });
        } else if (name === 'ref' || name === 'date') found.add(name);
        else unknown.add(`{{${name}}}`);
      }
      const line = lineOf(paragraph);
      if (!line.text) continue;
      if (path === DOCUMENT) file.lines.push(line);
      else (path.includes('header') ? file.header : file.footer).push(line.text);
    }
    // a bracket left open, or one short
    const left = paragraphs.map(wordsOf).join('\n').replace(MARKER, '');
    const broken = left.match(/.{0,12}(\{\{|\}\}).{0,12}/);
    if (broken) unknown.add(broken[0].trim());
    if (path.includes('header')) file.logos.push(...picturesOf(files, path, null));
    // pictures called a stamp or a seal, by whoever put them in
    const pictures = all(xml, 'docPr', 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing');
    file.stamped ||= pictures.some((picture) => /\b(stamp|seal)\b/i.test(`${picture.getAttribute('name')} ${picture.getAttribute('descr')}`));
    if (path === DOCUMENT) {
      const margin = Number(all(xml, 'pgMar').at(-1)?.getAttributeNS(W, 'right'));
      if (margin > 0) file.rightMargin = Math.round((margin / 1440) * 254) / 10;
      const top = paragraphs.slice(0, 6).flatMap((paragraph) => all(paragraph, 'blip', 'http://schemas.openxmlformats.org/drawingml/2006/main').map((blip) => blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed') ?? ''));
      file.logos.push(...picturesOf(files, path, top));
    }
  }
  if (unknown.size > 0) refuse('unknown_markers', { markers: [...unknown] });
  if (file.places.length === 0) refuse('no_sign');
  if (file.places.length > MOST_PLACES) refuse('too_many_signs');
  return { ...file, ref: found.has('ref'), date: found.has('date'), logos: [...new Set(file.logos)] };
}

// ---- its fonts ----

const LATIN = /\bw:(?:ascii|hAnsi|cs)="([^"]+)"/g;
const THEME = /<a:latin typeface="([^"]+)"/g;
const unescaped = (text: string) => text.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const holdsFonts = (path: string) => /^word\/(document|header\d*|footer\d*|styles|numbering|footnotes|endnotes)\.xml$/.test(path);
const isTheme = (path: string) => /^word\/theme\/theme\d*\.xml$/.test(path);

// The fonts a Word file names, and the ones it carries inside it.
export function fontsIn(docx: Uint8Array): { names: string[]; embedded: string[] } {
  const files = unzip(docx);
  const names = new Set<string>();
  let themed = false;
  for (const [path, bytes] of Object.entries(files)) {
    if (!holdsFonts(path)) continue;
    const xml = strFromU8(bytes);
    for (const [, name] of xml.matchAll(LATIN)) names.add(unescaped(name));
    themed ||= /w:(ascii|hAnsi)Theme=/.test(xml);
  }
  if (themed) for (const [path, bytes] of Object.entries(files)) if (isTheme(path)) for (const [, name] of strFromU8(bytes).matchAll(THEME)) names.add(unescaped(name));
  const table = files['word/fontTable.xml'] ? all(parse(files['word/fontTable.xml']), 'font') : [];
  const embedded = table.filter((font) => children(font).some((node) => node.localName?.startsWith('embed'))).map((font) => font.getAttributeNS(W, 'name') ?? '');
  return { names: [...names], embedded };
}

// Calls fonts by other names throughout a Word file.
export function renameFonts(docx: Uint8Array, renames: Record<string, string>): Uint8Array {
  const files = unzip(docx);
  const renamed = (whole: string, name: string) => {
    const to = renames[unescaped(name)];
    return to ? whole.replace(`"${name}"`, `"${escape(to)}"`) : whole;
  };
  for (const [path, bytes] of Object.entries(files)) {
    if (holdsFonts(path)) files[path] = strToU8(strFromU8(bytes).replace(LATIN, renamed));
    else if (isTheme(path)) files[path] = strToU8(strFromU8(bytes).replace(THEME, renamed));
  }
  return zipSync(files, { level: 6 });
}

// ---- filling it in ----

export interface Signature {
  png: Uint8Array;
  // how wide it's printed, in millimetres, and its height for each unit of width
  width: number;
  ratio: number;
  name: string;
  post: string;
  institution: string;
}

export interface Filling {
  ref: string;
  date: string;
  // one for each place to sign, in order; none where nobody has been chosen yet
  signatures: (Signature | null)[];
  // leaves a tiny invisible mark at each place to sign, for the signing screen to find it by
  marked?: boolean;
}

export const placeMark = (index: number) => `\u00a7${index + 1}\u00a7`;
const escape = (text: string) => text.replace(/[<>&"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
const EMU = 36_000;

// a run of text, or whatever `inside` is, from XML that may use the w: prefix
function run(xml: XmlDocument, inside: string): Element {
  const piece = new DOMParser().parseFromString(`<w:r xmlns:w="${W}">${inside}</w:r>`, 'text/xml').documentElement!;
  return xml.importNode(piece, true) as Element;
}
const markOf = (xml: XmlDocument, index: number) => run(xml, `<w:rPr><w:color w:val="FFFFFF"/><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr><w:t xml:space="preserve">${placeMark(index)}</w:t>`);

function pictureOf(xml: XmlDocument, { width, ratio, name, post }: Signature, index: number): Element {
  const [cx, cy] = [Math.round(width * EMU), Math.round(width * ratio * EMU)];
  const id = 9000 + index;
  return run(
    xml,
    `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Signature ${index + 1}" descr="${escape(`Signature of ${[name, post].filter(Boolean).join(', ')}`)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="Signature ${index + 1}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${linkId(index)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`,
  );
}
const linkId = (index: number) => `csaSignature${index + 1}`;

// Takes the first marker by one of these names out of a paragraph, which Word may have split over several
// pieces of text, and puts `pieces` where it was. What came after it in the same run goes in a run of its
// own, with the same look.
function replaceMarker(paragraph: Element, names: string[], pieces: (look: Element | null) => Element[]): boolean {
  const texts = textsOf(paragraph);
  const whole = texts.map((text) => text.textContent ?? '').join('');
  const match = [...whole.matchAll(MARKER)].find(([, found]) => names.includes(found.toLowerCase()));
  if (!match) return false;
  const [from, to] = [match.index, match.index + match[0].length];
  let at = 0;
  let placed = false;
  for (const text of texts) {
    const words = text.textContent ?? '';
    const [start, end] = [Math.max(from - at, 0), Math.min(to - at, words.length)];
    at += words.length;
    if (start >= end) continue;
    if (placed) {
      text.textContent = words.slice(end);
      text.setAttribute('xml:space', 'preserve');
      continue;
    }
    placed = true;
    const first = text.parentNode as Element;
    const look = child(first, 'rPr') ?? null;
    text.textContent = words.slice(0, start);
    text.setAttribute('xml:space', 'preserve');
    const rest = first.cloneNode(false) as Element;
    if (look) rest.appendChild(look.cloneNode(true));
    const tail = text.cloneNode(false) as Element;
    tail.textContent = words.slice(end);
    if (tail.textContent) rest.appendChild(tail);
    while (text.nextSibling) rest.appendChild(text.nextSibling);
    const parent = first.parentNode!;
    const next = first.nextSibling;
    for (const piece of pieces(look)) parent.insertBefore(piece, next);
    if (children(rest).some((node) => node.localName !== 'rPr')) parent.insertBefore(rest, next);
  }
  return true;
}

// puts words in a marker's place, as often as it's there, in the look of the text around it
function replaceWords(paragraph: Element, name: string, value: string) {
  const xml = paragraph.ownerDocument as XmlDocument;
  const words = (look: Element | null) => {
    const piece = run(xml, `<w:t xml:space="preserve">${escape(value)}</w:t>`);
    if (look) piece.insertBefore(look.cloneNode(true), piece.firstChild);
    return [piece];
  };
  while (replaceMarker(paragraph, [name], words));
}

// A paragraph's settings with some of them changed. The schema wants them in a fixed order.
const ORDER = ['pStyle', 'keepNext', 'keepLines', 'pageBreakBefore', 'framePr', 'widowControl', 'numPr', 'suppressLineNumbers', 'pBdr', 'shd', 'tabs', 'suppressAutoHyphens', 'kinsoku', 'wordWrap', 'overflowPunct', 'topLinePunct', 'autoSpaceDE', 'autoSpaceDN', 'bidi', 'adjustRightInd', 'snapToGrid', 'spacing', 'ind', 'contextualSpacing', 'mirrorIndents', 'suppressOverlap', 'jc', 'textDirection', 'textAlignment', 'textboxTightWrap', 'outlineLvl', 'divId', 'cnfStyle', 'rPr', 'sectPr', 'pPrChange'];
function settingsWith(xml: XmlDocument, old: Element | undefined, changes: string, without: string[] = []): Element {
  const changed = children(new DOMParser().parseFromString(`<w:pPr xmlns:w="${W}">${changes}</w:pPr>`, 'text/xml').documentElement!).map((node) => xml.importNode(node, true) as Element);
  const gone = new Set([...without, ...changed.map((node) => node.localName)]);
  const kept = old ? children(old).filter((node) => !gone.has(node.localName)).map((node) => node.cloneNode(true) as Element) : [];
  const settings = xml.createElementNS(W, 'w:pPr');
  for (const node of [...kept, ...changed].sort((a, b) => ORDER.indexOf(a.localName!) - ORDER.indexOf(b.localName!))) settings.appendChild(node);
  return settings;
}

// {{s}}: only the signature, right where the marker is. A line of a fixed height would cut it off, so a
// line with one in it grows to fit.
function placeSignature(paragraph: Element, signature: Signature, index: number, marked: boolean) {
  const xml = paragraph.ownerDocument as XmlDocument;
  replaceMarker(paragraph, Object.keys(SIGNS), () => [...(marked ? [markOf(xml, index)] : []), pictureOf(xml, signature, index)]);
  const old = child(paragraph, 'pPr');
  const spacing = old && child(old, 'spacing');
  const space = ['before', 'after'].map((side) => (spacing?.getAttributeNS(W, side) ? ` w:${side}="${spacing.getAttributeNS(W, side)}"` : '')).join('');
  // kept with what's under it: a signature never sits on one page with its name on the next
  const settings = settingsWith(xml, old, `<w:keepNext/><w:spacing${space} w:line="240" w:lineRule="auto"/>`);
  if (old) paragraph.replaceChild(settings, old);
  else paragraph.insertBefore(settings, paragraph.firstChild);
}

// what the next paragraph with anything in it says
function nextWords(paragraph: Element): string {
  for (let next = paragraph.nextSibling; next; next = next.nextSibling) {
    const words = isW(next, 'p') ? wordsOf(next).trim() : '';
    if (words) return words;
  }
  return '';
}

// {{sign}}: the signature on a line of its own, then the name, the post under it, the institution and the
// date in one paragraph, all kept together on one page with the marker's own alignment and look.
function placeBlock(paragraph: Element, signature: Signature, date: string, index: number, marked: boolean) {
  const xml = paragraph.ownerDocument as XmlDocument;
  const old = child(paragraph, 'pPr');
  const look = child(textsOf(paragraph)[0].parentNode as Element, 'rPr');
  const fresh = (changes: string, without: string[]) => {
    const next = xml.createElementNS(W, 'w:p');
    next.appendChild(settingsWith(xml, old, changes, ['rPr', 'sectPr', 'numPr', ...without]));
    return next;
  };
  const styled = (inside: string, heavy = false) => {
    const piece = run(xml, inside);
    const own = look ? (look.cloneNode(true) as Element) : xml.createElementNS(W, 'w:rPr');
    if (heavy) for (const name of ['b', 'bCs']) if (!child(own, name)) own.insertBefore(xml.createElementNS(W, `w:${name}`), children(own).find((node) => !['rStyle', 'rFonts', 'b'].includes(node.localName ?? '')) ?? null);
    piece.insertBefore(own, piece.firstChild);
    return piece;
  };

  const picture = fresh('<w:keepNext/><w:keepLines/><w:spacing w:before="80" w:after="100" w:line="240" w:lineRule="auto"/>', []);
  if (marked) picture.appendChild(markOf(xml, index));
  picture.appendChild(pictureOf(xml, signature, index));

  // the date is left out where the document has a {{date}} of its own right under the signature
  const dated = markersIn(nextWords(paragraph)).includes('date');
  const words = fresh('<w:keepLines/>', ['keepNext']);
  words.appendChild(styled(`<w:t xml:space="preserve">${escape(signature.name)}</w:t>`, true));
  for (const line of [signature.post, signature.institution, dated ? '' : `Signed on ${date}`].filter(Boolean)) words.appendChild(styled(`<w:br/><w:t xml:space="preserve">${escape(line)}</w:t>`));

  const parent = paragraph.parentNode!;
  parent.insertBefore(picture, paragraph);
  parent.insertBefore(words, paragraph);
  // a section can end in this very paragraph, so its settings stay behind
  const section = old && child(old, 'sectPr');
  if (section) child(words, 'pPr')!.appendChild(section);
  parent.removeChild(paragraph);
}

// Fills in a Word file's markers. A place nobody has been chosen for keeps its marker.
// A preview leaves room for each signature and no more: the signing screen draws the signature there itself,
// so that choosing or resizing one shows at once. Where nobody has been chosen, it's the usual room.
const CLEAR = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=', 'base64');
const ROOM = { png: CLEAR, width: 48, ratio: 0.4, name: '', post: '', institution: '' };

export function fillWord(docx: Uint8Array, { ref, date, signatures, marked = false }: Filling): Uint8Array {
  const { files, parts } = open(docx);
  const pictures: { id: string; path: string }[] = [];

  let place = 0;
  for (const { xml } of parts) {
    // every block looks at the paragraph after it for a {{date}}, so those are filled in last
    const waiting: Element[] = [];
    for (const paragraph of all(xml, 'p')) {
      const names = markersIn(wordsOf(paragraph));
      if (!names.length) continue;
      waiting.push(paragraph);
      for (const name of names) {
        if (!(name in SIGNS)) continue;
        const index = place++;
        const signature = signatures[index] ?? (marked ? ROOM : null);
        if (!signature) continue;
        const path = `media/csa-signature-${index + 1}.png`;
        files[`word/${path}`] = marked ? CLEAR : signature.png;
        pictures.push({ id: linkId(index), path });
        if (SIGNS[name] === 'signature' || signature === ROOM) placeSignature(paragraph, signature, index, marked);
        else placeBlock(paragraph, signature, date, index, marked);
      }
    }
    for (const paragraph of waiting) {
      if (!paragraph.parentNode) continue;
      replaceWords(paragraph, 'ref', ref);
      replaceWords(paragraph, 'date', date);
    }
  }

  const relsPath = 'word/_rels/document.xml.rels';
  const links = parse(files[relsPath] ?? strToU8(`<Relationships xmlns="${REL}"/>`));
  for (const { id, path } of pictures) {
    const link = links.createElementNS(REL, 'Relationship');
    link.setAttribute('Id', id);
    link.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image');
    link.setAttribute('Target', path);
    links.documentElement!.appendChild(link);
  }
  files[relsPath] = print(links);

  const types = parse(files['[Content_Types].xml']);
  const root = types.documentElement!;
  if (!children(root).some((type) => type.localName === 'Default' && type.getAttribute('Extension')?.toLowerCase() === 'png')) {
    const type = types.createElementNS(root.namespaceURI, 'Default');
    type.setAttribute('Extension', 'png');
    type.setAttribute('ContentType', 'image/png');
    root.insertBefore(type, root.firstChild);
  }
  files['[Content_Types].xml'] = print(types);

  for (const { path, xml } of parts) files[path] = print(xml);
  return zipSync(files, { level: 6 });
}
