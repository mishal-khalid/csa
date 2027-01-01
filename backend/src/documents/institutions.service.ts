import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { BODY_RENAMES } from '../gazette/renames.js';
import { PrismaService } from '../prisma.service.js';
import { nameKey, type Known } from './filing.js';

// one that has a shelf already, or the name of a new one
export type InstitutionChoice = { id: string } | { name: string };

const shown = { include: { directory: { select: { name: true } } } } as const;
type Shelf = Prisma.InstitutionGetPayload<typeof shown>;
export const institutionView = ({ id, name, directory }: Shelf) => ({ id, name: directory?.name ?? name });

// a body that was renamed has one shelf, under its name now
const nameNow = (name: string) => BODY_RENAMES.find(({ from }) => nameKey(from) === nameKey(name))?.to ?? name;
const namesOf = (name: string) => [name, ...BODY_RENAMES.filter(({ to }) => nameKey(to) === nameKey(name)).map(({ from }) => from)];

// The shelves of the library. One is made the first time something goes on it, and follows the
// Directory's entry of the same name if there is one.
@Injectable()
export class InstitutionsService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const all = await this.prisma.institution.findMany(shown);
    return all.map(institutionView).sort((a, b) => a.name.localeCompare(b.name));
  }

  // everyone who could have a document filed: the shelves there are, then the Directory's entries
  // without one, as names
  async choices() {
    const shelves = await this.list();
    const taken = new Set(shelves.map(({ name }) => nameKey(name)));
    const entries = await this.prisma.directoryEntry.findMany({ where: { folder: false }, select: { name: true }, orderBy: { name: 'asc' } });
    return { institutions: shelves, others: [...new Set(entries.map(({ name }) => name))].filter((name) => !taken.has(nameKey(name))) };
  }

  // What the filing rules go by: every name there is, and where each document was put. A name with no
  // shelf yet has its own name as its id ("name:…").
  async known(): Promise<Known> {
    const { institutions, others } = await this.choices();
    const documents = await this.prisma.libraryDocument.findMany({ select: { institutionId: true, type: true, reference: true, marks: true }, orderBy: { updatedAt: 'desc' } });
    const root = 'Continental Security Agency';
    const names = [...others, root, 'The President’s Office'].filter((name) => !institutions.some((one) => nameKey(one.name) === nameKey(name)));
    return {
      institutions: [...institutions.map(({ id, name }) => ({ id, names: namesOf(name) })), ...[...new Set(names)].map((name) => ({ id: `name:${name}`, names: namesOf(name) }))],
      documents,
    };
  }

  // the filing rules' answer as a choice
  chosen({ institutionId, newInstitution }: { institutionId: string | null; newInstitution: string | null }): InstitutionChoice | null {
    if (institutionId?.startsWith('name:')) return { name: institutionId.slice(5) };
    if (institutionId) return { id: institutionId };
    return newInstitution ? { name: newInstitution } : null;
  }

  // the shelf for a choice, made if it isn't there yet
  async shelf(choice: InstitutionChoice) {
    if ('id' in choice) {
      const found = await this.prisma.institution.findUnique({ where: { id: choice.id }, ...shown });
      if (!found) throw new BadRequestException({ code: 'no_institution' });
      return institutionView(found);
    }
    const name = nameNow(choice.name.replace(/'/g, '’').replace(/\s+/g, ' ').trim());
    const key = nameKey(name);
    if (key.length < 2) throw new BadRequestException({ code: 'no_institution' });
    const same = (await this.list()).find((one) => nameKey(one.name) === key);
    if (same) return same;
    const entries = await this.prisma.directoryEntry.findMany({ where: { folder: false }, select: { id: true, name: true } });
    const entry = entries.find((one) => nameKey(one.name) === key);
    try {
      return institutionView(await this.prisma.institution.create({ data: { name: entry?.name ?? name, directoryId: entry?.id }, ...shown }));
    } catch (error) {
      // made by someone else a moment ago
      if ((error as { code?: string } | null)?.code !== 'P2002') throw error;
      return institutionView(await this.prisma.institution.findUniqueOrThrow({ where: { name: entry?.name ?? name }, ...shown }));
    }
  }

  // takes away shelves nothing is on any more (but not one just made, for something on its way)
  async tidy() {
    const before = new Date(Date.now() - 60_000);
    await this.prisma.institution.deleteMany({ where: { createdAt: { lt: before }, documents: { none: {} }, posts: { none: {} }, stamps: { none: {} }, drafts: { none: {} } } });
  }
}
