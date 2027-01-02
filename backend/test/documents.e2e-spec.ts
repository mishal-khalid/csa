// End-to-end checks of the Documents tab against the local test database, with files kept on this
// computer. Signing needs the API and the converter running here as well (they reach each other over
// HTTP, as they will online): without them those checks are left out. Each run makes its own throwaway
// accounts, people and documents, and deletes them afterwards.
import { createHash, randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import request from 'supertest';
import { extractText, getDocumentProxy } from 'unpdf';
import { config } from '../src/config.js';
import { GazetteStorage } from '../src/gazette/storage.js';
import { createApp } from '../src/main.js';
import { PrismaService } from '../src/prisma.service.js';
import { png } from './png.js';
import { SoftReader } from './soft-reader.js';
import { p, title, wordFile } from './word-file.js';

const origin = config.portalOrigin;
const tag = randomBytes(3).toString('hex').toUpperCase().replace(/\d/g, 'X');
const office = `Testing Authority ${tag}`;
const signer = `Jo ${tag.charAt(0)}${tag.slice(1).toLowerCase()} Smith`;
const answers = (url: string) => fetch(`${url}/health`).then((res) => res.ok, () => false);
const running = Boolean(config.converter) && (await answers(config.converter!.url)) && (await answers(`http://localhost:${config.port}`));

let app: NestExpressApplication;
let prisma: PrismaService;
let storage: GazetteStorage;
let admin: string[];
let other: string[];
let citizen: string[];
const finger = new SoftReader(origin);
const gazetteDrafts: string[] = [];

const server = () => app.getHttpServer();
const send = (method: 'post' | 'patch' | 'put' | 'delete', path: string, body: object = {}, cookies = admin) => request(server())[method](`/documents${path}`).set('Origin', origin).set('Cookie', cookies).send(body);
const get = (path: string, cookies = admin) => request(server()).get(`/documents${path}`).set('Cookie', cookies);
const textOf = async (pdf: Uint8Array) => (await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: true })).text.replace(/\s+/g, ' ');

async function sessionFor(name: string, role: 'ADMIN' | 'CITIZEN') {
  const user = await prisma.user.create({ data: { email: `doc-${name}-${tag}@example.com`.toLowerCase(), username: `doc${name}.${tag}`.toLowerCase(), name: `Test ${name}`, role, passwordHash: 'x' } });
  const token = randomBytes(32).toString('base64url');
  await prisma.session.create({ data: { userId: user.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 3_600_000) } });
  return { user, cookies: [`__Host-csa_session=${token}`] };
}

// puts a file where the portal would have, and returns its path
async function upload(kind: 'word' | 'pdf', bytes: Uint8Array) {
  const { body } = await send('post', '/uploads', { kind, size: bytes.length }).expect(200);
  await storage.put('documents', body.path, bytes);
  return body.path as string;
}

async function pdfOf(reference: string, name: string) {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const plain = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  page.drawText(office, { x: 54, y: 800, size: 11, font: bold });
  page.drawText(`Reference No.: ${reference}   Date: 17 December 2026`, { x: 54, y: 740, size: 10, font: plain });
  page.drawText(name, { x: 54, y: 690, size: 20, font: bold });
  for (let i = 0; i < 6; i++) page.drawText(`Line ${i + 1} of a test document that is long enough to be told apart by its words, ${tag}.`, { x: 54, y: 650 - i * 16, size: 10, font: plain });
  return doc.save();
}

beforeAll(async () => {
  app = await createApp();
  await app.init();
  prisma = app.get(PrismaService);
  storage = app.get(GazetteStorage);
  await prisma.rateLimit.deleteMany({});
  const first = await sessionFor('admin', 'ADMIN');
  admin = first.cookies;
  other = (await sessionFor('other', 'ADMIN')).cookies;
  citizen = (await sessionFor('citizen', 'CITIZEN')).cookies;
  // a fingerprint, linked to the first admin only
  const made = finger.add({ challenge: 'x', user: { id: 'x' } });
  const { verifyRegistrationResponse } = await import('@simplewebauthn/server');
  const { registrationInfo } = await verifyRegistrationResponse({ response: made as never, expectedChallenge: () => true, expectedOrigin: origin, expectedRPID: new URL(origin).hostname });
  const { credential, credentialDeviceType } = registrationInfo!;
  await prisma.fingerprint.create({ data: { name: `Test finger ${tag}`, credentialId: credential.id, publicKey: credential.publicKey, transports: [], deviceType: credentialDeviceType, accounts: { create: { userId: first.user.id } } } });
});

