"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "@/lib/session";
import { PlusIcon } from "../dashboard/icons";
import { DocumentsSkeleton } from "../dashboard/skeletons";
import { plural, primary } from "./documents";
import Header from "./Header";
import PersonForm from "./PersonForm";
import SignatureImage from "./SignatureImage";
import { useChoices, usePeople } from "./useLibrary";

// a signature with whose it is, as a button
export function PersonCard({ person, post, version, onPress, chosen = false }) {
  return (
    <button
      type="button"
      onClick={onPress}
      aria-pressed={chosen || undefined}
      className={`flex h-full w-full flex-col rounded-[24px] bg-white p-5 text-left ring-1 transition-shadow duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${chosen ? "ring-2 ring-ink" : "ring-black/5 hover:ring-ink/25"}`}
    >
      <span className="grid h-20 w-full place-items-center">
        {person.ready ? <SignatureImage person={person} version={version} className="max-h-20 max-w-full object-contain" /> : <span className="text-[13px] text-ink/45">No signature yet</span>}
      </span>
      <span className="mt-4 block w-full border-t border-ink/10 pt-3.5 text-[15px] font-medium leading-5">{person.name}</span>
      {post && <span className="mt-1 block text-[13px] leading-5 text-ink/50">{post}</span>}
    </button>
  );
}

// people under each institution they sign for, institutions in order of name
export function byInstitution(people) {
  const groups = new Map();
  for (const person of people) {
    for (const post of person.posts) {
      const { id, name } = post.institution;
      if (!groups.has(id)) groups.set(id, { id, name, entries: [] });
      groups.get(id).entries.push({ person, post });
    }
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// how much of the page's width an institution takes: as many cards as it has, so that small ones share a row
const spans = [
  ["", ""],
  ["sm:col-span-2", "sm:grid-cols-2"],
  ["sm:col-span-2 xl:col-span-3", "sm:grid-cols-2 xl:grid-cols-3"],
];

// The signature library, for admins: everyone who signs, under each institution they sign for.
export default function Signatures() {
  const me = useAccount();
  const router = useRouter();
  const { people, version, reload } = usePeople();
  const { choices, reload: reloadChoices } = useChoices();
  const [open, setOpen] = useState(null);

  useEffect(() => {
    if (me.role !== "ADMIN") router.replace("/");
  }, [me.role, router]);

  if (!people || !choices) return <DocumentsSkeleton />;
  return (
    <div className="space-y-10">
      <Header count={plural(people.length, "signature")}>
        <button type="button" onClick={() => setOpen({ person: null })} className={primary}>
          <PlusIcon className="size-5" />
          Add a signature
        </button>
      </Header>

      {people.length === 0 && <p className="rounded-[28px] bg-white p-8 text-[15px] text-ink/60 ring-1 ring-black/5">No signatures yet. Add everyone who signs documents, once each.</p>}
      <div className="grid gap-x-4 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
        {byInstitution(people).map(({ id, name, entries }) => {
          const [width, columns] = spans[Math.min(entries.length, 3) - 1];
          return (
            <section key={id} aria-labelledby={`at-${id}`} className={`flex flex-col ${width}`}>
              <h2 id={`at-${id}`} className="mb-4 font-serif text-2xl font-semibold leading-tight tracking-tight">
                {name}
              </h2>
              <ul className={`mt-auto grid gap-4 ${columns}`}>
                {entries.map(({ person, post }) => (
                  <li key={post.id}>
                    <PersonCard person={person} post={post.post} version={version} onPress={() => setOpen({ person })} />
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {open && (
        <PersonForm
          person={open.person}
          choices={choices}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            reload();
            reloadChoices();
          }}
        />
      )}
    </div>
  );
}
