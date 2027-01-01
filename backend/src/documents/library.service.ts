import { createHash, randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { AuthService, type Caller } from '../auth/auth.service.js';
import { loadPdf, UnusablePdf } from '../gazette/cover.js';
import { GazetteService } from '../gazette/gazette.service.js';
import { typeName } from '../gazette/names.js';
import { GazetteStorage, MAX_FILE_BYTES } from '../gazette/storage.js';
import { COVER_TYPES, formatSeriesNumber, parseSeriesNumber, SERIES_TYPES, TYPES, type NewType } from '../gazette/types.js';
import type { LibrarySource, Prisma, User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { fileIt, folderName, knownTypes, marksOf, nameKey } from './filing.js';
import { InstitutionsService, institutionView, type InstitutionChoice } from './institutions.service.js';
import { readingOfPdf } from './reading.js';
import { nextReference, sameAs } from './references.js';

const shown = {
  institution: { include: { directory: { select: { name: true } } } },
  signatures: { orderBy: { place: 'asc' } },
  gazette: { select: { id: true, state: true, serial: true, volume: true, number: true, files: true } },
} as const satisfies Prisma.LibraryDocumentInclude;
type Shown = Prisma.LibraryDocumentGetPayload<{ include: typeof shown }>;

export interface Details {
  institution: InstitutionChoice;
  type: string;
  title: string;
  reference: string;
  datedOn: string;
}

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const isoDay = (date: Date) => date.toISOString().slice(0, 10);
export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const plainType = (type: string) => type.replace(/'/g, '’').replace(/\s+/g, ' ').trim().toLowerCase();
// a type under the name it's known by: the Gazette's "Press release" is a Press Release here
const knownAs = (type: string) => knownTypes.find((one) => plainType(one) === plainType(type));

// the Gazette's own type for a type in the library, or null
export function gazetteType(type: string): NewType | null {
  const name = plainType(type);
  const found = SERIES_TYPES.find((one) => plainType(TYPES[one].tag) === name);
  if (found) return found;
  if (name === 'director’s order') return 'order';
  if (name === 'policy') return 'guideline';
  return name === 'notice' ? 'notice' : null;
}

const view = (doc: Shown) => ({
  id: doc.id,
  source: doc.source,
  institution: institutionView(doc.institution),
  type: doc.type,
  folder: folderName(doc.type),
  year: doc.year,
  title: doc.title,
  reference: doc.reference,
  datedOn: isoDay(doc.datedOn),
  language: doc.language,
  pages: doc.pages,
  size: doc.size,
  hasWord: Boolean(doc.wordPath),
  signatures: doc.signatures.map(({ name, post }) => ({ name, post })),
  stamp: doc.stamp,
  gazette: doc.gazette && { id: doc.gazette.id, state: doc.gazette.state, serial: doc.gazette.serial, volume: doc.gazette.volume, number: doc.gazette.number },
  addedAt: doc.createdAt.toISOString(),
});

// what a document is saved as: "EGC-2026-01 Ethos Group of Companies Becomes….pdf"
const fileNameOf = ({ reference, title }: { reference: string; title: string }, ext: string) =>
  `${[reference.replace(/[/\\]/g, '-'), title].filter(Boolean).join(' ').replace(/[^\p{L}\p{M}\p{N} .,()&’'-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Document'}.${ext}`;

// The document library: every document in its folder (institution, type, year). What's published in the
// Gazette is filed here by itself and keeps its file there; everything else is kept in private storage.
@Injectable()
export class LibraryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly storage: GazetteStorage,
    private readonly gazette: GazetteService,
    private readonly institutions: InstitutionsService,
  ) {}

  async list() {
    await this.followGazette();
    const documents = await this.prisma.libraryDocument.findMany({ include: shown, orderBy: [{ datedOn: 'desc' }, { createdAt: 'desc' }] });
    return documents.map(view);
  }

  async get(id: string) {
    return view(await this.find(id));
  }

  // what there is to choose from when filing something
  async choices() {
    const used = await this.prisma.libraryDocument.findMany({ distinct: ['type'], select: { type: true } });
    return { ...(await this.institutions.choices()), types: [...new Set([...used.map(({ type }) => type), ...knownTypes])].sort((a, b) => a.localeCompare(b)) };
  }

  // Files whatever has been published in the Gazette since the last time, and lets go of what isn't there
  // any more.
  async followGazette() {
    await this.prisma.libraryDocument.deleteMany({ where: { source: 'GAZETTE', gazetteId: null } });
    const fresh = await this.prisma.gazetteDocument.findMany({ where: { state: 'PUBLISHED', libraryDocument: null }, orderBy: { serial: 'asc' } });
    for (const doc of fresh) {
      const whose = doc.issuingBody ?? (doc.body === 'ssc' ? 'Salaadheeb Salaamathee Council' : 'Continental Security Agency');
      const { id: institutionId } = await this.institutions.shelf({ name: whose });
      const dated = doc.publishedOn ?? doc.createdAt;
      // a tag in place of its type's own belongs to that document alone (a renamed Order)
      const type = doc.tag ?? typeName(doc.type, doc.docNumber) ?? doc.type;
      await this.prisma.libraryDocument
        .create({ data: { source: 'GAZETTE', institutionId, type: knownAs(type) ?? type, year: dated.getUTCFullYear(), title: doc.title, reference: doc.docNumber ?? doc.reference ?? '', datedOn: dated, language: doc.language, gazetteId: doc.id } })
        .catch((error: unknown) => {
          // filed by another request at the same moment
          if ((error as { code?: string } | null)?.code !== 'P2002') throw error;
        });
    }
  }

  // ---- files ----

  // Links to a document's files for an hour. A Gazette document's is where the Gazette keeps it.
  async links(id: string) {
    const doc = await this.find(id);
    if (!doc.path) {
      const [file] = (doc.gazette?.files ?? []) as { href: string }[];
      return { view: file?.href ?? null, download: file?.href ?? null, word: null, name: fileNameOf(doc, 'pdf') };
    }
    return {
      view: await this.storage.signedUrl('documents', doc.path, 3600),
      download: await this.storage.signedUrl('documents', doc.path, 3600, fileNameOf(doc, 'pdf')),
      word: doc.wordPath ? await this.storage.signedUrl('documents', doc.wordPath, 3600, fileNameOf(doc, 'docx')) : null,
      name: fileNameOf(doc, 'pdf'),
    };
  }

  // A link to upload a Word file to sign, or a PDF that's signed already.
  async uploadTarget(kind: 'word' | 'pdf', size: number) {
    if (size > MAX_FILE_BYTES) throw new BadRequestException({ code: 'too_large' });
    const path = kind === 'word' ? `signing/${randomUUID()}/word.docx` : `incoming/${randomUUID()}.pdf`;
    return { path, upload: await this.storage.uploadTarget('documents', path) };
  }

  // ---- a PDF signed somewhere else ----

  // Reads an uploaded PDF and says where it would go, for whoever added it to check.
  async propose(path: string, name: string) {
    const { bytes, pages } = await this.incoming(path);
    const same = await this.prisma.libraryDocument.findUnique({ where: { sha256: sha256(bytes) }, include: shown });
    if (same) {
      await this.storage.remove('documents', [path]);
      throw new ConflictException({ code: 'duplicate', duplicate: view(same) });
    }
    const reading = await readingOfPdf(bytes);
    const filing = fileIt(reading, await this.institutions.known());
    const institution = this.institutions.chosen(filing);
    return {
      path,
      pages,
      title: reading.title || name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '),
      reference: reading.reference,
      datedOn: reading.date,
      institution: institution && { ...institution, name: 'id' in institution ? (await this.institutions.list()).find(({ id }) => id === institution.id)?.name : institution.name },
      type: filing.type,
      by: filing.by,
    };
  }

  async add(path: string, details: Details, me: User, caller: Caller) {
    const { bytes } = await this.incoming(path);
    const doc = await this.take(bytes, details, 'ADDED', me.id);
    await this.storage.remove('documents', [path]);
    await this.auth.record('DOCUMENT_ADDED', me.id, caller, { targetId: doc.id, detail: doc.reference || doc.title });
    return doc;
  }

  // puts a finished PDF in the library (also for bringing documents in, scripts/library-import.ts)
  async take(bytes: Uint8Array, details: Details, source: LibrarySource, createdById?: string) {
    const digest = sha256(bytes);
    const same = await this.prisma.libraryDocument.findUnique({ where: { sha256: digest }, include: shown });
    if (same) throw new ConflictException({ code: 'duplicate', duplicate: view(same) });
    const reading = await readingOfPdf(bytes);
    const { id: institutionId } = await this.institutions.shelf(details.institution);
    const id = randomUUID();
    const path = `library/${id}/document.pdf`;
    await this.storage.put('documents', path, bytes);
    try {
      const data = { ...(await this.placed(details)), id, source, institutionId, language: reading.language, path, pages: reading.pages, size: bytes.length, sha256: digest, marks: marksOf(reading), createdById };
      return view(await this.prisma.libraryDocument.create({ data, include: shown }));
    } catch (error) {
      await this.storage.remove('documents', [path]).catch(() => undefined);
      throw error;
    }
  }

  // ---- changes ----

  // Moves a document to another folder, or corrects what it's listed as. The PDF itself never changes.
  async change(id: string, details: Details, me: User, caller: Caller) {
    const before = await this.find(id);
    const { id: institutionId } = await this.institutions.shelf(details.institution);
    const doc = await this.prisma.libraryDocument.update({ where: { id }, data: { ...(await this.placed(details)), institutionId }, include: shown });
    await this.institutions.tidy();
    const moved = before.institutionId !== doc.institutionId || before.type !== doc.type || before.year !== doc.year;
    await this.auth.record('DOCUMENT_UPDATED', me.id, caller, { targetId: id, detail: moved ? `${doc.title} (moved to ${institutionView(doc.institution).name} / ${folderName(doc.type)} / ${doc.year})` : doc.title });
    return view(doc);
  }

  // Deletes a document and its files for good. What's in the Gazette stays there, and is filed again.
  async remove(id: string, title: string, me: User, caller: Caller) {
    const doc = await this.find(id);
    if (doc.source === 'GAZETTE' || doc.gazette?.state === 'PUBLISHED') throw new ConflictException({ code: 'in_gazette' });
    if (title.trim() !== doc.title.trim()) throw new BadRequestException({ code: 'not_confirmed' });
    await this.prisma.libraryDocument.delete({ where: { id } });
    await this.storage.remove('documents', [doc.path, doc.wordPath].filter((path): path is string => Boolean(path))).catch(() => undefined);
    await this.institutions.tidy();
    await this.auth.record('DOCUMENT_DELETED', me.id, caller, { targetId: id, detail: `${doc.reference ? `${doc.reference}: ` : ''}${doc.title}` });
  }

  // Makes a draft in the Gazette from a document: its PDF, type, number, title and issuing body. The
  // Gazette reads the text, adds the cover and checks the rules there; nothing is published from here.
  async toGazette(id: string, me: User, caller: Caller) {
    const doc = await this.find(id);
    if (doc.gazetteId) return { gazetteId: doc.gazetteId };
    const bytes = doc.path && (await this.storage.get('documents', doc.path));
    if (!bytes) throw new UnprocessableEntityException({ code: 'upload_missing' });
    const type = gazetteType(doc.type) ?? 'notice';
    const draft = await this.gazette.createDraft(COVER_TYPES.includes(type), me, caller);
    const path = `drafts/${draft.id}/main-${randomUUID()}.pdf`;
    try {
      // the number first, so that one already taken is said before anything is read
      await this.gazette.update(draft.id, { type, title: doc.title, issuingBody: institutionView(doc.institution).name, ...(doc.reference ? { docNumber: doc.reference } : {}) }, me, caller);
      await this.storage.put('gazette-drafts', path, bytes);
      await this.gazette.attach(draft.id, 'main', path, fileNameOf(doc, 'pdf'), me, caller);
      // the reader may take it for another type; it's the one it's filed as
      await this.gazette.update(draft.id, { type }, me, caller);
      await this.prisma.libraryDocument.update({ where: { id }, data: { gazetteId: draft.id } });
    } catch (error) {
      await this.gazette.remove(draft.id, me, caller).catch(() => undefined);
      throw error;
    }
    await this.auth.record('DOCUMENT_GAZETTED', me.id, caller, { targetId: id, detail: doc.reference || doc.title });
    return { gazetteId: draft.id };
  }

  // ---- numbers ----

  // The next number for a document of this type: the institution's own way of writing them, or the
  // Gazette Office's series for an Act, Order, Regulation or Guideline of the CSA's.
  async nextReference(choice: InstitutionChoice | null, type: string | null, date: string): Promise<string | null> {
    if (!choice || !type) return null;
    const year = Number(date.slice(0, 4));
    const shelf = 'id' in choice ? { id: choice.id } : (await this.institutions.list()).find(({ name }) => nameKey(name) === nameKey(choice.name));
    const documents = shelf ? await this.prisma.libraryDocument.findMany({ where: { institutionId: shelf.id }, select: { reference: true, type: true, year: true } }) : [];
    const own = nextReference(documents, type, year);
    const series = gazetteType(type);
    if (!series || series === 'notice') return own;
    const last = documents.find((one) => one.type === type && one.reference);
    if (last && !parseSeriesNumber(series, last.reference)) return own;
    if (!last && !(await this.isOfTheCsa(choice, shelf?.id))) return own;
    // after the last one published, and any signed here that isn't published yet
    const offered = (await this.gazette.next(date)).series[series];
    const first = parseSeriesNumber(series, offered)!;
    const taken = (await this.prisma.libraryDocument.findMany({ where: { year }, select: { reference: true, type: true } }))
      .filter((one) => gazetteType(one.type) === series)
      .flatMap((one) => parseSeriesNumber(series, one.reference) ?? [])
      .filter((one) => one.year === year)
      .map(({ serial }) => serial);
    const serial = Math.max(first.serial, ...taken.map((one) => one + 1));
    return formatSeriesNumber(series, serial, year, offered.replace(TYPES[series].prefix ?? '', '').split('/')[0].length);
  }

  // another document at the institution with this number, if there is one
  async numbered(choice: InstitutionChoice | null, type: string | null, reference: string) {
    if (!choice || !('id' in choice) || !reference.trim()) return null;
    const all = await this.prisma.libraryDocument.findMany({ where: { institutionId: choice.id, ...(type ? { type } : {}) }, select: { id: true, title: true, reference: true } });
    const same = all.find((one) => one.reference && sameAs(one.reference) === sameAs(reference));
    return same ? { id: same.id, title: same.title } : null;
  }

  private async isOfTheCsa(choice: InstitutionChoice, shelfId?: string) {
    if (shelfId) {
      const shelf = await this.prisma.institution.findUnique({ where: { id: shelfId }, select: { name: true, directoryId: true } });
      return Boolean(shelf && (shelf.directoryId || ['continental security agency', 'presidents office'].includes(nameKey(shelf.name))));
    }
    if (!('name' in choice)) return false;
    const entries = await this.prisma.directoryEntry.findMany({ where: { folder: false }, select: { name: true } });
    return [...entries.map(({ name }) => name), 'Continental Security Agency', 'The President’s Office'].some((name) => nameKey(name) === nameKey(choice.name));
  }

  // a type as it's written everywhere else: "press release" is the Press Release there already
  async typeAs(type: string) {
    const name = type.replace(/'/g, '’').replace(/\s+/g, ' ').trim();
    const known = knownAs(name);
    if (known) return known;
    const { types } = await this.choices();
    return types.find((one) => plainType(one) === plainType(name)) ?? name;
  }

  // where its details put a document
  async placed({ type, title, reference, datedOn }: Omit<Details, 'institution'>) {
    return { type: await this.typeAs(type), title: title.trim(), reference: reference.trim(), datedOn: day(datedOn), year: Number(datedOn.slice(0, 4)) };
  }

  private async incoming(path: string) {
    if (!/^incoming\/[0-9a-f-]{36}\.pdf$/.test(path)) throw new BadRequestException({ code: 'invalid' });
    const bytes = await this.storage.get('documents', path);
    if (!bytes) throw new BadRequestException({ code: 'upload_missing' });
    try {
      return { bytes, pages: (await loadPdf(bytes)).getPageCount() };
    } catch (error) {
      await this.storage.remove('documents', [path]);
      throw new UnprocessableEntityException({ code: 'unusable_pdf', message: error instanceof UnusablePdf ? error.message : 'This file couldn’t be read as a PDF.' });
    }
  }

  private async find(id: string): Promise<Shown> {
    const doc = await this.prisma.libraryDocument.findUnique({ where: { id }, include: shown });
    if (!doc) throw new NotFoundException({ code: 'not_found' });
    return doc;
  }
}