afterAll(async () => {
  const shelves = await prisma.institution.findMany({ where: { name: { contains: tag } }, include: { documents: true, drafts: true } });
  for (const doc of shelves.flatMap(({ documents }) => documents)) await rm(storage.localFile('documents', `library/${doc.id}`), { recursive: true, force: true });
  for (const draft of shelves.flatMap(({ drafts }) => drafts)) await rm(storage.localFile('documents', `signing/${draft.id}`), { recursive: true, force: true });
  for (const id of gazetteDrafts) await rm(storage.localFile('gazette-drafts', `drafts/${id}`), { recursive: true, force: true });
  await prisma.libraryDocument.deleteMany({ where: { institution: { name: { contains: tag } } } });
  await prisma.signingDraft.deleteMany({ where: { title: { contains: tag } } });
  await prisma.gazetteDocument.deleteMany({ where: { id: { in: gazetteDrafts } } });
  await prisma.signatory.deleteMany({ where: { name: { contains: tag.slice(1).toLowerCase() } } });
  await prisma.stamp.deleteMany({ where: { institution: { name: { contains: tag } } } });
  await prisma.institution.deleteMany({ where: { name: { contains: tag } } });
  await prisma.fingerprint.deleteMany({ where: { name: { contains: tag } } });
  await prisma.user.deleteMany({ where: { email: { contains: tag.toLowerCase() } } });
  await prisma.rateLimit.deleteMany({});
  await app.close();
});

const person = { name: signer, width: 40, posts: [{ institution: { name: office }, post: 'Chief Tester' }] };
let signatoryId: string;

describe('access', () => {
  it('is for admins only, signatures included', async () => {
    for (const path of ['', '/signatories', '/stamps', '/choices']) {
      expect((await request(server()).get(`/documents${path}`)).status).toBe(401);
      expect((await get(path, citizen)).status).toBe(403);
      expect((await get(path)).status).toBe(200);
    }
  });

  it('lets in only the font helper, by its key, to add fonts', async () => {
    const check = (key: string) => request(server()).post('/font-helper/check').set('Authorization', `Bearer ${key}`).send({ fonts: ['0'.repeat(64)] });
    expect((await check('wrong')).status).toBe(401);
    expect((await check(config.fontsKey!)).body).toEqual({ wanted: ['0'.repeat(64)] });
    const sha256 = createHash('sha256').update(tag).digest('hex');
    await storage.put('documents', `fonts/${sha256}.ttf`, Buffer.from('something else'));
    const face = { family: 'X', legacyFamily: 'X', style: 'Regular', full: 'X', postscript: 'X', weight: 400, italic: false, variable: false };
    const added = await request(server()).post('/font-helper/add').set('Authorization', `Bearer ${config.fontsKey}`).send({ sha256, ext: 'ttf', size: 14, name: 'X.ttf', faces: [face] });
    expect(added.body.code).toBe('wrong_font');
    expect(await storage.get('documents', `fonts/${sha256}.ttf`)).toBeNull();
  });
});

describe('the signature library', () => {
  it('keeps one signature for each person, whatever posts they hold', async () => {
    const added = await send('post', '/signatories', person).expect(201);
    signatoryId = added.body.signatory.id;
    expect(added.body.signatory).toMatchObject({ name: signer, ready: false, posts: [{ post: 'Chief Tester', institution: { name: office } }] });
    expect((await send('post', '/signatories', { ...person, name: `Dr. ${signer}, PhD.` })).body.code).toBe('already_there');
    expect((await send('put', `/signatories/${signatoryId}/image`, { image: Buffer.from('no').toString('base64') })).body.code).toBe('not_a_signature');
    const ready = await send('put', `/signatories/${signatoryId}/image`, { image: png(300, 90).toString('base64') }).expect(200);
    expect(ready.body.signatory).toMatchObject({ ready: true, ratio: 0.3 });
    const postId = ready.body.signatory.posts[0].id;
    const more = await send('patch', `/signatories/${signatoryId}`, { ...person, posts: [...person.posts, { institution: { name: office }, post: 'Secretary' }] }).expect(200);
    expect(more.body.signatory.posts.map(({ id }: { id: string }) => id)).toContain(postId);
    expect(more.body.signatory.posts).toHaveLength(2);
  });
});

