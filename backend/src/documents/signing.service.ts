import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import { AuthService, type Caller } from '../auth/auth.service.js';
import { FingerprintsService } from '../fingerprints/fingerprints.service.js';
import { GazetteStorage } from '../gazette/storage.js';
import { Prisma, type SigningDraft, type User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { ConverterService } from './converter.js';
import { fileIt, folderName, marksOf, type Filing, type Reading } from './filing.js';
import { InstitutionsService, institutionView, type InstitutionChoice } from './institutions.service.js';
import { isoDay, LibraryService, sha256 } from './library.service.js';
import { readingOfWord } from './reading.js';
import { postUnder, signatoryNamed, SignatoriesService } from './signatories.service.js';
import { besideSignature, keptStamps, press, round, settled, type PlacedStamp, type Spot } from './stamping.js';
import { StampsService } from './stamps.service.js';
import { fillWord, readWord, type Signature } from './word.js';

const place = z.object({ kind: z.enum(['signature', 'block']), printed: z.array(z.string()), signatoryId: z.string().nullable(), postId: z.string().nullable(), width: z.number() });
type Place = z.infer<typeof place>;
// what a draft keeps of its file: what it says, and what placing stamps goes by. And of its last drawing:
// which one it is, what was printed on it, how many fonts there were, and the place beside the signature
// (`spot`).
type Kept = Reading & { rightMargin?: number; stamped?: boolean; drawing?: string; printed?: string; fonts?: number; spot?: Spot };
const keptOf = (draft: Pick<SigningDraft, 'reading'>) => draft.reading as unknown as Kept;
const stampsOf = (draft: Pick<SigningDraft, 'stamps'>) => keptStamps(draft.stamps);
// one that's still to be given its place, beside the signature
const fresh = (stamp: { id: string; width: number } | null): PlacedStamp[] => (stamp ? [{ id: randomUUID(), stampId: stamp.id, auto: true, page: 0, x: 0, y: 0, width: stamp.width, angle: 0 }] : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const placesOf = (draft: Pick<SigningDraft, 'places'>) => z.array(place).parse(draft.places);
// whether its date is on its pages: where {{date}} is, or under a whole signature block
const printsDate = (draft: Pick<SigningDraft, 'hasDate' | 'places'>) => draft.hasDate || placesOf(draft).some(({ kind }) => kind === 'block');

export interface DraftChange {
  revision: number;
  title: string;
  reference: string;
  signedOn: string;
  institution: InstitutionChoice | null;
  type: string | null;
  places: { signatoryId: string | null; postId: string | null; width: number }[];
  stamps: PlacedStamp[];
  standIns: boolean;
}

const withShelf = { institution: { include: { directory: { select: { name: true } } } } } as const;
type Draft = Prisma.SigningDraftGetPayload<{ include: typeof withShelf }>;

const longDate = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
const choiceOf = (draft: Pick<SigningDraft, 'institutionId' | 'newInstitution'>): InstitutionChoice | null => (draft.institutionId ? { id: draft.institutionId } : draft.newInstitution ? { name: draft.newInstitution } : null);
const wordOf = (id: string) => `signing/${id}/word.docx`;
// every drawing has a file of its own, so that one that took longer can't replace a newer one
const previewOf = (id: string, drawing?: string) => `signing/${id}/preview${drawing ? `-${drawing}` : ''}.pdf`;
const asJson = (value: unknown) => value as Prisma.InputJsonValue;

// Word files on their way to being signed. A draft is filled in and looked at as often as needed; signing
// it, with a fingerprint, makes the PDF and files it in the library.
@Injectable()
export class SigningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly storage: GazetteStorage,
    private readonly converter: ConverterService,
    private readonly fingerprints: FingerprintsService,
    private readonly institutions: InstitutionsService,
    private readonly signatories: SignatoriesService,
    private readonly library: LibraryService,
    private readonly stamps: StampsService,
  ) {}

  async list() {
    const drafts = await this.prisma.signingDraft.findMany({ orderBy: { updatedAt: 'desc' }, include: withShelf });
    return drafts.map((draft) => ({ id: draft.id, fileName: draft.fileName, title: draft.title, reference: draft.reference, type: draft.type, institution: draft.institution ? institutionView(draft.institution).name : draft.newInstitution, updatedAt: draft.updatedAt.toISOString() }));
  }

  // Takes in an uploaded Word file: finds its places to sign, whose name is typed under each, and the
  // folder it belongs in.
  async start(path: string, fileName: string, today: string, me: User) {
    if (!/^signing\/[0-9a-f-]{36}\/word\.docx$/.test(path)) throw new BadRequestException({ code: 'invalid' });
    const bytes = await this.storage.get('documents', path);
    if (!bytes) throw new BadRequestException({ code: 'upload_missing' });
    let file;
    try {
      file = readWord(bytes);
    } catch (error) {
      await this.storage.remove('documents', [path]).catch(() => undefined);
      throw error;
    }
    const reading = readingOfWord(file);
    const people = (await this.signatories.list()).filter(({ ready }) => ready);
    const chosen = file.places.map(({ printed }) => signatoryNamed(printed, people));
    const at = chosen.flatMap((person) => (person && new Set(person.posts.map((post) => post.institution.id)).size === 1 ? person.posts[0].institution.id : []));
    const filing = fileIt(reading, await this.institutions.known(), at);
    const institution = this.institutions.chosen(filing);
    const places: Place[] = file.places.map(({ kind, printed }, i) => {
      const person = chosen[i];
      // the post typed under the name, or the one at the institution the document is from
      const text = printed.join(' ').toLowerCase();
      const post = person && (person.posts.find((one) => text.includes(one.post.toLowerCase())) ?? person.posts.find((one) => institution && 'id' in institution && one.institution.id === institution.id) ?? person.posts[0]);
      return { kind, printed, signatoryId: person?.id ?? null, postId: post?.id ?? null, width: person?.width ?? 48 };
    });
    const next = file.ref ? await this.library.nextReference(institution, filing.type, today) : null;
    const id = path.split('/')[1];
    // stamped by itself, where the institution has a stamp and the file doesn't have one in it already
    const stamps = institution && 'id' in institution && !file.stamped ? fresh(await this.stamps.of(institution.id)) : [];
    const kept: Kept = { ...reading, rightMargin: file.rightMargin, stamped: file.stamped };
    const draft = await this.prisma.signingDraft.create({
      data: {
        id, fileName, title: reading.title || fileName.replace(/\.docx$/i, ''), reference: file.ref ? (next ?? '') : reading.reference, signedOn: new Date(`${today}T00:00:00Z`), hasRef: file.ref, hasDate: file.date,
        institutionId: institution && 'id' in institution ? institution.id : null, newInstitution: institution && 'name' in institution ? institution.name : null,
        type: filing.type, places: asJson(places), stamps: asJson(stamps), reading: asJson(kept), filedBy: asJson(filing.by), createdById: me.id,
      },
      include: withShelf,
    });
    return this.view(draft);
  }

  async get(id: string) {
    return this.view(await this.find(id));
  }

  async change(id: string, change: DraftChange) {
    const draft = await this.find(id);
    const places = placesOf(draft);
    if (change.places.length !== places.length) throw new BadRequestException({ code: 'invalid' });
    const before = { title: draft.title, reference: draft.reference, signedOn: isoDay(draft.signedOn), institution: choiceOf(draft), type: draft.type, places: places.map(({ signatoryId, postId, width }) => ({ signatoryId, postId, width })) };
    const type = change.type?.trim() ? await this.library.typeAs(change.type) : null;
    let { reference } = change;
    // a number that was only suggested follows the folder and the year
    const moved = JSON.stringify([change.institution, type, change.signedOn.slice(0, 4)]) !== JSON.stringify([before.institution, before.type, before.signedOn.slice(0, 4)]);
    if (draft.hasRef && moved && reference === draft.reference) {
      const suggested = await this.library.nextReference(before.institution, before.type, before.signedOn);
      if (!reference || reference === suggested) reference = (await this.library.nextReference(change.institution, type, change.signedOn)) ?? '';
    }
    const after = { title: change.title, reference, signedOn: change.signedOn, institution: change.institution, type, places: change.places.map(({ signatoryId, postId, width }) => ({ signatoryId, postId, width })) };
    // the title, the type and the folder aren't printed, so they're changed without drawing it again
    const printed = (one: typeof before) => [draft.hasRef && one.reference, printsDate(draft) && one.signedOn, one.places.map(({ signatoryId, postId, width }, i) => [signatoryId, width, places[i].kind === 'block' && postId])];
    const pages = !same(printed(after), printed(before));
    const stamps = await this.stampsFor(draft, change);
    const restamped = !same(stamps, stampsOf(draft));
    const { count } = await this.prisma.signingDraft.updateMany({
      where: { id, revision: change.revision },
      data: {
        title: after.title, reference, signedOn: new Date(`${after.signedOn}T00:00:00Z`), type, standIns: change.standIns,
        institutionId: change.institution && 'id' in change.institution ? change.institution.id : null, newInstitution: change.institution && 'name' in change.institution ? change.institution.name : null,
        places: asJson(places.map((one, i) => ({ ...one, ...after.places[i] }))),
        stamps: asJson(stamps),
        // accepting other fonts changes nothing that's signed
        ...(!same(after, before) || restamped ? { revision: { increment: 1 }, ...(!pages && draft.previewOf === draft.revision ? { previewOf: { increment: 1 } } : {}) } : {}),
      },
    });
    if (count !== 1) throw new ConflictException({ code: 'changed_meanwhile' });
    return this.view(await this.withPlaces(await this.find(id)));
  }

  // The stamps a draft has after a change. Those that were its institution's go with the institution. Where
  // one that the portal placed goes is the portal's to say, so its place is never taken from what was sent:
  // only its size, which it grows or shrinks by from the corner it stands in.
  private async stampsFor(draft: Draft, { institution, stamps }: DraftChange): Promise<PlacedStamp[]> {
    const before = stampsOf(draft);
    const shapes = await this.stamps.shapes([...before, ...stamps].map(({ stampId }) => stampId));
    const at = institution && 'id' in institution ? institution.id : null;
    const unplaced = (stamp: PlacedStamp) => (stamp.auto ? { ...stamp, page: 0, x: 0, y: 0 } : stamp);
    if (at !== draft.institutionId && same(stamps, before) && !keptOf(draft).stamped) {
      const own = await this.stamps.of(at);
      if (!before.length) return fresh(own);
      return before.flatMap((stamp) => (shapes.get(stamp.stampId)?.institutionId !== draft.institutionId ? stamp : own ? unplaced({ ...stamp, stampId: own.id, width: own.width }) : []));
    }
    return stamps.map((stamp) => {
      const was = before.find(({ id, stampId }) => id === stamp.id && stampId === stamp.stampId);
      const shape = shapes.get(stamp.stampId);
      if (!was && !shape) throw new BadRequestException({ code: 'no_stamp' });
      if (!stamp.auto) return stamp.page ? stamp : unplaced({ ...stamp, auto: true });
      if (!was?.auto || !was.page || !stamp.page) return unplaced(stamp);
      const less = (was.width - stamp.width) / 2;
      return { ...stamp, page: was.page, x: round(was.x + less), y: round(was.y + less * (shape?.ratio ?? 1)) };
    });
  }

  async remove(id: string) {
    const draft = await this.prisma.signingDraft.findUnique({ where: { id } });
    await this.prisma.signingDraft.deleteMany({ where: { id } });
    await this.storage.remove('documents', [wordOf(id), previewOf(id, draft ? keptOf(draft).drawing : undefined)]).catch(() => undefined);
    await this.institutions.tidy();
  }

  // A link to the PDF as it would be signed, drawn only when what's on its pages has changed, and the stamps
  // that go on top of it. `drawing` says which one it is: the same one is always the same pages.
  async preview(id: string) {
    let draft = await this.find(id);
    const last = keptOf(draft);
    const signatures = await this.signatures(draft);
    const printed = this.printedOn(draft, signatures);
    const fonts = await this.prisma.font.count();
    // a font that was missing may have come from the Mac since
    if (draft.previewOf !== draft.revision || last.printed !== printed || (draft.missingFonts.length > 0 && last.fonts !== fonts)) {
      const { revision } = draft;
      const drawing = `${revision}-${draft.drawn + 1}`;
      const { pdf, missing, instead } = await this.make(draft, signatures, true);
      await this.storage.put('documents', previewOf(id, drawing), pdf);
      // the font that took a missing one's place is named too, where it isn't clear which was missing
      const missingFonts = missing.length ? missing : instead.map((name) => `(${name})`);
      // the signature may have moved, and the stamps beside it with it
      const spot = await this.spotIn(draft, pdf);
      const changes = { missingFonts, stamps: asJson(await this.placed(draft, spot)), reading: asJson({ ...last, drawing, printed, fonts, spot }) };
      const { count } = await this.prisma.signingDraft.updateMany({ where: { id, revision }, data: { ...changes, previewOf: revision, drawn: { increment: 1 } } });
      if (count !== 1) {
        // changed while it was being drawn, so this drawing is no use (unless it was drawn twice at once)
        const now = await this.prisma.signingDraft.findUnique({ where: { id } });
        if (!now || keptOf(now).drawing !== drawing) await this.storage.remove('documents', [previewOf(id, drawing)]).catch(() => undefined);
        throw new ConflictException({ code: 'changed_meanwhile' });
      }
      if (last.drawing !== drawing) await this.storage.remove('documents', [previewOf(id, last.drawing)]).catch(() => undefined);
      draft = { ...draft, ...changes, previewOf: revision } as Draft;
    }
    draft = await this.withPlaces(draft);
    const { drawing } = keptOf(draft);
    return { revision: draft.revision, drawing, stamps: stampsOf(draft), missingFonts: draft.missingFonts, url: await this.storage.signedUrl('documents', previewOf(id, drawing), 600) };
  }

  // Everything that's put into the Word file, as one short code. It changes when a signature, a name or a
  // post is changed in the library too, which the draft itself doesn't.
  private printedOn(draft: Draft, signatures: (Signature | null)[]) {
    return sha256(Buffer.from(JSON.stringify([draft.hasRef && draft.reference, printsDate(draft) && isoDay(draft.signedOn), signatures.map((one) => one && { ...one, png: sha256(one.png) })])));
  }
  private spotIn(draft: Draft, drawing: Uint8Array) {
    return besideSignature(drawing, { rightMargin: keptOf(draft).rightMargin ?? 25.4, signatureWidths: placesOf(draft).map(({ width }) => width) });
  }
  private async placed(draft: Draft, spot: Spot) {
    const stamps = stampsOf(draft);
    const shapes = await this.stamps.shapes(stamps.map(({ stampId }) => stampId));
    return settled(stamps, spot, keptOf(draft).spot ?? null, (stampId) => shapes.get(stampId)?.ratio ?? 1);
  }

  // Gives the stamps that are still to have a place theirs, going by the last drawing there is. If there's a
  // newer one on its way, they move with the signature when it comes.
  private async withPlaces(draft: Draft): Promise<Draft> {
    if (stampsOf(draft).every(({ page }) => page > 0)) return draft;
    let { spot } = keptOf(draft);
    if (!spot) {
      const drawing = await this.storage.get('documents', previewOf(draft.id, keptOf(draft).drawing));
      if (!drawing) return draft;
      spot = await this.spotIn(draft, drawing);
    }
    const stamps = await this.placed(draft, spot);
    await this.prisma.signingDraft.updateMany({ where: { id: draft.id, revision: draft.revision }, data: { stamps: asJson(stamps) } });
    return { ...draft, stamps: asJson(stamps) } as Draft;
  }

  // the first half of signing: asks for a fingerprint of whoever is doing it
  async signOptions(id: string, revision: number, me: User) {
    const draft = await this.find(id);
    await this.check(draft, revision);
    return this.fingerprints.confirmOptions(me, `sign:${id}:${revision}`);
  }

  // The second half: checks the fingerprint, then makes the PDF and files it. Nothing is kept unless all of
  // it works.
  async sign(id: string, revision: number, reading: AuthenticationResponseJSON, me: User, caller: Caller) {
    const fingerprint = await this.fingerprints.confirm(me, `sign:${id}:${revision}`, reading);
    const draft = await this.find(id);
    await this.check(draft, revision);
    const signatures = (await this.signatures(draft)).map((one) => one!);
    const { pdf: made } = await this.make(draft, signatures, false);
    const shelf = await this.institutions.shelf(choiceOf(draft)!);
    const signedOn = isoDay(draft.signedOn);

    const file = await PDFDocument.load(made);
    file.setTitle(draft.title);
    file.setSubject(draft.reference);
    file.setAuthor(shelf.name);
    file.setCreator('CSA Portal');
    const stamps = stampsOf(draft);
    const whose: string[] = [];
    // each picture goes into the file once, however many times it's used
    for (const stampId of new Set(stamps.map((stamp) => stamp.stampId))) {
      const stamp = await this.stamps.ready(stampId);
      if (!stamp) throw new BadRequestException({ code: 'no_stamp' });
      whose.push(stamp.name);
      const picture = { image: await file.embedPng(stamp.image), ratio: stamp.ratio };
      for (const one of stamps) if (one.stampId === stampId) press(file, picture, one);
    }
    const stamped = whose.join('; ');
    const pdf = await file.save();

    const documentId = randomUUID();
    const [path, wordPath] = [`library/${documentId}/document.pdf`, `library/${documentId}/document.docx`];
    const word = await this.storage.get('documents', wordOf(id));
    await this.storage.put('documents', path, pdf);
    if (word) await this.storage.put('documents', wordPath, word);
    const places = placesOf(draft);
    const about = draft.reading as unknown as Reading;
    const placed = await this.library.placed({ type: draft.type!, title: draft.title, reference: draft.reference, datedOn: signedOn });
    try {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.signingDraft.deleteMany({ where: { id, revision } });
        if (count !== 1) throw new ConflictException({ code: 'changed_meanwhile' });
        await tx.libraryDocument.create({
          data: {
            ...placed, id: documentId, source: 'SIGNED', institutionId: shelf.id, language: about.language, path, wordPath: word ? wordPath : null, pages: file.getPageCount(), size: pdf.length, sha256: sha256(pdf), stamp: stamped || null, marks: marksOf(about), createdById: me.id,
            // as the document has it: with {{s}}, the post is the one typed in Word
            signatures: { create: signatures.map(({ name, post }, i) => ({ place: i + 1, name, post: (places[i].kind === 'signature' && postUnder(places[i].printed, name)) || post, signatoryId: places[i].signatoryId })) },
          },
        });
      });
    } catch (error) {
      await this.storage.remove('documents', [path, wordPath]).catch(() => undefined);
      throw error;
    }
    await this.storage.remove('documents', [wordOf(id), previewOf(id, keptOf(draft).drawing)]).catch(() => undefined);
    const names = signatures.map(({ name }) => name).join('; ');
    await this.auth.record('DOCUMENT_SIGNED', me.id, caller, { targetId: documentId, detail: `${draft.reference || draft.title}: ${names}${stamped ? `; stamped ${stamped}` : ''} (fingerprint “${fingerprint.name}”${draft.missingFonts.length ? '; other fonts accepted' : ''})` });
    return this.library.get(documentId);
  }

  // everything there must be before it can be signed
  private async check(draft: Draft, revision: number) {
    if (draft.revision !== revision) throw new ConflictException({ code: 'changed_meanwhile' });
    const refuse = (code: string) => {
      throw new BadRequestException({ code });
    };
    if (draft.title.trim().length < 2) refuse('no_title');
    if (!choiceOf(draft)) refuse('no_institution');
    if (!draft.type) refuse('no_type');
    if (draft.hasRef && !draft.reference.trim()) refuse('no_reference');
    const signatures = await this.signatures(draft);
    if (signatures.some((one) => !one)) refuse('not_all_chosen');
    // what's signed has been looked at
    if (draft.previewOf !== revision || keptOf(draft).printed !== this.printedOn(draft, signatures)) throw new ConflictException({ code: 'changed_meanwhile' });
    if (draft.missingFonts.length && !draft.standIns) refuse('fonts_missing');
    const stamps = stampsOf(draft);
    // each has its place, and none has been deleted from the library meanwhile
    if (stamps.some(({ page }) => page === 0)) throw new ConflictException({ code: 'changed_meanwhile' });
    const shapes = await this.stamps.shapes(stamps.map(({ stampId }) => stampId));
    if (stamps.some(({ stampId }) => !shapes.has(stampId))) refuse('no_stamp');
  }

  // who signs in each place, in order; null where nobody can yet
  private async signatures(draft: Draft): Promise<(Signature | null)[]> {
    const places = placesOf(draft);
    const people = await this.prisma.signatory.findMany({
      where: { id: { in: places.flatMap(({ signatoryId }) => signatoryId ?? []) }, removedAt: null },
      include: { posts: { include: { institution: { include: { directory: { select: { name: true } } } } } } },
    });
    return places.map(({ kind, signatoryId, postId, width }) => {
      const person = people.find(({ id }) => id === signatoryId);
      const post = person?.posts.find(({ id }) => id === postId);
      // a whole block prints the post, so it needs one
      if (!person?.image || !person.ratio || (kind === 'block' && !post)) return null;
      return { png: person.image, width, ratio: person.ratio, name: person.name, post: post?.post ?? '', institution: post ? institutionView(post.institution).name : '' };
    });
  }

  private async make(draft: Draft, signatures: (Signature | null)[], marked: boolean) {
    const word = await this.storage.get('documents', wordOf(draft.id));
    if (!word) throw new NotFoundException({ code: 'not_found' });
    return this.converter.toPdf(fillWord(word, { ref: draft.reference, date: longDate(isoDay(draft.signedOn)), signatures, marked }));
  }

  private async view(draft: Draft) {
    const choice = choiceOf(draft);
    return {
      id: draft.id,
      fileName: draft.fileName,
      title: draft.title,
      reference: draft.reference,
      signedOn: isoDay(draft.signedOn),
      hasRef: draft.hasRef,
      hasDate: draft.hasDate,
      institution: draft.institution ? institutionView(draft.institution) : draft.newInstitution ? { name: draft.newInstitution } : null,
      type: draft.type,
      folder: draft.type ? folderName(draft.type) : null,
      by: draft.filedBy as Filing['by'],
      places: placesOf(draft),
      missingFonts: draft.previewOf === draft.revision ? draft.missingFonts : [],
      stamps: stampsOf(draft),
      // why it isn't stamped by itself
      stamped: Boolean(keptOf(draft).stamped),
      standIns: draft.standIns,
      revision: draft.revision,
      // another document with the same number, to be warned of
      numbered: await this.library.numbered(choice, draft.type, draft.reference),
    };
  }

  private async find(id: string): Promise<Draft> {
    const draft = await this.prisma.signingDraft.findUnique({ where: { id }, include: withShelf });
    if (!draft) throw new NotFoundException({ code: 'not_found' });
    return draft;
  }
}
