import { planFonts, strangers, type FontFace } from './fonts.js';

const face = (family: string, more: Partial<FontFace> = {}): FontFace => ({ sha256: `${family}${JSON.stringify(more)}`, ext: 'ttf', family, legacyFamily: family, full: family, postscript: `${family.replace(/ /g, '')}-Regular`, weight: 400, italic: false, variable: false, ...more });
const faces = [
  face('Inter 24pt'),
  face('Inter 24pt', { full: 'Inter 24pt Bold', postscript: 'Inter24pt-Bold', weight: 700 }),
  face('Gambetta Variable', { variable: true, postscript: 'GambettaVariable-Light' }),
  face('Noto Sans', { legacyFamily: 'Noto Sans Med', full: 'Noto Sans Medium', postscript: 'NotoSans-Medium', weight: 500 }),
  face('Noto Sans'),
  face('Crimson Pro'),
  face('Crimson Pro', { variable: true }),
];

describe('finding a Word file’s fonts', () => {
  it('knows a font by the other names Word gives it', () => {
    expect(planFonts(['Inter 24pt 24pt', 'Gambetta', 'Noto Sans Med'], faces).renames).toEqual({ 'Inter 24pt 24pt': 'Inter 24pt', Gambetta: 'Gambetta Variable' });
    expect(planFonts(['Inter 24pt 24pt'], faces).files).toHaveLength(2);
  });

  it('has Calibri set in the converter’s stand-in for it', () => {
    const plan = planFonts(['Calibri', 'Calibri Light'], faces);
    expect(plan.renames).toEqual({ Calibri: 'CSA Stand-in Sans', 'Calibri Light': 'CSA Stand-in Sans' });
    expect(strangers(['CSAStandinSans-Bold'], plan)).toEqual([]);
  });

  it('uses a family’s static files and not its variable one as well', () => {
    expect(planFonts(['Crimson Pro'], faces).files.map(({ sha256 }) => sha256)).toEqual([face('Crimson Pro').sha256]);
  });

  it('says what’s missing, apart from Word’s own fonts with a stand-in and ones in the file', () => {
    expect(planFonts(['Montserrat', 'Times New Roman', 'Calibri', 'Own Font'], faces, ['Own Font']).missing).toEqual(['Montserrat']);
  });

  it('notices a font in the PDF that nobody asked for', () => {
    const plan = planFonts(['Inter 24pt', 'Times New Roman'], faces);
    expect(strangers(['Inter24pt-Bold', 'LiberationSerif-Bold', 'OpenSymbol', 'PMingLiU'], plan)).toEqual(['PMingLiU']);
    // a stand-in is a stranger too, where nothing it stands in for was asked for
    expect(strangers(['Carlito', 'LiberationSans'], plan)).toEqual(['Carlito', 'LiberationSans']);
  });
});
