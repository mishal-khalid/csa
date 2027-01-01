// Which folder a document belongs in: whose it is, what type it is and its year. Everything is decided by
// fixed rules over what's written in it (no AI), so the same document always goes to the same place, and
// each answer says what it was decided by. What the rules can't tell is left for whoever is filing it,
// and since they also look at where earlier documents like it were put, they only have to be told once.

import { isOwn, prefixOf, sameAs, shapeOf } from './references.js';

export interface Reading {
  title: string;
  reference: string;
  // the date printed in it, if there is one (YYYY-MM-DD)
  date: string | null;
  language: 'en' | 'dv';
  header: string[];
  footer: string[];
  // the first lines under the header, the last ones, and everything it says
  top: string[];
  tail: string[];
  text: string;
  // its letterhead's logo, by its SHA-256, where the file shows it
  logos: string[];
}

export interface Known {
  institutions: { id: string; names: string[] }[];
  // what's in the library already, latest first
  documents: { institutionId: string; type: string; reference: string; marks: string[] }[];
}

export type Evidence = 'letterhead' | 'reference' | 'signatory' | 'text' | 'heading' | 'title' | 'new';
export interface Filing {
  institutionId: string | null;
  // the name on its letterhead, where nobody by that name has a folder yet
  newInstitution: string | null;
  type: string | null;
  by: { institution?: Evidence; type?: Evidence };
}

// ---- types ----

