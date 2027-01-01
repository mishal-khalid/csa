import { nextReference, sameAs } from './references.js';

const of = (type: string, ...references: string[]) => references.map((reference) => ({ reference, type, year: 2026 }));

describe('the next reference number', () => {
  it('continues each institution’s own way of writing it', () => {
    expect(nextReference(of('Corporate Release', 'EGC/2026/01'), 'Corporate Release', 2026)).toBe('EGC/2026/02');
    expect(nextReference(of('Corporate Release', 'P10(CR-26)/01/01'), 'Corporate Release', 2026)).toBe('P10(CR-26)/01/02');
    expect(nextReference([...of('Press Release', 'H95/PR/26/001'), ...of('Announcement', 'H95/AN/26/001')], 'Press Release', 2026)).toBe('H95/PR/26/002');
    expect(nextReference([...of('Circular', 'DER-001/CIR/2026/763'), ...of('Memorandum', 'DER-001/MEMO/2026/09')], 'Memorandum', 2026)).toBe('DER-001/MEMO/2026/10');
  });

  it('carries on one count across types where an institution keeps one', () => {
    const documents = [...of('Charter', 'EMPC/CH-1/2026'), ...of('Appointment', 'EMPC/J-2/2026', 'EMPC/J-3/2026'), ...of('Notice', 'EMPC/A-4/2026', 'EMPC/A-5/2026', 'EMPC/A-8/2026'), ...of('Board Circular', 'EMPC/BC-6/2026', 'EMPC/BC-7/2026'), ...of('Appointment Letter', 'EMPC/AL-9/2026')];
    expect(nextReference(documents, 'Notice', 2026)).toBe('EMPC/A-10/2026');
  });

  it('starts again with a new year, where the year is in it', () => {
    expect(nextReference(of('Corporate Release', 'EGC/2026/01', 'EGC/2026/02'), 'Corporate Release', 2027)).toBe('EGC/2027/01');
    expect(nextReference(of('Press Release', 'H95/PR/26/014'), 'Press Release', 2027)).toBe('H95/PR/27/001');
    expect(nextReference(of('Letter', 'AB-7', 'AB-8'), 'Letter', 2027)).toBe('AB-9');
  });

  it('has nothing to offer for the first of its kind', () => {
    expect(nextReference(of('Notice', 'EGC/2026/01'), 'Letter', 2026)).toBeNull();
  });

  it('tells the same number written two ways', () => {
    expect(sameAs('egc / 2026 / 1')).toBe(sameAs('EGC/2026/01'));
    expect(sameAs('EGC/2026/10')).not.toBe(sameAs('EGC/2026/1'));
  });
});
