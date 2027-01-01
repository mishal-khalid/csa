"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { stampOf } from "@/lib/stamp";
import Dialog from "../Dialog";
import { TrashIcon, UploadIcon } from "../dashboard/icons";
import Combo from "./Combo";
import { base64, field, primary, problemFor, quiet, unreachable } from "./documents";
import { Slider } from "./PersonForm";
import { usePicture } from "./SignatureImage";
import { institutionNamed, institutionNames } from "./useLibrary";

const label = "mb-2 block text-sm font-medium";

// Adds a stamp to the library, or changes one: whose it is, how large it's printed, and its picture.
export default function StampForm({ stamp, choices, onClose, onSaved }) {
  const [form, setForm] = useState({ institution: stamp?.institution.name ?? "", name: stamp && stamp.name !== stamp.institution.name ? stamp.name : "", width: stamp?.width ?? 38 });
  const [picture, setPicture] = useState(null);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const now = usePicture(stamp && `stamps/${stamp.id}`, stamp?.ready);
  const shown = picture?.address ?? now;
  const set = (changes) => {
    setProblem(null);
    setForm((form) => ({ ...form, ...changes }));
  };

  useEffect(() => () => picture && URL.revokeObjectURL(picture.address), [picture]);

  async function choose(file) {
    if (!file) return;
    setProblem(null);
    const blob = await stampOf(file).catch(() => null);
    if (blob) setPicture({ blob, address: URL.createObjectURL(blob) });
    else setProblem("No stamp could be found in that picture. Try a clearer one.");
  }

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    if (form.institution.trim().length < 2) return setProblem("Choose whose stamp it is.");
    if (!picture && !stamp?.ready) return setProblem("Choose a picture of the stamp.");
    setBusy(true);
    setProblem(null);
    try {
      const body = { institution: institutionNamed(form.institution, choices), name: form.name, width: form.width };
      const saved = stamp ? await api(`/documents/stamps/${stamp.id}`, { method: "PATCH", body }) : await api("/documents/stamps", { body });
      if (saved.status >= 300) return setProblem(problemFor(saved));
      if (picture) {
        const image = await api(`/documents/stamps/${saved.data.stamp.id}/image`, { method: "PUT", body: { image: await base64(picture.blob) } });
        if (image.status >= 300) return setProblem(problemFor(image));
      }
      onSaved(saved.data.stamp.id);
    } catch {
      setProblem(unreachable);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const result = await api(`/documents/stamps/${stamp.id}`, { method: "DELETE", body: {} }).catch(() => null);
    if (result?.status === 204) onSaved(null);
    else setProblem(result ? problemFor(result) : unreachable);
  }

  if (removing) {
    return (
      <Dialog title="Delete this stamp?" onClose={() => setRemoving(false)}>
        <p className="mt-3 text-[15px] leading-6 text-ink/70">The stamp of {stamp.name} is deleted for good and can’t be used again. Documents that have it stay as they are.</p>
        {problem && <p className="mt-4 text-[13px] text-maroon">{problem}</p>}
        <div className="mt-6 flex gap-2">
          <button type="button" onClick={remove} className="h-12 flex-1 rounded-full bg-maroon text-[15px] font-medium text-white transition-colors hover:bg-maroon/85">
            Delete
          </button>
          <button type="button" onClick={() => setRemoving(false)} className={`${quiet} flex-1`}>
            Keep it
          </button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog title={stamp ? "Change a stamp" : "Add a stamp"} onClose={onClose}>
      <form onSubmit={save} noValidate className="mt-6 space-y-6">
        <div className="rounded-[22px] bg-white p-5 ring-1 ring-ink/10">
          <div className="grid h-[62mm] place-items-center overflow-hidden">
            {shown ? (
              // eslint-disable-next-line @next/next/no-img-element -- from memory, nothing to optimise
              <img src={shown} alt="The stamp, in its printed size" style={{ width: `${form.width}mm` }} className="max-h-full max-w-full object-contain" />
            ) : (
              <span className="text-[14px] text-ink/45">No stamp yet</span>
            )}
          </div>
          <label className={`${quiet} mt-4 w-full cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink`}>
            <UploadIcon className="size-[18px]" />
            {shown ? "Choose another picture" : "Choose a picture"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                choose(e.target.files[0]);
                e.target.value = "";
              }}
            />
          </label>
          <div className="mt-4">
            <Slider name="Size" value={form.width} onChange={(width) => set({ width })} min={20} max={60} unit=" mm" />
          </div>
        </div>
        <div>
          <label htmlFor="stamp-institution" className={label}>
            Institution
          </label>
          <Combo id="stamp-institution" value={form.institution} options={institutionNames(choices)} onChange={(institution) => set({ institution })} placeholder="Whose stamp is it?" fresh={(name) => name && `Adds “${name}”.`} />
        </div>
        <div>
          <label htmlFor="stamp-name" className={label}>
            Name
          </label>
          <input id="stamp-name" className={field} value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} autoComplete="off" placeholder="Only if it has more than one stamp" />
        </div>
        <p aria-live="polite" className="min-h-5 text-[13px] leading-5 text-maroon">
          {problem}
        </p>
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className={`${primary} flex-1`}>
            {busy ? "Saving…" : "Save"}
          </button>
          {stamp && (
            <button type="button" aria-label="Delete this stamp" title="Delete" onClick={() => setRemoving(true)} className="grid size-12 shrink-0 place-items-center rounded-full text-ink/50 transition-colors hover:bg-maroon/[0.08] hover:text-maroon">
              <TrashIcon className="size-5" />
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
