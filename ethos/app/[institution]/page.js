import Link from "next/link";
import { notFound } from "next/navigation";
import { Footer, Header, Page } from "@/app/chrome";
import { findInstitution, pdfUrl, previewUrl, shortDate, withDocuments } from "@/lib/documents";

// An institution's page: its documents as a grid, each tile opening the PDF in the browser's own viewer.

export const dynamicParams = false;

export function generateStaticParams() {
  return withDocuments().map((institution) => ({ institution: institution.slug }));
}

export async function generateMetadata({ params }) {
  const institution = findInstitution((await params).institution);
  return institution ? { title: `${institution.name} · Documents · Ethos Group of Companies` } : {};
}

export default async function InstitutionPage({ params }) {
  const institution = findInstitution((await params).institution);
  if (!institution) notFound();

  return (
    <Page>
      <Header>
        <Link href="/" className="mt-8 inline-block text-sm text-neutral-500 hover:text-ink sm:mt-10">
          Documents
        </Link>
        <h1 className="mt-2 text-3xl font-medium tracking-tight text-balance sm:text-4xl">{institution.name}</h1>
      </Header>

      <main className="flex-1 pb-24">
        <ul className="mt-12 grid grid-cols-2 gap-x-5 gap-y-10 sm:mt-14 sm:grid-cols-3 sm:gap-x-8 lg:grid-cols-4">
          {institution.documents.map((doc) => (
            <li key={doc.file}>
              <a
                href={pdfUrl(doc)}
                className="group block rounded-sm outline-offset-4 focus-visible:outline-2 focus-visible:outline-dill"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP, see scripts/previews.mjs */}
                <img
                  src={previewUrl(doc)}
                  alt=""
                  width={800}
                  height={1132}
                  loading="lazy"
                  className="aspect-[1/1.415] w-full border border-neutral-200 object-cover object-top"
                />
                <p className="mt-3 text-[15px] leading-snug font-medium">{doc.title}</p>
                <p className="mt-1.5 text-sm text-neutral-500">
                  {doc.number} · {shortDate(doc.date)}
                </p>
              </a>
            </li>
          ))}
        </ul>
      </main>

      <Footer />
    </Page>
  );
}
