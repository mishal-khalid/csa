import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthService, type Caller } from '../auth/auth.service.js';
import type { Prisma, User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma.service.js';
import { InstitutionsService, institutionView, type InstitutionChoice } from './institutions.service.js';
import { pngSize } from './signatories.service.js';

export interface StampDetails {
  institution: InstitutionChoice;
  // told apart from the institution's others by this; its own name unless there are several
  name: string;
  width: number;
}

// everything but the stamp itself, which is only sent when it's shown
const listed = { id: true, name: true, ratio: true, width: true, institution: { include: { directory: { select: { name: true } } } } } as const satisfies Prisma.StampSelect;
type Listed = Prisma.StampGetPayload<{ select: typeof listed }>;
const view = ({ id, name, ratio, width, institution }: Listed) => ({ id, name: name || institutionView(institution).name, ratio, width, ready: ratio !== null, institution: institutionView(institution) });

// The stamps, for the portal's admins only. Every change is on the record.
@Injectable()
export class StampsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly institutions: InstitutionsService,
  ) {}

  async list() {
    const stamps = await this.prisma.stamp.findMany({ select: listed, orderBy: { createdAt: 'asc' } });
    return stamps.map(view).sort((a, b) => a.institution.name.localeCompare(b.institution.name));
  }

  // the one a document of this institution's gets by itself: its first
  async of(institutionId: string | null) {
    if (!institutionId) return null;
    return this.prisma.stamp.findFirst({ where: { institutionId, image: { not: null } }, orderBy: { createdAt: 'asc' }, select: { id: true, width: true } });
  }

  // those of these that are ready to be used: whose each is, and its shape
  async shapes(ids: string[]) {
    const stamps = await this.prisma.stamp.findMany({ where: { id: { in: ids }, image: { not: null } }, select: { id: true, ratio: true, institutionId: true } });
    return new Map(stamps.flatMap(({ id, ratio, institutionId }) => (ratio ? [[id, { ratio, institutionId }] as const] : [])));
  }

  // one that's ready to be used, with its picture
  async ready(id: string) {
    const stamp = await this.prisma.stamp.findUnique({ where: { id }, select: { ...listed, image: true, institutionId: true } });
    return stamp?.image && stamp.ratio ? { id, name: view(stamp).name, image: stamp.image, ratio: stamp.ratio, width: stamp.width, institutionId: stamp.institutionId } : null;
  }

  async add(details: StampDetails, me: User, caller: Caller) {
    const { id: institutionId } = await this.institutions.shelf(details.institution);
    const stamp = await this.prisma.stamp.create({ data: { institutionId, name: details.name, width: details.width }, select: listed }).catch(taken);
    await this.auth.record('STAMP_ADDED', me.id, caller, { targetId: stamp.id, detail: view(stamp).name });
    return view(stamp);
  }

  async change(id: string, details: StampDetails, me: User, caller: Caller) {
    await this.find(id);
    const { id: institutionId } = await this.institutions.shelf(details.institution);
    const stamp = await this.prisma.stamp.update({ where: { id }, data: { institutionId, name: details.name, width: details.width }, select: listed }).catch(taken);
    await this.institutions.tidy();
    await this.auth.record('STAMP_UPDATED', me.id, caller, { targetId: id, detail: view(stamp).name });
    return view(stamp);
  }

  async setImage(id: string, image: Buffer, me: User, caller: Caller) {
    await this.find(id);
    const size = pngSize(image);
    if (!size || size.width < 100 || size.height < 100 || size.width > 4000 || size.height > 4000) throw new BadRequestException({ code: 'not_a_stamp' });
    const stamp = await this.prisma.stamp.update({ where: { id }, data: { image: new Uint8Array(image), ratio: size.height / size.width }, select: listed });
    await this.auth.record('STAMP_UPDATED', me.id, caller, { targetId: id, detail: `${view(stamp).name} (picture)` });
    return view(stamp);
  }

  async image(id: string): Promise<Buffer> {
    const stamp = await this.prisma.stamp.findUnique({ where: { id }, select: { image: true } });
    if (!stamp?.image) throw new NotFoundException({ code: 'not_found' });
    return Buffer.from(stamp.image);
  }

  // Deletes a stamp. Documents that have it stay as they are.
  async remove(id: string, me: User, caller: Caller) {
    const stamp = await this.find(id);
    await this.prisma.stamp.delete({ where: { id } });
    await this.institutions.tidy();
    await this.auth.record('STAMP_DELETED', me.id, caller, { targetId: id, detail: view(stamp).name });
  }

  private async find(id: string): Promise<Listed> {
    const stamp = await this.prisma.stamp.findUnique({ where: { id }, select: listed });
    if (!stamp) throw new NotFoundException({ code: 'not_found' });
    return stamp;
  }
}

const taken = (error: unknown): never => {
  if ((error as { code?: string } | null)?.code === 'P2002') throw new ConflictException({ code: 'stamp_there' });
  throw error;
};