let stampId: string;
describe('the stamps', () => {
  it('belong to an institution, each under a name of its own', async () => {
    const details = { institution: { name: office }, name: '', width: 38 };
    const added = await send('post', '/stamps', details).expect(201);
    stampId = added.body.stamp.id;
    expect(added.body.stamp).toMatchObject({ name: office, ready: false, institution: { name: office } });
    expect((await send('post', '/stamps', details)).body.code).toBe('stamp_there');
    expect((await send('put', `/stamps/${stampId}/image`, { image: png(20, 20).toString('base64') })).body.code).toBe('not_a_stamp');
    expect((await send('put', `/stamps/${stampId}/image`, { image: png(400, 400).toString('base64') }).expect(200)).body.stamp).toMatchObject({ ready: true, ratio: 1 });
    expect((await get(`/stamps/${stampId}/image`, citizen)).status).toBe(403);
  });
});

describe('a PDF signed somewhere else', () => {
  it('is read, filed where it belongs, and never filed twice', async () => {
    const bytes = await pdfOf(`${tag}/NT/2026/07`, `Announcement on Testing ${tag}`);
    const path = await upload('pdf', bytes);
    const { body } = await send('post', '/pdfs/read', { path, name: 'scan_1.pdf' }).expect(200);
    expect(body.proposal).toMatchObject({ title: `Announcement on Testing ${tag}`, reference: `${tag}/NT/2026/07`, datedOn: '2026-12-17', type: 'Announcement', institution: { name: office } });
    const { title: name, reference, datedOn, type } = body.proposal;
    const added = await send('post', '/pdfs', { path, title: name, reference, datedOn, type, institution: { id: body.proposal.institution.id } }).expect(201);
    expect(added.body.document).toMatchObject({ source: 'ADDED', folder: 'Announcements', year: 2026, institution: { name: office } });
    const again = await send('post', '/pdfs/read', { path: await upload('pdf', bytes), name: 'scan_2.pdf' });
    expect(again.body).toMatchObject({ code: 'duplicate', duplicate: { id: added.body.document.id } });
  });

  it('teaches the next one: corrected once, the same kind goes to the same folder', async () => {
    const { documents } = (await get('')).body;
    const doc = documents.find((one: { reference: string }) => one.reference === `${tag}/NT/2026/07`);
    const change = { institution: { id: doc.institution.id }, type: 'harbour bulletin', title: doc.title, reference: doc.reference, datedOn: doc.datedOn };
    expect((await send('patch', `/${doc.id}`, change).expect(200)).body.document).toMatchObject({ type: 'harbour bulletin', folder: 'harbour bulletins' });
    const next = await send('post', '/pdfs/read', { path: await upload('pdf', await pdfOf(`${tag}/NT/2026/08`, 'Something Else Entirely')), name: 'x.pdf' });
    expect(next.body.proposal).toMatchObject({ type: 'harbour bulletin', by: { type: 'reference', institution: 'reference' } });
  });
});

