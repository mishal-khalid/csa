import { fileIt, folderName, marksOf, nameKey, type Known, type Reading } from './filing.js';
import { dateIn, readingOfWord, referenceIn } from './reading.js';
import { p, title, wordFile } from '../../test/word-file.js';
import { readWord } from './word.js';

const reading = (more: Partial<Reading>): Reading => ({ title: '', reference: '', date: null, language: 'en', header: [], footer: [], top: [], tail: [], text: '', logos: [], ...more });
const known: Known = {
  institutions: [
    { id: 'csa', names: ['Continental Security Agency'] },
    { id: 'tpo', names: ['The President’s Office', 'The Director’s Office'] },
    { id: 'det', names: ['Department of Economy and Trade'] },
    { id: 'egc', names: ['Ethos Group of Companies CPbc. LLC.'] },
    { id: 'wtc', names: ['World Tourism Corporation CPbc.'] },
  ],
  documents: [],
};
const filed = (more: Partial<Reading>, at: string[] = [], documents: Known['documents'] = []) => fileIt(reading(more), { ...known, documents }, at);

describe('whose folder a document goes in', () => {
  it('goes by the letterhead, and by the CSA’s own only when no one else is on it', () => {
    expect(filed({ header: ['Continental Security Agency', 'Department of Economy & Trade'] }).institutionId).toBe('csa');
    expect(filed({ header: ['Continental Security Agency', 'DEPARTMENT OF ECONOMY AND TRADE'] })).toMatchObject({ institutionId: 'det', by: { institution: 'letterhead' } });
    expect(filed({ header: ['World Tourism Corporation'] }).institutionId).toBe('wtc');
  });

  it('files an Order under the office that issues them, whoever it’s about', () => {
    const order = filed({ top: ['President’s Order Number 07/2026', 'Establishment of the World Tourism Corporation CPbc.'], reference: '07/2026', title: 'Establishment of the World Tourism Corporation CPbc.' });
    expect(order).toMatchObject({ institutionId: 'tpo', type: 'President’s Order' });
  });

  it('takes a name with either kind of apostrophe as the same one', () => {
    expect(nameKey("The President's Office")).toBe(nameKey('The President’s Office'));
    expect(filed({ header: ["The Director's Office"] }).institutionId).toBe('tpo');
  });

  it('knows an office by its letters in the number', () => {
    expect(filed({ reference: 'EGC/2026/02' })).toMatchObject({ institutionId: 'egc', by: { institution: 'reference' } });
  });

  it('goes by where whoever signs it has their post', () => {
    expect(filed({}, ['wtc'])).toMatchObject({ institutionId: 'wtc', by: { institution: 'signatory' } });
    expect(filed({}, ['wtc', 'egc']).institutionId).toBeNull();
  });

  it('starts a new folder for a name it doesn’t know, and never for a sentence', () => {
    expect(filed({ footer: ['Ethos General Hospital Michigan'] })).toMatchObject({ institutionId: null, newInstitution: 'Ethos General Hospital Michigan', by: { institution: 'new' } });
    expect(filed({ header: ['NORTHERN HARBOUR AUTHORITY'] }).newInstitution).toBe('Northern Harbour Authority');
    expect(filed({ top: ['The Board of the hospital met on Monday', 'and agreed the following'] }).newInstitution).toBeNull();
  });

  it('only has to be told once', () => {
    const logos = ['a'.repeat(64)];
    const before = [{ institutionId: 'det', type: 'Notice', reference: 'X7(Q)/2026/01', marks: marksOf(reading({ logos })) }];
    expect(filed({ reference: 'X7(Q)/2026/02' }, [], before)).toMatchObject({ institutionId: 'det', type: 'Notice' });
    expect(filed({ logos }, [], before)).toMatchObject({ institutionId: 'det', by: { institution: 'letterhead' } });
  });
});

describe('what type a document is', () => {
  it.each([
    [{ top: ['NOTICE', 'Office hours'] }, 'Notice'],
    [{ title: 'Joint Announcement on the Official Logos', top: ['Charter'] }, 'Announcement'],
    [{ title: 'Public Bonds Companies Act' }, 'Act'],
    [{ top: ['Act Number 3/2026'] }, 'Act'],
    [{ reference: 'DER-001/CIR/2026/763', title: 'Placement of the Institute' }, 'Circular'],
    [{ reference: 'P10(CR-26)/01/01' }, 'Corporate Release'],
    [{ text: 'In this Agreement … this Agreement is made' }, 'Agreement'],
    [{ top: ['Dear Sir,'] }, 'Letter'],
    [{ title: 'Things to remember' }, null],
  ])('%j', (more, type) => expect(filed(more as Partial<Reading>).type).toBe(type));

  it('names folders for many', () => {
    expect(['Act', 'Policy', 'President’s Order', 'Minutes', 'Charter'].map(folderName)).toEqual(['Acts', 'Policies', 'President’s Orders', 'Minutes', 'Charters']);
  });
});

describe('reading a document', () => {
  it('finds its own number, not another’s in brackets', () => {
    expect(referenceIn(['Reference No.: H95/PR/26/001 Date: 17 December 2026'])).toBe('H95/PR/26/001');
    expect(referenceIn(['P10(CR-26)/01/01 29 December 2026'])).toBe('P10(CR-26)/01/01');
    expect(referenceIn(['President’s Order Number 06/2026', 'Mandate', 'See CSA/TDO/2026/CIR/02'])).toBe('06/2026');
    expect(referenceIn(['under the Charter (Charter Number EMPC/CH-1/2026).', 'on 17/12/2026 and/or later'])).toBe('');
  });

  it('reads dates however they’re written', () => {
    expect(['17 December 2026', 'December 17, 2026', '17/12/2026', '31 February 2026'].map(dateIn)).toEqual(['2026-12-17', '2026-12-17', '2026-12-17', null]);
  });

  it('reads a Word file’s title', () => {
    expect(readingOfWord(readWord(wordFile(p('World Tourism Corporation') + title('A New Season') + p('{{s}}')))).title).toBe('A New Season');
    // the line under an Order's number, even while the number is still to be given
    expect(readingOfWord(readWord(wordFile(p('President’s Order Number {{ref}}') + p('Order on Winter Hours') + p('President’s Order') + p('{{s}}')))).title).toBe('Order on Winter Hours');
  });
});
