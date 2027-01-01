"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { inkOf } from "@/lib/signature";
import Dialog from "../Dialog";
import { PlusIcon, TrashIcon, UploadIcon } from "../dashboard/icons";
import Combo from "./Combo";
import { field, primary, problemFor, quiet, unreachable } from "./documents";
import SignatureImage from "./SignatureImage";
import { institutionNamed, institutionNames } from "./useLibrary";

const base64 = (blob) =>
  new Promise((done, reject) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

export function WidthField({ value, onChange }) {
  return (
    <label className="flex items-center gap-4 text-[14px]">
      <span className="font-medium">Size</span>
      <input type="range" min={20} max={90} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-ink" />
      <span className="w-14 text-right tabular-nums text-ink/50">{value} mm</span>
    </label>
  );
}

// Adds someone to the signature library, or changes them: their name, a post for each institution they
// sign for, and their one signature. The picture can be a photo of paper: only the ink is kept.
export default function PersonForm({ person, choices, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: person?.name ?? "",
    width: person?.width ?? 48,
    posts: person?.posts.length ? person.posts.map(({ post, institution }) => ({ post, institution: institution.name })) : [{ post: "", institution: "" }],
  });
  const [ink, setInk] = useState(null);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const set = (changes) => {
    setProblem(null);
    setForm((form) => ({ ...form, ...changes }));
  };
  const setPost = (index, changes) => set({ posts: form.posts.map((one, i) => (i === index ? { ...one, ...changes } : one)) });

  useEffect(() => () => ink && URL.revokeObjectURL(ink.address), [ink]);

  async function choose(file) {
    if (!file) return;
    setProblem(null);
    const blob = await inkOf(file).catch(() => null);
    if (blob) setInk({ blob, address: URL.createObjectURL(blob) });
    else setProblem("No signature could be found in that picture. Try a clearer one, in dark ink on plain paper.");
  }

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    const posts = form.posts.filter(({ post, institution }) => post.trim() || institution.trim());
    if (form.name.trim().length < 2) return setProblem("Enter their name, as documents show it.");
    if (!posts.length || posts.some(({ post, institution }) => post.trim().length < 2 || institution.trim().length < 2)) return setProblem("Give each post its name and its institution.");
    if (!ink && !person?.ready) return setProblem("Choose a picture of the signature.");
    setBusy(true);
    setProblem(null);
    try {
      const body = { name: form.name, width: form.width, posts: posts.map(({ post, institution }) => ({ post, institution: institutionNamed(institution, choices) })) };
      const saved = person ? await api(`/documents/signatories/${person.id}`, { method: "PATCH", body }) : await api("/documents/signatories", { body });
      if (saved.status >= 300) return setProblem(problemFor(saved));
      if (ink) {
        const image = await api(`/documents/signatories/${saved.data.signatory.id}/image`, { method: "PUT", body: { image: await base64(ink.blob) } });
        if (image.status >= 300) return setProblem(problemFor(image));
      }
      onSaved(saved.data.signatory.id);
    } catch {
      setProblem(unreachable);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const result = await api(`/documents/signatories/${person.id}`, { method: "DELETE", body: {} }).catch(() => null);
    if (result?.status === 204) onSaved(null);
    else setProblem(result ? problemFor(result) : unreachable);
  }

  if (removing) {
    return (
      <Dialog title="Delete this signature?" onClose={() => setRemoving(false)}>
        <p className="mt-3 text-[15px] leading-6 text-ink/70">{person.name}’s signature is deleted for good and can’t be used again. Documents they’ve signed stay as they are.</p>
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

  const label = "mb-2 block text-sm font-medium";
  return (
    <Dialog title={person ? "Change a signature" : "Add a signature"} onClose={onClose}>
      <form
        onSubmit={save}
        onPaste={(e) => {
          const file = [...e.clipboardData.files].find(({ type }) => type.startsWith("image/"));
          if (!file) return;
          e.preventDefault();
          choose(file);
        }}
        noValidate
        className="mt-6 space-y-6"
      >
        <div>
          <div className="rounded-[22px] bg-white p-5 ring-1 ring-ink/10">
            <div className="grid min-h-24 place-items-center overflow-hidden">
              {ink ? (
                // eslint-disable-next-line @next/next/no-img-element -- drawn here, nothing to optimise
                <img src={ink.address} alt="The new signature" style={{ width: `${form.width}mm` }} className="max-w-none" />
              ) : person?.ready ? (
                <div style={{ width: `${form.width}mm` }}>
                  <SignatureImage person={person} className="w-full max-w-none" />
                </div>
              ) : (
                <span className="text-[14px] text-ink/45">No signature yet</span>
              )}
            </div>
            <label className={`${quiet} mt-4 w-full cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink`}>
              <UploadIcon className="size-[18px]" />
              {ink || person?.ready ? "Choose another picture" : "Choose a picture"}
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
              <WidthField value={form.width} onChange={(width) => set({ width })} />
            </div>
          </div>
          <p className="mt-2 text-[13px] leading-5 text-ink/50">A photo of paper works, and so does pasting a copied picture. Only the ink is kept.</p>
        </div>

        <div>
          <label htmlFor="person-name" className={label}>
            Name
          </label>
          <input id="person-name" className={field} value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={100} autoComplete="off" placeholder="As documents show it" />
        </div>

        <fieldset>
          <legend className={label}>{form.posts.length > 1 ? "Posts" : "Post"}</legend>
          <ul className="space-y-3">
            {form.posts.map((one, i) => (
              <li key={i} className="flex items-start gap-2">
                <div className="min-w-0 flex-1 space-y-2">
                  <input aria-label={`Post ${i + 1}`} className={field} value={one.post} onChange={(e) => setPost(i, { post: e.target.value })} maxLength={150} autoComplete="off" placeholder="e.g. President" />
                  <Combo label={`Institution ${i + 1}`} value={one.institution} options={institutionNames(choices)} onChange={(institution) => setPost(i, { institution })} placeholder="Institution" fresh={(name) => `Adds “${name}”.`} />
                </div>
                {form.posts.length > 1 && (
                  <button type="button" aria-label={`Remove post ${i + 1}`} title="Remove" onClick={() => set({ posts: form.posts.filter((_, j) => j !== i) })} className="grid size-12 shrink-0 place-items-center rounded-full text-ink/45 transition-colors hover:bg-maroon/[0.08] hover:text-maroon">
                    <TrashIcon className="size-[18px]" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => set({ posts: [...form.posts, { post: "", institution: "" }] })} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-ink/60 hover:text-ink">
            <PlusIcon className="size-4" />
            Another post
          </button>
        </fieldset>

        <p aria-live="polite" className="min-h-5 text-[13px] leading-5 text-maroon">
          {problem}
        </p>
        <div className="flex gap-2">
          <button type="submit" disabled={busy} className={`${primary} flex-1`}>
            {busy ? "Saving…" : "Save"}
          </button>
          {person && (
            <button type="button" aria-label="Delete this signature" title="Delete" onClick={() => setRemoving(true)} className="grid size-12 shrink-0 place-items-center rounded-full text-ink/50 transition-colors hover:bg-maroon/[0.08] hover:text-maroon">
              <TrashIcon className="size-5" />
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
