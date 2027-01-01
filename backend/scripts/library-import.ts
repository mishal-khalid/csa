// Brings the documents already on the Ethos and World Tourism document pages (../ethos and ../tourism)
// into the portal's library, once:
//
//   npm run library:import                 (npm run supabase:library-import for the live one)
//   npm run library:import -- --dry-run    says where each would go, and changes nothing
//
// Their title, number and date are the pages' own; the folder is found the way the portal finds it. What
// the library has already, from the Gazette or an earlier run, is left as it is.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileIt, folderName } from '../src/documents/filing.js';
import { InstitutionsService } from '../src/documents/institutions.service.js';
import { LibraryService, sha256 } from '../src/documents/library.service.js';
import { readingOfPdf } from '../src/documents/reading.js';
import { sameAs } from '../src/documents/references.js';
import { GazetteStorage } from '../src/gazette/storage.js';
import { PrismaService } from '../src/prisma.service.js';

interface Listed {
  file: string;
  company?: string;
  number: string;
  title: string;
  date: string;
}

const dryRun = process.argv.includes('--dry-run');
const root = resolve(import.meta.dirname, '../..');
const pages = [
  { source: 'ETHOS' as const, folder: 'ethos', company: '' },
  { source: 'TOURISM' as const, folder: 'tourism', company: 'World Tourism Corporation CPbc.' },
];

const prisma = new PrismaService();
const institutions = new InstitutionsService(prisma);
// (bringing documents in uses neither the sign-in record nor the Gazette's own service)
const library = new LibraryService(prisma, undefined as never, new GazetteStorage(), undefined as never, institutions);
await library.followGazette();

const counts = { brought: 0, there: 0 };
for (const { source, folder, company } of pages) {
  const { documents } = (await import(`${root}/${folder}/lib/documents.js`)) as { documents: Listed[] };
  for (const doc of documents) {
    const bytes = new Uint8Array(await readFile(`${root}/${folder}/public/documents/${doc.file}.pdf`));
    const same = await prisma.libraryDocument.findFirst({ where: { sha256: sha256(bytes) } });
    const numbered = (await prisma.libraryDocument.findMany({ select: { reference: true, title: true, source: true } })).find((one) => one.reference && sameAs(one.reference) === sameAs(doc.number));
    if (same || numbered) {
      counts.there += 1;
      console.log(`There already: ${doc.number}${numbered?.source === 'GAZETTE' ? ' (in the Gazette)' : ''}`);
      continue;
    }
    const reading = { ...(await readingOfPdf(bytes)), title: doc.title, reference: doc.number };
    const { type } = fileIt(reading, await institutions.known());
    const details = { institution: { name: doc.company ?? company }, type: type ?? 'Notice', title: doc.title, reference: doc.number, datedOn: doc.date };
    console.log(`${dryRun ? 'Would bring' : 'Brought'} in ${doc.number}: ${details.institution.name} / ${folderName(details.type)} / ${doc.date.slice(0, 4)}${type ? '' : ' (type not found: check it)'}`);
    if (!dryRun) await library.take(bytes, details, source);
    counts.brought += 1;
  }
}
console.log(`\n${counts.brought} ${dryRun ? 'to bring in' : 'brought in'}, ${counts.there} there already.`);
await prisma.$disconnect();