describe.runIf(running)('signing a Word file', () => {
  const file = wordFile(title(`Notice on Signing ${tag}`) + p('Reference No.: {{ref}} Date: {{date}}') + p(`Made by the ${office}, and by nobody else.`) + p('{{s}}') + p(signer) + p('Chief Tester, as typed') + p('{{sign}}'));
  const start = async (bytes: Uint8Array = file) => send('post', '/drafts', { path: await upload('word', bytes), name: 'notice.docx', today: '2027-01-02' });
  type Draft = { id: string; revision: number; title: string; reference: string; signedOn: string; institution: { id: string } | { name: string } | null; type: string | null; places: { signatoryId: string | null; postId: string | null; width: number }[]; standIns: boolean; stamps: Record<string, unknown>[] };
  const change = (draft: Draft, extra: object = {}) => {
    const { revision, title, reference, signedOn, type, standIns, stamps } = draft;
    const institution = draft.institution && ('id' in draft.institution ? { id: draft.institution.id } : { name: draft.institution.name });
    return send('patch', `/drafts/${draft.id}`, { revision, title, reference, signedOn, type, standIns, stamps, institution, places: draft.places.map(({ signatoryId, postId, width }) => ({ signatoryId, postId, width })), ...extra });
  };
  const sign = async (draft: Draft, cookies = admin) => {
    const options = await send('post', `/drafts/${draft.id}/sign/options`, { revision: draft.revision }, cookies);
    return options.status === 200 ? send('post', `/drafts/${draft.id}/sign`, { revision: draft.revision, reading: finger.read(options.body) }, cookies) : options;
  };

  it('goes from a Word file to a signed PDF in its folder, and on to a Gazette draft', async () => {
    const started = await start();
    expect(started.status).toBe(201);
    let draft = started.body.draft;
    // the name typed under {{s}} is known; the block has nobody's
    expect(draft.places.map(({ kind, signatoryId }: { kind: string; signatoryId: string | null }) => [kind, signatoryId])).toEqual([['signature', signatoryId], ['block', null]]);
    expect(draft).toMatchObject({ title: `Notice on Signing ${tag}`, type: 'Notice', institution: { name: office }, hasRef: true });

    // not until everyone is chosen and it's been looked at
    expect((await sign(draft)).body.code).toBe('no_reference');
    const [, second] = draft.places;
    const post = (await get('/signatories')).body.signatories.find(({ id }: { id: string }) => id === signatoryId).posts[0];
    draft = (await change(draft, { reference: `${tag}/N/2027/01`, places: [draft.places[0], { ...second, signatoryId, postId: post.id }].map(({ signatoryId, postId, width }) => ({ signatoryId, postId, width })) }).expect(200)).body.draft;
    expect((await sign(draft)).body.code).toBe('changed_meanwhile');

    const preview = await send('post', `/drafts/${draft.id}/preview`).expect(200);
    expect(preview.body.missingFonts).toEqual([]);
    const shown = new Uint8Array(await (await fetch(preview.body.url)).arrayBuffer());
    expect(await textOf(shown)).toContain('§1§');

    // another admin has no fingerprint; a reading for one draft is no use for another
    expect((await sign(draft, other)).body.code).toBe('no_fingerprint');
    const options = await send('post', `/drafts/${draft.id}/sign/options`, { revision: draft.revision });
    const reading = finger.read(options.body);
    const elsewhere = (await start()).body.draft;
    expect((await send('post', `/drafts/${elsewhere.id}/sign`, { revision: 1, reading })).body.code).toBe('not_confirmed');
    await send('delete', `/drafts/${elsewhere.id}`).expect(204);

    const signed = await sign(draft);
    expect(signed.status).toBe(200);
    const doc = signed.body.document;
    expect(doc).toMatchObject({ source: 'SIGNED', reference: `${tag}/N/2027/01`, folder: 'Notices', year: 2027, hasWord: true, signatures: [{ name: signer, post: 'Chief Tester, as typed' }, { name: signer, post: 'Chief Tester' }] });
    expect((await get(`/drafts/${draft.id}`)).status).toBe(404);

    const { links } = (await get(`/${doc.id}`)).body;
    const pdf = new Uint8Array(await (await fetch(links.view)).arrayBuffer());
    const text = await textOf(pdf);
    expect(text).toContain(`Reference No.: ${tag}/N/2027/01 Date: 2 January 2027`);
    expect(text).toContain(`${signer} Chief Tester, as typed`);
    expect(text).toContain(`${signer} Chief Tester ${office} Signed on 2 January 2027`);
    expect(text).not.toMatch(/\{\{|§/);
    const row = await prisma.libraryDocument.findUniqueOrThrow({ where: { id: doc.id } });
    expect(row.sha256).toBe(createHash('sha256').update(pdf).digest('hex'));

    // the next one continues the number
    const next = (await start()).body.draft;
    expect(next.reference).toBe(`${tag}/N/2027/02`);
    await send('delete', `/drafts/${next.id}`).expect(204);

    const sent = await send('post', `/${doc.id}/gazette`).expect(200);
    gazetteDrafts.push(sent.body.gazetteId);
    const draftInGazette = await prisma.gazetteDocument.findUniqueOrThrow({ where: { id: sent.body.gazetteId } });
    expect(draftInGazette).toMatchObject({ state: 'DRAFT', type: 'notice', docNumber: `${tag}/N/2027/01`, title: `Notice on Signing ${tag}`, issuingBody: office, cover: false });
    expect((draftInGazette.blocks as unknown[]).length).toBeGreaterThan(0);
    expect((await send('post', `/${doc.id}/gazette`)).body.gazetteId).toBe(sent.body.gazetteId);

    expect((await send('delete', `/${doc.id}`, { title: 'not it' })).body.code).toBe('not_confirmed');
    await send('delete', `/${doc.id}`, { title: doc.title }).expect(204);
    expect(await storage.get('documents', `library/${doc.id}/document.pdf`)).toBeNull();
  }, 120_000);

  it('stamps it beside the signature by itself, or wherever it’s put', async () => {
    let draft = (await start()).body.draft;
    expect(draft).toMatchObject({ stamped: false, stamps: [{ stampId, auto: true, page: 0 }] });
    const [first, second] = draft.places;
    const post = (await get('/signatories')).body.signatories.find(({ id }: { id: string }) => id === signatoryId).posts[0];
    draft = (await change(draft, { reference: 'X/1', places: [first, { ...second, signatoryId, postId: post.id }].map(({ signatoryId, postId, width }) => ({ signatoryId, postId, width })) }).expect(200)).body.draft;
    const placed = (await send('post', `/drafts/${draft.id}/preview`).expect(200)).body;
    // against the right margin (an inch, on A4) and on the page the signature is on
    expect(placed.stamps).toEqual([expect.objectContaining({ auto: true, page: 1, x: expect.closeTo(210 - 25.4 - 19, 0) })]);

    // moving it changes what's signed, but the pages needn't be drawn again
    draft = (await get(`/drafts/${draft.id}`)).body.draft;
    const [stamp] = draft.stamps;
    const moved = (await change(draft, { stamps: [{ ...stamp, auto: false, x: 60, y: 90, angle: -12 }] }).expect(200)).body.draft;
    expect(moved).toMatchObject({ revision: draft.revision + 1, stamps: [{ auto: false, x: 60, y: 90, angle: -12 }] });
    expect((await send('post', `/drafts/${draft.id}/preview`).expect(200)).body).toMatchObject({ drawing: placed.drawing, revision: moved.revision, stamps: [{ x: 60 }] });
    expect((await sign(draft)).body.code).toBe('changed_meanwhile');
    // and back beside the signature, straight away
    const back = (await change(moved, { stamps: [{ ...moved.stamps[0], auto: true, angle: 0 }] }).expect(200)).body.draft;
    expect(back.stamps).toEqual(placed.stamps);

    const signed = await sign(back);
    expect(signed.body.document).toMatchObject({ stamp: office });
    expect(await stampsIn(signed.body.document.id)).toHaveLength(1);
  }, 120_000);

  // the stamps' pictures in a signed document's PDF; each is 400 dots wide here
  const stampsIn = async (id: string) => {
    const pdf = await PDFDocument.load(new Uint8Array(await (await fetch((await get(`/${id}`)).body.links.view)).arrayBuffer()));
    return pdf.context.enumerateIndirectObjects().filter(([, object]) => {
      const about = String((object as { dict?: unknown }).dict ?? '');
      return /\/Subtype \/Image/.test(about) && /\/Width 400\b/.test(about) && /\/ColorSpace \/DeviceRGB/.test(about);
    });
  };

  it('takes as many stamps as it’s given, each in its own place', async () => {
    const partner = `Partner Office ${tag}`;
    const { id: partnerStamp } = (await send('post', '/stamps', { institution: { name: partner }, name: '', width: 30 }).expect(201)).body.stamp;
    await send('put', `/stamps/${partnerStamp}/image`, { image: png(400, 400).toString('base64') }).expect(200);
    const one = wordFile(title(`Notice by Two Offices ${tag}`) + p(`Made by the ${office}.`) + p('{{s}}') + p(signer));
    let draft = (await start(one)).body.draft;
    await send('post', `/drafts/${draft.id}/preview`).expect(200);
    draft = (await get(`/drafts/${draft.id}`)).body.draft;
    const [own] = draft.stamps;
    const add = (id: string, stamp = partnerStamp, width = 30) => ({ id, stampId: stamp, auto: true, page: 0, x: 0, y: 0, width, angle: 0 });

    // another office's goes beside the first, standing level with it, and the same stamp can be used twice
    draft = (await change(draft, { stamps: [own, add('two'), { ...add('three', stampId, 38), auto: false, page: 1, x: 40, y: 50, angle: 20 }] }).expect(200)).body.draft;
    expect(draft.stamps[0]).toEqual(own);
    expect(draft.stamps[1]).toMatchObject({ page: 1, x: expect.closeTo(own.x - 19 - 4 - 15, 1), y: expect.closeTo(own.y + 19 - 15, 1) });
    expect(draft.stamps[2]).toMatchObject({ page: 1, x: 40, y: 50, angle: 20 });

    // one that grows does so from the corner it stands in; where it goes isn't for whoever sends it to say
    draft = (await change(draft, { stamps: [own, { ...draft.stamps[1], width: 40, x: 1, y: 1 }, draft.stamps[2]] }).expect(200)).body.draft;
    expect(draft.stamps[1]).toMatchObject({ auto: true, width: 40, x: expect.closeTo(own.x - 19 - 4 - 20, 1), y: expect.closeTo(own.y + 19 - 20, 1) });

    // one that's added while there's a drawing to come has its place at once
    const hurried = (await change(draft, { signedOn: '2027-05-06', places: [{ ...draft.places[0], width: 60 }].map(({ signatoryId, postId, width }) => ({ signatoryId, postId, width })), stamps: [...draft.stamps, add('four')] }).expect(200)).body.draft;
    expect(hurried.stamps[3]).toMatchObject({ page: 1, auto: true });
    draft = (await change(hurried, { stamps: draft.stamps }).expect(200)).body.draft;
    await send('post', `/drafts/${draft.id}/preview`).expect(200);
    draft = (await get(`/drafts/${draft.id}`)).body.draft;

    // two can't go by the same id, and a stamp has to be one that's there
    expect((await change(draft, { stamps: [own, own] })).status).toBe(400);
    expect((await change(draft, { stamps: [add('x', '3f0c7d52-7a53-4c5e-9d39-0d1a5a2b6c11')] })).body.code).toBe('no_stamp');

    // given to another institution, only the first office's own change to that one's
    const places = (await get('/stamps')).body.stamps.map(({ institution }: { institution: { id: string; name: string } }) => institution);
    const idOf = (name: string) => ({ id: places.find((one: { name: string }) => one.name === name).id });
    const given = (await change(draft, { institution: idOf(partner) }).expect(200)).body.draft;
    expect(given.stamps.map((stamp: { stampId: string }) => stamp.stampId)).toEqual([partnerStamp, partnerStamp, partnerStamp]);
    expect(given.stamps[2]).toMatchObject({ auto: false, x: 40, y: 50 });
    draft = (await change(given, { institution: idOf(office), stamps: draft.stamps }).expect(200)).body.draft;

    draft = (await change(draft, { type: 'Notice' }).expect(200)).body.draft;
    await send('post', `/drafts/${draft.id}/preview`).expect(200);
    draft = (await get(`/drafts/${draft.id}`)).body.draft;
    const signed = await sign(draft);
    expect(signed.body.document).toMatchObject({ stamp: `${office}; ${partner}` });
    // the one used twice is in the file once
    expect(await stampsIn(signed.body.document.id)).toHaveLength(2);

    // taken out of the library meanwhile, it stops the signing
    let last = (await start(one)).body.draft;
    await send('post', `/drafts/${last.id}/preview`).expect(200);
    last = (await change((await get(`/drafts/${last.id}`)).body.draft, { type: 'Notice', stamps: [add('gone')] }).expect(200)).body.draft;
    await send('delete', `/stamps/${partnerStamp}`).expect(204);
    expect((await sign(last)).body.code).toBe('no_stamp');
    await send('delete', `/drafts/${last.id}`).expect(204);
  }, 120_000);

  it('keeps what’s shown up with every change, and draws it again only for what’s printed', async () => {
    const one = wordFile(title(`Notice in a Hurry ${tag}`) + p('Dated {{date}}') + p('{{s}}') + p(signer));
    let draft = (await start(one)).body.draft;
    const look = () => send('post', `/drafts/${draft.id}/preview`);
    const first = (await look().expect(200)).body;
    draft = (await change(draft, { title: 'Another title', type: 'Notice' }).expect(200)).body.draft;
    expect((await look().expect(200)).body).toMatchObject({ revision: draft.revision, drawing: first.drawing });

    // changed while it's being drawn: that drawing is refused, and the next one is of the newest
    draft = (await change(draft, { places: [{ ...draft.places[0], width: 30 }].map(({ signatoryId, postId, width }) => ({ signatoryId, postId, width })) }).expect(200)).body.draft;
    const slow = look().then((res) => res);
    await new Promise((done) => setTimeout(done, 150));
    draft = (await change(draft, { signedOn: '2027-03-04' }).expect(200)).body.draft;
    expect((await slow).body.code).toBe('changed_meanwhile');
    const newest = (await look().expect(200)).body;
    expect(newest.revision).toBe(draft.revision);
    expect(newest.drawing).not.toBe(first.drawing);
    expect(await textOf(new Uint8Array(await (await fetch(newest.url)).arrayBuffer()))).toContain('Dated 4 March 2027');
    // only the newest is kept
    expect((await fetch(first.url)).status).toBe(404);

    // a signature that’s changed in the library has to be looked at again before it’s signed with
    await send('put', `/signatories/${signatoryId}/image`, { image: png(320, 90).toString('base64') }).expect(200);
    draft = (await get(`/drafts/${draft.id}`)).body.draft;
    expect((await sign(draft)).body.code).toBe('changed_meanwhile');
    expect((await look().expect(200)).body.drawing).not.toBe(newest.drawing);
    expect((await sign((await get(`/drafts/${draft.id}`)).body.draft)).status).toBe(200);
  }, 120_000);

  it('names a font it doesn’t have, and signs without it only once that’s accepted', async () => {
    const odd = wordFile(title(`Odd Font ${tag}`) + `<w:p><w:r><w:rPr><w:rFonts w:ascii="Nowhere Sans" w:hAnsi="Nowhere Sans"/></w:rPr><w:t>In a font nobody has.</w:t></w:r></w:p>` + p('{{s}}') + p(signer));
    let draft = (await start(odd)).body.draft;
    draft = (await change(draft, { type: 'Notice', institution: { name: office } }).expect(200)).body.draft;
    expect((await send('post', `/drafts/${draft.id}/preview`).expect(200)).body.missingFonts).toEqual(['Nowhere Sans']);
    expect((await sign(draft)).body.code).toBe('fonts_missing');
    // once it comes from the Mac, the document is drawn again with it
    const again = async () => (await send('post', `/drafts/${draft.id}/preview`).expect(200)).body.drawing;
    const before = await again();
    expect(await again()).toBe(before);
    const font = { sha256: createHash('sha256').update(tag).digest('hex'), ext: 'ttf', face: 0, fileName: `${tag}.ttf`, family: `Elsewhere ${tag}`, legacyFamily: `Elsewhere ${tag}`, style: 'Regular', full: tag, postscript: tag, weight: 400, italic: false, variable: false };
    await prisma.font.create({ data: font });
    try {
      expect(await again()).not.toBe(before);
    } finally {
      await prisma.font.deleteMany({ where: { sha256: font.sha256 } });
    }
    await again();
    const accepted = (await change(draft, { standIns: true }).expect(200)).body.draft;
    expect(accepted.revision).toBe(draft.revision);
    expect((await sign(accepted)).status).toBe(200);
  }, 120_000);

  it('says what’s wrong with a file it can’t take', async () => {
    expect((await start(wordFile(p('{{sing}}') + p('{{s}}')))).body).toEqual({ code: 'unknown_markers', markers: ['{{sing}}'] });
    expect((await start(wordFile(p('nothing here')))).body.code).toBe('no_sign');
  });
});
