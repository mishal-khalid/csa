"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { readFingerprint } from "@/lib/fingerprint";
import { useAccount } from "@/lib/session";
import Dialog from "../Dialog";
import { ChevronLeftIcon, FingerprintIcon, FolderIcon, PenIcon, PlusIcon, TrashIcon } from "../dashboard/icons";
import { GazetteEditorSkeleton } from "../dashboard/skeletons";
import DayField from "./DayField";
import { card, field, filedBy, heading, primary, problemFor, quiet, unreachable } from "./documents";
import FolderFields from "./FolderFields";
import PdfPages from "./PdfPages";
import PersonForm, { WidthField } from "./PersonForm";
import SignatureImage, { usePictures } from "./SignatureImage";
import { PersonCard } from "./Signatures";
import StampForm from "./StampForm";
import StampList from "./StampList";
import StampOnPage, { onPage, show, useHeldStamp } from "./StampOnPage";
import { StampCard } from "./Stamps";
import { useDrawing } from "./useDrawing";
import { institutionNamed, useChoices, usePeople, useStamps } from "./useLibrary";

const label = "mb-2 block text-sm font-medium";
const formFrom = (draft) => ({
  title: draft.title,
  reference: draft.reference,
  signedOn: draft.signedOn,
  institution: draft.institution?.name ?? null,
  type: draft.type,
  places: draft.places.map(({ signatoryId, postId, width }) => ({ signatoryId, postId, width })),
  stamps: draft.stamps,
  standIns: draft.standIns,
});
// one that the portal is still to find a place for, beside the signature
const freshStamp = ({ id, width }) => ({ id: crypto.randomUUID(), stampId: id, auto: true, page: 0, x: 0, y: 0, width, angle: 0 });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// how soon a change is saved
const SAVE_AFTER = 250;

