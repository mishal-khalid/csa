"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { inkOf, pngOf } from "@/lib/signature";
import Dialog from "../Dialog";
import { PenIcon, PlusIcon, TrashIcon } from "../dashboard/icons";
import Combo from "./Combo";
import { base64, field, primary, problemFor, quiet, unreachable } from "./documents";
import PictureButtons, { round } from "./PictureButtons";
import SignatureImage from "./SignatureImage";
import TouchUp from "./TouchUp";
import { institutionNamed, institutionNames } from "./useLibrary";
import { usePaste } from "./usePaste";

export function Slider({ name, value, onChange, min, max, unit }) {
  return (
    <label className="flex items-center gap-4 text-[14px]">
      <span className="w-9 font-medium">{name}</span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="min-w-0 flex-1 accent-ink" />
      <span className="w-14 text-right tabular-nums text-ink/50">
        {value}
        {unit}
      </span>
    </label>
  );
}
export const WidthField = ({ value, onChange }) => <Slider name="Size" value={value} onChange={onChange} min={20} max={90} unit=" mm" />;

// Adds someone to the signature library, or changes them: their name, a post for each institution they
// sign for, and their one signature. The picture can be a photo of paper, or a piece of a signed page: only
// the signature's ink is kept, and it can be touched up by hand.
export default function PersonForm({ person, choices, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: person?.name ?? "",
    width: person?.width ?? 48,
    posts: person?.posts.length ? person.posts.map(({ post, institution }) => ({ post, institution: institution.name })) : [{ post: "", institution: "" }],
  });
  const [ink, setInk] = useState(null);
  const [preview, setPreview] = useState(null);
  const [reading, setReading] = useState(false);
  const [touching, setTouching] = useState(false);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const set = (changes) => {
    setProblem(null);
    setForm((form) => ({ ...form, ...changes }));
  };
  const setPost = (index, changes) => set({ posts: form.posts.map((one, i) => (i === index ? { ...one, ...changes } : one)) });

  useEffect(() => {
    if (!ink) return;
    let address;
    let gone = false;
    pngOf(ink).then((blob) => {
      if (gone) return;
      address = blob && URL.createObjectURL(blob);
      setPreview(address);
    });
    return () => {
      gone = true;
      if (address) URL.revokeObjectURL(address);
    };
  }, [ink]);

  async function choose(file) {
    if (!file || reading) return;
    setProblem(null);
    setReading(true);
    // lets that show first: reading a large picture takes a moment
    await new Promise((done) => setTimeout(done, 40));
    const found = await inkOf(file).catch(() => null);
    setReading(false);
    if (!found) return setProblem("No signature could be found in that picture. Try a clearer one, in dark ink on plain paper.");
    setTouching(false);
    setInk(found);
  }
  const paste = usePaste(choose, setProblem, !removing);

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    const posts = form.posts.filter(({ post, institution }) => post.trim() || institution.trim());
    if (form.name.trim().length < 2) return setProblem("Enter their name, as documents show it.");
    if (!posts.length || posts.some(({ post, institution }) => post.trim().length < 2 || institution.trim().length < 2)) return setProblem("Give each post its name and its institution.");
    if (!ink && !person?.ready) return setProblem("Choose a picture of the signature.");
    const image = ink && (await pngOf(ink));
    if (ink && !image) return setProblem("There’s nothing left of the signature. Choose its picture again.");
    setBusy(true);
    setProblem(null);
    try {
      const body = { name: form.name, width: form.width, posts: posts.map(({ post, institution }) => ({ post, institution: institutionNamed(institution, choices) })) };
      const saved = person ? await api(`/documents/signatories/${person.id}`, { method: "PATCH", body }) : await api("/documents/signatories", { body });
      if (saved.status >= 300) return setProblem(problemFor(saved));
      if (image) {
        const sent = await api(`/documents/signatories/${saved.data.signatory.id}/image`, { method: "PUT", body: { image: await base64(image) } });
        if (sent.status >= 300) return setProblem(problemFor(sent));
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
      <form onSubmit={save} noValidate className="mt-6 space-y-6">
        <div>
          <div className="rounded-[22px] bg-white p-5 ring-1 ring-ink/10">
            {touching ? (
              <TouchUp key={ink.width * ink.height} ink={ink} onChange={setInk} />
            ) : (
              <div aria-busy={reading} className="grid min-h-24 place-items-center overflow-hidden">
                {reading ? (
                  <span className="text-[14px] text-ink/45">Reading the picture…</span>
                ) : ink && preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- drawn here, nothing to optimise
                  <img src={preview} alt="The new signature" style={{ width: `${form.width}mm` }} className="max-w-none" />
                ) : person?.ready && !ink ? (
                  <div style={{ width: `${form.width}mm` }}>
                    <SignatureImage person={person} className="w-full max-w-none" />
                  </div>
                ) : (
                  <span className="text-[14px] text-ink/45">No signature yet</span>
                )}
              </div>
            )}
            {touching ? (
              <button type="button" onClick={() => setTouching(false)} className={`${quiet} mt-4 w-full`}>
                Done
              </button>
            ) : (
              <>
                <PictureButtons again={ink || person?.ready} onFile={choose} onPaste={paste}>
                  {ink && (
                    <button type="button" onClick={() => setTouching(true)} disabled={!preview} aria-label="Touch up" title="Touch up" className={round}>
                      <PenIcon className="size-5" />
                    </button>
                  )}
                </PictureButtons>
                <div className="mt-4">
                  <WidthField value={form.width} onChange={(width) => set({ width })} />
                </div>
              </>
            )}
          </div>
          <p className="mt-2 text-[13px] leading-5 text-ink/50">
            {touching
              ? "What was taken out of the picture shows faintly in red. Bring back any of it that belongs to the signature, and rub out what doesn’t."
              : ink?.printed
                ? "Lines or print behind the signature were taken out. If some is left, or a stroke is missing, touch it up with the pen."
                : "A photo of paper works, and so does a piece of a signed page. Only the signature’s ink is kept."}
          </p>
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
