import { BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, NotFoundException, Param, Patch, Post, Put, Req, StreamableFile } from '@nestjs/common';
import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import type { Request } from 'express';
import { z } from 'zod';
import { CurrentUser, Roles } from '../auth/guards.js';
import { parse } from '../auth/identifiers.js';
import { loginReading } from '../fingerprints/webauthn.js';
import { MAX_FILE_BYTES } from '../gazette/storage.js';
import type { User } from '../generated/prisma/client.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { clientIp, userAgent } from '../security/request.js';
import { LibraryService } from './library.service.js';
import { SignatoriesService } from './signatories.service.js';
import { SigningService } from './signing.service.js';
import { placedStamp } from './stamping.js';
import { StampsService } from './stamps.service.js';
import { MOST_PLACES } from './word.js';

// ---- what the portal may send ----

const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => value.replace(/\s+/g, ' ').trim());
const needed = (max: number, min = 2) => text(max).refine((value) => value.length >= min);
const institution = z.union([z.object({ id: z.uuid() }).strict(), z.object({ name: needed(150) }).strict()]);
const width = z.number().int().min(15).max(120);
const revision = z.number().int().min(1);

const uploadBody = z.object({ kind: z.enum(['word', 'pdf']), size: z.number().int().min(1).max(MAX_FILE_BYTES) }).strict();
const startBody = z.object({ path: z.string().max(200), name: needed(200, 1), today: z.iso.date() }).strict();
const draftBody = z
  .object({
    revision,
    title: text(300),
    reference: text(80),
    signedOn: z.iso.date(),
    institution: institution.nullable(),
    type: text(60).nullable(),
    places: z.array(z.object({ signatoryId: z.uuid().nullable(), postId: z.uuid().nullable(), width }).strict()).max(MOST_PLACES),
    stamp: placedStamp.nullable(),
    standIns: z.boolean(),
  })
  .strict();
const signOptionsBody = z.object({ revision }).strict();
const signBody = z.object({ revision, reading: loginReading }).strict();

const signatoryBody = z
  .object({ name: needed(100), width, posts: z.array(z.object({ institution, post: needed(150) }).strict()).min(1).max(20) })
  .strict();
const stampBody = z.object({ institution, name: text(100), width: z.number().int().min(15).max(90) }).strict();
// a PNG, in base64
const imageBody = z.object({ image: z.base64().max(3_900_000) }).strict();

const details = { institution, type: needed(60), title: needed(300), reference: text(80), datedOn: z.iso.date() };
const detailsBody = z.object(details).strict();
const proposeBody = z.object({ path: z.string().max(200), name: needed(200, 1) }).strict();
const addBody = z.object({ path: z.string().max(200), ...details }).strict();
const deleteBody = z.object({ title: z.string().max(300) }).strict();

function uuid(raw: string): string {
  if (!z.uuid().safeParse(raw).success) throw new NotFoundException({ code: 'not_found' });
  return raw;
}
const caller = (req: Request) => ({ ip: clientIp(req), userAgent: userAgent(req) });

// The portal's Documents tab, for its admins (the main account among them): signing Word files, the
// signature library, and the document library.
@Controller('documents')
@Roles('ADMIN')
export class DocumentsController {
  constructor(
    private readonly library: LibraryService,
    private readonly signing: SigningService,
    private readonly signatories: SignatoriesService,
    private readonly stamps: StampsService,
    private readonly limits: RateLimitService,
  ) {}

