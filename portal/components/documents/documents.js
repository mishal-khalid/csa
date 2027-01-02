// What the Documents tab shares: uploads, dates, and the API's answers in words.

import { api } from "@/lib/api";

export { formatDate, megabytes, today } from "../gazette/gazette";

export const WORD = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

// a card on the page, its small heading, and a field in a form
export const card = "rounded-[28px] bg-white p-6 ring-1 ring-black/5 sm:p-7";
export const heading = "text-[13px] font-medium uppercase tracking-[0.14em] text-ink/45";
export const field = "block h-12 w-full rounded-2xl bg-white px-4 text-[15px] text-ink ring-1 ring-ink/15 outline-none transition-shadow placeholder:text-ink/35 focus:ring-2 focus:ring-ink/40 aria-invalid:ring-maroon/50";
export const primary = "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-ink px-6 text-[15px] font-medium text-white transition-colors duration-300 ease-soft hover:bg-ink/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:bg-ink/35 aria-disabled:bg-ink/35";
export const quiet = "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white px-5 text-[15px] font-medium ring-1 ring-ink/10 transition-colors duration-300 ease-soft hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:text-ink/35";

const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items[0]);

// where a document came from
export const sourceLabel = (doc) =>
  ({ SIGNED: "Signed here", ADDED: "Added", GAZETTE: "Gazette", ETHOS: "Ethos page", TOURISM: "Tourism page" })[doc.source];

// what its folder was decided by, said after the folder's name
export const filedBy = { letterhead: "from its letterhead", reference: "from its number", signatory: "from who signs it", text: "from its text", heading: "from its heading", title: "from its title", new: "a new folder, named from the document" };

// what an answer from the API means, in words (null when it worked)
export function problemFor({ status, data }) {
  if (status >= 200 && status < 300) return null;
  const codes = {
    too_large: "That file is over 50 MB.",
    upload_missing: "The upload didn’t arrive. Try again.",
    storage_not_set_up: "File storage isn’t set up on the API yet.",
    not_a_word_file: "That isn’t a Word file this can open. Save it from Word as .docx and try again.",
    has_extras: "This file has macros, or pictures linked from somewhere else. Save a plain .docx copy with its pictures inside it, and upload that.",
    has_changes: "This file still has tracked changes. Accept or reject them in Word, then upload it again.",
    no_sign: "There’s nowhere to sign in this file. Put {{s}} in Word where the signature goes.",
    sign_not_alone: "{{sign}} puts in a whole block, so it needs a line of its own. For the signature alone, use {{s}}.",
    sign_in_margin: "A signature can’t go in the header or footer. Move {{s}} into the page itself.",
    too_many_signs: "This file has more than 12 places to sign.",
    unknown_markers: `This file has a marker that isn’t known: ${list(data?.markers ?? [""])}. Use {{s}}, {{sign}}, {{ref}} or {{date}}.`,
    unusable_pdf: data?.message ?? "This file couldn’t be read as a PDF.",
    duplicate: data?.duplicate && `This is in the library already: “${data.duplicate.title}”.`,
    changed_meanwhile: "This document had changed, so it’s been brought up to date. Check it, then sign again.",
    no_converter: "The converter isn’t running, so the PDF can’t be made.",
    not_converted: "This Word file couldn’t be turned into a PDF. Open it in Word, save it again and upload that.",
    no_fingerprint: "No fingerprint is linked to your account yet. The main account links one in Fingerprints.",
    not_confirmed: "That wasn’t a fingerprint linked to your account. Nothing was signed.",
    already_there: `${data?.name ?? "This person"} is in the library already. Open their signature to add another post.`,
    not_a_signature: "That picture can’t be used as a signature.",
    not_a_stamp: "That picture can’t be used as a stamp.",
    stamp_there: "This institution has a stamp by this name already.",
    no_stamp: "That stamp isn’t in the library any more. Choose another, or leave it out.",
    in_gazette: "This is published in the Gazette, so it can’t be deleted here.",
    not_found: "This is no longer here.",
    no_institution: "Choose the institution it’s from.",
  };
  if (codes[data?.code]) return codes[data.code];
  if (status === 429) return "Too many changes. Try again in a minute.";
  return "Something went wrong. Try again.";
}

export const unreachable = "Couldn’t reach the portal. Check your connection and try again.";

// Uploads a file straight to storage; resolves with { path }, or { problem } or { expired }.
export async function uploadFile(kind, file) {
  const target = await api("/documents/uploads", { body: { kind, size: file.size } });
  if (target.status === 401) return { expired: true };
  if (target.status !== 200) return { problem: problemFor(target) };
  const put = await fetch(target.data.upload.url, { method: "PUT", headers: target.data.upload.headers, body: file }).catch(() => null);
  return put?.ok ? { path: target.data.path } : { problem: "The upload didn’t go through. Try again." };
}

export const base64 = (blob) =>
  new Promise((done, reject) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result.split(",")[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
