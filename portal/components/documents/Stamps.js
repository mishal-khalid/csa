"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAccount } from "@/lib/session";
import { PlusIcon } from "../dashboard/icons";
import { DocumentsSkeleton } from "../dashboard/skeletons";
import ByInstitution from "./ByInstitution";
import { plural, primary } from "./documents";
import Header from "./Header";
import { usePicture } from "./SignatureImage";
import StampForm from "./StampForm";
import { useChoices, useStamps } from "./useLibrary";

// a stamp as a button; `named` says whose it is
export function StampCard({ stamp, version, onPress, named = false, chosen = false }) {
  const src = usePicture(`stamps/${stamp.id}`, stamp.ready, version);
  const own = stamp.name !== stamp.institution.name;
  return (
    <button
      type="button"
      onClick={onPress}
      aria-pressed={chosen || undefined}
      aria-label={`Stamp of ${stamp.name}`}
      className={`flex h-full w-full flex-col items-center rounded-[24px] bg-white p-5 ring-1 transition-shadow duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${chosen ? "ring-2 ring-ink" : "ring-black/5 hover:ring-ink/25"}`}
    >
      <span className="grid h-36 w-full place-items-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- from memory, nothing to optimise */}
        {src ? <img src={src} alt="" className="max-h-36 max-w-full object-contain" /> : !stamp.ready && <span className="text-[13px] text-ink/45">No stamp yet</span>}
      </span>
      {(named || own) && <span className="mt-4 block w-full border-t border-ink/10 pt-3.5 text-left text-[15px] font-medium leading-5">{stamp.name}</span>}
    </button>
  );
}

// The stamps, for admins: each institution's own.
export default function Stamps() {
  const me = useAccount();
  const router = useRouter();
  const { stamps, version, reload } = useStamps();
  const { choices, reload: reloadChoices } = useChoices();
  const [open, setOpen] = useState(null);

  useEffect(() => {
    if (me.role !== "ADMIN") router.replace("/");
  }, [me.role, router]);

  if (!stamps || !choices) return <DocumentsSkeleton />;
  return (
    <div className="space-y-10">
      <Header count={plural(stamps.length, "stamp")}>
        <button type="button" onClick={() => setOpen({ stamp: null })} className={primary}>
          <PlusIcon className="size-5" />
          Add a stamp
        </button>
      </Header>
      {stamps.length === 0 && <p className="rounded-[28px] bg-white p-8 text-[15px] text-ink/60 ring-1 ring-black/5">No stamps yet. Once an institution has one here, its documents are stamped as they’re signed.</p>}
      <ByInstitution entries={stamps.map((stamp) => ({ key: stamp.id, institution: stamp.institution, stamp }))}>{({ stamp }) => <StampCard stamp={stamp} version={version} onPress={() => setOpen({ stamp })} />}</ByInstitution>
      {open && (
        <StampForm
          stamp={open.stamp}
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