  // 120 changes a minute per admin
  private writing(me: User) {
    return this.limits.enforce([{ key: `documents-write:${me.id}`, max: 120, windowSeconds: 60 }]);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async list() {
    return { documents: await this.library.list(), drafts: await this.signing.list() };
  }

  @Get('choices')
  @Header('Cache-Control', 'no-store')
  async choices() {
    return this.library.choices();
  }

  @Post('uploads')
  @HttpCode(200)
  async upload(@Body() body: unknown, @CurrentUser() me: User) {
    await this.writing(me);
    const { kind, size } = parse(uploadBody, body);
    return this.library.uploadTarget(kind, size);
  }

  // ---- the signature library ----

  @Get('signatories')
  @Header('Cache-Control', 'no-store')
  async people() {
    return { signatories: await this.signatories.list() };
  }

  @Post('signatories')
  async addPerson(@Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    return { signatory: await this.signatories.add(parse(signatoryBody, body), me, caller(req)) };
  }

  @Patch('signatories/:id')
  async changePerson(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    return { signatory: await this.signatories.change(uuid(id), parse(signatoryBody, body), me, caller(req)) };
  }

  @Get('signatories/:id/image')
  @Header('Cache-Control', 'no-store')
  async image(@Param('id') id: string) {
    return new StreamableFile(await this.signatories.image(uuid(id)), { type: 'image/png' });
  }

  @Put('signatories/:id/image')
  async setImage(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    return { signatory: await this.signatories.setImage(uuid(id), Buffer.from(parse(imageBody, body).image, 'base64'), me, caller(req)) };
  }

  @Delete('signatories/:id')
  @HttpCode(204)
  async removePerson(@Param('id') id: string, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    await this.signatories.remove(uuid(id), me, caller(req));
  }

  // ---- the stamps ----

  @Get('stamps')
  @Header('Cache-Control', 'no-store')
  async stampList() {
    return { stamps: await this.stamps.list() };
  }

  @Post('stamps')
  async addStamp(@Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    return { stamp: await this.stamps.add(parse(stampBody, body), me, caller(req)) };
  }

  @Patch('stamps/:id')
  async changeStamp(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    return { stamp: await this.stamps.change(uuid(id), parse(stampBody, body), me, caller(req)) };
  }

  @Get('stamps/:id/image')
  @Header('Cache-Control', 'no-store')
  async stampImage(@Param('id') id: string) {
    return new StreamableFile(await this.stamps.image(uuid(id)), { type: 'image/png' });
  }

  @Put('stamps/:id/image')
  async setStampImage(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    return { stamp: await this.stamps.setImage(uuid(id), Buffer.from(parse(imageBody, body).image, 'base64'), me, caller(req)) };
  }

  @Delete('stamps/:id')
  @HttpCode(204)
  async removeStamp(@Param('id') id: string, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    await this.stamps.remove(uuid(id), me, caller(req));
  }

  // ---- signing ----

  @Post('drafts')
  async start(@Body() body: unknown, @CurrentUser() me: User) {
    await this.writing(me);
    const { path, name, today } = parse(startBody, body);
    return { draft: await this.signing.start(path, name, today, me) };
  }

  @Get('drafts/:id')
  @Header('Cache-Control', 'no-store')
  async draft(@Param('id') id: string) {
    return { draft: await this.signing.get(uuid(id)) };
  }

  @Patch('drafts/:id')
  async changeDraft(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User) {
    await this.writing(me);
    return { draft: await this.signing.change(uuid(id), parse(draftBody, body)) };
  }

  @Post('drafts/:id/preview')
  @HttpCode(200)
  async preview(@Param('id') id: string, @CurrentUser() me: User) {
    await this.writing(me);
    return this.signing.preview(uuid(id));
  }

  @Post('drafts/:id/sign/options')
  @HttpCode(200)
  async signOptions(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User) {
    await this.writing(me);
    return this.signing.signOptions(uuid(id), parse(signOptionsBody, body).revision, me);
  }

  @Post('drafts/:id/sign')
  @HttpCode(200)
  async sign(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.limits.enforce([{ key: `documents-sign:${me.id}`, max: 30, windowSeconds: 600 }]);
    const { revision: seen, reading } = parse(signBody, body);
    return { document: await this.signing.sign(uuid(id), seen, reading as AuthenticationResponseJSON, me, caller(req)) };
  }

  @Delete('drafts/:id')
  @HttpCode(204)
  async removeDraft(@Param('id') id: string, @CurrentUser() me: User) {
    await this.writing(me);
    await this.signing.remove(uuid(id));
  }

  // ---- the library ----

  @Post('pdfs/read')
  @HttpCode(200)
  async propose(@Body() body: unknown, @CurrentUser() me: User) {
    await this.writing(me);
    const { path, name } = parse(proposeBody, body);
    return { proposal: await this.library.propose(path, name) };
  }

  @Post('pdfs')
  async add(@Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    const { path, ...rest } = parse(addBody, body);
    return { document: await this.library.add(path, rest, me, caller(req)) };
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  async get(@Param('id') id: string) {
    return { document: await this.library.get(uuid(id)), links: await this.library.links(id) };
  }

  @Patch(':id')
  async change(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    return { document: await this.library.change(uuid(id), parse(detailsBody, body), me, caller(req)) };
  }

  @Post(':id/gazette')
  @HttpCode(200)
  async toGazette(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    if (Object.keys((body ?? {}) as object).length) throw new BadRequestException({ code: 'invalid' });
    return this.library.toGazette(uuid(id), me, caller(req));
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string, @Body() body: unknown, @CurrentUser() me: User, @Req() req: Request) {
    await this.writing(me);
    await this.library.remove(uuid(id), parse(deleteBody, body).title, me, caller(req));
  }
}
