import { createHash, timingSafeEqual } from 'node:crypto';
import { BadRequestException, Body, CanActivate, Controller, ExecutionContext, HttpCode, Injectable, NotFoundException, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { parse } from '../auth/identifiers.js';
import { config } from '../config.js';
import { GazetteStorage, MAX_FILE_BYTES } from '../gazette/storage.js';
import { PrismaService } from '../prisma.service.js';
import type { FontFace } from './fonts.js';

const sha = z.string().regex(/^[0-9a-f]{64}$/);
const ext = z.enum(['ttf', 'otf', 'ttc']);
const word = z.string().max(200);
const face = z
  .object({ family: word.min(1), legacyFamily: word.min(1), style: word, full: word, postscript: word, weight: z.number().int().min(0).max(1000), italic: z.boolean(), variable: z.boolean() })
  .strict();
const checkBody = z.object({ fonts: z.array(sha).max(5000) }).strict();
const uploadBody = z.object({ sha256: sha, ext, size: z.number().int().min(1).max(MAX_FILE_BYTES) }).strict();
const addBody = z.object({ sha256: sha, ext, size: z.number().int(), name: word.min(1), faces: z.array(face).min(1).max(64) }).strict();

const pathOf = (font: { sha256: string; ext: string }) => `fonts/${font.sha256}.${font.ext}`;

// The fonts from the Mac. They're licensed, so they're kept in private storage and only the converter
// ever gets a link to one, for a few minutes.
@Injectable()
export class FontsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: GazetteStorage,
  ) {}

  faces(): Promise<FontFace[]> {
    return this.prisma.font.findMany({ orderBy: [{ family: 'asc' }, { weight: 'asc' }, { fileName: 'asc' }] });
  }

  // which of these it doesn't have
  async wanted(fonts: string[]) {
    const here = await this.prisma.font.findMany({ where: { sha256: { in: fonts } }, select: { sha256: true } });
    const had = new Set(here.map(({ sha256 }) => sha256));
    return fonts.filter((sha256) => !had.has(sha256));
  }

  upload(font: { sha256: string; ext: string }) {
    return this.storage.uploadTarget('documents', pathOf(font));
  }

  // takes in a font that's been uploaded, once it's checked to be the one it says
  async add({ sha256, ext, name, faces }: z.infer<typeof addBody>) {
    const bytes = await this.storage.get('documents', pathOf({ sha256, ext }));
    if (!bytes) throw new BadRequestException({ code: 'upload_missing' });
    if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
      await this.storage.remove('documents', [pathOf({ sha256, ext })]);
      throw new BadRequestException({ code: 'wrong_font' });
    }
    await this.prisma.font.createMany({ data: faces.map((one, i) => ({ ...one, sha256, ext, face: i, fileName: name })), skipDuplicates: true });
  }

  async links(files: { sha256: string; ext: string }[]) {
    return Promise.all(files.map(async (font) => ({ ...font, url: await this.storage.signedUrl('documents', pathOf(font), 600) })));
  }
}

// Lets in only the font helper, by its key. Nothing else in the portal takes it, and it opens nothing else.
@Injectable()
export class FontHelperOnly implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (!config.fontsKey) throw new NotFoundException({ code: 'not_found' });
    const given = context.switchToHttp().getRequest<Request>().headers.authorization?.replace(/^Bearer /, '') ?? '';
    const digest = (text: string) => createHash('sha256').update(text).digest();
    if (!timingSafeEqual(digest(given), digest(config.fontsKey))) throw new UnauthorizedException({ code: 'unauthenticated' });
    return true;
  }
}

// what the font helper on the Mac calls (converter/font-helper.mjs). It isn't a browser, so these skip
// the check that a change comes from the portal's own pages (main.ts).
export const isFontHelperPath = (path: string) => path.startsWith('/font-helper/');

@Controller('font-helper')
@UseGuards(FontHelperOnly)
export class FontHelperController {
  constructor(private readonly fonts: FontsService) {}

  @Post('check')
  @HttpCode(200)
  async check(@Body() body: unknown) {
    return { wanted: await this.fonts.wanted(parse(checkBody, body).fonts) };
  }

  @Post('upload')
  @HttpCode(200)
  async upload(@Body() body: unknown) {
    return { upload: await this.fonts.upload(parse(uploadBody, body)) };
  }

  @Post('add')
  @HttpCode(200)
  async add(@Body() body: unknown) {
    await this.fonts.add(parse(addBody, body));
    return { ok: true };
  }
}
