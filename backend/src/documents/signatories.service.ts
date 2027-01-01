import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthService, type Caller } from '../auth/auth.service.js';
import type { Prisma, User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { nameKey } from './filing.js';
import { InstitutionsService, institutionView, type InstitutionChoice } from './institutions.service.js';

export interface SignatoryDetails {
  name: string;
  width: number;
  posts: { institution: InstitutionChoice; post: string }[];
}

// everything but the signature itself, which is only sent when it's shown
const listed = {
  id: true, name: true, ratio: true, width: true, removedAt: true,
  posts: { select: { id: true, post: true, institution: { include: { directory: { select: { name: true } } } } }, orderBy: { position: 'asc' } },
} as const satisfies Prisma.SignatorySelect;
export type Listed = Prisma.SignatoryGetPayload<{ select: typeof listed }>;
const view = ({ id, name, ratio, width, posts }: Listed) => ({ id, name, ratio, width, ready: ratio !== null, posts: posts.map(({ id, post, institution }) => ({ id, post, institution: institutionView(institution) })) });

// a name without its ranks and the letters after it, for comparing: "H.COL. Jo Smith, PhD" and "Jo Smith"
export const personKey = (name: string) => nameKey(name.split(',')[0].replace(/^(?:(?:\p{L}\.)?\p{L}{2,6}\.\s*)+/u, '')).replace(/^(dr|mr|mrs|ms|prof|professor|hon|honourable|his excellency|her excellency) /, '');

// Who in the library a place to sign is for, from the name typed under it: only when there's just one.
export function signatoryNamed<T extends { id: string; name: string }>(printed: string[], people: T[]): T | null {
  const lines = printed.map((line) => ` ${nameKey(line)} `);
  const found = people.filter(({ name }) => personKey(name).includes(' ') && lines.some((line) => line.includes(` ${personKey(name)} `)));
  return found.length === 1 ? found[0] : null;
}

// The post someone signs in as it's typed under their name, for the record of who signed: the line after
// the name, unless that's a date, a number or a whole sentence. Null if there isn't one.
export function postUnder(printed: string[], name: string): string | null {
  const at = printed.findIndex((line) => ` ${nameKey(line)} `.includes(` ${personKey(name)} `));
  const next = at < 0 ? undefined : printed[at + 1];
  return next && next.length <= 100 && !/\d{2,}|:|\.$/.test(next) ? next : null;
}

// width and height from the start of a PNG, or null for anything else
export function pngSize(data: Buffer): { width: number; height: number } | null {
  if (data.length < 33 || data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || data.subarray(12, 16).toString('latin1') !== 'IHDR') return null;
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
}

// The signature library, for the portal's admins only. Someone has one signature, and a post for each
// institution they sign for. Every change is on the record.
@Injectable()
export class SignatoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly institutions: InstitutionsService,
  ) {}

  async list() {
    const people = await this.prisma.signatory.findMany({ where: { removedAt: null }, select: listed, orderBy: { name: 'asc' } });
    return people.map(view);
  }

  async add(details: SignatoryDetails, me: User, caller: Caller) {
    await this.onlyOne(details.name);
    const posts = await this.postsOf(details);
    const person = await this.prisma.signatory.create({ data: { name: details.name, width: details.width, posts: { create: posts } }, select: listed });
    await this.auth.record('SIGNATURE_ADDED', me.id, caller, { targetId: person.id, detail: person.name });
    return view(person);
  }

  async change(id: string, details: SignatoryDetails, me: User, caller: Caller) {
    await this.find(id);
    await this.onlyOne(details.name, id);
    const posts = await this.postsOf(details);
    // a post that stays keeps its id, which a draft may be holding
    const now = await this.prisma.signatoryPost.findMany({ where: { signatoryId: id } });
    const stays = (post: (typeof posts)[number]) => now.find((one) => one.institutionId === post.institutionId && one.post === post.post);
    await this.prisma.$transaction([
      this.prisma.signatoryPost.deleteMany({ where: { signatoryId: id, id: { notIn: posts.flatMap((post) => stays(post)?.id ?? []) } } }),
      ...posts.map((post) => (stays(post) ? this.prisma.signatoryPost.update({ where: { id: stays(post)!.id }, data: { position: post.position } }) : this.prisma.signatoryPost.create({ data: { ...post, signatoryId: id } }))),
      this.prisma.signatory.update({ where: { id }, data: { name: details.name, width: details.width } }),
    ]);
    await this.institutions.tidy();
    const person = await this.find(id);
    await this.auth.record('SIGNATURE_UPDATED', me.id, caller, { targetId: id, detail: person.name });
    return view(person);
  }

  async setImage(id: string, image: Buffer, me: User, caller: Caller) {
    await this.find(id);
    const size = pngSize(image);
    if (!size || size.width < 20 || size.height < 10 || size.width > 4000 || size.height > 4000) throw new BadRequestException({ code: 'not_a_signature' });
    const person = await this.prisma.signatory.update({ where: { id }, data: { image: new Uint8Array(image), ratio: size.height / size.width }, select: listed });
    await this.auth.record('SIGNATURE_UPDATED', me.id, caller, { targetId: id, detail: `${person.name} (signature)` });
    return view(person);
  }

  async image(id: string): Promise<Buffer> {
    const person = await this.prisma.signatory.findUnique({ where: { id }, select: { image: true } });
    if (!person?.image) throw new NotFoundException({ code: 'not_found' });
    return Buffer.from(person.image);
  }

  // Takes someone out of the library and deletes their signature. Documents they've signed stay as they are.
  async remove(id: string, me: User, caller: Caller) {
    const person = await this.find(id);
    const signed = await this.prisma.librarySignature.count({ where: { signatoryId: id } });
    if (signed) {
      await this.prisma.$transaction([
        this.prisma.signatoryPost.deleteMany({ where: { signatoryId: id } }),
        this.prisma.signatory.update({ where: { id }, data: { removedAt: new Date(), image: null, ratio: null } }),
      ]);
    } else await this.prisma.signatory.delete({ where: { id } });
    await this.institutions.tidy();
    await this.auth.record('SIGNATURE_DELETED', me.id, caller, { targetId: id, detail: person.name });
  }

  private async postsOf({ posts }: SignatoryDetails) {
    const made: { institutionId: string; post: string; position: number }[] = [];
    for (const { institution, post } of posts) {
      const { id } = await this.institutions.shelf(institution);
      if (!made.some((one) => one.institutionId === id && one.post === post)) made.push({ institutionId: id, post, position: made.length });
    }
    return made;
  }

  // one person, one signature: another post goes on the same entry
  private async onlyOne(name: string, self?: string) {
    const people = await this.prisma.signatory.findMany({ where: { removedAt: null }, select: { id: true, name: true } });
    const same = people.find((one) => one.id !== self && personKey(one.name) === personKey(name));
    if (same) throw new ConflictException({ code: 'already_there', name: same.name });
  }

  private async find(id: string): Promise<Listed> {
    const person = await this.prisma.signatory.findUnique({ where: { id }, select: listed });
    if (!person || person.removedAt) throw new NotFoundException({ code: 'not_found' });
    return person;
  }
}
