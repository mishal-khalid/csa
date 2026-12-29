"use client";

import { useState } from "react";
import { dateParts, kinds, pdfUrl } from "@/lib/documents";
import { Tile } from "./tile";

// The list of documents. Filters appear once there is more than one kind, and search once the list
// is too long to take in at a glance.
const SEARCH_FROM = 7;

export function Directory({ documents }) {
  const [kind, setKind] = useState(null);
  const [query, setQuery] = useState("");

  const used = Object.keys(kinds).filter((k) => documents.some((d) => d.kind === k));
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = documents.filter((d) => {
    const text = `${d.title} ${d.number} ${kinds[d.kind].name} ${d.body} ${dateParts(d.date).month}`.toLowerCase();
    return (!kind || d.kind === kind) && words.every((w) => text.includes(w));
  });

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <p className="text-grey" aria-live="polite">
          {shown.length} {shown.length === 1 ? "document" : "documents"}
          {shown.length > 1 && ", newest first"}
        </p>

        {documents.length >= SEARCH_FROM && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title or reference"
            aria-label="Search by title or reference"
            className="h-12 w-full rounded-full bg-lilac px-5 text-plum placeholder:text-grey sm:ml-auto sm:w-80"
          />
        )}
      </div>

      {used.length > 1 && (
        <div className="mt-5 flex flex-wrap gap-2" role="group" aria-label="Kind of document">
          <Filter on={!kind} onClick={() => setKind(null)}>
            All
          </Filter>
          {used.map((k) => (
            <Filter key={k} on={kind === k} onClick={() => setKind(kind === k ? null : k)} tile={kinds[k]}>
              {kinds[k].name}
            </Filter>
          ))}
        </div>
      )}

      {shown.length === 0 ? (
        <p className="mt-10 text-lg">Nothing matches that. Try fewer words, or another kind of document.</p>
      ) : (
        <ul className="mt-6 grid gap-6 lg:gap-(--gap)">
          {shown.map((doc) => (
            <Row key={doc.file} doc={doc} newest={doc === documents[0]} />
          ))}
        </ul>
      )}
    </>
  );
}

function Filter({ on, onClick, tile, children }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`flex h-11 cursor-pointer items-center gap-2.5 rounded-full text-[15px] font-medium transition-colors ${tile ? "pr-5 pl-4" : "px-5"} ${
        on ? "bg-plum text-paper" : "bg-lilac text-plum hover:bg-[#ddd0e4]"
      }`}
    >
      {tile && (
        <span className="size-6">
          <Tile name={tile.tile} turn={tile.turn} />
        </span>
      )}
      {children}
    </button>
  );
}

// One document, laid as a course of the wall: its kind's tile, the title, the date, and the way in.
// The newest one is on plum.
function Row({ doc, newest }) {
  const { day, month } = dateParts(doc.date);
  const { name, tile, turn } = kinds[doc.kind];
  return (
    <li>
      <a href={pdfUrl(doc)} className="group grid grid-cols-4 gap-(--gap) rounded-sm lg:grid-cols-8">
        <Tile name={tile} turn={turn} />
        <div
          className={`order-last col-span-4 flex min-h-40 flex-col justify-between gap-6 p-5 lg:order-none lg:col-span-5 lg:min-h-0 lg:gap-2 lg:p-4 xl:px-5 ${
            newest ? "bg-plum text-paper" : "bg-lilac text-plum"
          }`}
        >
          <h2 className="max-w-[42ch] text-xl leading-tight font-semibold text-balance xl:text-2xl">{doc.title}</h2>
          <p className={`text-[15px] leading-tight ${newest ? "text-[#d9c9e2]" : "text-grey"}`}>
            <span className="block lg:inline">{doc.number}</span>
            <span className="hidden lg:inline"> · </span>
            {name} · {doc.body}
          </p>
        </div>
        <p className="col-span-2 flex flex-col justify-between bg-lilac p-3 text-plum sm:p-5 lg:col-span-1 lg:p-4">
          <span className="text-3xl leading-none font-semibold lg:text-4xl">{day}</span>
          <span className="text-[15px] leading-tight text-grey">{month}</span>
        </p>
        <span className="flex flex-col justify-between rounded-r-full bg-magenta p-3 text-paper transition-colors group-hover:bg-plum sm:p-5 lg:p-4">
          <Arrow />
          <span className="text-[15px] leading-tight">
            <span className="sr-only">Open the </span>PDF<span className="hidden lg:inline">, </span>
            <span className="hidden whitespace-nowrap lg:inline">
              {doc.pages} {doc.pages === 1 ? "page" : "pages"}
            </span>
          </span>
        </span>
      </a>
    </li>
  );
}

function Arrow() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className="size-7 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transition-none lg:size-9">
      <path d="M4 16h22M16 6l10 10-10 10" fill="none" stroke="currentColor" strokeWidth="3.5" />
    </svg>
  );
}
