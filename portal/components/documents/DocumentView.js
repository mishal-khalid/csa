"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAccount } from "@/lib/session";
import TypedDeleteDialog from "../TypedDeleteDialog";
import { ChevronLeftIcon, DownloadIcon, FolderIcon, GazetteIcon, TrashIcon } from "../dashboard/icons";
import { GazetteEditorSkeleton } from "../dashboard/skeletons";
import DayField from "./DayField";
import { card, field, formatDate, heading, megabytes, plural, primary, problemFor, quiet, sourceLabel, unreachable } from "./documents";
import FolderFields from "./FolderFields";
import { institutionNamed, useChoices } from "./useLibrary";

const SITE = process.env.NEXT_PUBLIC_SITE_URL;
const label = "mb-2 block text-sm font-medium";
// the Gazette's older PDFs are on the main site
const addressOf = (href) => (href?.startsWith("/") ? `${SITE}${href}` : href);

// The PDF fetched into the page, so that it shows in the frame wherever it's kept; or its own address
// where it can't be fetched.
function usePdf(url) {
  const [shown, setShown] = useState({ url: null, local: null });
  useEffect(() => {
    if (!url) return;
    let address = null;
    let live = true;
    fetch(url)
      .then((res) => (res.ok ? res.blob() : null))
      .catch(() => null)
      .then((blob) => {
        if (!live) return;
        address = blob && URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
        setShown({ url, local: address ?? url });
      });
    return () => {
      live = false;
      if (address) URL.revokeObjectURL(address);
    };
  }, [url]);
  return shown.url === url ? shown.local : null;
}