// the kinds of document known by name: what each calls itself, and its usual short forms in a reference
// (`of`: who it always comes from, whoever it's about)
const TYPES: { type: string; says: RegExp; codes?: string[]; of?: string }[] = [
  { type: 'President’s Order', says: /president['’]s order/, codes: ['PO'], of: 'The President’s Office' },
  { type: 'Director’s Order', says: /director['’]s order/, codes: ['DO'], of: 'The President’s Office' },
  { type: 'Executive Mandate', says: /executive mandate/, codes: ['EM'], of: 'The President’s Office' },
  { type: 'Corporate Release', says: /corporate release/, codes: ['CR'] },
  { type: 'Press Release', says: /press release|media release|news release|ނޫސް ބަޔާން/, codes: ['PR'] },
  { type: 'Appointment Letter', says: /(letter of appointment|appointment letter)/, codes: ['AL'] },
  { type: 'Announcement', says: /announcement|އިޢުލާން|އިއުލާން/, codes: ['AN', 'ANN'] },
  { type: 'Circular', says: /circular|ސަރކިއުލަރ/, codes: ['CIR', 'CIRC'] },
  { type: 'Memorandum', says: /memorandum|memo/, codes: ['MEMO', 'MEM'] },
  { type: 'Regulation', says: /regulations?|ޤަވާއިދު/, codes: ['REG'] },
  { type: 'Guideline', says: /guidelines?/, codes: ['GL'] },
  { type: 'Policy', says: /policy/, codes: ['POL'] },
  { type: 'Notice', says: /notice|notification/, codes: ['N', 'NOT'] },
  { type: 'Directive', says: /directive/, codes: ['DIR'] },
  { type: 'Act', says: /act/ },
  { type: 'Charter', says: /charter/ },
  { type: 'Resolution', says: /resolution/, codes: ['RES'] },
  { type: 'Agreement', says: /agreement|memorandum of understanding|contract/, codes: ['AGR', 'MOU'] },
  { type: 'Certificate', says: /certificate/, codes: ['CERT'] },
  { type: 'Minutes', says: /minutes( of .*)?/, codes: ['MIN'] },
  { type: 'Report', says: /(annual |final |progress )?report/, codes: ['REP', 'RPT'] },
  { type: 'Invoice', says: /invoice/, codes: ['INV'] },
  { type: 'Declaration', says: /declaration/ },
  { type: 'Founding Document', says: /founding document/ },
];
export const knownTypes = TYPES.map(({ type }) => type);

const quiet = (text: string) => text.normalize('NFKC').replace(/['‘’]/g, '’').replace(/\s+/g, ' ').trim().toLowerCase();

// a folder holds many: "Act" → "Acts", "Policy" → "Policies"
export function folderName(type: string): string {
  if (/s$/i.test(type)) return type;
  if (/[^aeiou]y$/i.test(type)) return `${type.slice(0, -1)}ies`;
  if (/(ch|sh|x)$/i.test(type)) return `${type}es`;
  return `${type}s`;
}

function typeOf(reading: Reading, known: Known): { type: string; by: Evidence } | null {
  // a document numbered just like an earlier one is of its type
  if (isOwn(reading.reference)) {
    const twin = known.documents.find((one) => one.reference && shapeOf(one.reference) === shapeOf(reading.reference));
    if (twin) return { type: twin.type, by: 'reference' };
  }
  const named = (words: string) => TYPES.find(({ says }) => new RegExp(`^(?:${says.source})$`, 'u').test(words));
  const title = quiet(reading.title);
  const titled = (pattern: (says: string) => string) => TYPES.find(({ says }) => new RegExp(pattern(says.source), 'u').test(title));
  // its title starts with what it is: "Policy on the Ethos Senate", "Joint Announcement on…"
  const starts = titled((says) => `^(?:the )?(?:joint |public |general |official |final |draft )?(?:${says})(?:\\s?:| (?:on|of|for|to|regarding|concerning)\\b|$)`);
  if (starts) return { type: starts.type, by: 'title' };
  // a line that says what it is and nothing more: "NOTICE"
  const bare = [...reading.top.slice(0, 14), ...reading.header].map((line) => quiet(line).replace(/^(the|a|an)\s+/, '').replace(/[:.\s]+$/, ''));
  const heading = bare.map(named).find(Boolean);
  if (heading) return { type: heading.type, by: 'heading' };
  // or ends with it: "Public Bonds Companies Act"
  const ends = titled((says) => `(?:^| )(?:${says})$`);
  if (ends) return { type: ends.type, by: 'title' };
  // or with its number: "Act Number 3/2026"
  const numbered = bare.map((words) => /\d/.test(words) && named(words.replace(/\s*(number|no\.?|issue)?\s*:?\s*[\p{L}]{0,6}[-–]?\d[\d\p{L}/().-]*$/u, ''))).find(Boolean);
  if (numbered) return { type: numbered.type, by: 'heading' };
  // a short form in its number: H95/PR/26/001
  const codes: string[] = sameAs(reading.reference).match(/[A-Z]+/g) ?? [];
  const coded = TYPES.find(({ codes: own }) => own?.some((code) => codes.includes(code)));
  if (coded && isOwn(reading.reference)) return { type: coded.type, by: 'reference' };
  // what it calls itself: "this Circular"
  const counts = TYPES.map(({ type, says }) => ({ type, count: [...quiet(reading.text).matchAll(new RegExp(`\\bthis (?:${says.source})\\b`, 'gu'))].length })).sort((a, b) => b.count - a.count);
  if (counts[0].count >= 2) return { type: counts[0].type, by: 'text' };
  if (reading.top.some((line) => /^dear\b/i.test(line)) || /\byours (sincerely|faithfully|truly)\b/i.test(reading.text)) return { type: 'Letter', by: 'text' };
  return null;
}

// ---- institutions ----

// how companies end their names, which letterheads leave out as often as not
const ENDINGS = /\b(cpbc|llc|ltd|limited|inc|incorporated|plc|pvt|private limited)\b\.?/g;
export const nameKey = (name: string) =>
  quiet(name)
    .replace(/[.,]/g, ' ')
    .replace(ENDINGS, ' ')
    .replace(/’/g, '')
    .replace(/[^\p{L}\p{M}\p{N}&]+/gu, ' ')
    .replace(/^(the)\s+/, '')
    .trim();
// the whole CSA: on the letterhead of everything under it, so any other name there counts before it
const ROOT = nameKey('Continental Security Agency');

// words an organisation's name has in it, for knowing one that isn't in the library yet
const ORGANISATION = /\b(agency|association|assembly|authority|bank|board|bureau|center|centre|club|college|commission|committee|company|companies|congress|corporation|corps|council|court|department|directorate|federation|foundation|group|holdings|hospital|institute|institution|ministry|office|organi[sz]ation|parliament|party|school|secretariat|senate|service|services|society|syndicate|trust|union|university)\b/i;

const within = (text: string, key: string) => key.length >= 4 && ` ${text} `.includes(` ${key} `);

// the line a letterhead can be known by next time
const letterheadOf = (reading: Reading) => reading.header.map(nameKey).find((line) => line.length >= 6 && !/^\d+$/.test(line)) ?? null;
export function marksOf(reading: Reading): string[] {
  const line = letterheadOf(reading);
  return [...reading.logos.map((logo) => `logo:${logo}`), ...(line && line !== ROOT ? [`head:${line.slice(0, 120)}`] : [])];
}

const SMALL = new Set(['of', 'and', 'for', 'in', 'on', 'the', 'to', '&']);

// the letters a name goes by in a reference: "The Director's Office" is TDO, "Ethos Group of Companies" EGC
const initialsOf = (name: string) => {
  const words = quiet(name).replace(ENDINGS, ' ').replace(/’s\b/g, '').split(/[^\p{L}]+/u).filter(Boolean);
  const initials = (some: string[]) => some.map((word) => word[0]).join('').toUpperCase();
  return [initials(words), initials(words.filter((word) => !SMALL.has(word)))].filter((letters) => letters.length >= 3);
};

// whose name is in these lines: the first there, the longest if two start together, the CSA's own last
function namedIn(lines: string[], known: Known): string | null {
  const text = lines.map(nameKey).join(' | ');
  const found = known.institutions.flatMap(({ id, names }) =>
    names.map(nameKey).filter((key) => within(text.replace(/ \| /g, ' '), key)).map((key) => ({ id, key, at: text.replace(/ \| /g, ' ').indexOf(key), root: key === ROOT })),
  );
  found.sort((a, b) => Number(a.root) - Number(b.root) || a.at - b.at || b.key.length - a.key.length);
  return found[0]?.id ?? null;
}

// a name on the letterhead that looks like an organisation's, tidied from capitals
function newName(reading: Reading): string | null {
  const title = nameKey(reading.title);
  const isName = (line: string) => {
    const words = line.split(/\s+/);
    if (words.length < 2 || words.length > 10 || line.length > 90 || !ORGANISATION.test(line) || nameKey(line) === ROOT) return false;
    if (/[:;@[\]()]|\d{3,}/.test(line) || (/[.,]$/.test(line) && !/\b(CPbc|LLC|Ltd|Inc|Co)\.$/i.test(line))) return false;
    // names have capitals throughout, sentences don't
    return words.every((word) => SMALL.has(word.toLowerCase()) || !/^\p{Ll}/u.test(word)) && !/^(notice|circular|announcement|policy|minutes|report|appointment|letter|establishment|change|secretary|chair|head|member|director|president) /i.test(line);
  };
  const top = reading.top.slice(0, 4).filter((line) => !title.includes(nameKey(line)));
  const line = [...reading.header, ...top, ...reading.footer, ...reading.tail].map((one) => one.trim()).find(isName);
  if (!line) return null;
  if (line !== line.toUpperCase()) return line;
  return line.toLowerCase().split(/\s+/).map((word, i) => (i && SMALL.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1))).join(' ');
}

function institutionOf(reading: Reading, known: Known, type: string | null, signatoryAt: string[]): { id: string | null; name: string | null; by?: Evidence } {
  const marks = marksOf(reading);
  // written or headed just like something filed before
  const headed = known.documents.find((one) => one.marks.some((mark) => marks.includes(mark)));
  if (isOwn(reading.reference)) {
    const shape = shapeOf(reading.reference);
    const twin = known.documents.find((one) => one.reference && shapeOf(one.reference) === shape);
    if (twin) return { id: twin.institutionId, name: null, by: 'reference' };
  }
  if (headed) return { id: headed.institutionId, name: null, by: 'letterhead' };
  const called = (name: string) => known.institutions.find(({ names }) => names.some((one) => nameKey(one) === nameKey(name)))?.id ?? null;
  const issuer = TYPES.find((one) => one.type === type)?.of;
  if (issuer) return called(issuer) ? { id: called(issuer), name: null, by: 'heading' } : { id: null, name: issuer, by: 'heading' };
  const top = namedIn([...reading.header, ...reading.top.slice(0, 5)], known);
  const root = called(ROOT);
  if (top && top !== root) return { id: top, name: null, by: 'letterhead' };
  if (isOwn(reading.reference)) {
    // the same beginning as others' numbers, where only one institution uses it
    const users = new Set(known.documents.filter((one) => one.reference && isOwn(one.reference) && prefixOf(one.reference) === prefixOf(reading.reference)).map((one) => one.institutionId));
    if (users.size === 1 && prefixOf(reading.reference).length >= 2) return { id: [...users][0], name: null, by: 'reference' };
    const letters: string[] = sameAs(reading.reference).match(/[A-Z]+/g) ?? [];
    const lettered = known.institutions.filter(({ names }) => names.flatMap(initialsOf).some((initials) => letters.includes(initials)));
    if (lettered.length === 1) return { id: lettered[0].id, name: null, by: 'reference' };
  }
  // where whoever signs it has their post
  if (new Set(signatoryAt).size === 1) return { id: signatoryAt[0], name: null, by: 'signatory' };
  // the CSA's own letterhead, and no one else's name on it
  if (top) return { id: top, name: null, by: 'letterhead' };
  const foot = namedIn(reading.footer, known) ?? known.institutions.find(({ names }) => reading.tail.some((line) => names.some((name) => nameKey(name) === nameKey(line))))?.id;
  if (foot && foot !== root) return { id: foot, name: null, by: 'letterhead' };
  const fresh = newName(reading);
  if (fresh) return { id: null, name: fresh, by: 'new' };
  // named most often in the text, and at least twice
  const text = nameKey(reading.text);
  const counts = known.institutions
    .map(({ id, names }) => ({ id, count: Math.max(0, ...names.map(nameKey).filter((key) => key.length >= 4 && key !== ROOT).map((key) => text.split(key).length - 1)) }))
    .sort((a, b) => b.count - a.count);
  if (counts[0]?.count >= 2 && counts[0].count > (counts[1]?.count ?? 0)) return { id: counts[0].id, name: null, by: 'text' };
  return foot ? { id: foot, name: null, by: 'letterhead' } : { id: null, name: null };
}

export function fileIt(reading: Reading, known: Known, signatoryAt: string[] = []): Filing {
  const what = typeOf(reading, known);
  const whose = institutionOf(reading, known, what?.type ?? null, signatoryAt);
  return {
    institutionId: whose.id,
    newInstitution: whose.name,
    type: what?.type ?? null,
    by: { ...(whose.by ? { institution: whose.by } : {}), ...(what ? { type: what.by } : {}) },
  };
}
