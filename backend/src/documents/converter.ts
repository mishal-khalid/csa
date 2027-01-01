import { randomUUID } from 'node:crypto';
import { Injectable, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { config } from '../config.js';
import { GazetteStorage } from '../gazette/storage.js';
import { FontsService } from './fonts.service.js';
import { planFonts, strangers } from './fonts.js';
import { fontsIn, renameFonts } from './word.js';

const LONGEST_MS = 150_000;

export interface Converted {
  pdf: Uint8Array;
  // fonts the file asks for that the portal doesn't have
  missing: string[];
  // fonts LibreOffice used in place of something
  instead: string[];
}

// the real names of the fonts in a PDF ("ABCDEF+Inter24pt-Bold" is a part of Inter24pt-Bold)
function fontsOf(pdf: PDFDocument): string[] {
  const names = new Set<string>();
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || object.get(PDFName.of('Type')) !== PDFName.of('Font')) continue;
    const base = object.get(PDFName.of('BaseFont'));
    if (base instanceof PDFName) names.add(base.decodeText().replace(/^[A-Z]{6}\+/, ''));
  }
  return [...names];
}

// Word files into PDFs, through our own converter (../converter): a document is never sent to anyone
// else for it. The file and the PDF pass through private storage, as links that run out.
@Injectable()
export class ConverterService {
  constructor(
    private readonly storage: GazetteStorage,
    private readonly fonts: FontsService,
  ) {}

  async toPdf(word: Uint8Array): Promise<Converted> {
    if (!config.converter) throw new ServiceUnavailableException({ code: 'no_converter' });
    const { names, embedded } = fontsIn(word);
    const plan = planFonts(names, await this.fonts.faces(), embedded);
    const job = `work/${randomUUID()}`;
    const [source, result] = [`${job}.docx`, `${job}.pdf`];
    try {
      await this.storage.put('documents', source, Object.keys(plan.renames).length ? renameFonts(word, plan.renames) : word);
      const body = {
        source: await this.storage.signedUrl('documents', source, 600),
        target: await this.storage.uploadTarget('documents', result),
        fonts: await this.fonts.links(plan.files),
      };
      const res = await fetch(`${config.converter.url}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.converter.key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(LONGEST_MS),
      }).catch(() => null);
      if (!res) throw new ServiceUnavailableException({ code: 'no_converter' });
      if (!res.ok) {
        const { code } = (await res.json().catch(() => ({}))) as { code?: string };
        console.error('The converter refused a Word file:', res.status, code);
        throw new UnprocessableEntityException({ code: 'not_converted' });
      }
      const pdf = await this.storage.get('documents', result);
      if (!pdf) throw new UnprocessableEntityException({ code: 'not_converted' });
      // (a file that names no fonts at all leaves the choice to whatever opens it)
      const instead = names.length ? strangers(fontsOf(await PDFDocument.load(pdf)), plan) : [];
      // a font that's only named, in a style nobody used, isn't missed
      return { pdf, missing: instead.length ? plan.missing : [], instead };
    } finally {
      await this.storage.remove('documents', [source, result]).catch(() => undefined);
    }
  }
}