// A document in the library: its PDF, and beside it where it's filed, who signed it, and the way to the
// Gazette. The PDF never changes; what it's listed as, and its folder, can.
export default function DocumentView({ id }) {
  const me = useAccount();
  const router = useRouter();
  const { choices, reload: reloadChoices } = useChoices();
  const [doc, setDoc] = useState(null);
  const [links, setLinks] = useState(null);
  const [failed, setFailed] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(
    () =>
      api(`/documents/${id}`).then(
        ({ status, data }) => {
          if (status === 401) return router.replace("/login");
          if (status === 403) return router.replace("/");
          if (status !== 200) return setFailed(status === 404 ? "This document isn’t in the library any more." : "Couldn’t load this document.");
          setDoc(data.document);
          setLinks(data.links);
        },
        () => setFailed(unreachable),
      ),
    [id, router],
  );
  useEffect(() => {
    if (me.role !== "ADMIN") router.replace("/");
    else load();
  }, [me.role, load, router]);

  const pdf = usePdf(addressOf(links?.view));

  if (failed) {
    return (
      <div className="rounded-[28px] bg-white p-8 ring-1 ring-black/5">
        <p className="text-[15px]">{failed}</p>
        <Link href="/documents" className={`${primary} mt-5`}>
          Back to Documents
        </Link>
      </div>
    );
  }
  if (!doc || !choices) return <GazetteEditorSkeleton />;

  async function save(e) {
    e.preventDefault();
    if (!form.institution || !form.type || form.title.trim().length < 2) return setProblem("It needs a title, an institution and a type.");
    setBusy("save");
    setProblem(null);
    try {
      const result = await api(`/documents/${id}`, { method: "PATCH", body: { ...form, institution: institutionNamed(form.institution, choices) } });
      if (result.status !== 200) return setProblem(problemFor(result));
      setDoc(result.data.document);
      setForm(null);
      reloadChoices();
    } catch {
      setProblem(unreachable);
    } finally {
      setBusy(null);
    }
  }

  async function toGazette() {
    setBusy("gazette");
    setProblem(null);
    try {
      const result = await api(`/documents/${id}/gazette`, { body: {} });
      if (result.status === 200) {
        window.scrollTo(0, 0);
        return router.push(`/gazette/${result.data.gazetteId}`);
      }
      const twin = result.data?.duplicate;
      setProblem(result.data?.code === "duplicate" && twin ? `The Gazette has this already: “${twin.title}”${twin.state === "DRAFT" ? ", as a draft" : ""}.` : problemFor(result));
    } catch {
      setProblem(unreachable);
    }
    setBusy(null);
  }

  const inGazette = doc.gazette?.state === "PUBLISHED";
  const edit = () => {
    setProblem(null);
    setForm({ title: doc.title, reference: doc.reference, datedOn: doc.datedOn, type: doc.type, institution: doc.institution.name });
  };
  const set = (changes) => setForm((form) => ({ ...form, ...changes }));

  return (
    <div className="space-y-8">
      <header>
        <Link href={`/documents?folder=${doc.institution.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-ink/50 hover:text-ink">
          <ChevronLeftIcon className="size-4" />
          {doc.institution.name}
        </Link>
        <p className="mt-3 text-sm text-ink/50">{[doc.type, doc.reference, formatDate(doc.datedOn)].filter(Boolean).join(" · ")}</p>
        <h1 dir="auto" className="mt-2 max-w-[40ch] font-serif text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">
          {doc.title}
        </h1>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] xl:gap-8">
        <section aria-label="The PDF" className="overflow-hidden rounded-[28px] bg-white ring-1 ring-black/5 lg:sticky lg:top-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 px-5 py-3">
            <p className="text-[13px] text-ink/50">{[doc.pages && plural(doc.pages, "page"), doc.size && megabytes(doc.size), sourceLabel(doc)].filter(Boolean).join(" · ")}</p>
            <div className="flex gap-2">
              {links.word && (
                <a href={links.word} className="flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink/60 hover:bg-ink/[0.05]">
                  <DownloadIcon className="size-4" />
                  Word file
                </a>
              )}
              {pdf && (
                <a href={pdf} download={links.name} className="flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-medium text-white hover:bg-ink/85">
                  <DownloadIcon className="size-4" />
                  Download PDF
                </a>
              )}
            </div>
          </div>
          {pdf ? <iframe title={doc.title} src={pdf} className="block h-[calc(100svh-9rem)] min-h-[32rem] w-full bg-neutral-100" /> : <div className="grid h-[70svh] place-items-center text-[15px] text-ink/50">Loading the PDF…</div>}
        </section>

        <div className="space-y-4">
          {form ? (
            <form onSubmit={save} noValidate className={card}>
              <h2 className={heading}>Change what it’s listed as</h2>
              <div className="mt-4 space-y-5">
                <div>
                  <label htmlFor="title" className={label}>
                    Title
                  </label>
                  <textarea id="title" dir="auto" rows={3} className={`${field} h-auto resize-none py-3 leading-6`} value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={300} />
                </div>
                <div>
                  <label htmlFor="reference" className={label}>
                    Number
                  </label>
                  <input id="reference" className={field} value={form.reference} onChange={(e) => set({ reference: e.target.value })} maxLength={80} autoComplete="off" placeholder="None" />
                </div>
                <div>
                  <label htmlFor="dated-on" className={label}>
                    Date
                  </label>
                  <DayField id="dated-on" value={form.datedOn} onChange={(datedOn) => set({ datedOn })} />
                </div>
                <FolderFields institution={form.institution} type={form.type} choices={choices} onInstitution={(institution) => set({ institution })} onType={(type) => set({ type })} />
              </div>
              <p aria-live="polite" className="mt-4 min-h-5 text-[13px] leading-5 text-maroon">
                {problem}
              </p>
              <div className="mt-2 flex gap-2">
                <button type="submit" disabled={busy === "save"} className={`${primary} flex-1`}>
                  {busy === "save" ? "Saving…" : "Save"}
                </button>
                <button type="button" onClick={() => setForm(null)} className={`${quiet} flex-1`}>
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <section className={card}>
              <h2 className={heading}>Folder</h2>
              <p className="mt-4 flex items-start gap-2.5 text-[15px] leading-6">
                <FolderIcon className="mt-0.5 size-5 shrink-0 text-ink/45" />
                <span>
                  {doc.institution.name} / {doc.folder} / {doc.year}
                </span>
              </p>
              <button type="button" onClick={edit} className={`${quiet} mt-5 w-full`}>
                Move or correct
              </button>
            </section>
          )}

          {doc.signatures.length > 0 && (
            <section className={card}>
              <h2 className={heading}>Signed by</h2>
              <ul className="mt-4 space-y-3">
                {doc.signatures.map(({ name, post }, i) => (
                  <li key={i} className="text-[15px] leading-5">
                    <span className="font-medium">{name}</span>
                    {post && <span className="mt-0.5 block text-[13px] text-ink/50">{post}</span>}
                  </li>
                ))}
              </ul>
              {doc.stamp && <p className="mt-4 border-t border-ink/10 pt-4 text-[13px] leading-5 text-ink/50">Stamped by {doc.stamp}.</p>}
            </section>
          )}

          <section className={card}>
            <h2 className={heading}>Gazette</h2>
            {doc.gazette ? (
              <>
                <p className="mt-4 text-[15px] leading-6">{inGazette ? `Published in Volume ${doc.gazette.volume ?? "—"}, Number ${doc.gazette.number ?? "—"}.` : "There’s a draft of this in the Gazette, waiting to be checked and published."}</p>
                <Link href={`/gazette/${doc.gazette.id}`} className={`${quiet} mt-5 w-full`}>
                  <GazetteIcon className="size-5" />
                  {inGazette ? "Open it in the Gazette" : "Open the draft"}
                </Link>
              </>
            ) : (
              <>
                <p className="mt-4 text-[15px] leading-6 text-ink/60">Makes a draft in the Gazette with this PDF and its details. You check it and publish it there.</p>
                <button type="button" onClick={toGazette} disabled={busy === "gazette"} className={`${primary} mt-5 w-full`}>
                  <GazetteIcon className="size-5" />
                  {busy === "gazette" ? "Making the draft…" : "Send to the Gazette"}
                </button>
              </>
            )}
            {problem && !form && (
              <p role="alert" className="mt-3 text-[13px] leading-5 text-maroon">
                {problem}
              </p>
            )}
          </section>

          {!inGazette && (
            <button type="button" onClick={() => setDeleting(true)} className="flex h-12 items-center gap-2 rounded-full px-4 text-[15px] font-medium text-ink/50 transition-colors hover:bg-maroon/[0.08] hover:text-maroon">
              <TrashIcon className="size-[18px]" />
              Delete this document
            </button>
          )}
        </div>
      </div>

      {deleting && (
        <TypedDeleteDialog
          title="Delete this document?"
          explanation={`The PDF${doc.hasWord ? " and its Word file are" : " is"} deleted for good. This can’t be undone.`}
          label="Type DELETE to confirm"
          matches={(typed) => typed.trim() === "DELETE"}
          button="Delete it for good"
          onClose={() => setDeleting(false)}
          remove={async () => {
            try {
              const result = await api(`/documents/${id}`, { method: "DELETE", body: { title: doc.title } });
              if (result.status !== 204) return problemFor(result);
              router.replace(`/documents?folder=${doc.institution.id}`);
              return null;
            } catch {
              return unreachable;
            }
          }}
        />
      )}
    </div>
  );
}
