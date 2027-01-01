// What a document says about itself: its title, number and date, and the lines the filing rules look at.
// The same for a Word file on its way to being signed and for a finished PDF.

import { groupLines, THAANA } from '../gazette/read/lines.js';
import { loadPages } from '../gazette/read/pdf.js';
import type { Reading } from './filing.js';
import { knownTypes, nameKey } from './filing.js';
import type { WordFile } from './word.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const LONGEST_TEXT = 60_000;

interface Row {
  text: string;
  size: number | null;
  bold: boolean;
  title?: boolean;
}

// "17 December 2026", "December 17, 2026", "17/12/2026" → 2026-12-17
export function dateIn(text: string): string | null {
  const month = MONTHS.join('|');
  const long = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?: of)? (${month}),? (20\\d{2})\\b`, 'i').exec(text);
  const american = new RegExp(`\\b(${month}) (\\d{1,2})(?:st|nd|rd|th)?,? (20\\d{2})\\b`, 'i').exec(text);
  const short = /(?<![\d/])(\d{1,2})[/.](\d{1,2})[/.](20\d{2})(?![\d/])/.exec(text);
  const found = long ? [long[3], MONTHS.indexOf(long[2].toLowerCase()) + 1, long[1]] : american ? [american[3], MONTHS.indexOf(american[1].toLowerCase()) + 1, american[2]] : short ? [short[3], short[2], short[1]] : null;
  if (!found) return null;
  const iso = `${found[0]}-${String(found[1]).padStart(2, '0')}-${String(found[2]).padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

// letters and numbers joined by strokes: "H95/PR/26/001", "P10(CR-26)/01/01", "CSA-TPO/N/2026/4532"
const WITH_STROKES = /(?<![\p{L}\d/(])[A-Z0-9][A-Z0-9-]*(?:\([A-Z0-9-]+\))?(?:\s?\/\s?[A-Z0-9(][A-Z0-9()-]*)+(?![\p{L}\d/])/gu;
// a number that only its type makes sense of: "Act Number 3/2026"
const AFTER_TYPE = /^.{0,40}\b(?:number|no\.?)\s*:?\s*([A-Z]{0,2}-?\d{1,4}\/20\d{2})\)?$/i;
const isReference = (text: string) => /\d/.test(text) && /[A-Z]/.test(text);

// the number it goes by, from its first lines. One in brackets is another document's.
export function referenceIn(lines: string[]): string {
  const short = lines.filter((line) => line.length <= 100);
  // the first thing it says: "President's Order Number 07/2026"
  const first = short.slice(0, 4).find((line) => TYPE_ONLY.test(line) && AFTER_TYPE.test(line));
  if (first) return AFTER_TYPE.exec(first)![1];
  const count = (text: string, sign: string) => text.split(sign).length - 1;
  for (const line of short) {
    for (const match of line.matchAll(WITH_STROKES)) {
      const [found] = match;
      const before = line.slice(0, match.index);
      if (isReference(found) && count(found, '(') === count(found, ')') && count(before, '(') <= count(before, ')')) return found.replace(/\s/g, '');
    }
  }
  // a whole line, however it's written: "GZT-G1"
  for (const line of short) {
    const labelled = /^(?:our )?ref(?:erence)?\.?(?:\s*(?:no|number)\.?)?\s*[:.]\s*(\S{2,30})$/i.exec(line);
    if (labelled && /\d/.test(labelled[1])) return labelled[1];
  }
  return short.slice(0, 8).map((line) => AFTER_TYPE.exec(line)?.[1]).find(Boolean) ?? '';
}

// The date it was made: beside "Date", or on a short line near the top; where it says it was issued or
// signed; or on a short line near its end. A date in the middle of a sentence is about something else.
function dateOf(top: string[], lines: string[]): string | null {
  const short = (line: string) => line.length <= 70;
  const first = (some: string[]) => some.map(dateIn).find(Boolean) ?? null;
  const signed = lines.flatMap((line, i) => (/\b(?:issued|signed|dated|made|published) (?:on|this)\b/i.test(line) ? [`${line} ${lines[i + 1] ?? ''}`.replace(/^.*?\b(?:issued|signed|dated|made|published) (?:on|this)\b/i, '').slice(0, 60)] : [])).reverse();
  return first(top.filter((line) => /\bdated?\b\s*:?/i.test(line) && short(line))) ?? first(top.slice(0, 14).filter(short)) ?? first(signed) ?? first(lines.slice(-15).filter(short).reverse());
}

const TYPE_ONLY = new RegExp(`^(the )?(${knownTypes.map((type) => type.replace(/’/g, '[’\']')).join('|')})s?( (number|no\\.?)( .*)?)?$`, 'i');
const NOT_A_TITLE = /^(whereas|(table of )?contents$|i, |date|ref(erence)?\b|no\b|number\b|to\b|from\b|attention|subject|dear|page|volume|بسم)|@|www\.|^\d[\d\s/.-]*$/i;

// its title: in Word's Title style, or else the largest type near the top that isn't a letterhead, a
// number or only what kind of document it is
function titleOf(rows: Row[], header: string[]): string {
  const headed = new Set(header.map(nameKey));
  const fits = (row: Row) => {
    const text = row.text.trim();
    return text.length >= 4 && !TYPE_ONLY.test(text) && !NOT_A_TITLE.test(text) && !headed.has(nameKey(text)) && !(text.length <= 60 && referenceIn([text]));
  };
  const styled = rows.filter((row) => row.title && fits(row));
  if (styled.length) return styled.map(({ text }) => text).join(' ');
  const top = rows.slice(0, 30);
  const labelled = top.map(({ text }) => /^(?:subject|re|title)\s*:\s*(.{4,})$/i.exec(text)?.[1]).find(Boolean);
  if (labelled) return labelled;
  // the line after its type and number: "President's Order Number 07/2026", then what it's about
  // (in a Word file, {{ref}} may still be in the number's place)
  const numbered = top.slice(0, 8).findIndex(({ text }) => TYPE_ONLY.test(text) && /\d|\b(number|no\.?)$/i.test(text));
  if (numbered >= 0) {
    const after = top.slice(numbered + 1, numbered + 4);
    const end = after.findIndex((row, i) => !fits(row) || (i > 0 && row.text.length > after[i - 1].text.length * 1.15));
    const named = (end < 0 ? after : after.slice(0, end)).map(({ text }) => text).join(' ');
    if (named && named.length <= 250) return named;
  }
  const sizes = top.filter(fits).map(({ size }) => size ?? 0);
  const largest = Math.max(0, ...sizes);
  const ordinary = rows.map(({ size }) => size ?? 0).sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 0;
  const first = top.findIndex((row) => fits(row) && (largest > ordinary + 0.5 ? (row.size ?? 0) > largest - 0.5 : row.bold && row.text.length < 160));
  if (first < 0) return top.find(fits)?.text ?? '';
  let title = top[first].text;
  let before = title.length;
  for (const row of top.slice(first + 1, first + 5)) {
    // a title that runs on fills its line first: a longer line after a short one is the text starting
    if (row.text.length > before * 1.15) break;
    before = row.text.length;
    if (!fits(row) || Math.abs((row.size ?? 0) - (top[first].size ?? 0)) > 0.5 || row.bold !== top[first].bold) break;
    title += ` ${row.text}`;
  }
  return title.length <= 300 ? title : top[first].text;
}

function readingFrom(rows: Row[], header: string[], footer: string[], logos: string[]): Reading {
  const lines = rows.map(({ text }) => text).filter(Boolean);
  const text = lines.join('\n').slice(0, LONGEST_TEXT);
  const thaana = text.match(new RegExp(THAANA.source, 'g'))?.length ?? 0;
  const top = lines.slice(0, 24);
  return {
    title: titleOf(rows, header).replace(/\s+/g, ' ').trim().slice(0, 300),
    reference: referenceIn([...header, ...top]),
    date: dateOf([...header, ...top], lines),
    language: thaana > (text.match(/[A-Za-z]/g)?.length ?? 0) ? 'dv' : 'en',
    header: header.slice(0, 12),
    footer: footer.slice(0, 12),
    top,
    tail: lines.slice(-12),
    text,
    logos,
  };
}

export const readingOfWord = (file: WordFile): Reading => readingFrom(file.lines, file.header, file.footer, file.logos);

export async function readingOfPdf(bytes: Uint8Array): Promise<Reading & { pages: number }> {
  const pages = await loadPages(bytes);
  const header: string[] = [];
  const footer: string[] = [];
  const rows: Row[] = [];
  let first = true;
  const read = pages.map((page) => ({ page, lines: groupLines(page.number, page.items.filter((item) => item.size >= 3)) }));
  // what's at the same height on every page, or nearly, is a letterhead or a footer
  const places = new Map<string, Set<number>>();
  const placeOf = (line: { text: string; y: number }) => `${Math.round(line.y / 4)} ${line.text}`;
  for (const { page, lines } of read) for (const line of lines) places.set(placeOf(line), (places.get(placeOf(line)) ?? new Set()).add(page.number));
  const repeats = (line: { text: string; y: number }) => pages.length > 1 && places.get(placeOf(line))!.size >= Math.max(2, Math.ceil(pages.length * 0.6));
  for (const { page, lines } of read) {
    // a Gazette cover only repeats what the document says
    if (page.number === 1 && pages.length > 1 && lines.some((line) => /CSA Gazette/.test(line.text) && line.size >= 30)) continue;
    for (const line of lines) {
      const row = { text: line.text.replace(/\s+/g, ' ').trim(), size: line.size, bold: line.bold };
      const margin = repeats(line);
      if (line.y > page.height - 62 || (margin && line.y > page.height / 2)) {
        if (first) header.push(row.text);
      } else if (line.y < 60 || margin) {
        if (first) footer.push(row.text);
      } else if (row.text) rows.push(row);
    }
    first = false;
  }
  return { ...readingFrom(rows, header, footer, []), pages: pages.length };
}
