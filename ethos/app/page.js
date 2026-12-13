import Link from "next/link";
import { Footer, Header, Page } from "@/app/chrome";
import { cardUrl, withDocuments } from "@/lib/documents";

// The home page: a folder card for each institution, opening its page of documents.
export default function Home() {
  const institutions = withDocuments();

  return (
    <Page>
      <Header>
        <h1 className="mt-8 text-3xl font-medium tracking-tight sm:mt-10 sm:text-4xl">Documents</h1>
      </Header>

      <main className="flex-1 pb-24">
        {institutions.length === 0 ? (
          <p className="mt-10 text-center text-neutral-500">No documents yet.</p>
        ) : (
          <ul className="mt-12 flex flex-wrap justify-center gap-x-5 gap-y-10 sm:mt-14 sm:gap-x-8">
            {institutions.map((institution) => (
              <li key={institution.slug} className="w-[calc(50%-0.625rem)] sm:w-64 lg:w-72">
                <Link
                  href={`/${institution.slug}`}
                  className="group block rounded-[1.25rem] outline-offset-4 focus-visible:outline-2 focus-visible:outline-dill"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- pre-sized WebP, see scripts/cards.mjs */}
                  <img src={cardUrl(institution)} alt="" width={800} height={800} className="aspect-square w-full" />
                  <p className="mt-3 text-[15px] leading-snug font-medium">{institution.name}</p>
                  <p className="mt-1.5 text-sm text-neutral-500">
                    {institution.documents.length} {institution.documents.length === 1 ? "document" : "documents"}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </main>

      <Footer />
    </Page>
  );
}
