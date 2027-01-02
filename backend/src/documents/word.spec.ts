import { strFromU8, unzipSync } from 'fflate';
import { png } from '../../test/png.js';
import { p, title, wordFile } from '../../test/word-file.js';
import { fillWord, fontsIn, placeMark, readWord, renameFonts } from './word.js';

const codeOf = (work: () => unknown) => {
  try {
    work();
  } catch (error) {
    return (error as { getResponse(): { code: string; markers?: string[] } }).getResponse();
  }
  return null;
};
const documentOf = (docx: Uint8Array) => strFromU8(unzipSync(docx)['word/document.xml']);
const textOf = (docx: Uint8Array) => documentOf(docx).replace(/<\/w:p>|<w:br\/>/g, '\n').replace(/<w:drawing>.*?<\/w:drawing>/g, '[signature]').replace(/<[^>]+>/g, '').trim();
const signature = (name: string) => ({ png: png(200, 60), width: 48, ratio: 0.3, name, post: 'Chief Tester', institution: 'An Office' });
const filling = { ref: 'X/2026/01', date: '1 January 2027' };
const cell = (inside: string) => `<w:tc>${inside}</w:tc>`;
const row = (...cells: string[]) => `<w:tr>${cells.map(cell).join('')}</w:tr>`;

describe('reading a Word file', () => {
  it('finds each place to sign, with the name typed under it, even where Word has split the marker up', () => {
    const file = readWord(wordFile(title('A Notice') + p('No. ', '{{re', 'f}}', ' on {{ Date }}') + p('{{', 's', '}}') + p('') + p('Jo Smith') + p('Director') + p('{{SIGN}}')));
    expect(file.places).toEqual([{ kind: 'signature', printed: ['Jo Smith', 'Director'] }, { kind: 'block', printed: [] }]);
    expect(file).toMatchObject({ ref: true, date: true });
    expect(file.lines[0]).toMatchObject({ text: 'A Notice', title: true });
  });

  it('reads down the column where people sign side by side', () => {
    const table = `<w:tbl>${row(p('{{s}}'), p('{{s}}'))}${row(p('Jo Smith'), p('Sam Lee'))}${row(p('Director'), p('Secretary'))}</w:tbl>`;
    expect(readWord(wordFile(table)).places.map(({ printed }) => printed)).toEqual([['Jo Smith', 'Director'], ['Sam Lee', 'Secretary']]);
  });

  it('notices a stamp that’s in it already, and where its text ends', () => {
    const seal = '<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:docPr id="1" name="Seal of the Office"/></wp:inline></w:drawing></w:r></w:p>';
    expect(readWord(wordFile(p('{{s}}') + seal))).toMatchObject({ stamped: true });
    expect(readWord(wordFile(p('{{s}}') + seal.replace('Seal of the Office', 'Picture 1')))).toMatchObject({ stamped: false, rightMargin: 25.4 });
    const narrow = { 'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p('{{s}}')}<w:sectPr><w:pgMar w:right="850"/></w:sectPr></w:body></w:document>` };
    expect(readWord(wordFile('', narrow)).rightMargin).toBe(15);
  });

  it('refuses what can’t be signed, and says why', () => {
    expect(codeOf(() => readWord(Buffer.from('%PDF-1.7')))?.code).toBe('not_a_word_file');
    expect(codeOf(() => readWord(wordFile(p('No markers'))))?.code).toBe('no_sign');
    expect(codeOf(() => readWord(wordFile(p('Yours, {{sign}}'))))?.code).toBe('sign_not_alone');
    expect(codeOf(() => readWord(wordFile(p('{{sing}}') + p('{{s}}'))))).toEqual({ code: 'unknown_markers', markers: ['{{sing}}'] });
    expect(codeOf(() => readWord(wordFile(p('No. {{ref}') + p('{{s}}'))))?.code).toBe('unknown_markers');
    expect(codeOf(() => readWord(wordFile(`<w:p><w:ins w:id="1"><w:r><w:t>new</w:t></w:r></w:ins></w:p>${p('{{s}}')}`)))?.code).toBe('has_changes');
    expect(codeOf(() => readWord(wordFile(p('{{s}}'), { 'word/vbaProject.bin': 'x' })))?.code).toBe('has_extras');
  });

  it('refuses one that would fetch something from elsewhere, but not web links', () => {
    const links = (type: string) => ({ 'word/_rels/document.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="http://example.com/x" TargetMode="External"/></Relationships>` });
    expect(codeOf(() => readWord(wordFile(p('{{s}}'), links('image'))))?.code).toBe('has_extras');
    expect(readWord(wordFile(p('{{s}}'), links('hyperlink'))).places).toHaveLength(1);
  });
});

describe('filling a Word file in', () => {
  it('puts only the signature in for {{s}}, and leaves the typed name and post as they are', () => {
    const done = fillWord(wordFile(p('No. ', '{{re', 'f}}', ', again {{ref}}') + p('Signed: {{s}} (seal)') + p('Jo Smith') + p('Director')), { ...filling, signatures: [signature('Jo Smith')] });
    expect(textOf(done)).toBe('No. X/2026/01, again X/2026/01\nSigned: [signature] (seal)\nJo Smith\nDirector');
    expect(documentOf(done)).toContain(`cx="${48 * 36000}" cy="${Math.round(48 * 0.3 * 36000)}"`);
    expect(Object.keys(unzipSync(done))).toContain('word/media/csa-signature-1.png');
  });

  it('puts the whole block in for {{sign}}, with its own date only where the file has none there', () => {
    const file = wordFile(p('{{sign}}') + p('between') + p('{{sign}}') + p('On {{date}}'));
    const done = textOf(fillWord(file, { ...filling, signatures: [signature('One & Co.'), signature('Two')] }));
    expect(done).toBe('[signature]\nOne &amp; Co.\nChief Tester\nAn Office\nSigned on 1 January 2027\nbetween\n[signature]\nTwo\nChief Tester\nAn Office\nOn 1 January 2027');
  });

  it('leaves room at each place for the signing screen to draw in, whether or not anyone has been chosen', () => {
    const drawn = fillWord(wordFile(p('By {{s}}') + p('{{s}}') + p('{{sign}}')), { ...filling, signatures: [null, signature('Two'), null], marked: true });
    expect(textOf(drawn)).toBe(`By ${placeMark(0)}[signature]\n${placeMark(1)}[signature]\n${placeMark(2)}[signature]`);
    // the signature itself isn't in it
    expect(unzipSync(drawn)['word/media/csa-signature-2.png']).not.toEqual(signature('Two').png);
    expect(textOf(fillWord(wordFile(p('{{s}}')), { ...filling, signatures: [null] }))).toBe('{{s}}');
  });

  it('lets a line of a fixed height grow to fit the signature', () => {
    const fixed = p('{{s}}').replace('<w:p>', '<w:p><w:pPr><w:spacing w:after="120" w:line="240" w:lineRule="exact"/><w:jc w:val="right"/></w:pPr>');
    const xml = documentOf(fillWord(wordFile(fixed), { ...filling, signatures: [signature('One')] }));
    expect(xml).toContain('<w:pPr><w:keepNext/><w:spacing w:after="120" w:line="240" w:lineRule="auto"/><w:jc w:val="right"/></w:pPr>');
  });
});

describe('a Word file’s fonts', () => {
  const styled = wordFile('<w:p><w:r><w:rPr><w:rFonts w:ascii="Inter 24pt 24pt" w:hAnsi="Inter 24pt 24pt" w:cs="Arial" w:eastAsia="SimSun"/></w:rPr><w:t>x</w:t></w:r></w:p>');
  it('are found by name, and can be renamed', () => {
    expect(fontsIn(styled)).toEqual({ names: ['Inter 24pt 24pt', 'Arial'], embedded: [] });
    expect(fontsIn(renameFonts(styled, { 'Inter 24pt 24pt': 'Inter 24pt' })).names).toEqual(['Inter 24pt', 'Arial']);
  });
});
