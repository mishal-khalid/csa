"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import Dialog from "../Dialog";
import { UploadIcon } from "../dashboard/icons";
import DayField from "./DayField";
import { field, filedBy, plural, primary, problemFor, quiet, unreachable, uploadFile } from "./documents";
import FolderFields from "./FolderFields";
import { institutionNamed } from "./useLibrary";

const label = "mb-2 block text-sm font-medium";

// Adds a PDF that's signed already: it's read, and what was found (its title, number, date and folder)
// is shown to check before it's filed.
export default function AddPdf({ choices, onAdded }) {
  const router = useRouter();
  const input = useRef(null);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const [proposal, setProposal] = useState(null);
  const [form, setForm] = useState(null);

  async function read(file) {
    if (!file || busy) return;
    setProblem(null);
    if (!/\.pdf$/i.test(file.name)) return setProblem("Choose a PDF.");
    setBusy("Uploading…");
    try {
      const { path, problem, expired } = await uploadFile("pdf", new Blob([file], { type: "application/pdf" }));
      if (expired) return router.replace("/login");
      if (problem) return setProblem(problem);
      setBusy("Reading it…");
      const result = await api("/documents/pdfs/read", { body: { path, name: file.name } });
      if (result.status === 401) return router.replace("/login");
      if (result.status !== 200) return setProblem(problemFor(result));
      const { title, reference, datedOn, type, institution } = result.data.proposal;
      setProposal(result.data.proposal);
      setForm({ title, reference, datedOn, type, institution: institution?.name ?? null });
    } catch {
      setProblem(unreachable);
    } finally {
      setBusy(null);
    }
  }

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    if (form.title.trim().length < 2) return setProblem("Give it a title.");
    if (!form.institution || !form.type) return setProblem("Choose its institution and type.");
    if (!form.datedOn) return setProblem("Enter its date.");
    setBusy("Filing it…");
    setProblem(null);
    try {
      const result = await api("/documents/pdfs", { body: { ...form, path: proposal.path, institution: institutionNamed(form.institution, choices) } });
      if (result.status !== 201) return setProblem(problemFor(result));
      setProposal(null);
      onAdded(result.data.document);
    } catch {
      setProblem(unreachable);
    } finally {
      setBusy(null);
    }
  }

  const set = (changes) => {
    setProblem(null);
    setForm((form) => ({ ...form, ...changes }));
  };
  const found = (how) => how && how !== "new" && `Found ${filedBy[how]}.`;
  return (
    <>
      <button type="button" disabled={Boolean(busy)} onClick={() => input.current?.click()} className={quiet}>
        <UploadIcon className="size-5" />
        {(!proposal && busy) || "Add a PDF"}
      </button>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          read(file);
        }}
      />
      {problem && !proposal && (
        <p role="alert" className="basis-full text-right text-[13px] text-maroon">
          {problem}
        </p>
      )}
      {proposal && (
        <Dialog title="File this PDF" onClose={() => setProposal(null)}>
          <p className="mt-2 text-[15px] text-ink/60">{plural(proposal.pages, "page")}, read just now. Check what was found.</p>
          <form onSubmit={save} noValidate className="mt-6 space-y-5">
            <div>
              <label htmlFor="title" className={label}>
                Title
              </label>
              <textarea id="title" dir="auto" rows={2} className={`${field} h-auto resize-none py-3 leading-6`} value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={300} />
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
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
            </div>
            <FolderFields institution={form.institution} type={form.type} choices={choices} onInstitution={(institution) => set({ institution })} onType={(type) => set({ type })} notes={{ institution: form.institution === proposal.institution?.name && found(proposal.by.institution), type: form.type === proposal.type && found(proposal.by.type) }} />
            <p aria-live="polite" className="min-h-5 text-[13px] leading-5 text-maroon">
              {problem}
            </p>
            <button type="submit" disabled={Boolean(busy)} className={`${primary} w-full`}>
              {busy ?? "File it"}
            </button>
          </form>
        </Dialog>
      )}
    </>
  );
}
