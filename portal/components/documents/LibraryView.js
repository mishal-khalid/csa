"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useAccount } from "@/lib/session";
import { ChevronDownIcon, ChevronLeftIcon, FolderIcon, PenIcon, SearchIcon } from "../dashboard/icons";
import { DocumentsSkeleton } from "../dashboard/skeletons";
import AddPdf from "./AddPdf";
import { field, formatDate, plural, primary, sourceLabel } from "./documents";
import Header from "./Header";
import StartSigning, { useStartSigning } from "./StartSigning";
import { useChoices } from "./useLibrary";

const groupBy = (items, keyOf) => {
  const groups = new Map();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return [...groups.entries()];
};
const plain = (text) => text.toLowerCase().replace(/[’']/g, "'");

// one document, as a line in its folder; `where` also says which folder that is
function DocumentRow({ doc, where }) {
  return (
    <li className="relative flex flex-wrap items-baseline gap-x-5 gap-y-1 px-5 py-3.5 transition-colors duration-200 hover:bg-ink/[0.025] sm:flex-nowrap sm:px-6">
      <div className="min-w-0 flex-1 basis-full sm:basis-auto">
        <Link href={`/documents/${doc.id}`} dir="auto" className="line-clamp-2 text-[15px] font-medium leading-6 after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ink">
          {doc.title}
        </Link>
        {where && (
          <p className="mt-0.5 truncate text-[13px] text-ink/50">
            {doc.institution.name} / {doc.folder} / {doc.year}
          </p>
        )}
      </div>
      <span className="w-44 shrink-0 truncate text-[13px] tabular-nums text-ink/60 sm:text-sm">{doc.reference || "—"}</span>
      <span className="w-24 shrink-0 text-[13px] tabular-nums text-ink/50 sm:text-right sm:text-sm">{formatDate(doc.datedOn)}</span>
      <span className="w-24 shrink-0 text-[13px] text-ink/50 sm:text-right sm:text-sm">{doc.gazette?.state === "PUBLISHED" && doc.source !== "GAZETTE" ? "Gazetted" : sourceLabel(doc)}</span>
    </li>
  );
}

// what's inside an institution's folder: a folder for each type, and in each the years, latest first
function Folder({ documents }) {
  const types = groupBy(documents, (doc) => doc.folder).sort(([a], [b]) => a.localeCompare(b));
  const [closed, setClosed] = useState([]);
  return (
    <div className="space-y-3">
      {types.map(([name, inside]) => {
        const open = !closed.includes(name);
        return (
          <section key={name} className="overflow-hidden rounded-[24px] bg-white ring-1 ring-black/5">
            <h2>
              <button type="button" aria-expanded={open} onClick={() => setClosed((now) => (open ? [...now, name] : now.filter((one) => one !== name)))} className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors duration-200 hover:bg-ink/[0.025] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink sm:px-6">
                <FolderIcon className="size-5 text-ink/45" />
                <span className="text-[17px] font-medium">{name}</span>
                <span className="text-sm tabular-nums text-ink/45">{inside.length}</span>
                <ChevronDownIcon className={`ml-auto size-5 text-ink/40 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
              </button>
            </h2>
            {open &&
              groupBy(inside, (doc) => doc.year)
                .sort(([a], [b]) => b - a)
                .map(([year, ofYear]) => (
                  <div key={year} className="border-t border-ink/10">
                    <h3 className="px-5 pb-1 pt-4 text-[13px] font-medium tabular-nums text-ink/45 sm:px-6">{year}</h3>
                    <ul className="pb-2">
                      {ofYear.map((doc) => (
                        <DocumentRow key={doc.id} doc={doc} />
                      ))}
                    </ul>
                  </div>
                ))}
          </section>
        );
      })}
    </div>
  );
}

// The document library, for admins: a folder for each institution, with what's waiting to be signed
// above them. Opening one shows its types and years; searching looks through all of them.
export default function LibraryView() {
  const me = useAccount();
  const router = useRouter();
  const opened = useSearchParams().get("folder");
  const { choices, reload: reloadChoices } = useChoices();
  const signing = useStartSigning();
  const [library, setLibrary] = useState(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");

  const load = useCallback(
    () =>
      api("/documents").then(
        ({ status, data }) => {
          if (status === 200) {
            setLibrary(data);
            setFailed(false);
          } else if (status === 401) router.replace("/login");
          else if (status === 403) router.replace("/");
          else setFailed(true);
        },
        () => setFailed(true),
      ),
    [router],
  );
  useEffect(() => {
    if (me.role !== "ADMIN") router.replace("/");
    else load();
  }, [me.role, load, router]);

  const folders = useMemo(
    () =>
      groupBy(library?.documents ?? [], (doc) => doc.institution.id)
        .map(([id, documents]) => ({ id, name: documents[0].institution.name, documents }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [library],
  );

  if (!library || !choices) {
    if (!failed) return <DocumentsSkeleton />;
    return (
      <div className="rounded-[28px] bg-white p-8 ring-1 ring-black/5">
        <p className="text-[15px]">Couldn’t load the documents.</p>
        <button type="button" onClick={load} className={`${primary} mt-4`}>
          Try again
        </button>
      </div>
    );
  }

  const { documents, drafts } = library;
  const folder = folders.find(({ id }) => id === opened);
  const words = plain(search).split(/\s+/).filter(Boolean);
  const results = words.length
    ? documents.filter((doc) => {
        const all = plain([doc.title, doc.reference, doc.institution.name, doc.folder, doc.type, doc.year, ...doc.signatures.map(({ name }) => name)].join(" "));
        return words.every((word) => all.includes(word));
      })
    : null;

  return (
    <div
      className="space-y-8"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (file && /\.docx$/i.test(file.name)) signing.start(file);
      }}
    >
      <Header count={`${plural(documents.length, "document")} in ${plural(folders.length, "folder")}`}>
        <AddPdf
          choices={choices}
          onAdded={(doc) => {
            load();
            reloadChoices();
            router.push(`/documents?folder=${doc.institution.id}`);
          }}
        />
        <StartSigning signing={signing} />
      </Header>
      {signing.problem && (
        <p role="alert" className="max-w-[60ch] text-[15px] leading-6 text-maroon">
          {signing.problem}
        </p>
      )}

      {drafts.length > 0 && (
        <section aria-labelledby="waiting">
          <h2 id="waiting" className="text-sm font-medium text-ink/50">
            Waiting to be signed
          </h2>
          <ul className="mt-3 divide-y divide-ink/10 overflow-hidden rounded-[24px] bg-white ring-1 ring-black/5">
            {drafts.map((draft) => (
              <li key={draft.id} className="relative flex items-center gap-4 px-5 py-4 transition-colors duration-200 hover:bg-ink/[0.025] sm:px-6">
                <PenIcon className="size-5 shrink-0 text-ink/45" />
                <div className="min-w-0 flex-1">
                  <Link href={`/documents/sign/${draft.id}`} dir="auto" className="block truncate text-[15px] font-medium after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ink">
                    {draft.title || draft.fileName}
                  </Link>
                  <p className="truncate text-[13px] text-ink/50">{[draft.institution, draft.type, draft.reference].filter(Boolean).join(" · ") || draft.fileName}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="relative">
        <SearchIcon className="pointer-events-none absolute left-4 top-3.5 size-5 text-ink/40" />
        <input type="search" aria-label="Search the documents" placeholder="Search by title, number, institution or who signed" value={search} onChange={(e) => setSearch(e.target.value)} className={`${field} pl-12`} />
      </div>

      {results ? (
        results.length ? (
          <ul className="divide-y divide-ink/10 overflow-hidden rounded-[24px] bg-white ring-1 ring-black/5">
            {results.map((doc) => (
              <DocumentRow key={doc.id} doc={doc} where />
            ))}
          </ul>
        ) : (
          <p className="rounded-[24px] bg-white p-8 text-[15px] text-ink/60 ring-1 ring-black/5">Nothing matches “{search.trim()}”.</p>
        )
      ) : folder ? (
        <div className="space-y-5">
          <div>
            <Link href="/documents" className="inline-flex items-center gap-1 text-sm font-medium text-ink/50 hover:text-ink">
              <ChevronLeftIcon className="size-4" />
              All folders
            </Link>
            <h2 className="mt-2 font-serif text-3xl font-semibold leading-tight tracking-tight">{folder.name}</h2>
          </div>
          <Folder key={folder.id} documents={folder.documents} />
        </div>
      ) : folders.length ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {folders.map(({ id, name, documents: inside }) => (
            <li key={id}>
              <Link href={`/documents?folder=${id}`} className="flex h-full flex-col rounded-[24px] bg-white p-6 ring-1 ring-black/5 transition-shadow duration-300 hover:ring-ink/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                <FolderIcon className="size-6 text-ink/45" />
                <span className="mt-6 text-[17px] font-medium leading-6">{name}</span>
                <span className="mt-1.5 text-sm leading-5 text-ink/50">
                  {plural(inside.length, "document")} · {[...new Set(inside.map((doc) => doc.folder))].sort().slice(0, 3).join(", ")}
                  {new Set(inside.map((doc) => doc.folder)).size > 3 ? "…" : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[24px] bg-white p-8 text-[15px] text-ink/60 ring-1 ring-black/5">Nothing here yet. Sign a Word file, or add a PDF that’s signed already.</p>
      )}
    </div>
  );
}