// The signing screen: the document as it will be signed, and beside it who signs where and which folder
// it goes in. Signatures and stamps are drawn on the pages here, so they change as they're changed; the
// words around them follow once the document has been made again, by itself. Only what's been brought
// fully up to date can be signed.
export default function SigningView({ id }) {
  const router = useRouter();
  const me = useAccount();
  const library = usePeople();
  const stampLibrary = useStamps();
  const { choices, reload: reloadChoices } = useChoices();
  const [draft, setDraft] = useState(null);
  const [form, setForm] = useState(null);
  const [gone, setGone] = useState(null);
  const [picking, setPicking] = useState(null);
  const [adding, setAdding] = useState(false);
  // choosing a stamp: to add, or to go where `swap` is
  const [stamping, setStamping] = useState(null);
  const [chosenStamp, setChosenStamp] = useState(null);
  const [pages, setPages] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [state, setState] = useState("ready");
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    if (me.role !== "ADMIN") return router.replace("/");
    let current = true;
    api(`/documents/drafts/${id}`).then(
      (result) => {
        if (!current) return;
        if (result.status === 401) return router.replace("/login");
        if (result.status !== 200) return setGone(result.status === 404 ? "This document isn’t waiting to be signed any more." : "Couldn’t open this document.");
        setDraft(result.data.draft);
        setForm(formFrom(result.data.draft));
      },
      () => current && setGone(unreachable),
    );
    return () => {
      current = false;
    };
  }, [id, me.role, router]);

  // where the portal put the stamps, apart from any that have been moved or added meanwhile
  const onStamps = useCallback((stamps) => {
    const put = (about) => ({
      ...about,
      stamps: about.stamps.map((one) => {
        const at = stamps.find(({ id, auto }) => id === one.id && auto);
        return at && one.auto ? { ...one, page: at.page, x: at.x, y: at.y } : one;
      }),
    });
    setDraft(put);
    setForm(put);
  }, []);
  const revision = draft?.revision;
  const { preview, stuck, again, fail: onProblem } = useDrawing(id, revision, { onStamps, onFail: setProblem });

  // Saves what's changed, a moment after the last change. One save at a time: what's typed meanwhile is
  // saved after it, against the revision it answered with.
  const saving = useRef(false);
  // a change that was refused isn't sent again until something else changes
  const refused = useRef(null);
  // the draft as the API has it now, when that isn't what was thought: changed in another window, say
  const catchUp = async () => {
    const result = await api(`/documents/drafts/${id}`).catch(() => null);
    if (result?.status !== 200) return;
    refused.current = null;
    setDraft(result.data.draft);
    setForm(formFrom(result.data.draft));
    again();
  };
  const change = form && JSON.stringify(form);
  const unsaved = Boolean(form && draft) && !same(form, formFrom(draft));
  useEffect(() => {
    if (!unsaved || !choices || saving.current || refused.current === change) return;
    const timer = setTimeout(async () => {
      saving.current = true;
      const sent = form;
      try {
        const body = { ...sent, revision: draft.revision, institution: sent.institution ? institutionNamed(sent.institution, choices) : null };
        const result = await api(`/documents/drafts/${id}`, { method: "PATCH", body });
        saving.current = false;
        if (result.status === 401) return router.replace("/login");
        if (result.status === 200) {
          const next = result.data.draft;
          setDraft(next);
          // what the API decided (a number that followed the folder) goes in, unless it's been changed since
          setForm((now) => Object.fromEntries(Object.entries(formFrom(next)).map(([key, value]) => [key, same(now[key], sent[key]) ? value : now[key]])));
          return;
        }
        refused.current = change;
        setProblem(problemFor(result));
        // changed in another window
        if (result.data?.code === "changed_meanwhile") catchUp();
      } catch {
        saving.current = false;
        refused.current = change;
        setProblem(unreachable);
      }
    }, SAVE_AFTER);
    return () => clearTimeout(timer);
  });

  const set = useCallback((changes) => {
    setProblem(null);
    setForm((form) => ({ ...form, ...changes }));
  }, []);
  const infoOf = ({ stampId }) => stampLibrary.stamps?.find(({ id, ready }) => id === stampId && ready);
  const pictures = usePictures((form?.stamps ?? []).filter(infoOf).map(({ stampId }) => `stamps/${stampId}`), stampLibrary.version);
  // everyone's, so that whoever is chosen is there at once
  const signatures = usePictures((library.people ?? []).filter(({ ready }) => ready).map(({ id }) => `signatories/${id}`), library.version);
  const setStamp = (stamp) => {
    setProblem(null);
    setForm((form) => ({ ...form, stamps: form.stamps.map((one) => (one.id === stamp.id ? stamp : one)) }));
  };
  const holding = useHeldStamp(setStamp);
  // a new stamp is shown once it has its place
  const arriving = useRef(null);
  useEffect(() => {
    const id = arriving.current;
    if (!id || !form?.stamps.some((one) => one.id === id && one.page > 0)) return;
    arriving.current = null;
    show(id);
  }, [form?.stamps]);

  if (gone) {
    return (
      <div className="rounded-[28px] bg-white p-8 ring-1 ring-black/5">
        <p className="text-[15px]">{gone}</p>
        <Link href="/documents" className={`${primary} mt-5`}>
          Back to Documents
        </Link>
      </div>
    );
  }
  if (!form || !library.people || !stampLibrary.stamps || !choices) return <GazetteEditorSkeleton />;

  const setPlace = (index, place) => set({ places: form.places.map((old, i) => (i === index ? { ...old, ...place } : old)) });
  const personAt = (index) => library.people.find((person) => person.id === form.places[index]?.signatoryId);
  // the post they'd sign in: the one at this document's institution, if they have one there
  const postFor = (person) => (person.posts.find(({ institution }) => institution.name === form.institution) ?? person.posts[0])?.id ?? null;
  const pick = (person) => {
    setPlace(picking, { signatoryId: person.id, postId: postFor(person), width: person.width });
    setPicking(null);
  };

  const missingFonts = preview?.revision === revision ? preview.missingFonts : [];
  const upToDate = !unsaved && preview?.revision === revision;
  const missing =
    form.title.trim().length < 2
      ? "Give it a title."
      : !form.institution
        ? "Choose the institution it’s from."
        : !form.type
          ? "Choose what type of document it is."
          : draft.hasRef && !form.reference.trim()
            ? "Give it a number."
            : form.places.some((_, i) => !personAt(i)?.ready)
              ? "Choose who signs in every place."
              : missingFonts.length && !form.standIns
                ? "Install the missing font, or agree to sign without it."
                : form.stamps.some((stamp) => !infoOf(stamp))
                  ? "One of the stamps isn’t in the library any more. Take it off, or use another."
                  : null;
  const canSign = upToDate && !missing && !holding.held && state === "ready";

  async function sign() {
    if (!canSign) return;
    setProblem(null);
    setState("waiting");
    const fail = (message) => {
      setProblem(message);
      setState("ready");
    };
    const refuse = (result) => {
      fail(problemFor(result));
      if (result.data?.code === "changed_meanwhile") catchUp();
    };
    try {
      const options = await api(`/documents/drafts/${id}/sign/options`, { body: { revision } });
      if (options.status === 401) return router.replace("/login");
      if (options.status !== 200) return refuse(options);
      const { reading, problem } = await readFingerprint(options.data);
      if (problem) return fail(`${problem} Nothing was signed.`);
      setState("making");
      const signed = await api(`/documents/drafts/${id}/sign`, { body: { revision, reading } });
      if (signed.status !== 200) return refuse(signed);
      window.scrollTo(0, 0);
      router.replace(`/documents/${signed.data.document.id}`);
    } catch {
      fail(unreachable);
    }
  }

  async function discard() {
    await api(`/documents/drafts/${id}`, { method: "DELETE", body: {} }).catch(() => {});
    router.replace("/documents");
  }

  // each signature, in the room left for it on the page: where the signed PDF has it
  const over = ({ index, left, bottom, millimetres, ratio }) => {
    const person = personAt(index);
    if (person?.ready) {
      const { width } = form.places[index];
      return (
        <button
          key={index}
          type="button"
          aria-label={`Change signature ${index + 1}`}
          onClick={() => setPicking(index)}
          style={{ left: `${left * 100}%`, bottom: `${bottom * 100}%`, width: `${(width / millimetres) * 100}%`, height: `${((width * person.ratio) / millimetres / ratio) * 100}%` }}
          className="absolute rounded-md outline-[1.5px] outline-offset-2 outline-dashed outline-transparent transition-[outline-color] duration-200 hover:outline-ink/50 focus-visible:outline-ink"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- from memory, nothing to optimise */}
          {signatures[`signatories/${person.id}`] && <img src={signatures[`signatories/${person.id}`]} alt="" draggable={false} className="size-full" />}
        </button>
      );
    }
    return (
      <button
        key={index}
        type="button"
        onClick={() => setPicking(index)}
        style={{ left: `${left * 100}%`, bottom: `${(bottom - 0.012) * 100}%` }}
        className="absolute inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-ink px-3.5 py-2 text-[13px] font-medium text-white shadow-[0_8px_24px_-8px_rgba(11,11,12,0.5)] transition-colors hover:bg-ink/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <PenIcon className="size-4" />
        Choose who signs here
      </button>
    );
  };

  const stamps = form.stamps.map((stamp) => (stamp.id === holding.held?.id ? holding.held : stamp));
  const chosen = stamps.find(({ id }) => id === chosenStamp)?.id ?? stamps[0]?.id;
  const takeOff = ({ id }) => set({ stamps: form.stamps.filter((one) => one.id !== id) });
  const layer = ({ number, millimetres, ratio }) =>
    stamps.map((stamp) => {
      const [info, src] = [infoOf(stamp), pictures[`stamps/${stamp.stampId}`]];
      return info && src && stamp.page === number ? (
        <StampOnPage key={stamp.id} stamp={stamp} src={src} ratio={info.ratio} millimetres={millimetres} pageRatio={ratio} name={info.name} chosen={stamp.id === chosen} held={stamp.id === holding.held?.id} holding={holding} onChoose={() => setChosenStamp(stamp.id)} onRemove={() => takeOff(stamp)} still={state !== "ready"} />
      ) : null;
    });
  const pickStamp = (one) => {
    const { swap } = stamping;
    const stamp = swap ? { ...swap, stampId: one.id, ...(swap.auto ? { page: 0, width: one.width } : {}) } : freshStamp(one);
    set({ stamps: swap ? form.stamps.map((old) => (old.id === swap.id ? stamp : old)) : [...form.stamps, stamp] });
    arriving.current = stamp.id;
    setChosenStamp(stamp.id);
    setStamping(null);
  };
  // this institution's own stamps first
  const rankedStamps = stampLibrary.stamps.filter(({ ready }) => ready).sort((a, b) => Number(b.institution.name === form.institution) - Number(a.institution.name === form.institution));
  const ownStamp = rankedStamps.some(({ institution }) => institution.name === form.institution);

  const found = (how) => how && filedBy[how] && `Found ${filedBy[how]}.`;
  // how the folder was found, until it's changed
  const notes = {
    institution: form.institution === (draft.institution?.name ?? null) ? found(draft.by.institution === "new" ? null : draft.by.institution) : null,
    type: form.type === draft.type ? found(draft.by.type) : null,
  };
  // those at this institution first
  const ranked = [...library.people].filter(({ ready }) => ready).sort((a, b) => Number(b.posts.some(({ institution }) => institution.name === form.institution)) - Number(a.posts.some(({ institution }) => institution.name === form.institution)));

  return (
    <div className="space-y-8">
      <header>
        <Link href="/documents" className="inline-flex items-center gap-1 text-sm font-medium text-ink/50 hover:text-ink">
          <ChevronLeftIcon className="size-4" />
          Documents
        </Link>
        <p className="mt-3 text-sm text-ink/50">Waiting to be signed · {draft.fileName}</p>
        <h1 dir="auto" className="mt-2 max-w-[28ch] font-serif text-4xl font-semibold leading-[1.1] tracking-tight sm:max-w-[36ch] sm:text-5xl">
          {form.title || "Untitled"}
        </h1>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] xl:gap-8">
        <section aria-label="The document" aria-busy={!upToDate} className="relative mx-auto w-full max-w-[56rem]">
          {/* the words are still following what was changed */}
          {preview && !stuck && (
            <p aria-hidden="true" className={`pointer-events-none sticky top-4 z-30 -mb-8 flex h-8 justify-end pr-4 transition-opacity duration-300 ${upToDate ? "opacity-0" : "opacity-100 delay-500"}`}>
              <span className="inline-flex items-center gap-2 rounded-full bg-ink/85 px-3.5 text-[13px] font-medium text-white">
                <span className="size-1.5 animate-pulse rounded-full bg-white" />
                Updating the page
              </span>
            </p>
          )}
          {preview ? (
            <PdfPages bytes={preview.bytes} onProblem={onProblem} over={over} layer={layer} onPages={setPages} />
          ) : (
            <p className="grid aspect-[1/1.414] place-items-center rounded-[10px] bg-white text-[15px] text-ink/50 ring-1 ring-black/5">{problem ? "The PDF couldn’t be made." : "Turning it into a PDF…"}</p>
          )}
        </section>

        {/* beside the pages as they scroll, with Sign first, where it's always in reach; on a phone it comes last */}
        <aside className="flex flex-col gap-4 lg:sticky lg:top-6 lg:max-h-[calc(100dvh-3rem)]">
          <div className="min-h-0 space-y-4 rounded-[28px] lg:overflow-y-auto lg:overscroll-contain lg:p-px">
          <section className={card}>
            <h2 className={heading}>{form.places.length === 1 ? "Signature" : "Signatures"}</h2>
            <ul className="mt-4 space-y-3">
              {form.places.map((place, i) => {
                const person = personAt(i);
                const { kind, printed } = draft.places[i];
                return (
                  <li key={i} className="rounded-[20px] ring-1 ring-ink/10">
                    <button type="button" onClick={() => setPicking(i)} className="flex w-full items-center justify-between gap-4 rounded-[20px] p-4 text-left transition-colors duration-200 hover:bg-ink/[0.025] focus-visible:outline-2 focus-visible:outline-ink">
                      {person ? (
                        <span className="min-w-0">
                          <SignatureImage person={person} version={library.version} className="mb-2 block h-10 max-w-full object-contain object-left" />
                          <span className="block truncate text-[15px] font-medium">{person.name}</span>
                          {kind === "signature" && <span className="block text-[13px] text-ink/50">Signature only</span>}
                        </span>
                      ) : (
                        <span className="min-w-0">
                          <span className="block text-[15px] font-medium">{form.places.length > 1 ? `Choose who signs in place ${i + 1}` : "Choose who signs"}</span>
                          {printed[0] && <span className="mt-0.5 block truncate text-[13px] text-ink/50">The document says “{printed[0]}”</span>}
                        </span>
                      )}
                      <PenIcon className="size-[18px] shrink-0 text-ink/40" />
                    </button>
                    {person && (
                      <div className="space-y-3 border-t border-ink/10 px-4 py-3.5">
                        {kind === "block" && person.posts.length > 1 && (
                          <ul aria-label="Signs as" className="space-y-1">
                            {person.posts.map((post) => (
                              <li key={post.id}>
                                <label className="flex cursor-pointer items-start gap-2.5 text-[14px] leading-5">
                                  <input type="radio" name={`post-${i}`} checked={place.postId === post.id} onChange={() => setPlace(i, { postId: post.id })} className="mt-0.5 size-4 accent-ink" />
                                  <span>
                                    {post.post}
                                    <span className="block text-[13px] text-ink/50">{post.institution.name}</span>
                                  </span>
                                </label>
                              </li>
                            ))}
                          </ul>
                        )}
                        <WidthField value={place.width} onChange={(width) => setPlace(i, { width })} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          <StampList
            stamps={stamps}
            infoOf={infoOf}
            pictures={pictures}
            pages={pages}
            chosen={chosen}
            none={draft.stamped ? "This file has a stamp in it already, so none was added." : ownStamp ? "This document won’t be stamped." : form.institution ? `There’s no stamp for ${form.institution} in the library.` : "Choose its institution, and its stamp goes beside the signature."}
            onChoose={(id) => {
              setChosenStamp(id);
              show(id);
            }}
            onChange={setStamp}
            onPage={(stamp, page) => {
              setStamp(onPage(stamp, page));
              arriving.current = stamp.id;
            }}
            onSwap={(swap) => setStamping({ swap })}
            onRemove={takeOff}
            onAdd={() => setStamping({})}
          />

          <section className={card}>
            <h2 className={heading}>Details</h2>
            <div className="mt-4 space-y-5">
              <div>
                <label htmlFor="title" className={label}>
                  Title
                </label>
                <input id="title" dir="auto" className={field} value={form.title} onChange={(e) => set({ title: e.target.value })} maxLength={300} autoComplete="off" />
              </div>
              <div>
                <label htmlFor="reference" className={label}>
                  Number
                </label>
                <input id="reference" className={field} value={form.reference} onChange={(e) => set({ reference: e.target.value })} maxLength={80} autoComplete="off" placeholder={draft.hasRef ? "The first of its kind here: type it once" : "None"} />
                <p className="mt-1.5 text-[13px] leading-5 text-ink/50">
                  {draft.numbered && !unsaved ? (
                    <span className="text-maroon">
                      “{draft.numbered.title}” has this number already.{" "}
                      <Link href={`/documents/${draft.numbered.id}`} target="_blank" className="font-medium underline underline-offset-2">
                        Open it
                      </Link>
                    </span>
                  ) : draft.hasRef ? (
                    "Goes in place of {{ref}}."
                  ) : (
                    "As it’s listed in the library. There’s no {{ref}} in this file to change."
                  )}
                </p>
              </div>
              <div>
                <label htmlFor="signed-on" className={label}>
                  Date
                </label>
                <DayField id="signed-on" value={form.signedOn} onChange={(signedOn) => set({ signedOn })} />
                {!draft.hasDate && draft.places.every(({ kind }) => kind === "signature") && <p className="mt-1.5 text-[13px] leading-5 text-ink/50">As it’s listed in the library. There’s no {"{{date}}"} in this file to change.</p>}
              </div>
            </div>
          </section>

          <section className={card}>
            <h2 className={heading}>Folder</h2>
            <p className="mt-4 flex items-start gap-2.5 text-[15px] leading-6">
              <FolderIcon className="mt-0.5 size-5 shrink-0 text-ink/45" />
              <span>{[form.institution ?? "…", draft.folder && form.type === draft.type ? draft.folder : (form.type ?? "…"), form.signedOn.slice(0, 4)].join(" / ")}</span>
            </p>
            <div className="mt-5 space-y-5">
              <FolderFields institution={form.institution} type={form.type} choices={choices} onInstitution={(institution) => set({ institution })} onType={(type) => set({ type })} notes={notes} />
            </div>
          </section>

          </div>

          <section className={`${card} shrink-0 lg:order-first`}>
            {missingFonts.length > 0 && (
              <div className="mb-5 rounded-[20px] bg-amber-50 p-4 text-[14px] leading-6 text-amber-950 ring-1 ring-amber-900/10">
                <p>
                  {missingFonts[0].startsWith("(") ? `Some letters aren’t in this document’s fonts, and are shown in ${missingFonts.map((name) => name.slice(1, -1)).join(", ")}.` : `The portal doesn’t have ${missingFonts.join(", ")}, so another font is shown. Install it on the Mac and it’s sent here by itself, and this page changes to it.`}
                </p>
                <label className="mt-2 flex cursor-pointer items-center gap-2.5 font-medium">
                  <input type="checkbox" checked={form.standIns} onChange={(e) => set({ standIns: e.target.checked })} className="size-4 accent-ink" />
                  Sign it as it’s shown
                </label>
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={sign} disabled={!canSign} className={`${primary} min-w-0 flex-1 px-4`}>
                <FingerprintIcon className="size-5" />
                {{ ready: "Sign", waiting: "Waiting for your fingerprint…", making: "Signing…" }[state]}
              </button>
              <button type="button" aria-label="Delete this draft" title="Delete this draft" onClick={() => setLeaving(true)} className="grid size-12 shrink-0 place-items-center rounded-full text-ink/50 transition-colors hover:bg-maroon/[0.08] hover:text-maroon">
                <TrashIcon className="size-5" />
              </button>
            </div>
            <p aria-live="polite" className="mt-3 min-h-10 text-[13px] leading-5 text-ink/50">
              {problem ? (
                <span className="text-maroon">
                  {problem}{" "}
                  {stuck && (
                    <button
                      type="button"
                      onClick={() => {
                        setProblem(null);
                        again();
                      }}
                      className="font-medium underline underline-offset-2"
                    >
                      Try again
                    </button>
                  )}
                </span>
              ) : state !== "ready" ? "" : (missing ?? (upToDate ? "Check every page first. A signed document can’t be changed." : "Updating the document…"))}
            </p>
          </section>
        </aside>
      </div>

      {picking !== null && !adding && (
        <Dialog title="Who signs here?" onClose={() => setPicking(null)}>
          {draft.places[picking].printed[0] && <p className="mt-2 text-[15px] text-ink/60">The document says “{draft.places[picking].printed.slice(0, 2).join(", ")}”.</p>}
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {ranked.map((person) => (
              <li key={person.id}>
                <PersonCard person={person} post={person.posts.find(({ institution }) => institution.name === form.institution)?.post ?? person.posts[0]?.post} version={library.version} chosen={form.places[picking].signatoryId === person.id} onPress={() => pick(person)} />
              </li>
            ))}
            <li>
              <button type="button" onClick={() => setAdding(true)} className="grid h-full min-h-40 w-full place-items-center rounded-[24px] border-2 border-dashed border-ink/15 text-[15px] font-medium text-ink/60 transition-colors hover:border-ink/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                <span className="inline-flex items-center gap-1.5">
                  <PlusIcon className="size-5" />
                  Add a signature
                </span>
              </button>
            </li>
          </ul>
        </Dialog>
      )}
      {adding && (
        <PersonForm
          person={null}
          choices={choices}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            library.reload();
            reloadChoices();
          }}
        />
      )}
      {stamping && !stamping.adding && (
        <Dialog title="Which stamp?" onClose={() => setStamping(null)}>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {rankedStamps.map((one) => (
              <li key={one.id}>
                <StampCard
                  stamp={one}
                  version={stampLibrary.version}
                  named
                  chosen={stamping.swap?.stampId === one.id}
                  onPress={() => pickStamp(one)}
                />
              </li>
            ))}
            <li>
              <button type="button" onClick={() => setStamping({ ...stamping, adding: true })} className="grid h-full min-h-48 w-full place-items-center rounded-[24px] border-2 border-dashed border-ink/15 text-[15px] font-medium text-ink/60 transition-colors hover:border-ink/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink">
                <span className="inline-flex items-center gap-1.5">
                  <PlusIcon className="size-5" />
                  New stamp
                </span>
              </button>
            </li>
          </ul>
        </Dialog>
      )}
      {stamping?.adding && (
        <StampForm
          stamp={null}
          choices={choices}
          onClose={() => setStamping({ ...stamping, adding: false })}
          onSaved={() => {
            setStamping({ ...stamping, adding: false });
            stampLibrary.reload();
            reloadChoices();
          }}
        />
      )}
      {leaving && (
        <Dialog title="Delete this draft?" onClose={() => setLeaving(false)}>
          <p className="mt-3 text-[15px] leading-6 text-ink/70">Nothing has been signed and no number has been used. Your Word file on this computer isn’t touched.</p>
          <div className="mt-6 flex gap-2">
            <button type="button" onClick={discard} className="h-12 flex-1 rounded-full bg-maroon text-[15px] font-medium text-white transition-colors hover:bg-maroon/85">
              Delete
            </button>
            <button type="button" onClick={() => setLeaving(false)} className={`${quiet} flex-1`}>
              Keep it
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
